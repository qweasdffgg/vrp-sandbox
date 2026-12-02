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
  Box,
  ExternalLink,
  Minus,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-vue-next';
import {
  getOptimizationShortLabel,
  solveClarkeWright2Opt,
} from './algorithms/clarkeWright2Opt';
import {
  DEFAULT_DETOUR_FACTOR,
  resolveDetourFactor,
} from './algorithms/distance';
import { solveNearestNeighbor } from './algorithms/nearestNeighbor';
import {
  DEFAULT_CAMERA,
  focusCameraOnNode,
  type CanvasCamera,
} from './canvas/renderer';
import AlgorithmModal from './components/AlgorithmModal.vue';
import ControlPanel from './components/ControlPanel.vue';
import DesktopViewportGuard from './components/DesktopViewportGuard.vue';
import InsightBanner from './components/InsightBanner.vue';
import KpiDashboard from './components/KpiDashboard.vue';
import OnboardingTour from './components/OnboardingTour.vue';
import TopToolbar from './components/TopToolbar.vue';
import VrpCanvas from './components/VrpCanvas.vue';
import {
  PRESET_SCENARIOS,
  generateRandomScenario,
} from './presets/scenarios';
import type {
  OptimizationLevel,
  VehicleConfig,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from './types/vrp';
import {
  PACK_SANDBOX_URL,
  downloadTextFile,
  exportRouteToPackJson,
  type CanvasViewMode,
} from './utils/export';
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

const QUICK_TIP_STORAGE_KEY = 'vrp_sandbox_quick_tip_dismissed_v1';
const MIN_DESKTOP_WIDTH = 1024;
const COMPACT_DESKTOP_MAX_WIDTH = 1440;
const VIEW_MODE_CYCLE: readonly CanvasViewMode[] = [
  'split',
  'compare',
  'optimized',
  'baseline',
];

// 默认载入场景 3：多聚类工业园区配送
const DEFAULT_SCENARIO = PRESET_SCENARIOS[2];

function cloneNodes(list: readonly VrpNode[]): VrpNode[] {
  return list.map((n) => ({ ...toRaw(n) }));
}

function cloneConfig(cfg: VehicleConfig): VehicleConfig {
  return { ...toRaw(cfg) };
}

const viewportWidth = ref<number>(
  typeof window !== 'undefined' ? window.innerWidth : 1440,
);
const isDesktopViewportSupported = computed(
  () => viewportWidth.value >= MIN_DESKTOP_WIDTH,
);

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

// 桌面工作台默认以「左右分屏同步对比」开启
const viewMode = ref<CanvasViewMode>('split');
const sharedCamera = ref<CanvasCamera>({ ...DEFAULT_CAMERA });
const rightPanelCollapsed = ref<boolean>(false);
const leftPanelManualCollapsed = ref<boolean>(false);
const leftDrawerOpen = ref<boolean>(false);
const isDrawerSliderDragging = ref<boolean>(false);
const showNodeIds = ref<boolean>(false);
const altPeekBaseline = ref<boolean>(false);
const showQuickTip = ref<boolean>(true);

const isCompactDesktop = computed(
  () =>
    viewportWidth.value >= MIN_DESKTOP_WIDTH &&
    viewportWidth.value <= COMPACT_DESKTOP_MAX_WIDTH,
);
const isDualCompareMode = computed(
  () => viewMode.value === 'split' || viewMode.value === 'compare',
);
const useFloatingLeftDrawer = computed(
  () => isCompactDesktop.value && isDualCompareMode.value,
);
const showDockedLeftPanel = computed(
  () => !useFloatingLeftDrawer.value && !leftPanelManualCollapsed.value,
);
const isLeftPanelOpen = computed(() =>
  useFloatingLeftDrawer.value
    ? leftDrawerOpen.value
    : !leftPanelManualCollapsed.value,
);
const detourFactor = computed(() =>
  resolveDetourFactor(config.value.detourFactor, DEFAULT_DETOUR_FACTOR),
);

const selectedNodeId = ref<string | null>(null);
const locatedNodeId = ref<string | null>(null);
const selectedRouteTarget = ref<{
  scheme: 'optimized' | 'baseline';
  vehicleIndex: number;
} | null>(null);
const hoveredRouteTarget = ref<{
  scheme: 'optimized' | 'baseline';
  vehicleIndex: number;
} | null>(null);

const animating = ref<boolean>(false);
const animationSpeed = ref<number>(1);
const showAlgorithmModal = ref<boolean>(false);
const showOnboarding = ref<boolean>(false);
const randomSeed = ref<string>('2026');
const ioNotice = ref<{ type: 'success' | 'error'; text: string } | null>(null);
const packExportToast = ref<{
  filename: string;
  vehicleNumber: number;
  skuCount: number;
  totalPieces: number;
} | null>(null);

// 空格键状态：按住+左键拖拽平移，轻按立即运行重算
const spaceKeyDown = ref<boolean>(false);
let spacePanUsed = false;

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

const canvasSplitBaselineRef = ref<InstanceType<typeof VrpCanvas> | null>(null);
const canvasSplitOptimizedRef = ref<InstanceType<typeof VrpCanvas> | null>(null);
const canvasSingleRef = ref<InstanceType<typeof VrpCanvas> | null>(null);
const workbenchRef = ref<HTMLDivElement | null>(null);

let vrpWorker: Worker | null = null;
let solveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let locatePulseTimer: ReturnType<typeof setTimeout> | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let packToastTimer: ReturnType<typeof setTimeout> | null = null;
let latestRequestId = 0;

const customerCount = computed(
  () => nodes.value.filter((n) => n.type === 'customer').length,
);

const selectedNode = computed(
  () => nodes.value.find((n) => n.id === selectedNodeId.value) ?? null,
);

const splitEditorDockBottom = computed(() => {
  if (!selectedNode.value) return false;
  const relY =
    (selectedNode.value.y - sharedCamera.value.centerY) *
    sharedCamera.value.zoom;
  return relY < -300;
});

const activeSingleSolution = computed<VrpSolution>(() =>
  viewMode.value === 'baseline'
    ? baselineSolution.value
    : optimizedSolution.value,
);

const activeBaselineOverlay = computed<VrpSolution | null>(() =>
  viewMode.value === 'compare' ? baselineSolution.value : null,
);

const zoomPercent = computed(() => Math.round(sharedCamera.value.zoom * 100));

const isDefaultCamera = computed(
  () =>
    Math.abs(sharedCamera.value.zoom - 1) < 0.01 &&
    Math.abs(sharedCamera.value.centerX - 500) < 0.5 &&
    Math.abs(sharedCamera.value.centerY - 500) < 0.5,
);

const canAnimate = computed(() =>
  viewMode.value === 'split'
    ? optimizedSolution.value.routes.length > 0 ||
      baselineSolution.value.routes.length > 0
    : activeSingleSolution.value.routes.length > 0,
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
  selectedRouteTarget.value = null;
  hoveredRouteTarget.value = null;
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

function handleResetCamera() {
  sharedCamera.value = { ...DEFAULT_CAMERA };
  locatedNodeId.value = null;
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
  if (!isDesktopViewportSupported.value) return;
  if (
    isEditableTarget(event.target) ||
    isEditableTarget(document.activeElement)
  ) {
    if (event.key === 'Escape' || event.code === 'Escape') {
      event.preventDefault();
      if (event.target instanceof HTMLElement) {
        event.target.blur();
      }
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      workbenchRef.value?.focus({ preventScroll: true });
    }
    return;
  }

  const key = event.key.toLowerCase();

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const isUndoKey = !event.shiftKey && key === 'z';
    const isRedoKey =
      (event.shiftKey && key === 'z') || (!event.shiftKey && key === 'y');

    if (isUndoKey && historyStack.value.length > 0) {
      event.preventDefault();
      handleUndo();
    } else if (isRedoKey && redoStack.value.length > 0) {
      event.preventDefault();
      handleRedo();
    }
    return;
  }

  // 叠层模式下按住 Alt 键临时透视基准路线（已通过上方 isEditableTarget 隔离输入框）
  if (
    !showAlgorithmModal.value &&
    viewMode.value === 'compare' &&
    (event.key === 'Alt' ||
      event.code === 'AltLeft' ||
      event.code === 'AltRight')
  ) {
    event.preventDefault();
    altPeekBaseline.value = true;
    return;
  }

  if (showAlgorithmModal.value || event.altKey) return;

  // Escape：关闭临时展开的参数抽屉
  if (event.key === 'Escape' && leftDrawerOpen.value) {
    event.preventDefault();
    leftDrawerOpen.value = false;
    return;
  }

  // Tab：在左右分屏 / 叠层对比 / 单图优化 / 单图基准间快速循环切换
  if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    handleCycleViewMode();
    return;
  }

  // R：复位画布视角
  if (key === 'r' && !event.shiftKey) {
    event.preventDefault();
    handleResetCamera();
    return;
  }

  // Delete / Backspace：删除当前选中客户点
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (selectedNode.value && selectedNode.value.type === 'customer') {
      event.preventDefault();
      handleDeleteNode(selectedNode.value.id);
    }
    return;
  }

  // Space：按住+左键拖拽平移，轻按立即运行/重算
  if (event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) {
      spaceKeyDown.value = true;
      spacePanUsed = false;
    }
  }
}

