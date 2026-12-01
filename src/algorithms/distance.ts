import type {
  AlgorithmType,
  UnservedClient,
  UnservedReason,
  VehicleConfig,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';

export const DEFAULT_DETOUR_FACTOR = 1.25;
export const MIN_DETOUR_FACTOR = 1.0;
export const MAX_DETOUR_FACTOR = 1.6;

/** 解析并钳制路网迂回系数；未传入时使用 fallback（算法低层调用默认 1.0，预设与工作台默认 1.25） */
export function resolveDetourFactor(
  value?: number,
  fallback = 1,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Number(
    Math.max(MIN_DETOUR_FACTOR, Math.min(MAX_DETOUR_FACTOR, value)).toFixed(2),
  );
}

/** 计算 CVRP 理论最少车数下界：ceil(总需求 / 单车最大载重) */
export function computeMinVehiclesLowerBound(
  nodes: readonly VrpNode[],
  maxCapacity: number,
): number {
  if (!Number.isFinite(maxCapacity) || maxCapacity <= 0) return 0;
  let totalDemand = 0;
  for (const node of nodes) {
    if (node.type === 'customer' && Number.isFinite(node.demand) && node.demand > 0) {
      totalDemand += node.demand;
    }
  }
  if (totalDemand <= 1e-9) return 0;
  return Math.ceil((totalDemand - 1e-9) / maxCapacity);
}

export const ROUTE_COLORS: readonly string[] = [
  '#2563eb', // 亮蓝
  '#10b981', // 翡翠绿
  '#f59e0b', // 琥珀橙
  '#ef4444', // 珊瑚红
  '#8b5cf6', // 紫罗兰
  '#06b6d4', // 青色
  '#ec4899', // 玫瑰粉
  '#84cc16', // 莱姆绿
  '#f97316', // 橘红
  '#14b8a6', // 蓝绿
  '#6366f1', // 靛蓝
  '#eab308', // 金黄
];

export interface DistanceMatrix {
  nodes: readonly VrpNode[];
  indexById: ReadonlyMap<string, number>;
  /** 0 ~ 1000 逻辑坐标系的欧几里得距离矩阵 */
  raw: readonly (readonly number[])[];
  /** 换算为实际公里数（km）的距离矩阵 */
  km: readonly (readonly number[])[];
  getRaw: (idA: string, idB: string) => number;
  getKm: (idA: string, idB: string) => number;
}

/** 计算两点之间的欧几里得距离（画布逻辑单位） */
export function euclideanDistance(
  a: Pick<VrpNode, 'x' | 'y'>,
  b: Pick<VrpNode, 'x' | 'y'>,
): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 构建 N x N 对称欧几里得距离矩阵与估算公里数矩阵（估算里程 = 平面直线距离 × 比例尺 × 路网迂回系数） */
export function buildDistanceMatrix(
  nodes: VrpNode[],
  distanceScale: number,
  detourFactor = 1,
): DistanceMatrix {
  const n = nodes.length;
  const scale = Number.isFinite(distanceScale) ? Math.max(0, distanceScale) : 0;
  const detour = resolveDetourFactor(detourFactor, 1);
  const indexById = new Map<string, number>();
  const raw: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const km: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));

  for (let i = 0; i < n; i++) {
    indexById.set(nodes[i].id, i);
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const distRaw = euclideanDistance(nodes[i], nodes[j]);
      const distKm = distRaw * scale * detour;
      raw[i][j] = distRaw;
      raw[j][i] = distRaw;
      km[i][j] = distKm;
      km[j][i] = distKm;
    }
  }

  const getRaw = (idA: string, idB: string): number => {
    const idxA = indexById.get(idA);
    const idxB = indexById.get(idB);
    if (idxA === undefined || idxB === undefined) return Infinity;
    return raw[idxA][idxB];
  };

  const getKm = (idA: string, idB: string): number => {
    const idxA = indexById.get(idA);
    const idxB = indexById.get(idB);
    if (idxA === undefined || idxB === undefined) return Infinity;
    return km[idxA][idxB];
  };

  return {
    nodes,
    indexById,
    raw,
    km,
    getRaw,
    getKm,
  };
}

