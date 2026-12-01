<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import { Minus, Plus, RotateCcw, Trash2, X } from 'lucide-vue-next';
import type {
  UnservedReason,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';
import {
  DEFAULT_CAMERA,
  VrpCanvasRenderer,
  canvasToLogical,
  hitTestNode,
  hitTestRoute,
  logicalToCanvas,
  panCameraByPixels,
  zoomCameraAtPoint,
  type CanvasCamera,
} from '../canvas/renderer';

const props = withDefaults(
  defineProps<{
    nodes: VrpNode[];
    solution?: VrpSolution | null;
    baselineSolution?: VrpSolution | null;
    compareMode?: boolean;
    paneTitle?: string;
    optimizationShortLabel?: string;
    camera?: CanvasCamera;
    spacePanActive?: boolean;
    selectedNodeId?: string | null;
    locatedNodeId?: string | null;
    selectedVehicleIndex?: number | null;
    hoveredVehicleIndex?: number | null;
    animating?: boolean;
    animationSpeed?: number;
    distanceScale?: number;
    detourFactor?: number;
    maxCapacity?: number;
    defaultDemand?: number;
    showInlineEditor?: boolean;
    showNodeIds?: boolean;
    altPeekBaseline?: boolean;
  }>(),
  {
    solution: null,
    baselineSolution: null,
    compareMode: false,
    paneTitle: '',
    optimizationShortLabel: 'CW + 跨路径增强',
    camera: () => ({ ...DEFAULT_CAMERA }),
    spacePanActive: false,
    selectedNodeId: null,
    locatedNodeId: null,
    selectedVehicleIndex: null,
    hoveredVehicleIndex: null,
    animating: false,
    animationSpeed: 1,
    distanceScale: 0.05,
    detourFactor: 1.25,
    maxCapacity: 15,
    defaultDemand: 1.5,
    showInlineEditor: true,
    showNodeIds: false,
    altPeekBaseline: false,
  },
);

const emit = defineEmits<{
  (e: 'update:camera', camera: CanvasCamera): void;
  (e: 'reset-camera'): void;
  (e: 'space-pan-used'): void;
  (e: 'update:showNodeIds', value: boolean): void;
  (e: 'add-node', payload: { x: number; y: number; demand: number }): void;
  (e: 'node-drag-start', payload: { id: string; x: number; y: number }): void;
  (e: 'update-node-position', payload: { id: string; x: number; y: number }): void;
  (e: 'node-drag-end', payload: { id: string; x: number; y: number }): void;
  (e: 'update:nodes', nodes: VrpNode[]): void;
  (
    e: 'update-node',
    payload: { id: string; label?: string; demand?: number },
  ): void;
  (e: 'delete-node', id: string): void;
  (e: 'select-node', node: VrpNode | null): void;
  (e: 'update:selectedNodeId', id: string | null): void;
  (e: 'select-route', vehicleIndex: number | null): void;
  (e: 'hover-route', vehicleIndex: number | null): void;
  (e: 'animation-progress', progress: number): void;
}>();

const containerRef = ref<HTMLDivElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);

let renderer: VrpCanvasRenderer | null = null;
let resizeObserver: ResizeObserver | null = null;
let dprMediaQuery: MediaQueryList | null = null;

// 桌面鼠标拖拽节点 & 平移画布状态
const draggingNodeId = ref<string | null>(null);
const isPanning = ref(false);
const pendingBlankPan = ref(false);
const mouseDownPos = ref<{ cx: number; cy: number; clientX: number; clientY: number } | null>(null);
const lastPanClientPos = ref<{ x: number; y: number } | null>(null);
const hasDragged = ref(false);
const containerSize = ref({ width: 720, height: 640 });

const hoveredNode = ref<VrpNode | null>(null);
const hoveredRoute = ref<VehicleRoute | null>(null);
const lastEmittedHoverRouteIdx = ref<number | null>(null);
const tooltipPos = ref<{ x: number; y: number }>({ x: 0, y: 0 });
const cursorLogical = ref<{ x: number; y: number } | null>(null);