function handleGlobalKeyup(event: KeyboardEvent) {
  if (
    event.key === 'Alt' ||
    event.code === 'AltLeft' ||
    event.code === 'AltRight' ||
    !event.altKey
  ) {
    if (altPeekBaseline.value) {
      altPeekBaseline.value = false;
    }
  }
  if (event.code !== 'Space') return;
  if (!spaceKeyDown.value) return;
  spaceKeyDown.value = false;
  if (
    !spacePanUsed &&
    isDesktopViewportSupported.value &&
    !showAlgorithmModal.value &&
    !isEditableTarget(event.target) &&
    !isEditableTarget(document.activeElement)
  ) {
    scheduleSolve(true);
  }
  spacePanUsed = false;
}

function handleWindowBlur() {
  spaceKeyDown.value = false;
  spacePanUsed = false;
  altPeekBaseline.value = false;
  isDrawerSliderDragging.value = false;
}

function handleVisibilityChange() {
  if (document.hidden) {
    handleWindowBlur();
  }
}

function handleWindowResize() {
  viewportWidth.value = window.innerWidth;
}

watch(useFloatingLeftDrawer, (floating) => {
  if (!floating) {
    leftDrawerOpen.value = false;
    isDrawerSliderDragging.value = false;
  }
});

watch(leftDrawerOpen, (open) => {
  if (!open) {
    isDrawerSliderDragging.value = false;
  }
});

