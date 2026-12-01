import type {
  OptimizationLevel,
  UnservedClient,
  VehicleConfig,
  VrpNode,
  VrpSolution,
} from '../types/vrp';
import {
  buildDistanceMatrix,
  buildVrpSolution,
  resolveDetourFactor,
  toUnservedClient,
  type DistanceMatrix,
} from './distance';

export interface OptimizationLevelOption {
  id: OptimizationLevel;
  shortLabel: string;
  label: string;
  description: string;
}

export const OPTIMIZATION_LEVEL_OPTIONS: readonly OptimizationLevelOption[] = [
  {
    id: 'cw_only',
    shortLabel: '仅 CW',
    label: '仅 Clarke-Wright',
    description: '仅执行平行节约里程合并，保留合并初始路径顺序',
  },
  {
    id: 'cw_2opt',
    shortLabel: 'CW + 2-Opt',
    label: 'CW + 单路径 2-Opt',
    description: '节约合并后对每条路线内部执行 2-Opt 去交叉',
  },
  {
    id: 'cw_2opt_ls',
    shortLabel: 'CW + 跨路径增强',
    label: 'CW + 2-Opt + 跨路径搜索',
    description: '叠加跨车 1-0 Relocate 与 1-1 Swap 局部搜索优化车次分配',
  },
];

export function getOptimizationShortLabel(
  level: OptimizationLevel = 'cw_2opt_ls',
): string {
  return (
    OPTIMIZATION_LEVEL_OPTIONS.find((opt) => opt.id === level)?.shortLabel ??
    'CW + 跨路径增强'
  );
}

interface SavingPair {
  i: string;
  j: string;
  saving: number;
}

/**
 * 单路径 2-Opt 局部搜索：
 * 枚举路径内任意两段不相邻边并尝试反转中间子段，消除路径自身折返交叉，直到到达局部最优或达到迭代上限。
 */
export function twoOptRoute(
  customerIds: string[],
  depotId: string,
  matrix: DistanceMatrix,
): string[] {
  if (customerIds.length < 3) {
    return [...customerIds];
  }

  const depotIdx = matrix.indexById.get(depotId);
  if (depotIdx === undefined) {
    return [...customerIds];
  }

  const pathIdx: number[] = [depotIdx];
  for (const id of customerIds) {
    const idx = matrix.indexById.get(id);
    if (idx !== undefined) {
      pathIdx.push(idx);
    }
  }
  pathIdx.push(depotIdx);

  const maxPasses = 500;
  let improved = true;
  let pass = 0;

  while (improved && pass < maxPasses) {
    improved = false;
    pass++;

    for (let a = 1; a <= pathIdx.length - 3; a++) {
      const prevIdx = pathIdx[a - 1];
      const nodeAIdx = pathIdx[a];

      for (let b = a + 1; b <= pathIdx.length - 2; b++) {
        const nodeBIdx = pathIdx[b];
        const nextIdx = pathIdx[b + 1];

        const before =
          matrix.raw[prevIdx][nodeAIdx] + matrix.raw[nodeBIdx][nextIdx];
        const after =
          matrix.raw[prevIdx][nodeBIdx] + matrix.raw[nodeAIdx][nextIdx];

        if (after < before - 1e-9) {
          let left = a;
          let right = b;
          while (left < right) {
            const tmp = pathIdx[left];
            pathIdx[left] = pathIdx[right];
            pathIdx[right] = tmp;
            left++;
            right--;
          }
          improved = true;
        }
      }
    }
  }

  return pathIdx.slice(1, -1).map((idx) => matrix.nodes[idx].id);
}

function getRouteLoad(
  customerIds: string[],
  nodeMap: ReadonlyMap<string, VrpNode>,
): number {
  let load = 0;
  for (const id of customerIds) {
    const node = nodeMap.get(id);
    if (node) load += node.demand;
  }
  return load;
}

function getRouteRawDistance(
  customerIds: string[],
  depotId: string,
  matrix: DistanceMatrix,
): number {
  if (customerIds.length === 0) return 0;
  let total = matrix.getRaw(depotId, customerIds[0]);
  for (let i = 0; i < customerIds.length - 1; i++) {
    total += matrix.getRaw(customerIds[i], customerIds[i + 1]);
  }
  total += matrix.getRaw(customerIds[customerIds.length - 1], depotId);
  return total;
}