function emitHoverRouteIfChanged(nextIdx: number | null) {
  if (lastEmittedHoverRouteIdx.value !== nextIdx) {
    lastEmittedHoverRouteIdx.value = nextIdx;
    emit('hover-route', nextIdx);
  }
}

const nodeMap = computed(
  () => new Map<string, VrpNode>(props.nodes.map((n) => [n.id, n])),
);

const selectedNode = computed(
  () => (props.selectedNodeId ? nodeMap.value.get(props.selectedNodeId) ?? null : null),
);

const inlineEditorDockBottom = computed(() => {
  if (!selectedNode.value) return false;
  const cam = props.camera ?? DEFAULT_CAMERA;
  const { width, height } = containerSize.value;
  if (width <= 0 || height <= 0) return false;
  const vp = renderer?.getViewport();
  if (vp) {
    const pos = logicalToCanvas(selectedNode.value.x, selectedNode.value.y, vp);
    return pos.cy < 76;
  }
  return (selectedNode.value.y - cam.centerY) * cam.zoom < -300;
});

const selectedRoute = computed(
  () =>
    props.selectedVehicleIndex !== null && props.selectedVehicleIndex !== undefined
      ? props.solution?.routes.find(
          (r) => r.vehicleIndex === props.selectedVehicleIndex,
        ) ?? null
      : null,
);

const routeIndexByNodeId = computed(() => {
  const map = new Map<string, number>();
  for (const route of props.solution?.routes ?? []) {
    for (const id of route.nodeIds) {
      if (id !== 'depot' && !map.has(id)) {
        map.set(id, route.vehicleIndex);
      }
    }
  }
  return map;
});

const unservedReasonMap = computed(() => {
  const map = new Map<string, UnservedReason>();
  for (const id of props.solution?.unassignedNodeIds ?? []) {
    map.set(id, 'overload');
  }
  for (const client of props.solution?.unservedClients ?? []) {
    map.set(client.id, client.reason);
  }
  return map;
});

const overloadCount = computed(() =>
  (props.solution?.unservedClients ?? []).filter((c) => c.reason === 'overload')
    .length,
);

const fleetLimitCount = computed(() =>
  (props.solution?.unservedClients ?? []).filter(
    (c) => c.reason === 'fleet_limit',
  ).length,
);

const zoomPercent = computed(() =>
  Math.round((props.camera?.zoom ?? 1) * 100),
);

const isDefaultCamera = computed(() => {
  const cam = props.camera ?? DEFAULT_CAMERA;
  return (
    Math.abs(cam.zoom - 1) < 0.01 &&
    Math.abs(cam.centerX - 500) < 0.5 &&
    Math.abs(cam.centerY - 500) < 0.5
  );
});

const canvasCursorClass = computed(() => {
  if (isPanning.value) return 'cursor-grabbing';
  if (props.spacePanActive) return 'cursor-grab';
  if (draggingNodeId.value) return 'cursor-grabbing';
  if (hoveredNode.value) return 'cursor-grab';
  if (hoveredRoute.value) return 'cursor-pointer';
  return 'cursor-crosshair';
});

const tooltipStyle = computed(() => {
  const maxX = Math.max(16, containerSize.value.width - 235);
  const maxY = Math.max(16, containerSize.value.height - 118);
  const left = Math.min(maxX, Math.max(12, tooltipPos.value.x + 14));
  const top = Math.min(maxY, Math.max(12, tooltipPos.value.y - 12));
  return {
    left: `${left}px`,
    top: `${top}px`,
  };
});

function getCanvasCoordsFromClient(
  clientX: number,
  clientY: number,
): { cx: number; cy: number } {
  const canvas = canvasRef.value;
  if (!canvas) return { cx: 0, cy: 0 };
  const rect = canvas.getBoundingClientRect();
  return {
    cx: clientX - rect.left,
    cy: clientY - rect.top,
  };
}

function syncCanvasSize() {
  const canvas = canvasRef.value;
  if (!canvas || !renderer) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  containerSize.value = { width: rect.width, height: rect.height };
  renderer.syncResolution(
    rect.width,
    rect.height,
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  );
}