watch(viewMode, () => {
  selectedRouteTarget.value = null;
  hoveredRouteTarget.value = null;
  altPeekBaseline.value = false;
});

function handleToggleLeftPanel() {
  if (useFloatingLeftDrawer.value) {
    leftDrawerOpen.value = !leftDrawerOpen.value;
  } else {
    leftPanelManualCollapsed.value = !leftPanelManualCollapsed.value;
  }
}

function handleCycleViewMode() {
  const idx = VIEW_MODE_CYCLE.indexOf(viewMode.value);
  const nextIdx = (idx + 1) % VIEW_MODE_CYCLE.length;
  viewMode.value = VIEW_MODE_CYCLE[nextIdx];
}

watch(canAnimate, (available) => {
  if (!available && animating.value) {
    animating.value = false;
  }
});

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
  // 首屏彻底移除阻断式引导弹窗；仅恢复右下角单行快捷提示的本地关闭记忆
  try {
    if (localStorage.getItem(QUICK_TIP_STORAGE_KEY) === '1') {
      showQuickTip.value = false;
    }
  } catch {
    showQuickTip.value = true;
  }

  window.addEventListener('resize', handleWindowResize);
  document.addEventListener('keydown', handleGlobalKeydown, true);
  window.addEventListener('keyup', handleGlobalKeyup);
  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('visibilitychange', handleVisibilityChange);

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
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleWindowResize);
  document.removeEventListener('keydown', handleGlobalKeydown, true);
  window.removeEventListener('keyup', handleGlobalKeyup);
  window.removeEventListener('blur', handleWindowBlur);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  if (solveDebounceTimer !== null) {
    clearTimeout(solveDebounceTimer);
  }
  if (locatePulseTimer !== null) {
    clearTimeout(locatePulseTimer);
  }
  if (noticeTimer !== null) {
    clearTimeout(noticeTimer);
  }
  if (packToastTimer !== null) {
    clearTimeout(packToastTimer);
  }
  vrpWorker?.terminate();
  vrpWorker = null;
});

function handleDismissOnboarding() {
  showOnboarding.value = false;
}

function handleDismissQuickTip() {
  showQuickTip.value = false;
  try {
    localStorage.setItem(QUICK_TIP_STORAGE_KEY, '1');
  } catch {
    // 忽略隐私模式存储异常
  }
}

function handleIoNotice(notice: { type: 'success' | 'error'; text: string }) {
  ioNotice.value = notice;
  if (noticeTimer !== null) {
    clearTimeout(noticeTimer);
  }
  noticeTimer = setTimeout(() => {
    ioNotice.value = null;
    noticeTimer = null;
  }, 4500);
}

function dismissPackExportToast() {
  packExportToast.value = null;
  if (packToastTimer !== null) {
    clearTimeout(packToastTimer);
    packToastTimer = null;
  }
}

