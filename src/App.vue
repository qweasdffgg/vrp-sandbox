<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  toRaw,
  watch,
} from 'vue';
import {
  BarChart3,
  BookOpen,
  Compass,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  Truck,
} from 'lucide-vue-next';
import {
  getOptimizationShortLabel,
  solveClarkeWright2Opt,
} from './algorithms/clarkeWright2Opt';
import { solveNearestNeighbor } from './algorithms/nearestNeighbor';
import AlgorithmModal from './components/AlgorithmModal.vue';
import ControlPanel from './components/ControlPanel.vue';
import InsightBanner from './components/InsightBanner.vue';
import KpiDashboard from './components/KpiDashboard.vue';
import OnboardingTour from './components/OnboardingTour.vue';
import RouteTable from './components/RouteTable.vue';
import VrpCanvas from './components/VrpCanvas.vue';
import {
  PRESET_SCENARIOS,
  generateRandomScenario,
} from './presets/scenarios';
import type {
  OptimizationLevel,
  VehicleConfig,
  VrpNode,
  VrpSolution,
} from './types/vrp';
import type { CanvasViewMode } from './utils/export';
import {
  cloneSnapshot,
  hasPositionChanged,
  popHistory,
  pushHistory,
  type SandboxSnapshot,
} from './utils/history';
import {
  solveAndCompareVrp,
  type VrpWorkerRequest,
  type VrpWorkerResponse,
} from './workers/vrp.worker';

const ONBOARDING_STORAGE_KEY = 'vrp_sandbox_onboarding_seen_v1';

// 默认载入场景 3：多聚类工业园区配送
const DEFAULT_SCENARIO = PRESET_SCENARIOS[2];

function cloneNodes(list: readonly VrpNode[]): VrpNode[] {
  return list.map((n) => ({ ...toRaw(n) }));
}

function cloneConfig(cfg: VehicleConfig): VehicleConfig {
  return { ...toRaw(cfg) };
}

const activeScenarioId = ref<string>(DEFAULT_SCENARIO.id);
const activeScenarioName = ref<string>(DEFAULT_SCENARIO.name);
const nodes = ref<VrpNode[]>(cloneNodes(DEFAULT_SCENARIO.nodes));
const config = ref<VehicleConfig>(cloneConfig(DEFAULT_SCENARIO.config));

const optimizationLevel = ref<OptimizationLevel>('cw_2opt_ls');
const optimizationShortLabel = computed(() =>
  getOptimizationShortLabel(optimizationLevel.value),
);

const baselineSolution = ref<VrpSolution>(
  solveNearestNeighbor(nodes.value, config.value),
);
const optimizedSolution = ref<VrpSolution>(
  solveClarkeWright2Opt(nodes.value, config.value, {
    level: optimizationLevel.value,
  }),
);
const workerComputeTimeMs = ref<number>(
  Number(
    Math.max(
      0.1,
      baselineSolution.value.metrics.computeTimeMs +
        optimizedSolution.value.metrics.computeTimeMs,
    ).toFixed(3),
  ),
);
const isComputing = ref<boolean>(false);

const viewMode = ref<CanvasViewMode>('compare');
const selectedNodeId = ref<string | null>(null);
const selectedVehicleIndex = ref<number | null>(null);
const animating = ref<boolean>(false);
const animationSpeed = ref<number>(1);
const mobileTab = ref<'controls' | 'kpi' | 'table'>('controls');
const showAlgorithmModal = ref<boolean>(false);
const showOnboarding = ref<boolean>(false);
const randomSeed = ref<string>('2026');

// 20 步撤销 / 重做历史栈
const historyStack = ref<SandboxSnapshot[]>([]);
const redoStack = ref<SandboxSnapshot[]>([]);
let dragStartState: {
  snapshot: SandboxSnapshot;
  id: string;
  x: number;
  y: number;
} | null = null;
let lastEditBurstTime = 0;

const canvasDesktopRef = ref<InstanceType<typeof VrpCanvas> | null>(null);
const canvasMobileRef = ref<InstanceType<typeof VrpCanvas> | null>(null);

