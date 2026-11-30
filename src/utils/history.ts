import type { VehicleConfig, VrpNode } from '../types/vrp';

export const MAX_HISTORY_STEPS = 20;

export interface SandboxSnapshot {
  nodes: VrpNode[];
  config: VehicleConfig;
  activeScenarioId: string;
  activeScenarioName: string;
}

export function cloneSnapshot(snapshot: SandboxSnapshot): SandboxSnapshot {
  return {
    nodes: snapshot.nodes.map((node) => ({ ...node })),
    config: { ...snapshot.config },
    activeScenarioId: snapshot.activeScenarioId,
    activeScenarioName: snapshot.activeScenarioName,
  };
}

/**
 * 压入一步历史快照，超过 maxSteps 时自动淘汰最早记录
 */
export function pushHistory(
  stack: readonly SandboxSnapshot[],
  snapshot: SandboxSnapshot,
  maxSteps = MAX_HISTORY_STEPS,
): SandboxSnapshot[] {
  const limit = Math.max(1, Math.floor(maxSteps));
  const next = [...stack, cloneSnapshot(snapshot)];
  if (next.length > limit) {
    return next.slice(next.length - limit);
  }
  return next;
}

/**
 * 弹出最近一步历史快照用于撤销
 */
export function popHistory(stack: readonly SandboxSnapshot[]): {
  nextStack: SandboxSnapshot[];
  restored: SandboxSnapshot | null;
} {
  if (stack.length === 0) {
    return { nextStack: [], restored: null };
  }
  const nextStack = stack.slice(0, stack.length - 1);
  const restored = cloneSnapshot(stack[stack.length - 1]);
  return { nextStack, restored };
}

export function hasPositionChanged(
  a: Pick<VrpNode, 'x' | 'y'>,
  b: Pick<VrpNode, 'x' | 'y'>,
  eps = 1e-4,
): boolean {
  return Math.abs(a.x - b.x) > eps || Math.abs(a.y - b.y) > eps;
}