function bindDprListener() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return;
  }
  dprMediaQuery?.removeEventListener?.('change', handleDprChange);
  const dpr = window.devicePixelRatio || 1;
  dprMediaQuery = window.matchMedia(`(resolution: ${dpr}dppx)`);
  dprMediaQuery.addEventListener?.('change', handleDprChange);
}

function handleDprChange() {
  syncCanvasSize();
  bindDprListener();
}

function syncRendererState() {
  if (!renderer) return;
  const hoveredNodeRouteIdx =
    hoveredNode.value?.type === 'customer'
      ? (routeIndexByNodeId.value.get(hoveredNode.value.id) ?? null)
      : null;
  renderer.setSpeed(props.animationSpeed);
  renderer.setState({
    nodes: props.nodes,
    solution: props.solution,
    baselineSolution: props.baselineSolution,
    compareMode: props.compareMode,
    camera: props.camera,
    selectedNodeId: props.selectedNodeId,
    locatedNodeId: props.locatedNodeId,
    hoveredNodeId: hoveredNode.value?.id ?? null,
    selectedVehicleIndex: props.selectedVehicleIndex,
    hoveredVehicleIndex:
      hoveredRoute.value?.vehicleIndex ??
      hoveredNodeRouteIdx ??
      props.hoveredVehicleIndex ??
      null,
    distanceScale: props.distanceScale,
    showAnimation: props.animating,
    showNodeIds: props.showNodeIds,
    altPeekBaseline: props.altPeekBaseline,
  });
}

function stepSelectedDemand(delta: number) {
  if (!selectedNode.value || selectedNode.value.type !== 'customer') return;
  const next = Math.max(
    0,
    Math.round((selectedNode.value.demand + delta) * 10) / 10,
  );
  emit('update-node', { id: selectedNode.value.id, demand: next });
}

function clearSelectedNode() {
  emit('select-node', null);
  emit('update:selectedNodeId', null);
}

function handleWheel(event: WheelEvent) {
  if (!renderer) return;
  const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);
  const vp = renderer.getViewport();
  const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
  const nextCamera = zoomCameraAtPoint(
    props.camera ?? DEFAULT_CAMERA,
    cx,
    cy,
    factor,
    vp,
  );
  emit('update:camera', nextCamera);
}

function attachWindowMouseListeners() {
  window.addEventListener('mousemove', handleWindowMouseMove);
  window.addEventListener('mouseup', handleWindowMouseUp);
}

function detachWindowMouseListeners() {
  window.removeEventListener('mousemove', handleWindowMouseMove);
  window.removeEventListener('mouseup', handleWindowMouseUp);
}

function handleMouseDown(event: MouseEvent) {
  if (!renderer) return;
  const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);
  const vp = renderer.getViewport();

  // 中键拖拽 或 空格+左键拖拽 -> 平移画布视角
  const wantsPan =
    event.button === 1 || (event.button === 0 && props.spacePanActive);
  if (wantsPan) {
    event.preventDefault();
    if (event.button === 0 && props.spacePanActive) {
      emit('space-pan-used');
    }
    isPanning.value = true;
    lastPanClientPos.value = { x: event.clientX, y: event.clientY };
    mouseDownPos.value = {
      cx,
      cy,
      clientX: event.clientX,
      clientY: event.clientY,
    };
    hasDragged.value = false;
    attachWindowMouseListeners();
    return;
  }

  if (event.button !== 0) return;

  const hitNode = hitTestNode(cx, cy, props.nodes, vp, 6);
  mouseDownPos.value = {
    cx,
    cy,
    clientX: event.clientX,
    clientY: event.clientY,
  };
  hasDragged.value = false;

  if (hitNode) {
    pendingBlankPan.value = false;
    draggingNodeId.value = hitNode.id;
    hoveredNode.value = hitNode;
    hoveredRoute.value = null;
    const nodeRouteIdx =
      hitNode.type === 'customer'
        ? (routeIndexByNodeId.value.get(hitNode.id) ?? null)
        : null;
    emitHoverRouteIfChanged(nodeRouteIdx);
    tooltipPos.value = { x: cx, y: cy };
    syncRendererState();
    attachWindowMouseListeners();
  } else {
    draggingNodeId.value = null;
    // 空白区域单次左键按下时预备平移（移动超过 4px 阈值才激活，避免干扰单击与双击加点）
    if (event.detail < 2) {
      pendingBlankPan.value = true;
      lastPanClientPos.value = { x: event.clientX, y: event.clientY };
      attachWindowMouseListeners();
    } else {
      pendingBlankPan.value = false;
    }
  }
}

