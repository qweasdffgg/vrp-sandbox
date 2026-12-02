import {
  DEFAULT_DETOUR_FACTOR,
  resolveDetourFactor,
} from '../algorithms/distance';
import type {
  VehicleConfig,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';

export type CanvasViewMode = 'split' | 'optimized' | 'baseline' | 'compare';

export const PACK_SANDBOX_URL = 'https://pack-sandbox.pages.dev';
export const ZHITU_PACK_SCHEMA_VERSION = 'zhitu-pack-v1' as const;

export type PackCargoCategory =
  | 'heavy'
  | 'pallet'
  | 'standard'
  | 'fragile'
  | 'long';

export interface PackContainerSpec {
  id: string;
  name: string;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  maxWeightKg: number;
  description: string;
}

export interface PackCargoSku {
  skuId: string;
  name: string;
  category: PackCargoCategory;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  weightKg: number;
  quantity: number;
  keepUp: boolean;
  fragile: boolean;
  maxTopLoadKg: number;
  color: string;
}

export interface ZhituPackExportV1 {
  schemaVersion: typeof ZHITU_PACK_SCHEMA_VERSION;
  exportedAt: string;
  container: PackContainerSpec;
  skus: PackCargoSku[];
}

const UTF8_BOM = '\uFEFF';

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function clampCoord(value: number): number {
  return Math.round(Math.max(0, Math.min(1000, value)) * 10) / 10;
}

/**
 * 导出派车单 CSV（内置 UTF-8 BOM 头 \uFEFF，避免 Windows Excel 打开中文乱码）
 */
export function exportDispatchCsv(
  solution: VrpSolution,
  nodes: readonly VrpNode[],
  config: VehicleConfig,
): string {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const algoLabel =
    solution.algorithm === 'clarke_wright_2opt'
      ? '优化方案 (Clarke-Wright + 2-Opt)'
      : '基准方案 (最近邻)';

  const lines: string[] = [
    '车次编号,路径节点ID序列,途经站点序列,服务客户数,装载量(t),单车限重(t),满载率(%),行驶里程(km),车次成本(元)',
  ];

  for (const route of solution.routes) {
    const labelSeq = route.nodeIds
      .map((id) => nodeMap.get(id)?.label ?? id)
      .join(' -> ');
    const stopCount = Math.max(0, route.nodeIds.length - 2);

    lines.push(
      [
        escapeCsvCell(`车次 #${route.vehicleIndex + 1}`),
        escapeCsvCell(route.nodeIds.join(' -> ')),
        escapeCsvCell(labelSeq),
        stopCount,
        route.totalLoad.toFixed(2),
        config.maxCapacity,
        (route.loadRate * 100).toFixed(1),
        route.distance.toFixed(2),
        route.cost.toFixed(2),
      ].join(','),
    );
  }

  const detourFactor = resolveDetourFactor(
    config.detourFactor,
    DEFAULT_DETOUR_FACTOR,
  );
  lines.push('');
  lines.push(
    '方案汇总,启用车辆数,估算总里程(km),路网迂回系数,总配送成本(元),平均满载率(%),求解耗时(ms),未分配客户ID',
  );
  lines.push(
    [
      escapeCsvCell(algoLabel),
      solution.metrics.vehiclesUsed,
      solution.metrics.totalDistance.toFixed(2),
      detourFactor.toFixed(2),
      solution.metrics.totalCost.toFixed(2),
      (solution.metrics.avgLoadRate * 100).toFixed(1),
      solution.metrics.computeTimeMs.toFixed(2),
      escapeCsvCell(solution.unassignedNodeIds.join('; ') || '无'),
    ].join(','),
  );
  lines.push(
    `口径说明,${escapeCsvCell(`估算里程 = 平面直线距离 × 比例尺 (${config.distanceScale}) × 路网迂回系数 (${detourFactor.toFixed(2)})，不含真实路网/交通/时间窗约束；当前为启发式算法对比参考，非全局最优证明。`)}`,
  );

  return `${UTF8_BOM}${lines.join('\n')}`;
}

/**
 * 导出 JSON 算例（含节点路网与车辆成本约束）
 */
export function exportScenarioJson(
  nodes: readonly VrpNode[],
  config: VehicleConfig,
  scenarioName = '自定义物流算例',
): string {
  return JSON.stringify(
    {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      name: scenarioName,
      config,
      nodes,
    },
    null,
    2,
  );
}

function validateAndNormalizeNodes(rawNodes: unknown[]): VrpNode[] {
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    throw new Error('算例节点列表不能为空');
  }

  const normalized: VrpNode[] = [];
  const seenIds = new Set<string>();
  let depotCount = 0;

  rawNodes.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`第 ${index + 1} 个节点格式无效`);
    }
    const rec = item as Record<string, unknown>;
    const id = String(rec.id ?? '').trim() || `node_${index + 1}`;
    if (seenIds.has(id)) {
      throw new Error(`存在重复的节点 ID "${id}"`);
    }
    seenIds.add(id);

    const rawType = String(rec.type ?? '').trim().toLowerCase();
    const type =
      rawType === 'depot'
        ? 'depot'
        : rawType === 'customer'
          ? 'customer'
          : null;
    if (!type) {
      throw new Error(`节点 "${id}" 的 type 必须为 depot 或 customer`);
    }

    const x = Number(rec.x);
    const y = Number(rec.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`节点 "${id}" 的坐标 x/y 必须为有效数字`);
    }

    const demand = type === 'depot' ? 0 : Number(rec.demand);
    if (!Number.isFinite(demand) || demand < 0) {
      throw new Error(`节点 "${id}" 的 demand 必须为非负数字`);
    }

    if (type === 'depot') {
      depotCount++;
    }

    const label =
      String(rec.label ?? '').trim() ||
      (type === 'depot' ? '中心配送仓' : `客户 ${id}`);

    normalized.push({
      id,
      label,
      type,
      x: clampCoord(x),
      y: clampCoord(y),
      demand: type === 'depot' ? 0 : Math.round(demand * 100) / 100,
    });
  });

  if (depotCount !== 1) {
    throw new Error(`算例必须且仅能包含 1 个配送中心 (depot)，当前检测到 ${depotCount} 个`);
  }

  return normalized;
}

