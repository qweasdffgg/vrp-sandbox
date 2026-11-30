import type {
  UnservedClient,
  VehicleConfig,
  VrpNode,
  VrpSolution,
} from '../types/vrp';
import {
  buildDistanceMatrix,
  buildVrpSolution,
  toUnservedClient,
  type DistanceMatrix,
} from './distance';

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

/**
 * 平行 Clarke-Wright 节约里程法 + 单路径 2-Opt 局部搜索：
 * 1. 过滤单点超载客户并构建节约值表 s(i,j) = d(0,i) + d(0,j) - d(i,j)；
 * 2. 平行合并满足载重与端点条件的路径（若车数超限则继续尝试非负/负节约合并以收拢车队）；
 * 3. 对每条路径执行单路径 2-Opt 消除路径交叉；
 * 4. 若仍超出 maxVehicles，将富余路径客户尽力插回保留车辆，无法容纳者写入 unassignedNodeIds。
 */
export function solveClarkeWright2Opt(
  nodes: VrpNode[],
  config: VehicleConfig,
): VrpSolution {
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
    return buildVrpSolution(
      'clarke_wright_2opt',
      [],
      unservedClients,
      depot,
      nodeMap,
      config,
      performance.now() - startTime,
    );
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
    return buildVrpSolution(
      'clarke_wright_2opt',
      [],
      overloadClients,
      depot,
      nodeMap,
      config,
      performance.now() - startTime,
    );
  }

  const matrix = buildDistanceMatrix(nodes, config.distanceScale);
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

  // 对每条路径执行单路径 2-Opt 局部搜索
  let optimizedRoutes = activeRoutes.map((route) =>
    twoOptRoute(route, depot.id, matrix),
  );

  // 若仍超过可用车辆上限 maxVehicles：保留主路径并将富余客户尝试插回剩余运力中
  const overflowUnassignedIds: string[] = [];
  if (optimizedRoutes.length > maxVehicles) {
    optimizedRoutes.sort((a, b) => {
      const loadDiff = getRouteLoad(b, nodeMap) - getRouteLoad(a, nodeMap);
      if (Math.abs(loadDiff) > 1e-9) return loadDiff;
      return (
        getRouteRawDistance(a, depot.id, matrix) -
        getRouteRawDistance(b, depot.id, matrix)
      );
    });

    const keptRoutes = optimizedRoutes.slice(0, maxVehicles);
    const surplusCustomers = optimizedRoutes.slice(maxVehicles).flat();

    for (const custId of surplusCustomers) {
      const custNode = nodeMap.get(custId);
      if (!custNode) continue;

      let bestRouteIdx = -1;
      let bestInsertPos = 0;
      let bestDelta = Infinity;

      for (let r = 0; r < keptRoutes.length; r++) {
        const currentLoad = getRouteLoad(keptRoutes[r], nodeMap);
        if (currentLoad + custNode.demand > config.maxCapacity + 1e-9) {
          continue;
        }
        const { index, delta } = findBestInsertion(
          keptRoutes[r],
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
        keptRoutes[bestRouteIdx].splice(bestInsertPos, 0, custId);
        keptRoutes[bestRouteIdx] = twoOptRoute(
          keptRoutes[bestRouteIdx],
          depot.id,
          matrix,
        );
      } else {
        overflowUnassignedIds.push(custId);
      }
    }

    optimizedRoutes = keptRoutes;
  }

  const fleetLimitClients: UnservedClient[] = [];
  for (const id of overflowUnassignedIds) {
    const node = nodeMap.get(id);
    if (node) {
      fleetLimitClients.push(toUnservedClient(node, 'fleet_limit'));
    }
  }

  const unservedClients = [...overloadClients, ...fleetLimitClients];

  return buildVrpSolution(
    'clarke_wright_2opt',
    optimizedRoutes,
    unservedClients,
    depot,
    nodeMap,
    config,
    performance.now() - startTime,
    matrix,
  );
}