function handleExportRoutePack(route: VehicleRoute) {
  const exported = exportRouteToPackJson(route, nodes.value, config.value);
  if (exported.payload.skus.length === 0) {
    handleIoNotice({
      type: 'error',
      text: '该车次暂无有效客户货物可导出',
    });
    return;
  }

  downloadTextFile(
    exported.filename,
    exported.json,
    'application/json;charset=utf-8;',
  );

  packExportToast.value = {
    filename: exported.filename,
    vehicleNumber: route.vehicleIndex + 1,
    skuCount: exported.payload.skus.length,
    totalPieces: exported.totalPieces,
  };
  if (packToastTimer !== null) {
    clearTimeout(packToastTimer);
  }
  packToastTimer = setTimeout(() => {
    packExportToast.value = null;
    packToastTimer = null;
  }, 8500);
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
  locatedNodeId.value = null;
  selectedRouteTarget.value = null;
  hoveredRouteTarget.value = null;
  sharedCamera.value = { ...DEFAULT_CAMERA };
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
  locatedNodeId.value = null;
  selectedRouteTarget.value = null;
  hoveredRouteTarget.value = null;
  sharedCamera.value = { ...DEFAULT_CAMERA };
  scheduleSolve(true);
}

function handleResetScenario() {
  const preset =
    PRESET_SCENARIOS.find((p) => p.id === activeScenarioId.value) ??
    DEFAULT_SCENARIO;
  handleSelectScenario(preset.id);
}