function updateHoverStateAt(cx: number, cy: number) {
  if (!renderer) return;
  const vp = renderer.getViewport();

  const nodeHit = hitTestNode(cx, cy, props.nodes, vp, 6);
  if (nodeHit) {
    hoveredNode.value = nodeHit;
    hoveredRoute.value = null;
    const nodeRouteIdx =
      nodeHit.type === 'customer'
        ? (routeIndexByNodeId.value.get(nodeHit.id) ?? null)
        : null;
    emitHoverRouteIfChanged(nodeRouteIdx);
    tooltipPos.value = { x: cx, y: cy };
    syncRendererState();
    return;
  }

  const routeHit = props.solution
    ? hitTestRoute(cx, cy, props.solution.routes, nodeMap.value, vp, 8)
    : null;

  hoveredNode.value = null;
  hoveredRoute.value = routeHit;
  emitHoverRouteIfChanged(routeHit?.vehicleIndex ?? null);
  if (routeHit) {
    tooltipPos.value = { x: cx, y: cy };
  }
  syncRendererState();
}

function handleMouseMove(event: MouseEvent) {
  if (!renderer) return;
  const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);
  const vp = renderer.getViewport();
  cursorLogical.value = canvasToLogical(cx, cy, vp, true);

  if (isPanning.value || pendingBlankPan.value || draggingNodeId.value) {
    return;
  }
  updateHoverStateAt(cx, cy);
}

function handleWindowMouseMove(event: MouseEvent) {
  if (!renderer) return;
  const vp = renderer.getViewport();

  if (pendingBlankPan.value && !isPanning.value && mouseDownPos.value) {
    const movedDist = Math.hypot(
      event.clientX - mouseDownPos.value.clientX,
      event.clientY - mouseDownPos.value.clientY,
    );
    if (movedDist > 4) {
      pendingBlankPan.value = false;
      isPanning.value = true;
      hasDragged.value = true;
    } else {
      return;
    }
  }

  if (isPanning.value && lastPanClientPos.value) {
    const dx = event.clientX - lastPanClientPos.value.x;
    const dy = event.clientY - lastPanClientPos.value.y;
    lastPanClientPos.value = { x: event.clientX, y: event.clientY };
    if (
      mouseDownPos.value &&
      Math.hypot(
        event.clientX - mouseDownPos.value.clientX,
        event.clientY - mouseDownPos.value.clientY,
      ) > 2
    ) {
      hasDragged.value = true;
    }
    const nextCamera = panCameraByPixels(
      props.camera ?? DEFAULT_CAMERA,
      dx,
      dy,
      vp,
    );
    emit('update:camera', nextCamera);
    return;
  }

  if (draggingNodeId.value) {
    const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);
    cursorLogical.value = canvasToLogical(cx, cy, vp, true);

    if (mouseDownPos.value) {
      const movedDist = Math.hypot(
        cx - mouseDownPos.value.cx,
        cy - mouseDownPos.value.cy,
      );
      if (movedDist > 4 && !hasDragged.value) {
        hasDragged.value = true;
        const startNode = nodeMap.value.get(draggingNodeId.value);
        if (startNode) {
          emit('node-drag-start', {
            id: startNode.id,
            x: startNode.x,
            y: startNode.y,
          });
        }
      }
    }

    if (hasDragged.value) {
      const nextLogical = canvasToLogical(cx, cy, vp, true);
      const id = draggingNodeId.value;
      emit('update-node-position', {
        id,
        x: nextLogical.x,
        y: nextLogical.y,
      });
      emit(
        'update:nodes',
        props.nodes.map((n) =>
          n.id === id ? { ...n, x: nextLogical.x, y: nextLogical.y } : n,
        ),
      );
      const updated = nodeMap.value.get(id);
      if (updated) {
        hoveredNode.value = {
          ...updated,
          x: nextLogical.x,
          y: nextLogical.y,
        };
      }
      tooltipPos.value = { x: cx, y: cy };
    }
  }
}

