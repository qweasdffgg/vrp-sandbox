import { solveClarkeWright2Opt } from '../algorithms/clarkeWright2Opt';
import { solveNearestNeighbor } from '../algorithms/nearestNeighbor';
import type {
  AlgorithmType,
  VehicleConfig,
  VrpNode,
  VrpSolution,
} from '../types/vrp';

export type WorkerExecutionMode = 'concurrent' | 'sequential';

export interface VrpWorkerRequest {
  requestId?: string | number;
  nodes: VrpNode[];
  config: VehicleConfig;
  executionMode?: WorkerExecutionMode;
}

export interface VrpComparisonSummary {
  distanceSaved: number;
  distanceSavedPercent: number;
  costSaved: number;
  costSavedPercent: number;
  vehiclesSaved: number;
  loadRateDiff: number;
}

export interface VrpWorkerSuccessPayload {
  ok: true;
  requestId?: string | number;
  nearestNeighbor: VrpSolution;
  clarkeWright2Opt: VrpSolution;
  solutions: Record<AlgorithmType, VrpSolution>;
  comparison: VrpComparisonSummary;
  totalComputeTimeMs: number;
}

export interface VrpWorkerErrorPayload {
  ok: false;
  requestId?: string | number;
  error: string;
}

export type VrpWorkerResponse =
  | VrpWorkerSuccessPayload
  | VrpWorkerErrorPayload;

function buildComparisonSummary(
  nn: VrpSolution,
  cw: VrpSolution,
): VrpComparisonSummary {
  const distanceSaved = Number(
    (nn.metrics.totalDistance - cw.metrics.totalDistance).toFixed(4),
  );
  const distanceSavedPercent =
    nn.metrics.totalDistance > 0
      ? Number(((distanceSaved / nn.metrics.totalDistance) * 100).toFixed(2))
      : 0;

  const costSaved = Number(
    (nn.metrics.totalCost - cw.metrics.totalCost).toFixed(2),
  );
  const costSavedPercent =
    nn.metrics.totalCost > 0
      ? Number(((costSaved / nn.metrics.totalCost) * 100).toFixed(2))
      : 0;

  const vehiclesSaved = nn.metrics.vehiclesUsed - cw.metrics.vehiclesUsed;
  const loadRateDiff = Number(
    (cw.metrics.avgLoadRate - nn.metrics.avgLoadRate).toFixed(4),
  );

  return {
    distanceSaved,
    distanceSavedPercent,
    costSaved,
    costSavedPercent,
    vehiclesSaved,
    loadRateDiff,
  };
}

/**
 * 在后台或测试环境中统一求解并对比两种 VRP 算法（支持并发调度或顺序执行）
 */
export async function solveAndCompareVrp(
  nodes: VrpNode[],
  config: VehicleConfig,
  executionMode: WorkerExecutionMode = 'concurrent',
): Promise<Omit<VrpWorkerSuccessPayload, 'ok' | 'requestId'>> {
  const totalStart = performance.now();

  let nearestNeighbor: VrpSolution;
  let clarkeWright2Opt: VrpSolution;

  if (executionMode === 'sequential') {
    nearestNeighbor = solveNearestNeighbor(nodes, config);
    clarkeWright2Opt = solveClarkeWright2Opt(nodes, config);
  } else {
    const [nnResult, cwResult] = await Promise.all([
      Promise.resolve().then(() => solveNearestNeighbor(nodes, config)),
      Promise.resolve().then(() => solveClarkeWright2Opt(nodes, config)),
    ]);
    nearestNeighbor = nnResult;
    clarkeWright2Opt = cwResult;
  }

  const totalComputeTimeMs = Number(
    Math.max(0, performance.now() - totalStart).toFixed(3),
  );

  return {
    nearestNeighbor,
    clarkeWright2Opt,
    solutions: {
      nearest_neighbor: nearestNeighbor,
      clarke_wright_2opt: clarkeWright2Opt,
    },
    comparison: buildComparisonSummary(nearestNeighbor, clarkeWright2Opt),
    totalComputeTimeMs,
  };
}

interface WorkerGlobalScopeLike {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<VrpWorkerRequest>) => void,
  ) => void;
  postMessage: (message: VrpWorkerResponse) => void;
}

const maybeWorkerSelf = globalThis as unknown as Partial<WorkerGlobalScopeLike>;

// 仅在真实 Web Worker 上下文中注册消息监听，避免在 Node / Vitest 导入时出错
if (
  typeof window === 'undefined' &&
  typeof maybeWorkerSelf.addEventListener === 'function' &&
  typeof maybeWorkerSelf.postMessage === 'function'
) {
  maybeWorkerSelf.addEventListener('message', async (event) => {
    const payload = event.data;
    const requestId = payload?.requestId;

    try {
      const result = await solveAndCompareVrp(
        payload.nodes,
        payload.config,
        payload.executionMode ?? 'concurrent',
      );
      maybeWorkerSelf.postMessage?.({
        ok: true,
        requestId,
        ...result,
      });
    } catch (error) {
      maybeWorkerSelf.postMessage?.({
        ok: false,
        requestId,
        error:
          error instanceof Error ? error.message : 'VRP 后台求解执行失败',
      });
    }
  });
}
