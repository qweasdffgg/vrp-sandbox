import { describe, expect, it } from 'vitest';
import type { VehicleConfig, VrpNode, VrpSolution } from '../../types/vrp';
import {
  DEFAULT_DETOUR_FACTOR,
  INCOMPARABLE_BADGE_TEXT,
  buildDistanceMatrix,
  calculateRouteCost,
  calculateRouteDistanceKm,
  computeMinVehiclesLowerBound,
  euclideanDistance,
  evaluateSolutionComparison,
  resolveDetourFactor,
} from '../distance';
import { PRESET_SCENARIOS } from '../../presets/scenarios';
import { solveNearestNeighbor } from '../nearestNeighbor';
import {
  improveRoutesInterRoute,
  solveClarkeWright2Opt,
  twoOptRoute,
} from '../clarkeWright2Opt';
import { solveAndCompareVrp } from '../../workers/vrp.worker';

/** 确定性伪随机数生成器（Mulberry32），确保随机用例可稳定复现 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateRandomVrpNodes(
  customerCount: number,
  seed?: number,
): VrpNode[] {
  const rand = seed !== undefined ? createSeededRng(seed) : Math.random;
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

  for (let i = 1; i <= customerCount; i++) {
    nodes.push({
      id: `c${i}`,
      label: `客户 ${i}`,
      type: 'customer',
      x: Math.round((40 + rand() * 920) * 100) / 100,
      y: Math.round((40 + rand() * 920) * 100) / 100,
      demand: 1 + Math.floor(rand() * 5),
    });
  }

  return nodes;
}

function assertSolutionInvariants(
  solution: VrpSolution,
  nodes: VrpNode[],
  config: VehicleConfig,
) {
  const depot = nodes.find((n) => n.type === 'depot');
  const customers = nodes.filter((n) => n.type === 'customer');
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  expect(solution.routes.length).toBe(solution.metrics.vehiclesUsed);
  expect(solution.routes.length).toBeLessThanOrEqual(
    Math.max(0, Math.floor(config.maxVehicles)),
  );

  const visitedCustomerIds: string[] = [];
  const seenInRoutes = new Set<string>();

  for (const route of solution.routes) {
    expect(depot).toBeDefined();
    expect(route.nodeIds.length).toBeGreaterThanOrEqual(3);
    expect(route.nodeIds[0]).toBe(depot!.id);
    expect(route.nodeIds[route.nodeIds.length - 1]).toBe(depot!.id);

    // 1. 满载约束校验：任何车次不得超载
    expect(route.totalLoad).toBeLessThanOrEqual(config.maxCapacity + 1e-6);
    expect(route.loadRate).toBeGreaterThanOrEqual(0);
    expect(route.loadRate).toBeLessThanOrEqual(1 + 1e-6);

    const innerCustomerIds = route.nodeIds.slice(1, -1);
    let expectedLoad = 0;
    for (const cid of innerCustomerIds) {
      const customer = nodeMap.get(cid);
      expect(customer).toBeDefined();
      expect(customer!.type).toBe('customer');
      expect(seenInRoutes.has(cid)).toBe(false);
      seenInRoutes.add(cid);
      visitedCustomerIds.push(cid);
      expectedLoad += customer!.demand;
    }

    expect(route.totalLoad).toBeCloseTo(expectedLoad, 4);
  }

  // 2. 客户点不重复不遗漏校验（已配送 ∪ 未分配 = 全部客户）
  const unassignedSet = new Set(solution.unassignedNodeIds);
  expect(unassignedSet.size).toBe(solution.unassignedNodeIds.length);

  for (const uid of solution.unassignedNodeIds) {
    expect(seenInRoutes.has(uid)).toBe(false);
    const node = nodeMap.get(uid);
    expect(node).toBeDefined();
    expect(node!.type).toBe('customer');
  }

  const totalAccounted = new Set([...visitedCustomerIds, ...unassignedSet]);
  expect(totalAccounted.size).toBe(customers.length);
  for (const customer of customers) {
    expect(totalAccounted.has(customer.id)).toBe(true);
  }
}

describe('VRP Distance & Cost Utilities', () => {
  it('computes symmetric Euclidean distance matrix and route cost accurately', () => {
    const nodes: VrpNode[] = [
      { id: 'depot', label: '仓库', type: 'depot', x: 0, y: 0, demand: 0 },
      { id: 'c1', label: 'A', type: 'customer', x: 300, y: 400, demand: 2 },
      { id: 'c2', label: 'B', type: 'customer', x: 300, y: 0, demand: 3 },
    ];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const matrix = buildDistanceMatrix(nodes, 0.05);

    expect(euclideanDistance(nodes[0], nodes[1])).toBe(500);
    expect(matrix.getRaw('depot', 'c1')).toBe(500);
    expect(matrix.getRaw('c1', 'depot')).toBe(500);
    expect(matrix.getKm('depot', 'c1')).toBeCloseTo(25, 6);

    // 0->(300,400)->(300,0)->0: 500 + 400 + 300 = 1200 单位 = 60 km
    const distKm = calculateRouteDistanceKm(
      ['depot', 'c1', 'c2', 'depot'],
      nodeMap,
      0.05,
      matrix,
    );
    expect(distKm).toBeCloseTo(60, 6);

    const cost = calculateRouteCost(distKm, {
      costPerKm: 4,
      fixedCostPerVehicle: 150,
    });
    expect(cost).toBeCloseTo(390, 6);
  });
});

describe('VRP Solvers Core Invariants & Boundary Cases', () => {
  const baseConfig: VehicleConfig = {
    maxCapacity: 15,
    maxVehicles: 8,
    distanceScale: 0.05,
    costPerKm: 4.5,
    fixedCostPerVehicle: 200,
  };

  it('enforces capacity and customer conservation across both solvers', () => {
    const nodes = generateRandomVrpNodes(20, 42);
    const nn = solveNearestNeighbor(nodes, baseConfig);
    const cw = solveClarkeWright2Opt(nodes, baseConfig);

    assertSolutionInvariants(nn, nodes, baseConfig);
    assertSolutionInvariants(cw, nodes, baseConfig);
    expect(nn.unassignedNodeIds).toEqual([]);
    expect(cw.unassignedNodeIds).toEqual([]);
  });

  it('handles single-node overload (demand > maxCapacity) without infinite loop or silent drop', () => {
    const nodes: VrpNode[] = [
      { id: 'depot', label: '仓库', type: 'depot', x: 500, y: 500, demand: 0 },
      { id: 'c1', label: '超载客户A', type: 'customer', x: 300, y: 300, demand: 25 },
      { id: 'c2', label: '正常客户B', type: 'customer', x: 600, y: 500, demand: 5 },
      { id: 'c3', label: '正常客户C', type: 'customer', x: 650, y: 550, demand: 6 },
      { id: 'c4', label: '边界满载D', type: 'customer', x: 400, y: 650, demand: 15 },
    ];

    const nn = solveNearestNeighbor(nodes, baseConfig);
    const cw = solveClarkeWright2Opt(nodes, baseConfig);

    assertSolutionInvariants(nn, nodes, baseConfig);
    assertSolutionInvariants(cw, nodes, baseConfig);

    expect(nn.unassignedNodeIds).toEqual(['c1']);
    expect(cw.unassignedNodeIds).toEqual(['c1']);
    expect(nn.servedCount).toBe(3);
    expect(nn.totalCount).toBe(4);
    expect(nn.unservedClients).toEqual([
      { id: 'c1', label: '超载客户A', demand: 25, reason: 'overload' },
    ]);
    expect(cw.unservedClients).toEqual([
      { id: 'c1', label: '超载客户A', demand: 25, reason: 'overload' },
    ]);

    // 两方案均未分配同一个超载点时，满足同口径可比条件
    const sameSetComp = evaluateSolutionComparison(nn, cw);
    expect(sameSetComp.comparable).toBe(true);
    expect(sameSetComp.sameServedSet).toBe(true);
  });

  it('handles insufficient maxVehicles by capping routes and recording fleet_limit reasons', () => {
    const nodes = generateRandomVrpNodes(18, 108);
    const tightConfig: VehicleConfig = {
      ...baseConfig,
      maxCapacity: 10,
      maxVehicles: 2,
    };

    const nn = solveNearestNeighbor(nodes, tightConfig);
    const cw = solveClarkeWright2Opt(nodes, tightConfig);

    assertSolutionInvariants(nn, nodes, tightConfig);
    assertSolutionInvariants(cw, nodes, tightConfig);

    expect(nn.routes.length).toBeLessThanOrEqual(2);
    expect(cw.routes.length).toBeLessThanOrEqual(2);
    expect(nn.unassignedNodeIds.length).toBeGreaterThan(0);
    expect(cw.unassignedNodeIds.length).toBeGreaterThan(0);
    expect(nn.unservedClients.every((c) => c.reason === 'fleet_limit')).toBe(true);
    expect(cw.unservedClients.every((c) => c.reason === 'fleet_limit')).toBe(true);
    expect(nn.servedCount + nn.unservedClients.length).toBe(18);
    expect(cw.servedCount + cw.unservedClients.length).toBe(18);
  });

  it('flags urban_uniform (maxCapacity=8, maxVehicles=2) as incomparable when served sets differ', () => {
    const urban = PRESET_SCENARIOS[0];
    const tightConfig: VehicleConfig = {
      ...urban.config,
      maxCapacity: 8,
      maxVehicles: 2,
    };
    const nn = solveNearestNeighbor(urban.nodes, tightConfig);
    const cw = solveClarkeWright2Opt(urban.nodes, tightConfig);

    expect(nn.totalCount).toBe(24);
    expect(cw.totalCount).toBe(24);
    expect(nn.unservedClients.length).toBeGreaterThan(0);
    expect(cw.unservedClients.length).toBeGreaterThan(0);
    expect(nn.unservedClients.every((c) => c.reason === 'fleet_limit')).toBe(true);
    expect(cw.unservedClients.every((c) => c.reason === 'fleet_limit')).toBe(true);

    const comp = evaluateSolutionComparison(nn, cw);
    if (!comp.sameServedSet) {
      expect(comp.comparable).toBe(false);
      expect(comp.distanceSaved).toBeNull();
      expect(comp.distanceSavedPercent).toBeNull();
      expect(comp.costSaved).toBeNull();
      expect(comp.costSavedPercent).toBeNull();
      expect(comp.incomparableReason).toBe(INCOMPARABLE_BADGE_TEXT);
    }
  });

  it('terminates cleanly on zero-demand customers, missing depot, or zero capacity/vehicles', () => {
    const zeroDemandNodes: VrpNode[] = [
      { id: 'depot', label: '仓库', type: 'depot', x: 500, y: 500, demand: 0 },
      { id: 'c1', label: '空单1', type: 'customer', x: 300, y: 300, demand: 0 },
      { id: 'c2', label: '空单2', type: 'customer', x: 700, y: 700, demand: 0 },
    ];
    assertSolutionInvariants(
      solveNearestNeighbor(zeroDemandNodes, baseConfig),
      zeroDemandNodes,
      baseConfig,
    );
    assertSolutionInvariants(
      solveClarkeWright2Opt(zeroDemandNodes, baseConfig),
      zeroDemandNodes,
      baseConfig,
    );

    const noDepotNodes = zeroDemandNodes.filter((n) => n.type === 'customer');
    const nnNoDepot = solveNearestNeighbor(noDepotNodes, baseConfig);
    const cwNoDepot = solveClarkeWright2Opt(noDepotNodes, baseConfig);
    expect(nnNoDepot.routes).toEqual([]);
    expect(cwNoDepot.routes).toEqual([]);
    expect(nnNoDepot.unassignedNodeIds).toEqual(['c1', 'c2']);
    expect(cwNoDepot.unassignedNodeIds).toEqual(['c1', 'c2']);

    const zeroCapConfig: VehicleConfig = { ...baseConfig, maxCapacity: 0 };
    expect(
      solveClarkeWright2Opt(zeroDemandNodes, zeroCapConfig).routes,
    ).toEqual([]);
    expect(
      solveNearestNeighbor(zeroDemandNodes, { ...baseConfig, maxVehicles: 0 })
        .unassignedNodeIds,
    ).toEqual(['c1', 'c2']);
  });

  it('2-Opt eliminates self-crossing edges on a single route', () => {
    const nodes: VrpNode[] = [
      { id: 'depot', label: '仓库', type: 'depot', x: 500, y: 500, demand: 0 },
      { id: 'c1', label: 'C1', type: 'customer', x: 250, y: 200, demand: 2 },
      { id: 'c2', label: 'C2', type: 'customer', x: 750, y: 400, demand: 2 },
      { id: 'c3', label: 'C3', type: 'customer', x: 250, y: 400, demand: 2 },
      { id: 'c4', label: 'C4', type: 'customer', x: 750, y: 200, demand: 2 },
    ];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const matrix = buildDistanceMatrix(nodes, 0.05);

    const crossed = ['c1', 'c2', 'c3', 'c4'];
    const uncrossed = twoOptRoute(crossed, 'depot', matrix);

    const beforeKm = calculateRouteDistanceKm(
      ['depot', ...crossed, 'depot'],
      nodeMap,
      0.05,
      matrix,
    );
    const afterKm = calculateRouteDistanceKm(
      ['depot', ...uncrossed, 'depot'],
      nodeMap,
      0.05,
      matrix,
    );

    expect(afterKm).toBeLessThan(beforeKm);
  });
});

describe('30-Node Random Benchmark & Worker Comparison', () => {
  const benchmarkConfig: VehicleConfig = {
    maxCapacity: 20,
    maxVehicles: 12,
    distanceScale: 0.05,
    costPerKm: 5,
    fixedCostPerVehicle: 180,
  };

  it('clarke_wright_2opt achieves totalDistance <= nearest_neighbor on 30 random nodes', () => {
    // 验证多组 30 节点随机种子，确保稳定性
    for (const seed of [1, 7, 23, 99, 2026]) {
      const nodes = generateRandomVrpNodes(30, seed);
      const nn = solveNearestNeighbor(nodes, benchmarkConfig);
      const cw = solveClarkeWright2Opt(nodes, benchmarkConfig);

      assertSolutionInvariants(nn, nodes, benchmarkConfig);
      assertSolutionInvariants(cw, nodes, benchmarkConfig);
      expect(nn.unassignedNodeIds).toEqual([]);
      expect(cw.unassignedNodeIds).toEqual([]);
      expect(cw.metrics.totalDistance).toBeLessThanOrEqual(
        nn.metrics.totalDistance + 1e-6,
      );
    }

    // 额外测试实时随机生成的 30 个客户点
    const liveRandomNodes = generateRandomVrpNodes(30);
    const nnLive = solveNearestNeighbor(liveRandomNodes, benchmarkConfig);
    const cwLive = solveClarkeWright2Opt(liveRandomNodes, benchmarkConfig);

    assertSolutionInvariants(nnLive, liveRandomNodes, benchmarkConfig);
    assertSolutionInvariants(cwLive, liveRandomNodes, benchmarkConfig);
    expect(cwLive.metrics.totalDistance).toBeLessThanOrEqual(
      nnLive.metrics.totalDistance + 1e-6,
    );
  });

  it('solveAndCompareVrp computes both algorithms in concurrent and sequential modes', async () => {
    const nodes = generateRandomVrpNodes(30, 555);

    const concurrentRes = await solveAndCompareVrp(
      nodes,
      benchmarkConfig,
      'concurrent',
    );
    const sequentialRes = await solveAndCompareVrp(
      nodes,
      benchmarkConfig,
      'sequential',
    );

    expect(concurrentRes.nearestNeighbor.algorithm).toBe('nearest_neighbor');
    expect(concurrentRes.clarkeWright2Opt.algorithm).toBe('clarke_wright_2opt');
    expect(concurrentRes.comparison.distanceSaved).toBeGreaterThanOrEqual(0);
    expect(concurrentRes.solutions.clarke_wright_2opt.metrics.totalDistance).toBe(
      sequentialRes.solutions.clarke_wright_2opt.metrics.totalDistance,
    );
  });

  it('enforces cost monotonicity across cw_only >= cw_2opt >= cw_2opt_ls optimization levels', () => {
    for (const preset of PRESET_SCENARIOS) {
      const cwOnly = solveClarkeWright2Opt(preset.nodes, preset.config, {
        level: 'cw_only',
      });
      const cw2Opt = solveClarkeWright2Opt(preset.nodes, preset.config, {
        level: 'cw_2opt',
      });
      const cwLs = solveClarkeWright2Opt(preset.nodes, preset.config, {
        level: 'cw_2opt_ls',
      });

      assertSolutionInvariants(cwOnly, preset.nodes, preset.config);
      assertSolutionInvariants(cw2Opt, preset.nodes, preset.config);
      assertSolutionInvariants(cwLs, preset.nodes, preset.config);

      expect(cwOnly.optimizationLevel).toBe('cw_only');
      expect(cw2Opt.optimizationLevel).toBe('cw_2opt');
      expect(cwLs.optimizationLevel).toBe('cw_2opt_ls');

      if (cwOnly.servedCount === cw2Opt.servedCount) {
        expect(cw2Opt.metrics.totalCost).toBeLessThanOrEqual(
          cwOnly.metrics.totalCost + 1e-6,
        );
      }
      if (cw2Opt.servedCount === cwLs.servedCount) {
        expect(cwLs.metrics.totalCost).toBeLessThanOrEqual(
          cw2Opt.metrics.totalCost + 1e-6,
        );
      }
    }
  });

  it('improveRoutesInterRoute strictly improves cross-route allocation via Relocate and Swap', () => {
    const nodes: VrpNode[] = [
      { id: 'depot', label: '仓库', type: 'depot', x: 500, y: 500, demand: 0 },
      // East cluster
      { id: 'e1', label: 'E1', type: 'customer', x: 800, y: 500, demand: 5 },
      { id: 'e2', label: 'E2', type: 'customer', x: 850, y: 520, demand: 4 },
      // West cluster
      { id: 'w1', label: 'W1', type: 'customer', x: 200, y: 500, demand: 5 },
      { id: 'w2', label: 'W2', type: 'customer', x: 150, y: 520, demand: 4 },
    ];
    const cfg: VehicleConfig = {
      maxCapacity: 10,
      maxVehicles: 4,
      distanceScale: 0.05,
      costPerKm: 5,
      fixedCostPerVehicle: 200,
    };
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const matrix = buildDistanceMatrix(nodes, cfg.distanceScale);

    // Intentionally crossed assignment: Route 1 = [e1, w2], Route 2 = [w1, e2]
    const suboptimalRoutes = [
      ['e1', 'w2'],
      ['w1', 'e2'],
    ];
    const improved = improveRoutesInterRoute(
      suboptimalRoutes,
      'depot',
      cfg,
      nodeMap,
      matrix,
    );

    const beforeKm =
      calculateRouteDistanceKm(['depot', ...suboptimalRoutes[0], 'depot'], nodeMap, cfg.distanceScale, matrix) +
      calculateRouteDistanceKm(['depot', ...suboptimalRoutes[1], 'depot'], nodeMap, cfg.distanceScale, matrix);
    const afterKm = improved.reduce(
      (sum, r) =>
        sum +
        calculateRouteDistanceKm(['depot', ...r, 'depot'], nodeMap, cfg.distanceScale, matrix),
      0,
    );

    expect(improved).toHaveLength(2);
    expect(afterKm).toBeLessThan(beforeKm);
    // East customers together, West customers together
    const sortedGroups = improved.map((r) => [...r].sort().join(',')).sort();
    expect(sortedGroups).toEqual(['e1,e2', 'w1,w2']);
  });

  it('scales estimated distance by detourFactor and reports lower bound & localSearchStats', () => {
    const industrial = PRESET_SCENARIOS[2];
    expect(industrial.config.detourFactor).toBe(DEFAULT_DETOUR_FACTOR);
    expect(resolveDetourFactor(0.5)).toBe(1.0);
    expect(resolveDetourFactor(2.4)).toBe(1.6);

    const lowerBound = computeMinVehiclesLowerBound(
      industrial.nodes,
      industrial.config.maxCapacity,
    );
    // 36 客户总需求 66.7，单车载重 18 -> ceil(66.7 / 18) = 4
    expect(lowerBound).toBe(4);

    const straightSol = solveClarkeWright2Opt(industrial.nodes, {
      ...industrial.config,
      detourFactor: 1.0,
    });
    const detourSol = solveClarkeWright2Opt(industrial.nodes, {
      ...industrial.config,
      detourFactor: 1.25,
    });
    expect(detourSol.metrics.totalDistance).toBeCloseTo(
      straightSol.metrics.totalDistance * 1.25,
      2,
    );

    const cwOnly = solveClarkeWright2Opt(industrial.nodes, industrial.config, {
      level: 'cw_only',
    });
    const cwLs = solveClarkeWright2Opt(industrial.nodes, industrial.config, {
      level: 'cw_2opt_ls',
    });
    expect(cwOnly.localSearchStats?.distanceSaved).toBe(0);
    expect(cwOnly.localSearchStats?.distanceSavedPercent).toBe(0);
    expect(cwLs.localSearchStats).toBeDefined();
    expect(cwLs.localSearchStats!.initialDistance).toBeCloseTo(
      cwOnly.metrics.totalDistance,
      2,
    );
    expect(cwLs.localSearchStats!.distanceSaved).toBeGreaterThan(0);
    expect(cwLs.localSearchStats!.distanceSavedPercent).toBeGreaterThan(0);
  });
});