function handleWindowMouseUp(event: MouseEvent) {
  if (!renderer) return;
  detachWindowMouseListeners();

  const vp = renderer.getViewport();
  const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);

  if (pendingBlankPan.value) {
    pendingBlankPan.value = false;
    lastPanClientPos.value = null;
    mouseDownPos.value = null;
    hasDragged.value = false;
    return;
  }

  if (isPanning.value) {
    isPanning.value = false;
    lastPanClientPos.value = null;
    mouseDownPos.value = null;
    hasDragged.value = false;
    return;
  }

  if (draggingNodeId.value) {
    const id = draggingNodeId.value;
    if (hasDragged.value) {
      const logical = canvasToLogical(cx, cy, vp, true);
      emit('node-drag-end', { id, x: logical.x, y: logical.y });
    } else {
      const clickedNode = nodeMap.value.get(id) ?? null;
      emit('select-node', clickedNode);
      emit('update:selectedNodeId', clickedNode?.id ?? null);
    }
    draggingNodeId.value = null;
    mouseDownPos.value = null;
    hasDragged.value = false;
    syncRendererState();
  }
}

function handleCanvasMouseUp(event: MouseEvent) {
  if (!renderer || event.button !== 0) return;
  if (isPanning.value || draggingNodeId.value || props.spacePanActive) return;

  const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);
  const vp = renderer.getViewport();

  const routeHit = props.solution
    ? hitTestRoute(cx, cy, props.solution.routes, nodeMap.value, vp, 8)
    : null;

  if (routeHit) {
    emit(
      'select-route',
      props.selectedVehicleIndex === routeHit.vehicleIndex
        ? null
        : routeHit.vehicleIndex,
    );
    return;
  }

  if (props.selectedVehicleIndex !== null) {
    emit('select-route', null);
  }
  if (props.selectedNodeId !== null) {
    clearSelectedNode();
  }
}

function handleDoubleClick(event: MouseEvent) {
  if (!renderer || props.spacePanActive) return;
  const { cx, cy } = getCanvasCoordsFromClient(event.clientX, event.clientY);
  const vp = renderer.getViewport();

  const hitNode = hitTestNode(cx, cy, props.nodes, vp, 6);
  if (hitNode) return;

  const logical = canvasToLogical(cx, cy, vp, false);
  if (
    logical.x < 0 ||
    logical.x > 1000 ||
    logical.y < 0 ||
    logical.y > 1000
  ) {
    return;
  }
  emit('add-node', {
    x: logical.x,
    y: logical.y,
    demand: props.defaultDemand,
  });
}

function handleMouseLeave() {
  if (draggingNodeId.value || isPanning.value) return;
  hoveredNode.value = null;
  hoveredRoute.value = null;
  emitHoverRouteIfChanged(null);
  cursorLogical.value = null;
  syncRendererState();
}

onMounted(() => {
  if (!canvasRef.value || !containerRef.value) return;
  renderer = new VrpCanvasRenderer(
    canvasRef.value,
    {
      nodes: props.nodes,
      solution: props.solution,
      baselineSolution: props.baselineSolution,
      compareMode: props.compareMode,
      camera: props.camera,
      selectedNodeId: props.selectedNodeId,
      locatedNodeId: props.locatedNodeId,
      selectedVehicleIndex: props.selectedVehicleIndex,
      hoveredVehicleIndex: props.hoveredVehicleIndex,
      distanceScale: props.distanceScale,
      showAnimation: props.animating,
      showNodeIds: props.showNodeIds,
      altPeekBaseline: props.altPeekBaseline,
    },
    {
      onAnimationProgress: (progress) => {
        emit('animation-progress', progress);
      },
    },
  );

  renderer.setSpeed(props.animationSpeed);
  if (props.animating) {
    renderer.startAnimation();
  }

  syncCanvasSize();
  bindDprListener();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      syncCanvasSize();
    });
    resizeObserver.observe(containerRef.value);
  }
  window.addEventListener('resize', syncCanvasSize);
});

