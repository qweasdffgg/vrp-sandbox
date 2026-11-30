export type NodeType = 'depot' | 'customer';

/** 路网节点（配送中心或客户点） */
export interface VrpNode {
  id: string;
  label: string;
  type: NodeType;
  /** 画布逻辑坐标，统一映射到 0 ~ 1000 坐标系，方便缩放和换算实际公里数 */
  x: number;
  y: number;
  /** 需求量（吨/件），depot 固定为 0 */
  demand: number;
}

/** 车辆与成本约束参数 */
export interface VehicleConfig {
  /** 单车最大载重 */
  maxCapacity: number;
  /** 最大可用车辆数 */
  maxVehicles: number;
  /** 坐标系 1 单位对应的实际公里数（如 0.05 表示 1000 像素 = 50 公里） */
  distanceScale: number;
  /** 每公里运输成本（元/km） */
  costPerKm: number;
  /** 单车固定出车成本（元/车） */
  fixedCostPerVehicle: number;
}

/** 单辆车的配送路径 */
export interface VehicleRoute {
  vehicleIndex: number;
  /** 路径节点 ID 序列，首尾均为 depot ID，例如 ['depot', 'c3', 'c7', 'depot'] */
  nodeIds: string[];
  /** 路线总里程（km） */
  distance: number;
  /** 本车实际装载量 */
  totalLoad: number;
  /** 满载率（0 ~ 1） */
  loadRate: number;
  /** 本车总成本（固定成本 + 里程成本） */
  cost: number;
  /** 画布展示色值 */
  color: string;
}

export type AlgorithmType = 'nearest_neighbor' | 'clarke_wright_2opt';

export type OptimizationLevel = 'cw_only' | 'cw_2opt' | 'cw_2opt_ls';

export type UnservedReason = 'overload' | 'fleet_limit';

/** 未能配送的客户明细及原因分类 */
export interface UnservedClient {
  id: string;
  label: string;
  demand: number;
  reason: UnservedReason;
}

/** 单次算法求解结果 */
export interface VrpSolution {
  algorithm: AlgorithmType;
  optimizationLevel?: OptimizationLevel;
  routes: VehicleRoute[];
  /** 已成功服务的客户数量 */
  servedCount: number;
  /** 总客户数量 */
  totalCount: number;
  /** 未分配客户明细（含原因分类） */
  unservedClients: UnservedClient[];
  /** 因单点超载或车辆数不足未能配送的客户 ID */
  unassignedNodeIds: string[];
  /** 汇总 KPI */
  metrics: {
    totalDistance: number;
    totalCost: number;
    vehiclesUsed: number;
    avgLoadRate: number;
    computeTimeMs: number;
  };
}