/** 计算给定节点序列（如 ['depot', 'c1', 'c2', 'depot']）的欧几里得逻辑总距离 */
export function calculatePathRawDistance(
  nodeIds: string[],
  nodeMap: ReadonlyMap<string, VrpNode>,
  matrix?: DistanceMatrix,
): number {
  let total = 0;
  for (let i = 0; i < nodeIds.length - 1; i++) {
    const fromId = nodeIds[i];
    const toId = nodeIds[i + 1];
    if (matrix) {
      const d = matrix.getRaw(fromId, toId);
      if (Number.isFinite(d)) {
        total += d;
        continue;
      }
    }
    const from = nodeMap.get(fromId);
    const to = nodeMap.get(toId);
    if (from && to) {
      total += euclideanDistance(from, to);
    }
  }
  return total;
}

/** 计算单条路线的估算总里程（km） */
export function calculateRouteDistanceKm(
  nodeIds: string[],
  nodeMap: ReadonlyMap<string, VrpNode>,
  distanceScale: number,
  matrix?: DistanceMatrix,
  detourFactor = 1,
): number {
  const scale = Number.isFinite(distanceScale) ? Math.max(0, distanceScale) : 0;
  const detour = resolveDetourFactor(detourFactor, 1);
  let total = 0;
  for (let i = 0; i < nodeIds.length - 1; i++) {
    const fromId = nodeIds[i];
    const toId = nodeIds[i + 1];
    if (matrix) {
      const d = matrix.getKm(fromId, toId);
      if (Number.isFinite(d)) {
        total += d;
        continue;
      }
    }
    const from = nodeMap.get(fromId);
    const to = nodeMap.get(toId);
    if (from && to) {
      total += euclideanDistance(from, to) * scale * detour;
    }
  }
  return total;
}

/** 根据路线里程（km）与车辆成本参数计算单车总成本（元） */
export function calculateRouteCost(
  distanceKm: number,
  config: Pick<VehicleConfig, 'costPerKm' | 'fixedCostPerVehicle'>,
): number {
  const fixed = Number.isFinite(config.fixedCostPerVehicle)
    ? Math.max(0, config.fixedCostPerVehicle)
    : 0;
  const perKm = Number.isFinite(config.costPerKm)
    ? Math.max(0, config.costPerKm)
    : 0;
  return fixed + Math.max(0, distanceKm) * perKm;
}

/** 构建单辆车的完整配送路径对象 */
export function buildVehicleRoute(
  vehicleIndex: number,
  customerIds: string[],
  depot: VrpNode,
  nodeMap: ReadonlyMap<string, VrpNode>,
  config: VehicleConfig,
  matrix?: DistanceMatrix,
): VehicleRoute {
  const nodeIds = [depot.id, ...customerIds, depot.id];
  const rawDistanceKm = calculateRouteDistanceKm(
    nodeIds,
    nodeMap,
    config.distanceScale,
    matrix,
    resolveDetourFactor(config.detourFactor, 1),
  );
  const rawLoad = customerIds.reduce((sum, id) => {
    const node = nodeMap.get(id);
    return sum + (node ? node.demand : 0);
  }, 0);

  const distance = Number(rawDistanceKm.toFixed(4));
  const totalLoad = Number(rawLoad.toFixed(4));
  const loadRate =
    config.maxCapacity > 0
      ? Number((rawLoad / config.maxCapacity).toFixed(4))
      : 0;
  const cost = Number(calculateRouteCost(rawDistanceKm, config).toFixed(2));

  return {
    vehicleIndex,
    nodeIds,
    distance,
    totalLoad,
    loadRate,
    cost,
    color: ROUTE_COLORS[vehicleIndex % ROUTE_COLORS.length],
  };
}

export const INCOMPARABLE_BADGE_TEXT =
  '部分配送 / 服务对象不同，暂不可直接对比节省率';

export interface SolutionComparisonResult {
  comparable: boolean;
  bothFullyServed: boolean;
  sameServedSet: boolean;
  incomparableReason: string | null;
  distanceSaved: number | null;
  distanceSavedPercent: number | null;
  costSaved: number | null;
  costSavedPercent: number | null;
  vehiclesSaved: number;
  loadRateDiff: number;
}

export function toUnservedClient(
  node: VrpNode,
  reason: UnservedReason,
): UnservedClient {
  return {
    id: node.id,
    label: node.label,
    demand: node.demand,
    reason,
  };
}

/**
 * 校验基准与优化两套方案是否满足同口径可比条件，并计算对比指标：
 * 1. 两方案均完成 100% 配送；或
 * 2. 两方案未分配客户集合完全一致（服务同一批客户）。
 */
