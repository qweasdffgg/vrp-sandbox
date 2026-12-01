import type {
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
} from './distance';

/**
 * 最近邻贪心（Nearest Neighbor）CVRP 基准算法：
 * 依次派出车辆，从配送中心出发，每次贪心选取当前位置距离最近且不超过剩余载重的未服务客户。
 * 妥善处理单点超载（demand > maxCapacity）及车辆数受限（maxVehicles）的边界情况，并区分未分配原因。
 */
export function solveNearestNeighbor(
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
      'nearest_neighbor',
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

  const detourFactor = resolveDetourFactor(config.detourFactor, 1);
  const matrix = buildDistanceMatrix(nodes, config.distanceScale, detourFactor);
  const unvisited = new Set<string>(feasibleCustomers.map((c) => c.id));
  const customerRoutes: string[][] = [];
  const maxVehicles = Math.floor(config.maxVehicles);

  for (let v = 0; v < maxVehicles && unvisited.size > 0; v++) {
    const route: string[] = [];
    let currentId = depot.id;
    let currentLoad = 0;

    while (unvisited.size > 0) {
      let bestCandidate: VrpNode | null = null;
      let bestDistance = Infinity;

      for (const candidateId of unvisited) {
        const candidate = nodeMap.get(candidateId);
        if (!candidate) continue;
        if (currentLoad + candidate.demand > config.maxCapacity + 1e-9) {
          continue;
        }

        const dist = matrix.getRaw(currentId, candidate.id);
        if (
          dist < bestDistance - 1e-9 ||
          (Math.abs(dist - bestDistance) <= 1e-9 &&
            bestCandidate !== null &&
            candidate.id < bestCandidate.id)
        ) {
          bestDistance = dist;
          bestCandidate = candidate;
        }
      }

      if (!bestCandidate) {
        break;
      }

      route.push(bestCandidate.id);
      unvisited.delete(bestCandidate.id);
      currentLoad += bestCandidate.demand;
      currentId = bestCandidate.id;
    }

    if (route.length > 0) {
      customerRoutes.push(route);
    }
  }

  const fleetLimitClients: UnservedClient[] = [];
  for (const id of unvisited) {
    const node = nodeMap.get(id);
    if (node) {
      fleetLimitClients.push(toUnservedClient(node, 'fleet_limit'));
    }
  }

  const unservedClients = [...overloadClients, ...fleetLimitClients];

  return buildVrpSolution(
    'nearest_neighbor',
    customerRoutes,
    unservedClients,
    depot,
    nodeMap,
    config,
    performance.now() - startTime,
    matrix,
  );
}