let vrpWorker: Worker | null = null;
let solveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let latestRequestId = 0;

const selectedNode = computed(
  () => nodes.value.find((n) => n.id === selectedNodeId.value) ?? null,
);

const activeCanvasSolution = computed<VrpSolution>(() =>
  viewMode.value === 'baseline'
    ? baselineSolution.value
    : optimizedSolution.value,
);

const activeBaselineOverlay = computed<VrpSolution | null>(() =>
  viewMode.value === 'compare' ? baselineSolution.value : null,
);

function captureSnapshot(): SandboxSnapshot {
  return cloneSnapshot({
    nodes: cloneNodes(nodes.value),
    config: cloneConfig(config.value),
    activeScenarioId: activeScenarioId.value,
    activeScenarioName: activeScenarioName.value,
  });
}

function recordUndoSnapshot(snapshot = captureSnapshot()) {
  historyStack.value = pushHistory(historyStack.value, snapshot);
  redoStack.value = [];
}

function recordBurstSnapshot() {
  const now = Date.now();
  if (now - lastEditBurstTime > 450) {
    recordUndoSnapshot();
  }
  lastEditBurstTime = now;
}

function applySnapshot(snapshot: SandboxSnapshot) {
  activeScenarioId.value = snapshot.activeScenarioId;
  activeScenarioName.value = snapshot.activeScenarioName;
  nodes.value = cloneNodes(snapshot.nodes);
  config.value = cloneConfig(snapshot.config);
  if (
    selectedNodeId.value &&
    !nodes.value.some((n) => n.id === selectedNodeId.value)
  ) {
    selectedNodeId.value = null;
  }
  selectedVehicleIndex.value = null;
}

function handleUndo() {
  const { nextStack, restored } = popHistory(historyStack.value);
  if (!restored) return;
  redoStack.value = pushHistory(redoStack.value, captureSnapshot());
  historyStack.value = nextStack;
  lastEditBurstTime = 0;
  applySnapshot(restored);
  scheduleSolve(true);
}

function handleRedo() {
  const { nextStack, restored } = popHistory(redoStack.value);
  if (!restored) return;
  historyStack.value = pushHistory(historyStack.value, captureSnapshot());
  redoStack.value = nextStack;
  lastEditBurstTime = 0;
  applySnapshot(restored);
  scheduleSolve(true);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
    return;
  }
  const key = event.key.toLowerCase();
  const isUndoKey = !event.shiftKey && key === 'z';
  const isRedoKey = (event.shiftKey && key === 'z') || (!event.shiftKey && key === 'y');

  if (isUndoKey && historyStack.value.length > 0) {
    event.preventDefault();
    handleUndo();
  } else if (isRedoKey && redoStack.value.length > 0) {
    event.preventDefault();
    handleRedo();
  }
}

watch(viewMode, () => {
  selectedVehicleIndex.value = null;
});

watch(
  () => activeCanvasSolution.value.routes.length,
  (len) => {
    if (len === 0 && animating.value) {
      animating.value = false;
    }
  },
);

function dispatchWorkerSolve() {
  const reqId = ++latestRequestId;
  const plainNodes = cloneNodes(nodes.value);
  const plainConfig = cloneConfig(config.value);
  const level = optimizationLevel.value;
  isComputing.value = true;

  if (vrpWorker) {
    const request: VrpWorkerRequest = {
      requestId: reqId,
      nodes: plainNodes,
      config: plainConfig,
      executionMode: 'concurrent',
      optimizationLevel: level,
    };
    vrpWorker.postMessage(request);
    return;
  }

  solveAndCompareVrp(plainNodes, plainConfig, 'concurrent', level)
    .then((res) => {
      if (reqId !== latestRequestId) return;
      baselineSolution.value = res.nearestNeighbor;
      optimizedSolution.value = res.clarkeWright2Opt;
      workerComputeTimeMs.value = res.totalComputeTimeMs;
      isComputing.value = false;
    })
    .catch(() => {
      if (reqId === latestRequestId) {
        isComputing.value = false;
      }
    });
}