onBeforeUnmount(() => {
  detachWindowMouseListeners();
  window.removeEventListener('resize', syncCanvasSize);
  dprMediaQuery?.removeEventListener?.('change', handleDprChange);
  dprMediaQuery = null;
  resizeObserver?.disconnect();
  renderer?.destroy();
  renderer = null;
});

watch(
  () => [
    props.nodes,
    props.solution,
    props.baselineSolution,
    props.compareMode,
    props.camera,
    props.selectedNodeId,
    props.locatedNodeId,
    props.selectedVehicleIndex,
    props.hoveredVehicleIndex,
    props.distanceScale,
    props.animationSpeed,
    props.showNodeIds,
    props.altPeekBaseline,
  ],
  () => {
    syncRendererState();
  },
  { deep: true },
);

watch(
  () => props.animating,
  (playing) => {
    if (!renderer) return;
    if (playing) {
      renderer.startAnimation();
    } else {
      renderer.pauseAnimation();
    }
  },
);

defineExpose({
  startAnimation: () => renderer?.startAnimation(),
  pauseAnimation: () => renderer?.pauseAnimation(),
  resumeAnimation: () => renderer?.resumeAnimation(),
  resetAnimation: () => renderer?.resetAnimation(),
  redraw: () => renderer?.render(),
});
</script>

