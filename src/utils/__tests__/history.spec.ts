import { describe, expect, it } from 'vitest';
import { PRESET_SCENARIOS } from '../../presets/scenarios';
import {
  MAX_HISTORY_STEPS,
  hasPositionChanged,
  popHistory,
  pushHistory,
  type SandboxSnapshot,
} from '../history';

function makeSnapshot(tag: string, xOffset = 0): SandboxSnapshot {
  const base = PRESET_SCENARIOS[2];
  return {
    activeScenarioId: `${base.id}_${tag}`,
    activeScenarioName: `${base.name}_${tag}`,
    config: { ...base.config, maxCapacity: 18 + xOffset },
    nodes: base.nodes.map((n, idx) =>
      idx === 1 ? { ...n, x: n.x + xOffset } : { ...n },
    ),
  };
}

describe('Undo History Stack (20 steps max)', () => {
  it('enforces a strict 20-step cap and evicts oldest snapshots', () => {
    let stack: SandboxSnapshot[] = [];
    for (let i = 1; i <= 25; i++) {
      stack = pushHistory(stack, makeSnapshot(`step_${i}`, i));
    }

    expect(stack).toHaveLength(MAX_HISTORY_STEPS);
    expect(stack[0].activeScenarioId).toContain('step_6');
    expect(stack[stack.length - 1].activeScenarioId).toContain('step_25');
  });

  it('deep-clones snapshots and restores in LIFO order', () => {
    const original = makeSnapshot('initial', 0);
    let stack = pushHistory([], original);

    // 外部修改原对象不应污染历史栈
    original.nodes[0].x = 999;
    original.config.maxCapacity = 1;

    stack = pushHistory(stack, makeSnapshot('second', 15));

    const firstUndo = popHistory(stack);
    expect(firstUndo.restored?.activeScenarioId).toContain('second');
    expect(firstUndo.restored?.config.maxCapacity).toBe(33);

    const secondUndo = popHistory(firstUndo.nextStack);
    expect(secondUndo.restored?.activeScenarioId).toContain('initial');
    expect(secondUndo.restored?.nodes[0].x).toBe(500);
    expect(secondUndo.restored?.config.maxCapacity).toBe(18);

    const emptyUndo = popHistory(secondUndo.nextStack);
    expect(emptyUndo.restored).toBeNull();
    expect(emptyUndo.nextStack).toEqual([]);
  });

  it('detects whether node coordinates actually changed after drag', () => {
    expect(hasPositionChanged({ x: 100, y: 200 }, { x: 100, y: 200 })).toBe(false);
    expect(hasPositionChanged({ x: 100, y: 200 }, { x: 100.5, y: 200 })).toBe(true);
  });
});
