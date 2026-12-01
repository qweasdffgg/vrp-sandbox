import { DEFAULT_DETOUR_FACTOR } from '../algorithms/distance';
import type { VehicleConfig, VrpNode } from '../types/vrp';

export interface PresetScenario {
  id: string;
  name: string;
  description: string;
  nodes: VrpNode[];
  config: VehicleConfig;
  seed?: string;
}

export interface RandomScenarioOptions {
  /** 随机生成的客户点数量，内部自动约束在 15 ~ 50 之间 */
  customerCount?: number;
  minDemand?: number;
  maxDemand?: number;
  /** 随机种子（支持数字或字符串），相同种子+相同参数生成完全一致的路网 */
  seed?: number | string;
}

/** 将数字或字符串种子确定性映射为 32 位无符号整数（FNV-1a 哈希） */
export function normalizeSeedToUint32(seed: number | string): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (Math.trunc(seed) >>> 0) || 1;
  }
  const text = String(seed ?? '').trim() || '2026';
  if (/^-?\d+$/.test(text)) {
    return (Number.parseInt(text, 10) >>> 0) || 1;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) || 1;
}

/** Mulberry32 确定性伪随机数生成器 */
export function createMulberry32(seed: number | string): () => number {
  let state = normalizeSeedToUint32(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateRandomSeedString(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function clampCoord(value: number, min = 55, max = 945): number {
  return Math.round(Math.max(min, Math.min(max, value)) * 10) / 10;
}

function roundDemand(value: number): number {
  return Math.round(Math.max(0.5, value) * 10) / 10;
}

/**
 * 场景 1：城市商超均匀配送（1 个中心仓 + 24 个均匀分布客户点）
 */
const URBAN_UNIFORM_SCENARIO: PresetScenario = {
  id: 'urban_uniform',
  name: '城市商超均匀配送',
  description:
    '中心仓位于画布中心 (500, 500)，均匀覆盖城区 24 家商超便利门店，适合直观对比路径交叉消除效果。',
  config: {
    maxCapacity: 12,
    maxVehicles: 6,
    distanceScale: 0.05,
    detourFactor: DEFAULT_DETOUR_FACTOR,
    costPerKm: 4.5,
    fixedCostPerVehicle: 180,
  },
  nodes: [
    { id: 'depot', label: '城市中心仓', type: 'depot', x: 500, y: 500, demand: 0 },
    { id: 'c1', label: '城北1号店', type: 'customer', x: 170, y: 140, demand: 2.0 },
    { id: 'c2', label: '北苑便利', type: 'customer', x: 375, y: 125, demand: 1.5 },
    { id: 'c3', label: '新北商超', type: 'customer', x: 615, y: 135, demand: 2.5 },
    { id: 'c4', label: '东北角店', type: 'customer', x: 840, y: 155, demand: 1.8 },
    { id: 'c5', label: '西郊生活馆', type: 'customer', x: 125, y: 325, demand: 2.2 },
    { id: 'c6', label: '文萃路店', type: 'customer', x: 325, y: 295, demand: 1.6 },
    { id: 'c7', label: '中心北街', type: 'customer', x: 515, y: 265, demand: 2.4 },
    { id: 'c8', label: '东湖名店', type: 'customer', x: 715, y: 295, demand: 1.9 },
    { id: 'c9', label: '东港驿站', type: 'customer', x: 885, y: 345, demand: 2.1 },
    { id: 'c10', label: '西溪百货', type: 'customer', x: 115, y: 515, demand: 2.6 },
    { id: 'c11', label: '学府超市', type: 'customer', x: 290, y: 470, demand: 1.4 },
    { id: 'c12', label: '中轴广场', type: 'customer', x: 680, y: 475, demand: 1.7 },
    { id: 'c13', label: '高新便利', type: 'customer', x: 875, y: 530, demand: 2.3 },
    { id: 'c14', label: '古镇分店', type: 'customer', x: 150, y: 695, demand: 1.5 },
    { id: 'c15', label: '南湖鲜生', type: 'customer', x: 340, y: 660, demand: 2.8 },
    { id: 'c16', label: '金融港店', type: 'customer', x: 525, y: 710, demand: 2.0 },
    { id: 'c17', label: '东南商厦', type: 'customer', x: 720, y: 675, demand: 2.5 },
    { id: 'c18', label: '临江门站', type: 'customer', x: 865, y: 725, demand: 1.6 },
    { id: 'c19', label: '西南角店', type: 'customer', x: 185, y: 870, demand: 2.4 },
    { id: 'c20', label: '大学城店', type: 'customer', x: 390, y: 865, demand: 1.8 },
    { id: 'c21', label: '南站广场', type: 'customer', x: 605, y: 880, demand: 2.7 },
    { id: 'c22', label: '滨海商业街', type: 'customer', x: 810, y: 865, demand: 2.1 },
    { id: 'c23', label: '老城南巷', type: 'customer', x: 435, y: 380, demand: 1.3 },
    { id: 'c24', label: '和平里店', type: 'customer', x: 590, y: 605, demand: 1.9 },
  ],
};

/**
 * 场景 2：郊区离散大单配送（1 个偏置仓库 + 18 个分散客户点，单点需求波动大）
 */
const SUBURBAN_DISCRETE_SCENARIO: PresetScenario = {
  id: 'suburban_discrete',
  name: '郊区离散大单配送',
  description:
    '西南偏置枢纽仓发往远郊 18 个离散网点，客户需求从 0.8 到 13.5 剧烈波动，适合测试载重上限与车队规模约束。',
  config: {
    maxCapacity: 15,
    maxVehicles: 8,
    distanceScale: 0.08,
    detourFactor: DEFAULT_DETOUR_FACTOR,
    costPerKm: 5.8,
    fixedCostPerVehicle: 260,
  },
  nodes: [
    { id: 'depot', label: '西南枢纽仓', type: 'depot', x: 175, y: 790, demand: 0 },
    { id: 'c1', label: '北岭冷库', type: 'customer', x: 120, y: 150, demand: 9.5 },
    { id: 'c2', label: '清风镇站', type: 'customer', x: 340, y: 110, demand: 1.5 },
    { id: 'c3', label: '远郊建材厂', type: 'customer', x: 615, y: 125, demand: 13.5 },
    { id: 'c4', label: '东北矿区点', type: 'customer', x: 890, y: 140, demand: 8.0 },
    { id: 'c5', label: '西山农庄', type: 'customer', x: 105, y: 420, demand: 1.2 },
    { id: 'c6', label: '云溪驿站', type: 'customer', x: 295, y: 345, demand: 4.5 },
    { id: 'c7', label: '中北物流园', type: 'customer', x: 525, y: 295, demand: 11.0 },
    { id: 'c8', label: '东山加工厂', type: 'customer', x: 775, y: 315, demand: 7.5 },
    { id: 'c9', label: '海湾码头仓', type: 'customer', x: 925, y: 455, demand: 12.0 },
    { id: 'c10', label: '翠屏乡点', type: 'customer', x: 410, y: 505, demand: 0.8 },
    { id: 'c11', label: '东郊中转站', type: 'customer', x: 675, y: 530, demand: 6.2 },
    { id: 'c12', label: '南溪镇铺', type: 'customer', x: 365, y: 695, demand: 2.0 },
    { id: 'c13', label: '保税大仓', type: 'customer', x: 595, y: 735, demand: 10.5 },
    { id: 'c14', label: '东南港务站', type: 'customer', x: 865, y: 705, demand: 3.4 },
    { id: 'c15', label: '南湾集散点', type: 'customer', x: 760, y: 900, demand: 5.5 },
    { id: 'c16', label: '南山果园', type: 'customer', x: 485, y: 895, demand: 1.0 },
    { id: 'c17', label: '西岭小站', type: 'customer', x: 95, y: 625, demand: 2.5 },
    { id: 'c18', label: '高坡重工点', type: 'customer', x: 905, y: 875, demand: 8.8 },
  ],
};

/**
 * 场景 3：多聚类工业园区配送（1 个中心仓 + 36 个分布在 4 个明显聚集区的客户点）
 */
const INDUSTRIAL_CLUSTERS_SCENARIO: PresetScenario = {
  id: 'industrial_clusters',
  name: '多聚类工业园区配送',
  description:
    '中心总仓辐射西北、东北、东南、西南 4 大工业园区的 36 个厂区节点，充分展现 Clarke-Wright 节约合并算法优势。',
  config: {
    maxCapacity: 18,
    maxVehicles: 6,
    distanceScale: 0.06,
    detourFactor: DEFAULT_DETOUR_FACTOR,
    costPerKm: 5.0,
    fixedCostPerVehicle: 220,
  },
  nodes: [
    { id: 'depot', label: '高新总仓', type: 'depot', x: 500, y: 500, demand: 0 },
    // 西北园区 (9 点)
    { id: 'c1', label: '西北A1厂', type: 'customer', x: 150, y: 145, demand: 1.8 },
    { id: 'c2', label: '西北A2厂', type: 'customer', x: 220, y: 130, demand: 2.1 },
    { id: 'c3', label: '西北A3厂', type: 'customer', x: 285, y: 165, demand: 1.5 },
    { id: 'c4', label: '西北B1厂', type: 'customer', x: 135, y: 220, demand: 2.4 },
    { id: 'c5', label: '西北B2厂', type: 'customer', x: 210, y: 215, demand: 1.6 },
    { id: 'c6', label: '西北B3厂', type: 'customer', x: 295, y: 235, demand: 2.0 },
    { id: 'c7', label: '西北C1厂', type: 'customer', x: 165, y: 295, demand: 1.4 },
    { id: 'c8', label: '西北C2厂', type: 'customer', x: 235, y: 285, demand: 1.9 },
    { id: 'c9', label: '西北C3厂', type: 'customer', x: 310, y: 310, demand: 2.2 },
    // 东北园区 (9 点)
    { id: 'c10', label: '东北A1厂', type: 'customer', x: 705, y: 140, demand: 1.7 },
    { id: 'c11', label: '东北A2厂', type: 'customer', x: 785, y: 125, demand: 2.3 },
    { id: 'c12', label: '东北A3厂', type: 'customer', x: 860, y: 160, demand: 1.5 },
    { id: 'c13', label: '东北B1厂', type: 'customer', x: 695, y: 215, demand: 2.0 },
    { id: 'c14', label: '东北B2厂', type: 'customer', x: 780, y: 210, demand: 1.8 },
    { id: 'c15', label: '东北B3厂', type: 'customer', x: 870, y: 230, demand: 2.2 },
    { id: 'c16', label: '东北C1厂', type: 'customer', x: 720, y: 290, demand: 1.4 },
    { id: 'c17', label: '东北C2厂', type: 'customer', x: 800, y: 280, demand: 1.9 },
    { id: 'c18', label: '东北C3厂', type: 'customer', x: 865, y: 305, demand: 1.6 },
    // 东南园区 (9 点)
    { id: 'c19', label: '东南A1厂', type: 'customer', x: 700, y: 705, demand: 2.1 },
    { id: 'c20', label: '东南A2厂', type: 'customer', x: 785, y: 695, demand: 1.5 },
    { id: 'c21', label: '东南A3厂', type: 'customer', x: 860, y: 720, demand: 2.4 },
    { id: 'c22', label: '东南B1厂', type: 'customer', x: 690, y: 780, demand: 1.8 },
    { id: 'c23', label: '东南B2厂', type: 'customer', x: 775, y: 785, demand: 2.0 },
    { id: 'c24', label: '东南B3厂', type: 'customer', x: 865, y: 795, demand: 1.3 },
    { id: 'c25', label: '东南C1厂', type: 'customer', x: 715, y: 860, demand: 1.7 },
    { id: 'c26', label: '东南C2厂', type: 'customer', x: 795, y: 855, demand: 2.2 },
    { id: 'c27', label: '东南C3厂', type: 'customer', x: 875, y: 870, demand: 1.6 },
    // 西南园区 (9 点)
    { id: 'c28', label: '西南A1厂', type: 'customer', x: 145, y: 700, demand: 1.9 },
    { id: 'c29', label: '西南A2厂', type: 'customer', x: 225, y: 690, demand: 2.3 },
    { id: 'c30', label: '西南A3厂', type: 'customer', x: 300, y: 715, demand: 1.5 },
    { id: 'c31', label: '西南B1厂', type: 'customer', x: 135, y: 775, demand: 2.0 },
    { id: 'c32', label: '西南B2厂', type: 'customer', x: 220, y: 780, demand: 1.6 },
    { id: 'c33', label: '西南B3厂', type: 'customer', x: 305, y: 795, demand: 2.1 },
    { id: 'c34', label: '西南C1厂', type: 'customer', x: 155, y: 855, demand: 1.8 },
    { id: 'c35', label: '西南C2厂', type: 'customer', x: 235, y: 865, demand: 1.4 },
    { id: 'c36', label: '西南C3厂', type: 'customer', x: 310, y: 870, demand: 2.2 },
  ],
};

export const PRESET_SCENARIOS: readonly PresetScenario[] = [
  URBAN_UNIFORM_SCENARIO,
  SUBURBAN_DISCRETE_SCENARIO,
  INDUSTRIAL_CLUSTERS_SCENARIO,
];

/**
 * 随机场景生成函数：在 0 ~ 1000 逻辑坐标系内生成 1 个中心仓与 15 ~ 50 个客户点
 */
export function generateRandomScenario(
  countOrOptions: number | RandomScenarioOptions = 25,
): PresetScenario {
  const options: RandomScenarioOptions =
    typeof countOrOptions === 'number'
      ? { customerCount: countOrOptions }
      : countOrOptions;

  const count = Math.max(
    15,
    Math.min(50, Math.round(options.customerCount ?? 25)),
  );
  const minDemand = Math.max(0.5, options.minDemand ?? 0.8);
  const maxDemand = Math.max(minDemand, options.maxDemand ?? 4.2);
  const normalizedSeedText =
    options.seed !== undefined && String(options.seed).trim() !== ''
      ? String(options.seed).trim()
      : '2026';
  const rand = createMulberry32(normalizedSeedText);

  const nodes: VrpNode[] = [
    {
      id: 'depot',
      label: '中心配送仓',
      type: 'depot',
      x: 500,
      y: 500,
      demand: 0,
    },
  ];

  const minSpacing = count > 36 ? 38 : 48;

  for (let i = 1; i <= count; i++) {
    let bestX = 500;
    let bestY = 500;

    for (let attempt = 0; attempt < 35; attempt++) {
      const candidateX = clampCoord(60 + rand() * 880, 60, 940);
      const candidateY = clampCoord(60 + rand() * 880, 60, 940);
      bestX = candidateX;
      bestY = candidateY;

      const tooClose = nodes.some(
        (existing) =>
          Math.hypot(existing.x - candidateX, existing.y - candidateY) <
          minSpacing,
      );
      if (!tooClose) {
        break;
      }
    }

    const demand = roundDemand(
      minDemand + rand() * (maxDemand - minDemand),
    );

    nodes.push({
      id: `c${i}`,
      label: `客户 ${i}`,
      type: 'customer',
      x: bestX,
      y: bestY,
      demand,
    });
  }

  return {
    id: `random_${count}_${normalizedSeedText}`,
    name: `随机生成路网 (${count} 客户 · 种子 ${normalizedSeedText})`,
    description: `基于 Mulberry32 确定性种子「${normalizedSeedText}」在 0 ~ 1000 逻辑坐标系生成的 ${count} 个客户节点，需求区间 ${minDemand} ~ ${maxDemand}。`,
    nodes,
    seed: normalizedSeedText,
    config: {
      maxCapacity: 15,
      maxVehicles: Math.max(4, Math.ceil(count / 4.5)),
      distanceScale: 0.05,
      detourFactor: DEFAULT_DETOUR_FACTOR,
      costPerKm: 4.8,
      fixedCostPerVehicle: 200,
    },
  };
}