function findBestInsertion(
  route: string[],
  customerId: string,
  depotId: string,
  matrix: DistanceMatrix,
): { index: number; delta: number } {
  let bestIndex = 0;
  let bestDelta = Infinity;

  for (let pos = 0; pos <= route.length; pos++) {
    const prevId = pos === 0 ? depotId : route[pos - 1];
    const nextId = pos === route.length ? depotId : route[pos];
    const delta =
      matrix.getRaw(prevId, customerId) +
      matrix.getRaw(customerId, nextId) -
      matrix.getRaw(prevId, nextId);

    if (delta < bestDelta) {
      bestDelta = delta;
      bestIndex = pos;
    }
  }

  return { index: bestIndex, delta: bestDelta };
}

export interface SolveClarkeWrightOptions {
  level?: OptimizationLevel;
}

/**
 * 跨路径 1-0 Relocate 局部搜索：
 * 尝试将某条车次中的单个客户移入另一条满足载重约束的车次最佳插入位置；
 * 若能显著降低总配送成本（含腾空整车省下的固定出车费）或同成本下缩短总里程，则执行最优移动并做 2-Opt 精修。
 */
export function interRouteRelocatePass(
  routes: string[][],
  depotId: string,
  config: VehicleConfig,
  nodeMap: ReadonlyMap<string, VrpNode>,
  matrix: DistanceMatrix,
): boolean {
  if (routes.length < 2) return false;

  const loads = routes.map((r) => getRouteLoad(r, nodeMap));
  const detourFactor = resolveDetourFactor(config.detourFactor, 1);
  const kmCostFactor =
    Math.max(0, config.distanceScale) *
    detourFactor *
    Math.max(0, config.costPerKm);
  const fixedCost = Math.max(0, config.fixedCostPerVehicle);

  let bestMove: {
    fromRouteIdx: number;
    fromPos: number;
    toRouteIdx: number;
    toPos: number;
    deltaCost: number;
    deltaRaw: number;
  } | null = null;

  for (let rA = 0; rA < routes.length; rA++) {
    const routeA = routes[rA];
    for (let posA = 0; posA < routeA.length; posA++) {
      const custId = routeA[posA];
      const custNode = nodeMap.get(custId);
      if (!custNode) continue;

      const prevA = posA === 0 ? depotId : routeA[posA - 1];
      const nextA = posA === routeA.length - 1 ? depotId : routeA[posA + 1];
      const removeDeltaRaw =
        matrix.getRaw(prevA, nextA) -
        matrix.getRaw(prevA, custId) -
        matrix.getRaw(custId, nextA);
      const emptiesRouteA = routeA.length === 1;

      for (let rB = 0; rB < routes.length; rB++) {
        if (rB === rA || routes[rB].length === 0) continue;
        if (loads[rB] + custNode.demand > config.maxCapacity + 1e-9) {
          continue;
        }

        const { index: insertPos, delta: insertDeltaRaw } = findBestInsertion(
          routes[rB],
          custId,
          depotId,
          matrix,
        );
        const deltaRaw = removeDeltaRaw + insertDeltaRaw;
        const deltaCost =
          deltaRaw * kmCostFactor - (emptiesRouteA ? fixedCost : 0);

        const isImprovement =
          deltaCost < -1e-6 || (Math.abs(deltaCost) <= 1e-6 && deltaRaw < -1e-9);
        if (!isImprovement) continue;

        if (
          !bestMove ||
          deltaCost < bestMove.deltaCost - 1e-6 ||
          (Math.abs(deltaCost - bestMove.deltaCost) <= 1e-6 &&
            deltaRaw < bestMove.deltaRaw - 1e-9)
        ) {
          bestMove = {
            fromRouteIdx: rA,
            fromPos: posA,
            toRouteIdx: rB,
            toPos: insertPos,
            deltaCost,
            deltaRaw,
          };
        }
      }
    }
  }

  if (!bestMove) return false;

  const [movedId] = routes[bestMove.fromRouteIdx].splice(bestMove.fromPos, 1);
  routes[bestMove.toRouteIdx].splice(bestMove.toPos, 0, movedId);

  if (routes[bestMove.fromRouteIdx].length > 0) {
    routes[bestMove.fromRouteIdx] = twoOptRoute(
      routes[bestMove.fromRouteIdx],
      depotId,
      matrix,
    );
  } else {
    routes.splice(bestMove.fromRouteIdx, 1);
    if (bestMove.toRouteIdx > bestMove.fromRouteIdx) {
      bestMove.toRouteIdx--;
    }
  }

  routes[bestMove.toRouteIdx] = twoOptRoute(
    routes[bestMove.toRouteIdx],
    depotId,
    matrix,
  );
  return true;
}