/**
 * 解析导入的 JSON 算例文件
 */
export function parseScenarioJson(rawText: string): {
  nodes: VrpNode[];
  config?: Partial<VehicleConfig>;
  name?: string;
} {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('JSON 文件内容为空');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('JSON 解析失败，请检查文件语法格式');
  }

  if (Array.isArray(parsed)) {
    return { nodes: validateAndNormalizeNodes(parsed) };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.nodes)) {
      throw new Error('JSON 对象缺少 nodes 数组字段');
    }

    const nodes = validateAndNormalizeNodes(obj.nodes);
    let config: Partial<VehicleConfig> | undefined;

    if (obj.config && typeof obj.config === 'object') {
      const c = obj.config as Record<string, unknown>;
      const nextConfig: Partial<VehicleConfig> = {};
      if (Number.isFinite(Number(c.maxCapacity)) && Number(c.maxCapacity) > 0) {
        nextConfig.maxCapacity = Number(c.maxCapacity);
      }
      if (Number.isFinite(Number(c.maxVehicles)) && Number(c.maxVehicles) >= 1) {
        nextConfig.maxVehicles = Math.round(Number(c.maxVehicles));
      }
      if (Number.isFinite(Number(c.distanceScale)) && Number(c.distanceScale) > 0) {
        nextConfig.distanceScale = Number(c.distanceScale);
      }
      if (c.detourFactor !== undefined && Number.isFinite(Number(c.detourFactor))) {
        nextConfig.detourFactor = resolveDetourFactor(
          Number(c.detourFactor),
          DEFAULT_DETOUR_FACTOR,
        );
      }
      if (Number.isFinite(Number(c.costPerKm)) && Number(c.costPerKm) >= 0) {
        nextConfig.costPerKm = Number(c.costPerKm);
      }
      if (
        Number.isFinite(Number(c.fixedCostPerVehicle)) &&
        Number(c.fixedCostPerVehicle) >= 0
      ) {
        nextConfig.fixedCostPerVehicle = Number(c.fixedCostPerVehicle);
      }
      config = nextConfig;
    }

    return {
      nodes,
      config,
      name: typeof obj.name === 'string' ? obj.name : undefined,
    };
  }

  throw new Error('JSON 根节点必须为节点数组或包含 nodes 的算例对象');
}

interface BoxProfileTemplate {
  category: PackCargoCategory;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  keepUp: boolean;
  fragile: boolean;
  topLoadFactor: number;
  colors: readonly string[];
}

const STANDARD_BOX_PROFILES: readonly BoxProfileTemplate[] = [
  {
    category: 'heavy',
    lengthMm: 880,
    widthMm: 680,
    heightMm: 640,
    keepUp: true,
    fragile: false,
    topLoadFactor: 4.5,
    colors: ['#D97706', '#EA580C', '#B45309'],
  },
  {
    category: 'pallet',
    lengthMm: 1050,
    widthMm: 760,
    heightMm: 620,
    keepUp: true,
    fragile: false,
    topLoadFactor: 4.0,
    colors: ['#0891B2', '#0284C7', '#0D9488'],
  },
  {
    category: 'standard',
    lengthMm: 780,
    widthMm: 580,
    heightMm: 560,
    keepUp: false,
    fragile: false,
    topLoadFactor: 3.2,
    colors: ['#4F46E5', '#2563EB', '#7C3AED'],
  },
  {
    category: 'long',
    lengthMm: 1280,
    widthMm: 480,
    heightMm: 460,
    keepUp: false,
    fragile: false,
    topLoadFactor: 3.2,
    colors: ['#059669', '#10B981', '#0F766E'],
  },
  {
    category: 'standard',
    lengthMm: 720,
    widthMm: 540,
    heightMm: 520,
    keepUp: false,
    fragile: false,
    topLoadFactor: 3.0,
    colors: ['#3B82F6', '#6366F1', '#8B5CF6'],
  },
];