function handleUpdateOptimizationLevel(level: OptimizationLevel) {
  optimizationLevel.value = level;
  selectedRouteTarget.value = null;
  hoveredRouteTarget.value = null;
  scheduleSolve(true);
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

function stepSelectedNodeDemand(delta: number) {
  if (!selectedNode.value || selectedNode.value.type !== 'customer') return;
  const next = Math.max(
    0,
    Math.round((selectedNode.value.demand + delta) * 10) / 10,
  );
  handleUpdateNode({ id: selectedNode.value.id, demand: next });
}

function handleDeleteNode(id: string) {
  recordUndoSnapshot();
  nodes.value = nodes.value.filter(
    (n) => !(n.id === id && n.type !== 'depot'),
  );
  if (selectedNodeId.value === id) {
    selectedNodeId.value = null;
  }
  if (locatedNodeId.value === id) {
    locatedNodeId.value = null;
  }
  scheduleSolve(false);
}

function handleLocateNode(id: string) {
  const target = nodes.value.find((n) => n.id === id);
  if (!target) return;
  selectedNodeId.value = target.id;
  locatedNodeId.value = target.id;
  sharedCamera.value = focusCameraOnNode(target, sharedCamera.value.zoom);

  if (locatePulseTimer !== null) {
    clearTimeout(locatePulseTimer);
  }
  locatePulseTimer = setTimeout(() => {
    locatedNodeId.value = null;
    locatePulseTimer = null;
  }, 2800);
}

function handleResetAnimation() {
  animating.value = false;
  canvasSplitBaselineRef.value?.resetAnimation();
  canvasSplitOptimizedRef.value?.resetAnimation();
  canvasSingleRef.value?.resetAnimation();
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
  locatedNodeId.value = null;
  selectedRouteTarget.value = null;
  hoveredRouteTarget.value = null;
  sharedCamera.value = { ...DEFAULT_CAMERA };
  scheduleSolve(true);
}
</script>

<template>
  <!-- 窄屏守卫：视口宽度 < 1024px 时全屏提示桌面端大屏使用 -->
  <DesktopViewportGuard
    v-if="!isDesktopViewportSupported"
    :viewport-width="viewportWidth"
  />

  <!-- 100vh 锁定暗色高密度桌面工作台（无整页滚动） -->
  <div
    v-else
    ref="workbenchRef"
    tabindex="-1"
    data-testid="desktop-workbench"
    class="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100 outline-none"
  >
    <!-- 顶部单行紧凑工具栏 -->
    <TopToolbar
      :presets="PRESET_SCENARIOS"
      :active-scenario-id="activeScenarioId"
      :active-scenario-name="activeScenarioName"
      :customer-count="customerCount"
      :optimization-level="optimizationLevel"
      :view-mode="viewMode"
      :is-computing="isComputing"
      :worker-compute-time-ms="workerComputeTimeMs"
      :animating="animating"
      :animation-speed="animationSpeed"
      :can-animate="canAnimate"
      :can-undo="historyStack.length > 0"
      :undo-count="historyStack.length"
      :can-redo="redoStack.length > 0"
      :redo-count="redoStack.length"
      :left-panel-open="isLeftPanelOpen"
      :right-panel-collapsed="rightPanelCollapsed"
      :nodes="nodes"
      :config="config"
      :export-solution="activeSingleSolution"
      @select-scenario="handleSelectScenario"
      @reset-scenario="handleResetScenario"
      @update:optimization-level="handleUpdateOptimizationLevel"
      @update:view-mode="viewMode = $event"
      @run-solve="scheduleSolve(true)"
      @update:animating="animating = $event"
      @update:animation-speed="animationSpeed = $event"
      @reset-animation="handleResetAnimation"
      @undo="handleUndo"
      @redo="handleRedo"
      @import-scenario="handleImportScenario"
      @io-notice="handleIoNotice"
      @open-algorithm-modal="showAlgorithmModal = true"
      @open-onboarding="showOnboarding = true"
      @toggle-left-panel="handleToggleLeftPanel"
      @toggle-right-panel="rightPanelCollapsed = !rightPanelCollapsed"
    />

    <!-- 三栏工作台主体（各自独立局部滚动，画布零滚动） -->
    <div class="relative flex min-h-0 flex-1 overflow-hidden">
      <!-- 左侧固定参数与绘图控制栏（宽屏 >1440px 或单图模式下停靠） -->
      <aside
        v-if="showDockedLeftPanel"
        data-testid="left-docked-panel"
        class="workbench-scroll h-full w-[300px] shrink-0 overflow-y-auto border-r border-slate-800 bg-slate-900/65 p-3"
      >
        <ControlPanel
          :config="config"
          :nodes="nodes"
          :selected-node="selectedNode"
          :random-seed="randomSeed"
          @generate-random="handleGenerateRandom"
          @update:random-seed="randomSeed = $event"
          @update:config="handleUpdateConfig"
          @update-node="handleUpdateNode"
          @delete-node="handleDeleteNode"
        />
      </aside>

      <!-- 1024~1440px 紧凑屏双算法对比模式：悬浮参数抽屉与遮罩 -->
      <div
        v-if="useFloatingLeftDrawer && leftDrawerOpen"
        class="absolute inset-0 z-30 flex"
      >
        <aside
          data-testid="left-drawer-overlay"
          :class="[
            'workbench-scroll relative z-10 flex h-full w-[300px] shrink-0 flex-col border-r border-slate-700 transition-opacity duration-150',
            isDrawerSliderDragging
              ? 'bg-slate-900/45 opacity-55 shadow-lg'
              : 'bg-slate-900/98 opacity-100 shadow-2xl',
          ]"
        >
          <div
            class="flex shrink-0 items-center justify-between border-b border-slate-800 px-3 py-2 text-xs"
          >
            <span class="flex items-center gap-1.5 font-bold text-slate-100">
              <SlidersHorizontal class="h-3.5 w-3.5 text-indigo-400" />
              参数与约束面板
            </span>
            <button
              type="button"
              aria-label="收起参数面板"
              @click="leftDrawerOpen = false"
              class="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              <X class="h-4 w-4" />
            </button>
          </div>
          <div class="workbench-scroll flex-1 overflow-y-auto p-2.5">
            <ControlPanel
              :config="config"
              :nodes="nodes"
              :selected-node="selectedNode"
              :random-seed="randomSeed"
              @generate-random="handleGenerateRandom"
              @update:random-seed="randomSeed = $event"
              @update:config="handleUpdateConfig"
              @update-node="handleUpdateNode"
              @delete-node="handleDeleteNode"
              @slider-drag-change="isDrawerSliderDragging = $event"
            />
          </div>
        </aside>
        <div
          :class="[
            'flex-1 transition-colors duration-150',
            isDrawerSliderDragging
              ? 'bg-transparent'
              : 'bg-slate-950/45 backdrop-blur-[1px]',
          ]"
          @click="leftDrawerOpen = false"
        />
      </div>

      <!-- 中央自适应主画布工作区 -->
      <main
        data-testid="center-canvas-workspace"
        :class="[
          'flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden bg-slate-950',
          useFloatingLeftDrawer ? 'p-2' : 'p-3',
        ]"
      >
        <InsightBanner
          :baseline-solution="baselineSolution"
          :optimized-solution="optimizedSolution"
          :unassigned-count="
            viewMode === 'baseline'
              ? baselineSolution.unassignedNodeIds.length
              : optimizedSolution.unassignedNodeIds.length
          "
          :view-mode="viewMode"
          :zoom-percent="zoomPercent"
          :is-default-camera="isDefaultCamera"
          :io-notice="ioNotice"
          @reset-camera="handleResetCamera"
          @dismiss-notice="ioNotice = null"
          @cycle-view-mode="handleCycleViewMode"
          @update:view-mode="viewMode = $event"
        />

        <!-- 主画布舞台（绝对定位悬浮编辑条不占文档流高度，彻底消除 43px 跳动） -->
        <div class="relative min-h-0 flex-1 overflow-hidden">
          <!-- 分屏模式下的共用绝对定位悬浮节点编辑条 -->
          <div
            v-if="viewMode === 'split' && selectedNode"
            data-testid="inline-node-editor"
            @mousedown.stop
            @dblclick.stop
            @wheel.stop
            :class="[
              'absolute left-1/2 z-30 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center justify-between gap-2 rounded-xl border border-indigo-500/50 bg-slate-900/95 px-3 py-1.5 text-[11px] shadow-2xl backdrop-blur-md',
              splitEditorDockBottom ? 'bottom-9' : 'top-10',
            ]"
          >
            <div class="flex min-w-0 items-center gap-2">
              <span
                :class="[
                  'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold',
                  selectedNode.type === 'depot'
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                    : 'bg-indigo-600 text-white',
                ]"
              >
                {{ selectedNode.id }}
              </span>
              <input
                type="text"
                aria-label="就地编辑节点名称"
                :value="selectedNode.label"
                @input="
                  handleUpdateNode({
                    id: selectedNode.id,
                    label: ($event.target as HTMLInputElement).value,
                  })
                "
                class="w-32 min-w-0 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] font-semibold text-slate-100 outline-none focus:border-indigo-400"
              />
              <span class="shrink-0 font-mono text-[10px] tabular-nums text-slate-300">
                ({{ selectedNode.x.toFixed(0) }}, {{ selectedNode.y.toFixed(0) }})
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-2">
              <template v-if="selectedNode.type === 'customer'">
                <span class="text-[10px] whitespace-nowrap text-slate-300">需求 (t)</span>
                <div class="inline-flex items-center overflow-hidden rounded border border-slate-700 bg-slate-950">
                  <button
                    type="button"
                    aria-label="减少需求"
                    @click="stepSelectedNodeDemand(-0.5)"
                    class="px-1.5 py-0.5 text-slate-300 transition hover:bg-slate-800"
                  >
                    <Minus class="h-3 w-3" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    max="200"
                    step="0.5"
                    aria-label="就地编辑客户需求"
                    :value="selectedNode.demand"
                    @input="
                      handleUpdateNode({
                        id: selectedNode.id,
                        demand: Math.max(
                          0,
                          Math.round(
                            (Number(($event.target as HTMLInputElement).value) || 0) * 10,
                          ) / 10,
                        ),
                      })
                    "
                    class="w-12 border-x border-slate-700 bg-slate-950 py-0.5 text-center text-[11px] font-bold tabular-nums text-slate-100 outline-none"
                  />
                  <button
                    type="button"
                    aria-label="增加需求"
                    @click="stepSelectedNodeDemand(0.5)"
                    class="px-1.5 py-0.5 text-slate-300 transition hover:bg-slate-800"
                  >
                    <Plus class="h-3 w-3" />
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="inline-delete-node"
                  aria-label="删除选中客户"
                  @click="handleDeleteNode(selectedNode.id)"
                  class="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-rose-300 transition hover:bg-rose-500/25"
                >
                  <Trash2 class="h-3 w-3" />
                  <span>删除 (Del)</span>
                </button>
              </template>

              <span v-else class="text-[10px] font-medium whitespace-nowrap text-amber-300">
                中心仓需求固定 0t（可拖拽调整位置）
              </span>

              <button
                type="button"
                aria-label="关闭节点编辑"
                @click="selectedNodeId = null"
                class="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
              >
                <X class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <!-- 左右分屏同步缩放/平移对比 -->
          <div
            v-if="viewMode === 'split'"
            data-testid="split-canvas-grid"
            class="grid h-full grid-cols-2 gap-2.5 overflow-hidden"
          >
            <VrpCanvas
              ref="canvasSplitBaselineRef"
              pane-title="基准 ·"
              :nodes="nodes"
              :solution="baselineSolution"
              :compare-mode="false"
              :optimization-short-label="optimizationShortLabel"
              :camera="sharedCamera"
              :space-pan-active="spaceKeyDown"
              :selected-node-id="selectedNodeId"
              :located-node-id="locatedNodeId"
              :selected-vehicle-index="
                selectedRouteTarget?.scheme === 'baseline'
                  ? selectedRouteTarget.vehicleIndex
                  : null
              "
              :hovered-vehicle-index="
                hoveredRouteTarget?.scheme === 'baseline'
                  ? hoveredRouteTarget.vehicleIndex
                  : null
              "
              :animating="animating"
              :animation-speed="animationSpeed"
              :distance-scale="config.distanceScale"
              :detour-factor="detourFactor"
              :max-capacity="config.maxCapacity"
              :show-inline-editor="false"
              :show-node-ids="showNodeIds"
              @update:camera="sharedCamera = $event"
              @reset-camera="handleResetCamera"
              @space-pan-used="spacePanUsed = true"
              @update:show-node-ids="showNodeIds = $event"
              @add-node="handleAddNode"
              @node-drag-start="handleNodeDragStart"
              @update-node-position="handleUpdateNodePosition"
              @node-drag-end="handleNodeDragEnd"
              @update-node="handleUpdateNode"
              @delete-node="handleDeleteNode"
              @select-node="selectedNodeId = $event?.id ?? null"
              @select-route="
                selectedRouteTarget =
                  $event === null ? null : { scheme: 'baseline', vehicleIndex: $event }
              "
              @hover-route="
                hoveredRouteTarget =
                  $event === null ? null : { scheme: 'baseline', vehicleIndex: $event }
              "
            />

            <VrpCanvas
              ref="canvasSplitOptimizedRef"
              pane-title="优化 ·"
              :nodes="nodes"
              :solution="optimizedSolution"
              :compare-mode="false"
              :optimization-short-label="optimizationShortLabel"
              :camera="sharedCamera"
              :space-pan-active="spaceKeyDown"
              :selected-node-id="selectedNodeId"
              :located-node-id="locatedNodeId"
              :selected-vehicle-index="
                selectedRouteTarget?.scheme === 'optimized'
                  ? selectedRouteTarget.vehicleIndex
                  : null
              "
              :hovered-vehicle-index="
                hoveredRouteTarget?.scheme === 'optimized'
                  ? hoveredRouteTarget.vehicleIndex
                  : null
              "
              :animating="animating"
              :animation-speed="animationSpeed"
              :distance-scale="config.distanceScale"
              :detour-factor="detourFactor"
              :max-capacity="config.maxCapacity"
              :show-inline-editor="false"
              :show-node-ids="showNodeIds"
              @update:camera="sharedCamera = $event"
              @reset-camera="handleResetCamera"
              @space-pan-used="spacePanUsed = true"
              @update:show-node-ids="showNodeIds = $event"
              @add-node="handleAddNode"
              @node-drag-start="handleNodeDragStart"
              @update-node-position="handleUpdateNodePosition"
              @node-drag-end="handleNodeDragEnd"
              @update-node="handleUpdateNode"
              @delete-node="handleDeleteNode"
              @select-node="selectedNodeId = $event?.id ?? null"
              @select-route="
                selectedRouteTarget =
                  $event === null ? null : { scheme: 'optimized', vehicleIndex: $event }
              "
              @hover-route="
                hoveredRouteTarget =
                  $event === null ? null : { scheme: 'optimized', vehicleIndex: $event }
              "
            />
          </div>

          <!-- 单画布模式（叠加对比 / 仅优化 / 仅基准） -->
          <VrpCanvas
            v-else
            ref="canvasSingleRef"
            :nodes="nodes"
            :solution="activeSingleSolution"
            :baseline-solution="activeBaselineOverlay"
            :compare-mode="viewMode === 'compare'"
            :optimization-short-label="optimizationShortLabel"
            :camera="sharedCamera"
            :space-pan-active="spaceKeyDown"
            :selected-node-id="selectedNodeId"
            :located-node-id="locatedNodeId"
            :selected-vehicle-index="
              selectedRouteTarget?.scheme ===
              (viewMode === 'baseline' ? 'baseline' : 'optimized')
                ? selectedRouteTarget.vehicleIndex
                : null
            "
            :hovered-vehicle-index="
              hoveredRouteTarget?.scheme ===
              (viewMode === 'baseline' ? 'baseline' : 'optimized')
                ? hoveredRouteTarget.vehicleIndex
                : null
            "
            :animating="animating"
            :animation-speed="animationSpeed"
            :distance-scale="config.distanceScale"
            :detour-factor="detourFactor"
            :max-capacity="config.maxCapacity"
            :show-node-ids="showNodeIds"
            :alt-peek-baseline="altPeekBaseline"
            @update:camera="sharedCamera = $event"
            @reset-camera="handleResetCamera"
            @space-pan-used="spacePanUsed = true"
            @update:show-node-ids="showNodeIds = $event"
            @add-node="handleAddNode"
            @node-drag-start="handleNodeDragStart"
            @update-node-position="handleUpdateNodePosition"
            @node-drag-end="handleNodeDragEnd"
            @update-node="handleUpdateNode"
            @delete-node="handleDeleteNode"
            @select-node="selectedNodeId = $event?.id ?? null"
            @select-route="
              selectedRouteTarget =
                $event === null
                  ? null
                  : {
                      scheme: viewMode === 'baseline' ? 'baseline' : 'optimized',
                      vehicleIndex: $event,
                    }
            "
            @hover-route="
              hoveredRouteTarget =
                $event === null
                  ? null
                  : {
                      scheme: viewMode === 'baseline' ? 'baseline' : 'optimized',
                      vehicleIndex: $event,
                    }
            "
          />
        </div>
      </main>

      <!-- 右侧 KPI、告警诊断与车次联动栏（紧凑双算法对比模式自适应 22vw 保证双画布 >= 75%，宽屏固定 360px） -->
      <aside
        v-if="!rightPanelCollapsed"
        data-testid="right-diagnostic-panel"
        :class="[
          'workbench-scroll h-full shrink-0 overflow-y-auto border-l border-slate-800 bg-slate-900/65',
          useFloatingLeftDrawer ? 'w-[clamp(240px,22vw,310px)] p-2.5' : 'w-[360px] p-3',
        ]"
      >
        <KpiDashboard
          :baseline-solution="baselineSolution"
          :optimized-solution="optimizedSolution"
          :nodes="nodes"
          :config="config"
          :view-mode="viewMode"
          :optimization-short-label="optimizationShortLabel"
          :selected-route="selectedRouteTarget"
          :hovered-route="hoveredRouteTarget"
          @select-route="selectedRouteTarget = $event"
          @hover-route="hoveredRouteTarget = $event"
          @locate-node="handleLocateNode"
          @export-route-pack="handleExportRoutePack"
        />
      </aside>
    </div>

    <!-- 右下角非阻断、可关闭的单行快捷提示条（不遮挡画布，关闭状态写入 localStorage） -->
    <footer
      v-if="showQuickTip"
      data-testid="bottom-quick-tip"
      class="flex h-7 shrink-0 items-center justify-end gap-3 border-t border-slate-800 bg-slate-900/95 px-3 text-[11px] text-slate-400 select-none"
    >
      <span class="truncate">
        快捷操作：<strong class="text-slate-200">左键/中键/空格拖</strong>平移 ·
        <strong class="text-slate-200">滚轮</strong>缩放 ·
        <strong class="text-slate-200">双击空白</strong>加点 ·
        <strong class="text-slate-200">Tab</strong> 切分屏/叠层/单图 ·
        <strong class="text-slate-200">Space</strong> 重算 ·
        <strong class="text-slate-200">R</strong> 复位 ·
        <strong class="text-slate-200">Del</strong> 删点
      </span>
      <button
        type="button"
        data-testid="dismiss-quick-tip"
        aria-label="关闭快捷提示"
        title="不再显示此快捷提示"
        @click="handleDismissQuickTip"
        class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </footer>

    <!-- 使用说明弹窗（仅通过顶部“使用说明”按钮按需打开，绝不阻断首屏） -->
    <OnboardingTour
      :open="showOnboarding"
      @close="handleDismissOnboarding"
      @complete="handleDismissOnboarding"
    />

    <!-- 算法与模型原理文档弹窗 -->
    <AlgorithmModal
      :open="showAlgorithmModal"
      @close="showAlgorithmModal = false"
    />

    <!-- 导出至 3D 装箱沙盘暗色 Toast 提示（含快捷跳转） -->
    <div
      v-if="packExportToast"
      role="status"
      data-testid="pack-export-toast"
      class="fixed right-4 bottom-10 z-50 flex max-w-md items-center gap-3 rounded-xl border border-cyan-500/40 bg-slate-900/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-md"
    >
      <div
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cyan-500/35 bg-cyan-500/15 text-cyan-300"
      >
        <Box class="h-4 w-4" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="font-semibold text-slate-50">
          已导出车次 #{{ packExportToast.vehicleNumber }} 装箱货单
        </div>
        <div class="mt-0.5 truncate text-[10.5px] text-slate-300">
          <span class="font-mono text-cyan-300">{{ packExportToast.filename }}</span>
          · {{ packExportToast.skuCount }} 种 SKU / {{ packExportToast.totalPieces }} 件
        </div>
      </div>
      <a
        :href="PACK_SANDBOX_URL"
        target="_blank"
        rel="noopener noreferrer"
        data-testid="toast-open-pack-sandbox"
        class="inline-flex shrink-0 items-center gap-1 rounded-md border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-cyan-100 transition hover:bg-cyan-500/30"
      >
        <span>前往 3D 装箱沙盘</span>
        <ExternalLink class="h-3 w-3" />
      </a>
      <button
        type="button"
        aria-label="关闭导出提示"
        @click="dismissPackExportToast"
        class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>
  </div>
</template>
