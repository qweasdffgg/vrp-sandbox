import { describe, expect, it } from 'vitest';
import { solveClarkeWright2Opt } from '../../algorithms/clarkeWright2Opt';
import { PRESET_SCENARIOS } from '../../presets/scenarios';
import {
  exportDispatchCsv,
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
});