const FRAGILE_BOX_PROFILE: BoxProfileTemplate = {
  category: 'fragile',
  lengthMm: 640,
  widthMm: 500,
  heightMm: 460,
  keepUp: true,
  fragile: true,
  topLoadFactor: 0,
  colors: ['#E11D48', '#F43F5E', '#DB2777'],
};

function fnv1aHash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function resolveContainerMaxWeightKg(maxCapacity: number): number {
  if (!Number.isFinite(maxCapacity) || maxCapacity <= 0) {
    return 4500;
  }
  const converted =
    maxCapacity <= 200
      ? Math.round(maxCapacity * 1000)
      : Math.round(maxCapacity);
  return Math.min(200000, Math.max(100, converted));
}

/**
 * 将单条 VRP 车辆路径确定性转换为 `zhitu-pack-v1` 标准货单结构，
 * 100% 兼容智途 3D 智能装箱沙盘（pack-sandbox）bomIO.ts 导入校验。
 */
export function buildRoutePackExport(
  route: VehicleRoute,
  nodes: readonly VrpNode[],
  config: VehicleConfig,
  exportedAt = new Date().toISOString(),
): ZhituPackExportV1 {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const maxWeightKg = resolveContainerMaxWeightKg(config.maxCapacity);
  const demandInTonnes =
    !Number.isFinite(config.maxCapacity) ||
    config.maxCapacity <= 0 ||
    config.maxCapacity <= 200;

  const container: PackContainerSpec = {
    id: 'truck-42',
    name: '4.2m 城配厢式货车（来自 VRP 路线）',
    lengthMm: 4200,
    widthMm: 2100,
    heightMm: 2100,
    maxWeightKg,
    description: '由智途 VRP 单车路线导出',
  };

  const skus: PackCargoSku[] = [];
  const usedSkuIds = new Set<string>();
  const vehicleNumber = route.vehicleIndex + 1;
  let stopOrder = 0;

  for (const nodeId of route.nodeIds) {
    const node = nodeMap.get(nodeId);
    if (!node || node.type !== 'customer') continue;
    stopOrder++;

    const rawDemand = Number.isFinite(node.demand) ? Math.max(0, node.demand) : 0;
    const demandKg = demandInTonnes
      ? Math.max(10, Math.round(rawDemand * 1000))
      : Math.max(1, Math.round(rawDemand));
    const demandShare = demandKg / maxWeightKg;
    const quantity = Math.max(1, Math.min(24, Math.round(demandShare * 28)));
    const weightKg = Math.max(
      1,
      Math.floor((demandKg / quantity) * 10) / 10,
    );

    const hash = fnv1aHash32(`${route.vehicleIndex}:${node.id}`);
    const useFragile = demandShare <= 0.16 && hash % 5 === 4;
    const profile = useFragile
      ? FRAGILE_BOX_PROFILE
      : STANDARD_BOX_PROFILES[hash % STANDARD_BOX_PROFILES.length];
    const color = profile.colors[(hash >>> 4) % profile.colors.length];

    const sanitizedNodeId = node.id.replace(/[^a-zA-Z0-9_-]/g, '') || `S${stopOrder}`;
    let skuId = `VRP-V${vehicleNumber}-${sanitizedNodeId}`;
    if (usedSkuIds.has(skuId)) {
      skuId = `${skuId}-${stopOrder}`;
    }
    usedSkuIds.add(skuId);

    const maxTopLoadKg = profile.fragile
      ? 0
      : Math.max(10, Math.round(weightKg * profile.topLoadFactor * 10) / 10);

    skus.push({
      skuId,
      name: `${stopOrder}站·${node.label}`,
      category: profile.category,
      lengthMm: profile.lengthMm,
      widthMm: profile.widthMm,
      heightMm: profile.heightMm,
      weightKg,
      quantity,
      keepUp: profile.keepUp,
      fragile: profile.fragile,
      maxTopLoadKg,
      color,
    });
  }

  return {
    schemaVersion: ZHITU_PACK_SCHEMA_VERSION,
    exportedAt,
    container,
    skus,
  };
}

export function exportRouteToPackJson(
  route: VehicleRoute,
  nodes: readonly VrpNode[],
  config: VehicleConfig,
): {
  filename: string;
  json: string;
  payload: ZhituPackExportV1;
  totalPieces: number;
} {
  const payload = buildRoutePackExport(route, nodes, config);
  const totalPieces = payload.skus.reduce((sum, s) => sum + s.quantity, 0);
  return {
    filename: `vrp-route-${route.vehicleIndex + 1}-pack.json`,
    json: JSON.stringify(payload, null, 2),
    payload,
    totalPieces,
  };
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