/**
 * 跨路径 1-1 Swap 局部搜索：
 * 在不超载且不增加车次的前提下，交换两条车次中的各 1 个客户，寻找使总里程严格缩短的最优交换并执行 2-Opt 精修。
 */
export function interRouteSwapPass(
  routes: string[][],
  depotId: string,
  config: VehicleConfig,
  nodeMap: ReadonlyMap<string, VrpNode>,
  matrix: DistanceMatrix,
): boolean {
  if (routes.length < 2) return false;

  const loads = routes.map((r) => getRouteLoad(r, nodeMap));
  let bestSwap: {
    rA: number;
    posA: number;
    rB: number;
    posB: number;
    deltaRaw: number;
  } | null = null;

  for (let rA = 0; rA < routes.length; rA++) {
    const routeA = routes[rA];
    for (let rB = rA + 1; rB < routes.length; rB++) {
      const routeB = routes[rB];

      for (let i = 0; i < routeA.length; i++) {
        const idA = routeA[i];
        const nodeA = nodeMap.get(idA);
        if (!nodeA) continue;

        const prevA = i === 0 ? depotId : routeA[i - 1];
        const nextA = i === routeA.length - 1 ? depotId : routeA[i + 1];
        const oldEdgesA = matrix.getRaw(prevA, idA) + matrix.getRaw(idA, nextA);

        for (let j = 0; j < routeB.length; j++) {
          const idB = routeB[j];
          const nodeB = nodeMap.get(idB);
          if (!nodeB) continue;

          const newLoadA = loads[rA] - nodeA.demand + nodeB.demand;
          const newLoadB = loads[rB] - nodeB.demand + nodeA.demand;
          if (
            newLoadA > config.maxCapacity + 1e-9 ||
            newLoadB > config.maxCapacity + 1e-9
          ) {
            continue;
          }

          const prevB = j === 0 ? depotId : routeB[j - 1];
          const nextB = j === routeB.length - 1 ? depotId : routeB[j + 1];
          const oldEdgesB = matrix.getRaw(prevB, idB) + matrix.getRaw(idB, nextB);

          const newEdgesA = matrix.getRaw(prevA, idB) + matrix.getRaw(idB, nextA);
          const newEdgesB = matrix.getRaw(prevB, idA) + matrix.getRaw(idA, nextB);
          const deltaRaw = newEdgesA - oldEdgesA + (newEdgesB - oldEdgesB);

          if (deltaRaw < -1e-9 && (!bestSwap || deltaRaw < bestSwap.deltaRaw - 1e-9)) {
            bestSwap = { rA, posA: i, rB, posB: j, deltaRaw };
          }
        }
      }
    }
  }

  if (!bestSwap) return false;

  const tmp = routes[bestSwap.rA][bestSwap.posA];
  routes[bestSwap.rA][bestSwap.posA] = routes[bestSwap.rB][bestSwap.posB];
  routes[bestSwap.rB][bestSwap.posB] = tmp;

  routes[bestSwap.rA] = twoOptRoute(routes[bestSwap.rA], depotId, matrix);
  routes[bestSwap.rB] = twoOptRoute(routes[bestSwap.rB], depotId, matrix);
  return true;
}

/**
 * 交替执行跨路径 1-0 Relocate 与 1-1 Swap，直到局部最优或达到迭代上限
 */