function scheduleSolve(immediate = false) {
  if (solveDebounceTimer !== null) {
    clearTimeout(solveDebounceTimer);
    solveDebounceTimer = null;
  }

  if (immediate) {
    dispatchWorkerSolve();
    return;
  }

  // 节点拖拽与滑块拖动采用 150ms 防抖
  solveDebounceTimer = setTimeout(() => {
    solveDebounceTimer = null;
    dispatchWorkerSolve();
  }, 150);
}

onMounted(() => {
  try {
    if (localStorage.getItem(ONBOARDING_STORAGE_KEY) !== '1') {
      showOnboarding.value = true;
    }
  } catch {
    showOnboarding.value = false;
  }

  window.addEventListener('keydown', handleGlobalKeydown);

  if (typeof Worker !== 'undefined') {
    vrpWorker = new Worker(
      new URL('./workers/vrp.worker.ts', import.meta.url),
      { type: 'module' },
    );
    vrpWorker.onmessage = (event: MessageEvent<VrpWorkerResponse>) => {
      const payload = event.data;
      if (!payload || payload.requestId !== latestRequestId) return;
      isComputing.value = false;
      if (payload.ok) {
        baselineSolution.value = payload.nearestNeighbor;
        optimizedSolution.value = payload.clarkeWright2Opt;
        workerComputeTimeMs.value = payload.totalComputeTimeMs;
      }
    };
    vrpWorker.onerror = () => {
      isComputing.value = false;
    };
  }

  // 首屏同步计算已就绪，Worker 初始化后静默待命响应后续交互
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown);
  if (solveDebounceTimer !== null) {
    clearTimeout(solveDebounceTimer);
  }
  vrpWorker?.terminate();
  vrpWorker = null;
});

function handleUpdateOptimizationLevel(level: OptimizationLevel) {
  optimizationLevel.value = level;
  selectedVehicleIndex.value = null;
  scheduleSolve(true);
}

function handleDismissOnboarding() {
  showOnboarding.value = false;
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // 忽略隐私模式存储异常
  }
}

function handleSelectScenario(id: string) {
  const preset = PRESET_SCENARIOS.find((p) => p.id === id);
  if (!preset) return;
  recordUndoSnapshot();
  activeScenarioId.value = preset.id;
  activeScenarioName.value = preset.name;
  nodes.value = cloneNodes(preset.nodes);
  config.value = cloneConfig(preset.config);
  selectedNodeId.value = null;
  selectedVehicleIndex.value = null;
  scheduleSolve(true);
}

function handleGenerateRandom(payload: { customerCount: number; seed: string }) {
  recordUndoSnapshot();
  const normalizedSeed = payload.seed.trim() || '2026';
  randomSeed.value = normalizedSeed;
  const generated = generateRandomScenario({
    customerCount: payload.customerCount,
    seed: normalizedSeed,
  });
  activeScenarioId.value = generated.id;
  activeScenarioName.value = generated.name;
  nodes.value = cloneNodes(generated.nodes);
  config.value = cloneConfig(generated.config);
  selectedNodeId.value = null;
  selectedVehicleIndex.value = null;
  scheduleSolve(true);
}

function handleResetScenario() {
  const preset =
    PRESET_SCENARIOS.find((p) => p.id === activeScenarioId.value) ??
    DEFAULT_SCENARIO;
  handleSelectScenario(preset.id);
}

function handleUpdateConfig(nextConfig: VehicleConfig) {
  recordBurstSnapshot();
  config.value = nextConfig;
  scheduleSolve(false);
}

