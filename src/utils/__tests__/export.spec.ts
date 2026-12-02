import { describe, expect, it } from 'vitest';
import { solveClarkeWright2Opt } from '../../algorithms/clarkeWright2Opt';
import { PRESET_SCENARIOS } from '../../presets/scenarios';
import {
  PACK_SANDBOX_URL,
  ZHITU_PACK_SCHEMA_VERSION,
  buildRoutePackExport,
  exportDispatchCsv,
  exportRouteToPackJson,
  exportScenarioJson,
  parseScenarioJson,
} from '../export';

describe('Dispatch CSV & Scenario JSON Export/Import', () => {
  it('exports dispatch CSV starting with UTF-8 BOM and route details', () => {
    const scenario3 = PRESET_SCENARIOS[2];
    const solution = solveClarkeWright2Opt(scenario3.nodes, scenario3.config);
    const csv = exportDispatchCsv(solution, scenario3.nodes, scenario3.config);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('车次编号,路径节点ID序列,途经站点序列,服务客户数,装载量(t),单车限重(t)');
    expect(csv).toContain('车次 #1');
    expect(csv).toContain('方案汇总');
    expect(csv).toContain('路网迂回系数');
    expect(csv).toContain('估算里程 = 平面直线距离');
    expect(csv).toContain('不含真实路网/交通/时间窗约束');
  });

  it('round-trips scenario JSON accurately and rejects invalid JSON', () => {
    const scenario3 = PRESET_SCENARIOS[2];
    const json = exportScenarioJson(
      scenario3.nodes,
      scenario3.config,
      scenario3.name,
    );
    const parsed = parseScenarioJson(json);

    expect(parsed.nodes).toHaveLength(scenario3.nodes.length);
    expect(parsed.config?.maxCapacity).toBe(scenario3.config.maxCapacity);
    expect(parsed.config?.detourFactor).toBe(scenario3.config.detourFactor);
    expect(parsed.name).toBe(scenario3.name);

    expect(() => parseScenarioJson('{ bad')).toThrow(/JSON 解析失败/);
    expect(() =>
      parseScenarioJson(JSON.stringify([{ id: 'c1', label: 'A', type: 'customer', x: 100, y: 100, demand: 2 }])),
    ).toThrow(/配送中心/);
  });

  it('exports deterministic zhitu-pack-v1 route JSON compliant with pack-sandbox bomIO rules', () => {
    const validCategories = new Set(['heavy', 'pallet', 'standard', 'fragile', 'long']);
    expect(PACK_SANDBOX_URL).toBe('https://pack-sandbox.pages.dev');

    for (const scenario of PRESET_SCENARIOS) {
      const solution = solveClarkeWright2Opt(scenario.nodes, scenario.config);
      expect(solution.routes.length).toBeGreaterThan(0);

      for (const route of solution.routes) {
        const res1 = exportRouteToPackJson(route, scenario.nodes, scenario.config);
        const res2 = buildRoutePackExport(
          route,
          scenario.nodes,
          scenario.config,
          res1.payload.exportedAt,
        );

        expect(res1.filename).toBe(`vrp-route-${route.vehicleIndex + 1}-pack.json`);
        expect(res1.payload).toEqual(res2);

        const parsed = JSON.parse(res1.json);
        expect(parsed.schemaVersion).toBe(ZHITU_PACK_SCHEMA_VERSION);
        expect(Number.isNaN(Date.parse(parsed.exportedAt))).toBe(false);

        expect(parsed.container).toEqual({
          id: 'truck-42',
          name: '4.2m 城配厢式货车（来自 VRP 路线）',
          lengthMm: 4200,
          widthMm: 2100,
          heightMm: 2100,
          maxWeightKg: Math.round(scenario.config.maxCapacity * 1000),
          description: '由智途 VRP 单车路线导出',
        });

        expect(parsed.skus.length).toBeGreaterThan(0);
        const seenSkuIds = new Set<string>();
        let totalWeightKg = 0;

        for (const sku of parsed.skus) {
          expect(typeof sku.skuId).toBe('string');
          expect(sku.skuId.length).toBeGreaterThan(0);
          expect(seenSkuIds.has(sku.skuId)).toBe(false);
          seenSkuIds.add(sku.skuId);

          expect(typeof sku.name).toBe('string');
          expect(sku.name.length).toBeGreaterThan(0);
          expect(validCategories.has(sku.category)).toBe(true);

          expect(Number.isInteger(sku.lengthMm)).toBe(true);
          expect(Number.isInteger(sku.widthMm)).toBe(true);
          expect(Number.isInteger(sku.heightMm)).toBe(true);
          expect(sku.lengthMm).toBeGreaterThan(0);
          expect(sku.widthMm).toBeGreaterThan(0);
          expect(sku.heightMm).toBeGreaterThan(0);
          expect(sku.lengthMm).toBeLessThanOrEqual(parsed.container.lengthMm);
          expect(sku.widthMm).toBeLessThanOrEqual(parsed.container.widthMm);
          expect(sku.heightMm).toBeLessThanOrEqual(parsed.container.heightMm);

          expect(sku.weightKg).toBeGreaterThan(0);
          expect(Number.isInteger(sku.quantity)).toBe(true);
          expect(sku.quantity).toBeGreaterThanOrEqual(1);
          expect(sku.quantity).toBeLessThanOrEqual(500);
          expect(typeof sku.keepUp).toBe('boolean');
          expect(typeof sku.fragile).toBe('boolean');
          if (sku.fragile) {
            expect(sku.maxTopLoadKg).toBe(0);
          } else {
            expect(sku.maxTopLoadKg).toBeGreaterThan(0);
          }
          expect(sku.color).toMatch(/^#[0-9a-fA-F]{6}$/);

          totalWeightKg += sku.weightKg * sku.quantity;
        }

        expect(totalWeightKg).toBeLessThanOrEqual(parsed.container.maxWeightKg + 0.01);
      }
    }

    // Fallback default maxWeightKg = 4500 when maxCapacity is invalid/non-positive
    const sample = PRESET_SCENARIOS[0];
    const sampleSolution = solveClarkeWright2Opt(sample.nodes, sample.config);
    const fallback = buildRoutePackExport(sampleSolution.routes[0], sample.nodes, {
      ...sample.config,
      maxCapacity: 0,
    });
    expect(fallback.container.maxWeightKg).toBe(4500);
  });
});