export function improveRoutesInterRoute(
  routes: string[][],
  depotId: string,
  config: VehicleConfig,
  nodeMap: ReadonlyMap<string, VrpNode>,
  matrix: DistanceMatrix,
  maxIterations = 25,
): string[][] {
  const working = routes.filter((r) => r.length > 0).map((r) => [...r]);

  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;
    if (interRouteRelocatePass(working, depotId, config, nodeMap, matrix)) {
      changed = true;
    }
    if (interRouteSwapPass(working, depotId, config, nodeMap, matrix)) {
      changed = true;
    }
    if (!changed) break;
  }

  return working.filter((r) => r.length > 0);
}

/**
 * 平行 Clarke-Wright 节约里程法 + 可选单路径 2-Opt / 跨路径邻域局部搜索：
 * 1. 过滤单点超载客户并构建节约值表 s(i,j) = d(0,i) + d(0,j) - d(i,j)；
 * 2. 平行合并满足载重与端点条件的路径（若车数超限则继续尝试收拢车队）；
 * 3. level='cw_2opt'/'cw_2opt_ls' 时对每条路径执行单路径 2-Opt 消除路径自交叉；
 * 4. 若仍超出 maxVehicles，将富余路径客户尽力插回保留车辆，无法容纳者归入 fleet_limit；
 * 5. level='cw_2opt_ls' 时追加跨路径 1-0 Relocate 与 1-1 Swap 局部搜索进一步降本减距。
 */