<template>
  <div
    class="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 select-none"
  >
    <!-- 顶部紧凑图例、分屏标题、告警数与缩放指示条 -->
    <div
      class="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-slate-800 bg-slate-900/95 px-2.5 py-1.5 text-[10.5px]"
    >
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-slate-400">
        <span
          v-if="paneTitle"
          class="font-bold whitespace-nowrap text-slate-100"
        >
          {{ paneTitle }}
        </span>

        <span
          v-if="compareMode && baselineSolution"
          class="inline-flex items-center gap-1 whitespace-nowrap text-slate-300"
        >
          <span class="inline-block w-3 border-t-2 border-dashed border-slate-400" />
          <span>最近邻</span>
        </span>

        <span
          v-if="compareMode && baselineSolution"
          data-testid="alt-peek-hint"
          :class="[
            'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-medium whitespace-nowrap transition',
            altPeekBaseline
              ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
              : 'border-slate-700/80 bg-slate-950/75 text-slate-300',
          ]"
        >
          按住 Alt 透视基准
        </span>

        <span
          v-if="solution"
          :class="[
            'inline-flex items-center gap-1 font-semibold whitespace-nowrap',
            solution.algorithm === 'nearest_neighbor'
              ? 'text-sky-400'
              : 'text-emerald-400',
          ]"
        >
          <span
            :class="[
              'inline-block w-3 border-t-2',
              solution.algorithm === 'nearest_neighbor'
                ? 'border-sky-400'
                : 'border-emerald-400',
            ]"
          />
          <span>
            {{
              solution.algorithm === 'nearest_neighbor'
                ? '最近邻'
                : optimizationShortLabel
            }}
          </span>
        </span>

        <span
          v-if="overloadCount > 0"
          class="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-rose-300 ring-1 ring-rose-500/30"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-rose-400" />
          超载 {{ overloadCount }}
        </span>

        <span
          v-if="fleetLimitCount > 0"
          class="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-amber-300 ring-1 ring-amber-500/30"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-amber-400" />
          缺车 {{ fleetLimitCount }}
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          v-if="selectedRoute"
          type="button"
          data-testid="clear-route-highlight"
          title="取消车次高亮"
          @click="emit('select-route', null)"
          class="inline-flex items-center gap-1 rounded-full border border-indigo-500/40 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-indigo-200 transition hover:bg-indigo-500/25"
        >
          <span
            class="h-2 w-2 rounded-full"
            :style="{ backgroundColor: selectedRoute.color }"
          />
          <span>#{{ selectedRoute.vehicleIndex + 1 }}</span>
          <X class="h-2.5 w-2.5" />
          <span>取消高亮</span>
        </button>

        <button
          type="button"
          data-testid="toggle-node-ids"
          :title="showNodeIds ? '隐藏画布客户编号' : '在画布客户节点旁显示编号 (c1, c2...)'"
          @click="emit('update:showNodeIds', !showNodeIds)"
          :class="[
            'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap transition',
            showNodeIds
              ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
              : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-600 hover:bg-slate-800 hover:text-white',
          ]"
        >
          显示编号
        </button>

        <span
          data-testid="canvas-zoom-indicator"
          class="rounded border border-slate-700 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap tabular-nums text-slate-300"
        >
          {{ zoomPercent }}%
        </span>

        <button
          v-if="!isDefaultCamera"
          type="button"
          title="复位视角 (快捷键 R)"
          @click="emit('reset-camera')"
          class="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-slate-300 transition hover:border-slate-600 hover:bg-slate-700 hover:text-white"
        >
          <RotateCcw class="h-2.5 w-2.5" />
          复位
        </button>
      </div>
    </div>

    <!-- 纯净画布绘图区（绝不滚动；就地悬浮编辑条绝对定位，0px 高度跳动） -->
    <div ref="containerRef" class="relative min-h-0 flex-1 overflow-hidden bg-slate-950">
      <canvas
        ref="canvasRef"
        :class="['block h-full w-full select-none', canvasCursorClass]"
        @mousedown="handleMouseDown"
        @mousemove="handleMouseMove"
        @mouseup="handleCanvasMouseUp"
        @dblclick="handleDoubleClick"
        @mouseleave="handleMouseLeave"
        @wheel.prevent="handleWheel"
      />

      <!-- 单画布就地绝对定位悬浮编辑条（选中靠顶部边缘节点时自动翻至底部安全区） -->
      <div
        v-if="showInlineEditor && selectedNode"
        data-testid="inline-node-editor"
        @mousedown.stop
        @dblclick.stop
        @wheel.stop
        :class="[
          'absolute left-1/2 z-30 flex max-w-[calc(100%-20px)] -translate-x-1/2 items-center justify-between gap-2 rounded-xl border border-indigo-500/50 bg-slate-900/95 px-3 py-1.5 text-[11px] shadow-2xl backdrop-blur-md',
          inlineEditorDockBottom ? 'bottom-3' : 'top-2.5',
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
              emit('update-node', {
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
                @click="stepSelectedDemand(-0.5)"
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
                  emit('update-node', {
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
                @click="stepSelectedDemand(0.5)"
                class="px-1.5 py-0.5 text-slate-300 transition hover:bg-slate-800"
              >
                <Plus class="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              data-testid="inline-delete-node"
              aria-label="删除选中客户"
              @click="emit('delete-node', selectedNode.id)"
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
            @click="clearSelectedNode"
            class="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <!-- 节点或车次悬浮暗色 Tooltip -->
      <div
        v-if="hoveredNode || hoveredRoute"
        :style="tooltipStyle"
        class="pointer-events-none absolute z-20 w-56 rounded-lg border border-slate-700 bg-slate-900/95 p-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-xs"
      >
        <template v-if="hoveredNode">
          <div class="flex items-center justify-between gap-2">
            <span class="truncate font-bold text-slate-50">
              {{ hoveredNode.label }}
            </span>
            <span
              :class="[
                'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                hoveredNode.type === 'depot'
                  ? 'bg-amber-500/20 text-amber-300'
                  : unservedReasonMap.get(hoveredNode.id) === 'overload'
                    ? 'bg-rose-500/20 text-rose-300'
                    : unservedReasonMap.get(hoveredNode.id) === 'fleet_limit'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-300',
              ]"
            >
              {{
                hoveredNode.type === 'depot'
                  ? '配送中心'
                  : unservedReasonMap.get(hoveredNode.id) === 'overload'
                    ? '超载未分配'
                    : unservedReasonMap.get(hoveredNode.id) === 'fleet_limit'
                      ? '缺车未分配'
                      : `已派车 #${(routeIndexByNodeId.get(hoveredNode.id) ?? 0) + 1}`
              }}
            </span>
          </div>
          <div class="mt-1.5 space-y-0.5 text-[11px] text-slate-400 tabular-nums">
            <div class="flex justify-between">
              <span>节点编号</span>
              <span class="font-medium text-slate-200">{{ hoveredNode.id }}</span>
            </div>
            <div class="flex justify-between">
              <span>逻辑坐标</span>
              <span class="font-medium text-slate-200">
                ({{ hoveredNode.x.toFixed(1) }}, {{ hoveredNode.y.toFixed(1) }})
              </span>
            </div>
            <div v-if="hoveredNode.type === 'customer'" class="flex justify-between">
              <span>配送需求</span>
              <span
                :class="[
                  'font-bold',
                  hoveredNode.demand > maxCapacity
                    ? 'text-rose-400'
                    : 'text-slate-100',
                ]"
              >
                {{ hoveredNode.demand }} t
                <span v-if="hoveredNode.demand > maxCapacity"> (超单车限重)</span>
              </span>
            </div>
          </div>
        </template>

        <template v-else-if="hoveredRoute">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <span
                class="inline-block h-2.5 w-2.5 rounded-full"
                :style="{ backgroundColor: hoveredRoute.color }"
              />
              <span class="font-bold text-slate-50">
                车次 #{{ hoveredRoute.vehicleIndex + 1 }}
              </span>
            </div>
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              {{ Math.max(0, hoveredRoute.nodeIds.length - 2) }} 站点
            </span>
          </div>
          <div class="mt-1.5 space-y-0.5 text-[11px] text-slate-400 tabular-nums">
            <div class="flex justify-between">
              <span>路线总里程</span>
              <span class="font-semibold text-slate-100">
                {{ hoveredRoute.distance.toFixed(2) }} km
              </span>
            </div>
            <div class="flex justify-between">
              <span>装载 / 满载率</span>
              <span class="font-semibold text-slate-100">
                {{ hoveredRoute.totalLoad.toFixed(1) }} t ({{ (hoveredRoute.loadRate * 100).toFixed(1) }}%)
              </span>
            </div>
            <div class="flex justify-between">
              <span>车次总成本</span>
              <span class="font-semibold text-slate-100">
                ¥{{ hoveredRoute.cost.toFixed(1) }}
              </span>
            </div>
          </div>
        </template>
      </div>

      <!-- 左下角极简单行图例胶囊（不遮挡主体路径） -->
      <div
        data-testid="canvas-legend"
        class="pointer-events-none absolute bottom-2 left-2 z-10 flex items-center gap-2.5 rounded-md border border-slate-700/80 bg-slate-950/80 px-2 py-1 text-[10px] text-slate-300 backdrop-blur-xs"
      >
        <span class="inline-flex items-center gap-1 whitespace-nowrap">
          <span class="inline-block h-2.5 w-2.5 rounded-[2px] border border-slate-950 bg-amber-500" />
          <span>仓库</span>
        </span>
        <span class="inline-flex items-center gap-1 whitespace-nowrap">
          <span class="inline-block h-2.5 w-2.5 rounded-full border border-slate-300 bg-slate-800" />
          <span>客户(需求t)</span>
        </span>
      </div>
    </div>

    <!-- 底部比例尺、固定鼠标坐标与常驻键鼠操作提示栏 -->
    <div
      class="flex shrink-0 items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/95 px-2.5 py-1 text-[10px] tabular-nums text-slate-300"
    >
      <div class="flex shrink-0 items-center gap-2 font-medium whitespace-nowrap text-slate-300">
        <span class="inline-flex items-center gap-1.5">
          <span class="inline-block h-1.5 w-4 border-x-2 border-b-2 border-slate-400" />
          <span>直线200≈{{ (200 * distanceScale).toFixed(1) }}km · 迂回×{{ detourFactor.toFixed(2) }}</span>
        </span>
        <span
          data-testid="canvas-cursor-coords"
          class="inline-block min-w-[68px] font-mono text-[10px] text-slate-400"
        >
          {{ cursorLogical ? `(${cursorLogical.x.toFixed(0)}, ${cursorLogical.y.toFixed(0)})` : '(--, --)' }}
        </span>
      </div>
      <div
        data-testid="canvas-hint-bar"
        class="min-w-0 truncate text-right text-slate-300"
      >
        左键拖平移 · 滚轮缩放 · 双击加点
      </div>
    </div>
  </div>
</template>
