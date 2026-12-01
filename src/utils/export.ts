import {
  DEFAULT_DETOUR_FACTOR,
  resolveDetourFactor,
} from '../algorithms/distance';
import type { VehicleConfig, VrpNode, VrpSolution } from '../types/vrp';

export type CanvasViewMode = 'split' | 'optimized' | 'baseline' | 'compare';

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