function handleAddNode(payload: { x: number; y: number; demand: number }) {
  recordUndoSnapshot();
  let maxNum = 0;
  for (const n of nodes.value) {
    const match = /^c(\d+)$/i.exec(n.id);
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  const nextId = `c${maxNum + 1}`;
  const newNode: VrpNode = {
    id: nextId,
    label: `客户 ${maxNum + 1}`,
    type: 'customer',
    x: payload.x,
    y: payload.y,
    demand: payload.demand,
  };
  nodes.value = [...nodes.value, newNode];
  selectedNodeId.value = nextId;
  scheduleSolve(false);
}

function handleNodeDragStart(payload: { id: string; x: number; y: number }) {
  dragStartState = {
    snapshot: captureSnapshot(),
    id: payload.id,
    x: payload.x,
    y: payload.y,
  };
}

function handleUpdateNodePosition(payload: { id: string; x: number; y: number }) {
  nodes.value = nodes.value.map((n) =>
    n.id === payload.id ? { ...n, x: payload.x, y: payload.y } : n,
  );
  scheduleSolve(false);
}

function handleNodeDragEnd(payload: { id: string; x: number; y: number }) {
  if (
    dragStartState &&
    dragStartState.id === payload.id &&
    hasPositionChanged(dragStartState, payload)
  ) {
    recordUndoSnapshot(dragStartState.snapshot);
  }
  dragStartState = null;
}

function handleUpdateNode(payload: {
  id: string;
  label?: string;
  demand?: number;
}) {
  recordBurstSnapshot();
  nodes.value = nodes.value.map((n) => {
    if (n.id !== payload.id) return n;
    return {
      ...n,
      label: payload.label !== undefined ? payload.label : n.label,
      demand:
        n.type === 'depot'
          ? 0
          : payload.demand !== undefined
            ? payload.demand
            : n.demand,
    };
  });
  scheduleSolve(false);
}

function handleDeleteNode(id: string) {
  recordUndoSnapshot();
  nodes.value = nodes.value.filter(
    (n) => !(n.id === id && n.type !== 'depot'),
  );
  if (selectedNodeId.value === id) {
    selectedNodeId.value = null;
  }
  scheduleSolve(false);
}

function handleSelectNodeById(id: string) {
  selectedNodeId.value = id;
  mobileTab.value = 'controls';
}

function handleResetAnimation() {
  animating.value = false;
  canvasDesktopRef.value?.resetAnimation();
  canvasMobileRef.value?.resetAnimation();
}

function handleImportScenario(payload: {
  nodes: VrpNode[];
  config?: Partial<VehicleConfig>;
  name?: string;
}) {
  recordUndoSnapshot();
  activeScenarioId.value = 'custom';
  activeScenarioName.value = payload.name ?? '导入算例';
  nodes.value = cloneNodes(payload.nodes);
  if (payload.config) {
    config.value = { ...config.value, ...payload.config };
  }
  selectedNodeId.value = null;
  selectedVehicleIndex.value = null;
  scheduleSolve(true);
}
</script>

<template>
  <div class="min-h-screen overflow-x-hidden bg-slate-100 text-slate-900">
    <!-- 顶部控制台导航栏 -->
    <header class="sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur-xs sm:px-4">
      <div class="mx-auto flex max-w-[1600px] items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs sm:h-9 sm:w-9">
            <Truck class="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h1 class="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                <span class="sm:hidden">智途 VRP</span>
                <span class="hidden sm:inline">智途 VRP · 物流配送调度控制台</span>
              </h1>
              <span class="hidden shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 sm:inline-flex">
                {{ activeScenarioName }}
              </span>
            </div>
            <p class="hidden text-[11px] text-slate-500 sm:block">
              Web Worker 后台异步求解 · 最近邻基准 vs {{ optimizationShortLabel }} 实时对比
            </p>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5 text-xs sm:gap-2">
          <span
            class="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 tabular-nums sm:gap-1.5 sm:px-2.5"
          >
            <Cpu
              :class="[
                'h-3.5 w-3.5 shrink-0',
                isComputing ? 'animate-spin text-indigo-600' : 'text-emerald-600',
              ]"
            />
            <span class="sm:hidden">
              {{ isComputing ? '...' : `${workerComputeTimeMs.toFixed(1)}ms` }}
            </span>
            <span class="hidden sm:inline">
              {{ isComputing ? '计算中...' : `Worker ${workerComputeTimeMs.toFixed(1)} ms` }}
            </span>
          </span>

          <button
            type="button"
            title="新手引导"
            aria-label="新手引导"
            @click="showOnboarding = true"
            class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 sm:px-2.5 sm:text-xs"
          >
            <Compass class="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <span class="hidden md:inline">新手引导</span>
          </button>

          <button
            type="button"
            @click="showAlgorithmModal = true"
            class="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 sm:gap-1.5 sm:px-3 sm:text-xs"
          >
            <BookOpen class="h-3.5 w-3.5 shrink-0" />
            <span>算法说明</span>
          </button>

          <a
            href="https://github.com/qweasdffgg/vrp-sandbox"
            target="_blank"
            rel="noopener noreferrer"
            title="GitHub 源码仓库"
            aria-label="查看 GitHub 源码"
            class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            <svg class="h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill-rule="evenodd"
                clip-rule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
              />
            </svg>
          </a>
        </div>
      </div>
    </header>

    <!-- 桌面端布局 (>= lg) -->
    <div class="mx-auto hidden max-w-[1600px] gap-4 p-4 lg:flex">
      <!-- 左侧参数控制栏 -->
      <aside class="w-80 shrink-0 xl:w-[340px]">
        <ControlPanel
          :presets="PRESET_SCENARIOS"
          :active-scenario-id="activeScenarioId"
          :config="config"
          :nodes="nodes"
          :selected-node="selectedNode"
          :unserved-clients="activeCanvasSolution.unservedClients"
          :random-seed="randomSeed"
          :optimization-level="optimizationLevel"
          :view-mode="viewMode"
          :animating="animating"
          :animation-speed="animationSpeed"
          :can-animate="activeCanvasSolution.routes.length > 0"
          @select-scenario="handleSelectScenario"
          @generate-random="handleGenerateRandom"
          @update:random-seed="randomSeed = $event"
          @update:optimization-level="handleUpdateOptimizationLevel"
          @reset-scenario="handleResetScenario"
          @update:config="handleUpdateConfig"
          @update:view-mode="viewMode = $event"
          @update:animating="animating = $event"
          @update:animation-speed="animationSpeed = $event"
          @reset-animation="handleResetAnimation"
          @update-node="handleUpdateNode"
          @delete-node="handleDeleteNode"
          @select-node-by-id="handleSelectNodeById"
        />
      </aside>

      <!-- 右侧主工作区：中间画布 + 右侧 KPI 看板 + 下方派车调度表 -->
      <main class="min-w-0 flex-1 space-y-4">
        <div class="grid grid-cols-12 gap-4">
          <!-- 中间核心结论条 + 主画布 -->
          <div class="col-span-12 space-y-2.5 xl:col-span-7">
            <InsightBanner
              :baseline-solution="baselineSolution"
              :optimized-solution="optimizedSolution"
              :unassigned-count="activeCanvasSolution.unassignedNodeIds.length"
              :can-undo="historyStack.length > 0"
              :undo-count="historyStack.length"
              :can-redo="redoStack.length > 0"
              :redo-count="redoStack.length"
              @undo="handleUndo"
              @redo="handleRedo"
              @restore-scenario="handleResetScenario"
            />

            <div class="h-[520px] xl:h-[560px]">
              <VrpCanvas
                ref="canvasDesktopRef"
                :nodes="nodes"
                :solution="activeCanvasSolution"
                :baseline-solution="activeBaselineOverlay"
                :compare-mode="viewMode === 'compare'"
                :optimization-short-label="optimizationShortLabel"
                :selected-node-id="selectedNodeId"
                :selected-vehicle-index="selectedVehicleIndex"
                :animating="animating"
                :animation-speed="animationSpeed"
                :distance-scale="config.distanceScale"
                :max-capacity="config.maxCapacity"
                @add-node="handleAddNode"
                @node-drag-start="handleNodeDragStart"
                @update-node-position="handleUpdateNodePosition"
                @node-drag-end="handleNodeDragEnd"
                @update-node="handleUpdateNode"
                @delete-node="handleDeleteNode"
                @select-node="selectedNodeId = $event?.id ?? null"
                @select-route="selectedVehicleIndex = $event"
              />
            </div>
          </div>

          <!-- 右侧 KPI 与 ECharts 对比看板 -->
          <div class="col-span-12 xl:col-span-5">
            <KpiDashboard
              :baseline-solution="baselineSolution"
              :optimized-solution="optimizedSolution"
              :config="config"
              :selected-vehicle-index="selectedVehicleIndex"
              :view-mode="viewMode"
              :optimization-short-label="optimizationShortLabel"
              @select-route="selectedVehicleIndex = $event"
            />
          </div>
        </div>

        <!-- 下方派车调度表 -->
        <RouteTable
          :solution="activeCanvasSolution"
          :nodes="nodes"
          :config="config"
          :scenario-name="activeScenarioName"
          :selected-vehicle-index="selectedVehicleIndex"
          :optimization-short-label="optimizationShortLabel"
          @select-route="selectedVehicleIndex = $event"
          @import-scenario="handleImportScenario"
        />
      </main>
    </div>

    <!-- 移动端布局 (< lg，适配 390px 宽屏：顶部固定画布 + 下方标签页) -->
    <div class="flex flex-col lg:hidden">
      <!-- 顶部固定画布区域 -->
      <div class="sticky top-[53px] z-20 space-y-2 border-b border-slate-200 bg-slate-100 px-3 pt-2 pb-2">
        <InsightBanner
          :baseline-solution="baselineSolution"
          :optimized-solution="optimizedSolution"
          :unassigned-count="activeCanvasSolution.unassignedNodeIds.length"
          :can-undo="historyStack.length > 0"
          :undo-count="historyStack.length"
          :can-redo="redoStack.length > 0"
          :redo-count="redoStack.length"
          @undo="handleUndo"
          @redo="handleRedo"
          @restore-scenario="handleResetScenario"
        />

        <div class="h-[310px] sm:h-[360px]">
          <VrpCanvas
            ref="canvasMobileRef"
            :nodes="nodes"
            :solution="activeCanvasSolution"
            :baseline-solution="activeBaselineOverlay"
            :compare-mode="viewMode === 'compare'"
            :optimization-short-label="optimizationShortLabel"
            :selected-node-id="selectedNodeId"
            :selected-vehicle-index="selectedVehicleIndex"
            :animating="animating"
            :animation-speed="animationSpeed"
            :distance-scale="config.distanceScale"
            :max-capacity="config.maxCapacity"
            @add-node="handleAddNode"
            @node-drag-start="handleNodeDragStart"
            @update-node-position="handleUpdateNodePosition"
            @node-drag-end="handleNodeDragEnd"
            @update-node="handleUpdateNode"
            @delete-node="handleDeleteNode"
            @select-node="selectedNodeId = $event?.id ?? null"
            @select-route="selectedVehicleIndex = $event"
          />
        </div>

        <!-- 移动端快捷视图与播放条 -->
        <div class="flex items-center justify-between gap-1.5">
          <div class="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            <button
              v-for="mode in (
                [
                  { id: 'optimized', label: '优化' },
                  { id: 'baseline', label: '基准' },
                  { id: 'compare', label: '对比' },
                ] as const
              )"
              :key="mode.id"
              type="button"
              @click="viewMode = mode.id"
              :class="[
                'rounded-md px-2.5 py-1 font-semibold transition',
                viewMode === mode.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600',
              ]"
            >
              {{ mode.label }}
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <select
              aria-label="移动端动画倍速"
              :value="animationSpeed"
              @change="
                animationSpeed = Number(
                  ($event.target as HTMLSelectElement).value,
                )
              "
              class="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-semibold text-slate-700 outline-none"
            >
              <option :value="0.5">0.5x</option>
              <option :value="1">1x</option>
              <option :value="2">2x</option>
              <option :value="3">3x</option>
            </select>

            <button
              type="button"
              title="重置巡航进度"
              @click="handleResetAnimation"
              class="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-50"
            >
              <RotateCcw class="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              :disabled="activeCanvasSolution.routes.length === 0"
              @click="animating = !animating"
              :class="[
                'inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white transition',
                activeCanvasSolution.routes.length === 0
                  ? 'cursor-not-allowed bg-slate-300 text-slate-500'
                  : animating
                    ? 'bg-amber-600'
                    : 'bg-indigo-600',
              ]"
            >
              <Pause v-if="animating" class="h-3 w-3 fill-current" />
              <Play v-else class="h-3 w-3 fill-current" />
              {{ animating ? '暂停' : '巡航' }}
            </button>
          </div>
        </div>
      </div>

      <!-- 标签页切换栏 -->
      <div class="grid grid-cols-3 border-b border-slate-200 bg-white px-2">
        <button
          type="button"
          @click="mobileTab = 'controls'"
          :class="[
            'flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition',
            mobileTab === 'controls'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500',
          ]"
        >
          <SlidersHorizontal class="h-3.5 w-3.5" />
          参数设置
          <span
            v-if="activeCanvasSolution.unassignedNodeIds.length > 0"
            class="h-2 w-2 rounded-full bg-rose-500"
          />
        </button>

        <button
          type="button"
          @click="mobileTab = 'kpi'"
          :class="[
            'flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition',
            mobileTab === 'kpi'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500',
          ]"
        >
          <BarChart3 class="h-3.5 w-3.5" />
          KPI 图表
        </button>

        <button
          type="button"
          @click="mobileTab = 'table'"
          :class="[
            'flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold transition',
            mobileTab === 'table'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500',
          ]"
        >
          <Table2 class="h-3.5 w-3.5" />
          派车表
        </button>
      </div>

      <!-- 标签页内容区 -->
      <div class="p-3 pb-6">
        <ControlPanel
          v-show="mobileTab === 'controls'"
          :presets="PRESET_SCENARIOS"
          :active-scenario-id="activeScenarioId"
          :config="config"
          :nodes="nodes"
          :selected-node="selectedNode"
          :unserved-clients="activeCanvasSolution.unservedClients"
          :random-seed="randomSeed"
          :optimization-level="optimizationLevel"
          :view-mode="viewMode"
          :animating="animating"
          :animation-speed="animationSpeed"
          :can-animate="activeCanvasSolution.routes.length > 0"
          :hide-view-and-animation-card="true"
          @select-scenario="handleSelectScenario"
          @generate-random="handleGenerateRandom"
          @update:random-seed="randomSeed = $event"
          @update:optimization-level="handleUpdateOptimizationLevel"
          @reset-scenario="handleResetScenario"
          @update:config="handleUpdateConfig"
          @update:view-mode="viewMode = $event"
          @update:animating="animating = $event"
          @update:animation-speed="animationSpeed = $event"
          @reset-animation="handleResetAnimation"
          @update-node="handleUpdateNode"
          @delete-node="handleDeleteNode"
          @select-node-by-id="handleSelectNodeById"
        />

        <KpiDashboard
          v-show="mobileTab === 'kpi'"
          :baseline-solution="baselineSolution"
          :optimized-solution="optimizedSolution"
          :config="config"
          :selected-vehicle-index="selectedVehicleIndex"
          :view-mode="viewMode"
          :optimization-short-label="optimizationShortLabel"
          @select-route="selectedVehicleIndex = $event"
        />

        <RouteTable
          v-show="mobileTab === 'table'"
          :solution="activeCanvasSolution"
          :nodes="nodes"
          :config="config"
          :scenario-name="activeScenarioName"
          :selected-vehicle-index="selectedVehicleIndex"
          :optimization-short-label="optimizationShortLabel"
          @select-route="selectedVehicleIndex = $event"
          @import-scenario="handleImportScenario"
        />
      </div>
    </div>

    <!-- 新手引导卡片 -->
    <OnboardingTour
      :open="showOnboarding"
      @close="handleDismissOnboarding"
      @complete="handleDismissOnboarding"
    />

    <!-- 算法说明弹窗 -->
    <AlgorithmModal
      :open="showAlgorithmModal"
      @close="showAlgorithmModal = false"
    />
  </div>
</template>