export function evaluateSolutionComparison(
  baseline: VrpSolution,
  optimized: VrpSolution,
): SolutionComparisonResult {
  const baseUnserved = baseline.unservedClients.map((c) => c.id);
  const optUnserved = optimized.unservedClients.map((c) => c.id);

  const bothFullyServed =
    baseUnserved.length === 0 && optUnserved.length === 0;

  let sameServedSet = false;
  if (
    baseline.totalCount === optimized.totalCount &&
    baseUnserved.length === optUnserved.length
  ) {
    const baseSet = new Set(baseUnserved);
    sameServedSet =
      baseSet.size === optUnserved.length &&
      optUnserved.every((id) => baseSet.has(id));
  }

  const comparable = bothFullyServed || sameServedSet;
  const vehiclesSaved =
    baseline.metrics.vehiclesUsed - optimized.metrics.vehiclesUsed;
  const loadRateDiff = Number(
    (optimized.metrics.avgLoadRate - baseline.metrics.avgLoadRate).toFixed(4),
  );

  if (!comparable) {
    return {
      comparable: false,
      bothFullyServed,
      sameServedSet,
      incomparableReason: INCOMPARABLE_BADGE_TEXT,
      distanceSaved: null,
      distanceSavedPercent: null,
      costSaved: null,
      costSavedPercent: null,
      vehiclesSaved,
      loadRateDiff,
    };
  }

  const distanceSaved = Number(
    (baseline.metrics.totalDistance - optimized.metrics.totalDistance).toFixed(
      4,
    ),
  );
  const distanceSavedPercent =
    baseline.metrics.totalDistance > 0
      ? Number(((distanceSaved / baseline.metrics.totalDistance) * 100).toFixed(2))
      : 0;

  const costSaved = Number(
    (baseline.metrics.totalCost - optimized.metrics.totalCost).toFixed(2),
  );
  const costSavedPercent =
    baseline.metrics.totalCost > 0
      ? Number(((costSaved / baseline.metrics.totalCost) * 100).toFixed(2))
      : 0;

  return {
    comparable: true,
    bothFullyServed,
    sameServedSet,
    incomparableReason: null,
    distanceSaved,
    distanceSavedPercent,
    costSaved,
    costSavedPercent,
    vehiclesSaved,
    loadRateDiff,
  };
}

/** 汇总所有车辆路径并生成标准 VrpSolution */
export function buildVrpSolution(
  algorithm: AlgorithmType,
  customerRoutes: string[][],
  unservedClients: UnservedClient[],
  depot: VrpNode | undefined,
  nodeMap: ReadonlyMap<string, VrpNode>,
  config: VehicleConfig,
  computeTimeMs: number,
  matrix?: DistanceMatrix,
): VrpSolution {
  const unassignedNodeIds = unservedClients.map((c) => c.id);

  if (!depot) {
    return {
      algorithm,
      routes: [],
      servedCount: 0,
      totalCount: unservedClients.length,
      unservedClients,
      unassignedNodeIds,
      metrics: {
        totalDistance: 0,
        totalCost: 0,
        vehiclesUsed: 0,
        avgLoadRate: 0,
        computeTimeMs: Number(Math.max(0, computeTimeMs).toFixed(3)),
      },
    };
  }

  const nonEmptyRoutes = customerRoutes.filter((r) => r.length > 0);
  const routes: VehicleRoute[] = nonEmptyRoutes.map((custIds, index) =>
    buildVehicleRoute(index, custIds, depot, nodeMap, config, matrix),
  );

  const servedCount = nonEmptyRoutes.reduce((sum, r) => sum + r.length, 0);
  const totalCount = servedCount + unservedClients.length;
  const vehiclesUsed = routes.length;
  const totalDistance = Number(
    routes.reduce((sum, r) => sum + r.distance, 0).toFixed(4),
  );
  const totalCost = Number(
    routes.reduce((sum, r) => sum + r.cost, 0).toFixed(2),
  );
  const avgLoadRate =
    vehiclesUsed > 0
      ? Number(
          (
            routes.reduce((sum, r) => sum + r.loadRate, 0) / vehiclesUsed
          ).toFixed(4),
        )
      : 0;

  return {
    algorithm,
    routes,
    servedCount,
    totalCount,
    unservedClients,
    unassignedNodeIds,
    metrics: {
      totalDistance,
      totalCost,
      vehiclesUsed,
      avgLoadRate,
      computeTimeMs: Number(Math.max(0, computeTimeMs).toFixed(3)),
    },
  };
}