export function solveClarkeWright2Opt(
  nodes: VrpNode[],
  config: VehicleConfig,
  options: SolveClarkeWrightOptions = {},
): VrpSolution {
  const level: OptimizationLevel = options.level ?? 'cw_2opt_ls';
  const useTwoOpt = level !== 'cw_only';
  const useCrossRoute = level === 'cw_2opt_ls';
  const startTime = performance.now();
  const nodeMap = new Map<string, VrpNode>(nodes.map((n) => [n.id, n]));
  const depot = nodes.find((n) => n.type === 'depot');
  const customers = nodes.filter((n) => n.type === 'customer');

  if (
    !depot ||
    !Number.isFinite(config.maxCapacity) ||
    !Number.isFinite(config.maxVehicles) ||
    config.maxCapacity <= 0 ||
    config.maxVehicles <= 0 ||
    customers.length === 0
  ) {
    const invalidMaxCap = !Number.isFinite(config.maxCapacity) || config.maxCapacity <= 0;
    const unservedClients: UnservedClient[] = customers.map((c) =>
      toUnservedClient(
        c,
        invalidMaxCap || c.demand > config.maxCapacity + 1e-9
          ? 'overload'
          : 'fleet_limit',
      ),
    );
    const emptySol = buildVrpSolution(
      'clarke_wright_2opt',
      [],
      unservedClients,
      depot,
      nodeMap,
      config,
      performance.now() - startTime,
    );
    emptySol.optimizationLevel = level;
    return emptySol;
  }

  const overloadClients: UnservedClient[] = [];
  const feasibleCustomers: VrpNode[] = [];

  for (const customer of customers) {
    if (
      !Number.isFinite(customer.demand) ||
      customer.demand < 0 ||
      customer.demand > config.maxCapacity + 1e-9
    ) {
      overloadClients.push(toUnservedClient(customer, 'overload'));
    } else {
      feasibleCustomers.push(customer);
    }
  }

  if (feasibleCustomers.length === 0) {
    const overloadOnly = buildVrpSolution(
      'clarke_wright_2opt',
      [],
      overloadClients,
      depot,
      nodeMap,
      config,
      performance.now() - startTime,
    );
    overloadOnly.optimizationLevel = level;
    return overloadOnly;
  }

  const detourFactor = resolveDetourFactor(config.detourFactor, 1);
  const matrix = buildDistanceMatrix(nodes, config.distanceScale, detourFactor);
  const maxVehicles = Math.floor(config.maxVehicles);

  // 初始化：每个可行客户独立成一条往返路径 [c.id]
  const routes: string[][] = feasibleCustomers.map((c) => [c.id]);
  const routeLoads: number[] = feasibleCustomers.map((c) => c.demand);
  const routeOfCustomer = new Map<string, number>();
  feasibleCustomers.forEach((c, idx) => routeOfCustomer.set(c.id, idx));

  // 计算所有客户对的节约值 s(i, j) = d(depot, i) + d(depot, j) - d(i, j)
  const savings: SavingPair[] = [];
  for (let a = 0; a < feasibleCustomers.length; a++) {
    const ci = feasibleCustomers[a];
    const dDepotI = matrix.getRaw(depot.id, ci.id);
    for (let b = a + 1; b < feasibleCustomers.length; b++) {
      const cj = feasibleCustomers[b];
      const dDepotJ = matrix.getRaw(depot.id, cj.id);
      const dIJ = matrix.getRaw(ci.id, cj.id);
      savings.push({
        i: ci.id,
        j: cj.id,
        saving: dDepotI + dDepotJ - dIJ,
      });
    }
  }

  savings.sort((a, b) => {
    const diff = b.saving - a.saving;
    if (Math.abs(diff) > 1e-9) return diff;
    if (a.i !== b.i) return a.i < b.i ? -1 : 1;
    return a.j < b.j ? -1 : a.j > b.j ? 1 : 0;
  });

  const tryMergePair = (pair: SavingPair): boolean => {
    const idxA = routeOfCustomer.get(pair.i);
    const idxB = routeOfCustomer.get(pair.j);
    if (idxA === undefined || idxB === undefined || idxA === idxB) {
      return false;
    }

    const routeA = routes[idxA];
    const routeB = routes[idxB];
    if (routeA.length === 0 || routeB.length === 0) {
      return false;
    }

    if (routeLoads[idxA] + routeLoads[idxB] > config.maxCapacity + 1e-9) {
      return false;
    }

    const iIsStart = routeA[0] === pair.i;
    const iIsEnd = routeA[routeA.length - 1] === pair.i;
    const jIsStart = routeB[0] === pair.j;
    const jIsEnd = routeB[routeB.length - 1] === pair.j;

    if ((!iIsStart && !iIsEnd) || (!jIsStart && !jIsEnd)) {
      return false;
    }

    // 统一方向：使 pair.i 在 routeA 末尾，pair.j 在 routeB 开头
    if (pair.i !== routeA[routeA.length - 1]) {
      routeA.reverse();
    }
    if (pair.j !== routeB[0]) {
      routeB.reverse();
    }

    const merged = [...routeA, ...routeB];
    routes[idxA] = merged;
    routeLoads[idxA] += routeLoads[idxB];
    routes[idxB] = [];
    routeLoads[idxB] = 0;

    for (const id of merged) {
      routeOfCustomer.set(id, idxA);
    }
    return true;
  };

  // 第一轮：平行合并所有正节约值客户对
  for (const pair of savings) {
    if (pair.saving <= 1e-9) break;
    tryMergePair(pair);
  }

  // 若车辆数超过 maxVehicles，继续按节约值降序尝试收拢合并
  let activeRoutes = routes.filter((r) => r.length > 0);
  if (activeRoutes.length > maxVehicles) {
    let activeCount = activeRoutes.length;
    for (const pair of savings) {
      if (pair.saving > 1e-9) continue;
      if (activeCount <= maxVehicles) break;
      if (tryMergePair(pair)) {
        activeCount--;
      }
    }
    activeRoutes = routes.filter((r) => r.length > 0);
  }

  const tryInsertCustomers = (
    targetRoutes: string[][],
    candidateIds: string[],
    applyTwoOpt: boolean,
  ): string[] => {
    const remaining: string[] = [];
    for (const custId of candidateIds) {
      const custNode = nodeMap.get(custId);
      if (!custNode) continue;

      let bestRouteIdx = -1;
      let bestInsertPos = 0;
      let bestDelta = Infinity;

      for (let r = 0; r < targetRoutes.length; r++) {
        const currentLoad = getRouteLoad(targetRoutes[r], nodeMap);
        if (currentLoad + custNode.demand > config.maxCapacity + 1e-9) {
          continue;
        }
        const { index, delta } = findBestInsertion(
          targetRoutes[r],
          custId,
          depot.id,
          matrix,
        );
        if (delta < bestDelta) {
          bestDelta = delta;
          bestRouteIdx = r;
          bestInsertPos = index;
        }
      }

      if (bestRouteIdx !== -1) {
        targetRoutes[bestRouteIdx].splice(bestInsertPos, 0, custId);
        if (applyTwoOpt) {
          targetRoutes[bestRouteIdx] = twoOptRoute(
            targetRoutes[bestRouteIdx],
            depot.id,
            matrix,
          );
        }
      } else {
        remaining.push(custId);
      }
    }
    return remaining;
  };

  // 先基于 CW 初始合并路径进行 maxVehicles 约束截断与插空，获得局部搜索前的初始构造解
  let initialRoutes = activeRoutes.map((route) => [...route]);
  let overflowUnassignedIds: string[] = [];
  if (initialRoutes.length > maxVehicles) {
    initialRoutes.sort((a, b) => {
      const loadDiff = getRouteLoad(b, nodeMap) - getRouteLoad(a, nodeMap);
      if (Math.abs(loadDiff) > 1e-9) return loadDiff;
      return (
        getRouteRawDistance(a, depot.id, matrix) -
        getRouteRawDistance(b, depot.id, matrix)
      );
    });

    const keptRoutes = initialRoutes.slice(0, maxVehicles);
    const surplusCustomers = initialRoutes.slice(maxVehicles).flat();
    overflowUnassignedIds = tryInsertCustomers(keptRoutes, surplusCustomers, false);
    initialRoutes = keptRoutes;
  }

  const kmPerRawUnit = Math.max(0, config.distanceScale) * detourFactor;
  const initialDistance = Number(
    initialRoutes
      .reduce(
        (sum, r) => sum + getRouteRawDistance(r, depot.id, matrix) * kmPerRawUnit,
        0,
      )
      .toFixed(4),
  );
  const initialServedCount = initialRoutes.reduce((sum, r) => sum + r.length, 0);

  // 局部搜索阶段 1：单路径 2-Opt
  let optimizedRoutes = useTwoOpt
    ? initialRoutes.map((route) => twoOptRoute(route, depot.id, matrix))
    : initialRoutes.map((route) => [...route]);

  // 局部搜索阶段 2：跨路径 1-0 Relocate + 1-1 Swap（cw_2opt_ls 级别）
  if (useCrossRoute && optimizedRoutes.length >= 2) {
    optimizedRoutes = improveRoutesInterRoute(
      optimizedRoutes,
      depot.id,
      config,
      nodeMap,
      matrix,
    );
    if (overflowUnassignedIds.length > 0) {
      overflowUnassignedIds = tryInsertCustomers(
        optimizedRoutes,
        overflowUnassignedIds,
        useTwoOpt,
      );
    }
  }

  const fleetLimitClients: UnservedClient[] = [];
  for (const id of overflowUnassignedIds) {
    const node = nodeMap.get(id);
    if (node) {
      fleetLimitClients.push(toUnservedClient(node, 'fleet_limit'));
    }
  }

  const unservedClients = [...overloadClients, ...fleetLimitClients];

  const solution = buildVrpSolution(
    'clarke_wright_2opt',
    optimizedRoutes,
    unservedClients,
    depot,
    nodeMap,
    config,
    performance.now() - startTime,
    matrix,
  );
  const finalDistance = solution.metrics.totalDistance;
  const finalServedCount = solution.servedCount;
  const sameCoverageAsInitial = finalServedCount === initialServedCount;
  const distanceSaved = sameCoverageAsInitial
    ? Number((initialDistance - finalDistance).toFixed(4))
    : 0;
  const distanceSavedPercent =
    sameCoverageAsInitial && initialDistance > 1e-9
      ? Number(((distanceSaved / initialDistance) * 100).toFixed(2))
      : 0;

  solution.optimizationLevel = level;
  solution.localSearchStats = {
    initialDistance,
    finalDistance,
    distanceSaved,
    distanceSavedPercent,
    initialServedCount,
    finalServedCount,
  };
  return solution;
}
