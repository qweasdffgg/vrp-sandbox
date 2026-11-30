<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import type { VehicleRoute, VrpNode, VrpSolution } from '../types/vrp';
import {
  VrpCanvasRenderer,
  canvasToLogical,
  hitTestNode,
  hitTestRoute,
  isPointInLogicalStage,
} from '../canvas/renderer';

const props = withDefaults(
  defineProps<{
    nodes: VrpNode[];
    solution?: VrpSolution | null;
    baselineSolution?: VrpSolution | null;
    compareMode?: boolean;
    selectedNodeId?: string | null;
    selectedVehicleIndex?: number | null;
    animating?: boolean;
    animationSpeed?: number;
    distanceScale?: number;
    maxCapacity?: number;
    defaultDemand?: number;
  }>(),
  {
    solution: null,
    baselineSolution: null,
    compareMode: false,
    selectedNodeId: null,
    selectedVehicleIndex: null,
    animating: false,
    animationSpeed: 1,
    distanceScale: 0.05,
    maxCapacity: 15,
    defaultDemand: 1.5,
  },
);

const emit = defineEmits<{
  (e: 'add-node', payload: { x: number; y: number; demand: number }): void;
  (e: 'node-drag-start', payload: { id: string; x: number; y: number }): void;
  (e: 'update-node-position', payload: { id: string; x: number; y: number }): void;
  (e: 'node-drag-end', payload: { id: string; x: number; y: number }): void;
  (e: 'update:nodes', nodes: VrpNode[]): void;
  (e: 'select-node', node: VrpNode | null): void;
  (e: 'update:selectedNodeId', id: string | null): void;
  (e: 'select-route', vehicleIndex: number | null): void;
  (e: 'animation-progress', progress: number): void;
}>();

const containerRef = ref<HTMLDivElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);

let renderer: VrpCanvasRenderer | null = null;
let resizeObserver: ResizeObserver | null = null;
let dprMediaQuery: MediaQueryList | null = null;

// 指针拖拽与悬停状态
const activePointerId = ref<number | null>(null);
const draggingNodeId = ref<string | null>(null);
const pointerDownPos = ref<{ cx: number; cy: number } | null>(null);
const hasDragged = ref(false);
const containerSize = ref({ width: 640, height: 640 });

const hoveredNode = ref<VrpNode | null>(null);
const hoveredRoute = ref<VehicleRoute | null>(null);
const tooltipPos = ref<{ x: number; y: number }>({ x: 0, y: 0 });
const cursorLogical = ref<{ x: number; y: number } | null>(null);

const nodeMap = computed(
  () => new Map<string, VrpNode>(props.nodes.map((n) => [n.id, n])),
);

const unassignedSet = computed(
  () => new Set<string>(props.solution?.unassignedNodeIds ?? []),
);

const canvasCursorClass = computed(() => {
  if (draggingNodeId.value) return 'cursor-grabbing';
  if (hoveredNode.value) return 'cursor-grab';
  if (hoveredRoute.value) return 'cursor-pointer';
  return 'cursor-crosshair';
});

const tooltipStyle = computed(() => {
  const maxX = Math.max(16, containerSize.value.width - 215);
  const maxY = Math.max(16, containerSize.value.height - 96);
  const left = Math.min(maxX, Math.max(12, tooltipPos.value.x + 14));
  const top = Math.min(maxY, Math.max(12, tooltipPos.value.y - 12));
  return {
    left: `${left}px`,
    top: `${top}px`,
  };
});

function getCanvasCoords(event: PointerEvent): { cx: number; cy: number } {
  const canvas = canvasRef.value;
  if (!canvas) return { cx: 0, cy: 0 };
  const rect = canvas.getBoundingClientRect();
  return {
    cx: event.clientX - rect.left,
    cy: event.clientY - rect.top,
  };
}

function syncCanvasSize() {
  const canvas = canvasRef.value;
  if (!canvas || !renderer) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const width = rect.width;
  const height = rect.height;
  containerSize.value = { width, height };
  renderer.syncResolution(
    width,
    height,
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
  renderer.setSpeed(props.animationSpeed);
  renderer.setState({
    nodes: props.nodes,
    solution: props.solution,
    baselineSolution: props.baselineSolution,
    compareMode: props.compareMode,
    selectedNodeId: props.selectedNodeId,
    hoveredNodeId: hoveredNode.value?.id ?? null,
    selectedVehicleIndex: props.selectedVehicleIndex,
    hoveredVehicleIndex: hoveredRoute.value?.vehicleIndex ?? null,
    distanceScale: props.distanceScale,
    showAnimation: props.animating,
  });
}

function handlePointerDown(event: PointerEvent) {
  if (!renderer || !canvasRef.value) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  const { cx, cy } = getCanvasCoords(event);
  const vp = renderer.getViewport();
  const hitPadding = event.pointerType === 'touch' ? 14 : 6;
  const hitNode = hitTestNode(cx, cy, props.nodes, vp, hitPadding);

  activePointerId.value = event.pointerId;
  pointerDownPos.value = { cx, cy };
  hasDragged.value = false;

  if (hitNode) {
    draggingNodeId.value = hitNode.id;
    hoveredNode.value = hitNode;
    hoveredRoute.value = null;
    tooltipPos.value = { x: cx, y: cy };
    canvasRef.value.setPointerCapture?.(event.pointerId);
    syncRendererState();
  } else {
    draggingNodeId.value = null;
  }
}

function handlePointerMove(event: PointerEvent) {
  if (!renderer) return;
  const { cx, cy } = getCanvasCoords(event);
  const vp = renderer.getViewport();

  cursorLogical.value = isPointInLogicalStage(cx, cy, vp, 4)
    ? canvasToLogical(cx, cy, vp, true)
    : null;

  // 正在拖拽节点：实时更新节点坐标
  if (
    draggingNodeId.value &&
    activePointerId.value === event.pointerId
  ) {
    if (pointerDownPos.value) {
      const movedDist = Math.hypot(
        cx - pointerDownPos.value.cx,
        cy - pointerDownPos.value.cy,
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
    return;
  }

  // 仅悬浮探测（Tooltip 与高亮）
  const hitPadding = event.pointerType === 'touch' ? 12 : 6;
  const nodeHit = hitTestNode(cx, cy, props.nodes, vp, hitPadding);
  if (nodeHit) {
    hoveredNode.value = nodeHit;
    hoveredRoute.value = null;
    tooltipPos.value = { x: cx, y: cy };
    syncRendererState();
    return;
  }

  const routeHit = props.solution
    ? hitTestRoute(
        cx,
        cy,
        props.solution.routes,
        nodeMap.value,
        vp,
        event.pointerType === 'touch' ? 14 : 8,
      )
    : null;

  hoveredNode.value = null;
  hoveredRoute.value = routeHit;
  if (routeHit) {
    tooltipPos.value = { x: cx, y: cy };
  }
  syncRendererState();
}

function handlePointerUp(event: PointerEvent) {
  if (!renderer || !canvasRef.value) return;
  if (
    activePointerId.value !== null &&
    activePointerId.value !== event.pointerId
  ) {
    return;
  }

  const { cx, cy } = getCanvasCoords(event);
  const vp = renderer.getViewport();

  if (canvasRef.value.hasPointerCapture?.(event.pointerId)) {
    canvasRef.value.releasePointerCapture(event.pointerId);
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
  } else if (!hasDragged.value) {
    const routeHit = props.solution
      ? hitTestRoute(
          cx,
          cy,
          props.solution.routes,
          nodeMap.value,
          vp,
          event.pointerType === 'touch' ? 14 : 8,
        )
      : null;

    if (routeHit && event.pointerType === 'mouse') {
      emit(
        'select-route',
        props.selectedVehicleIndex === routeHit.vehicleIndex
          ? null
          : routeHit.vehicleIndex,
      );
    } else if (isPointInLogicalStage(cx, cy, vp, 4)) {
      // 点击画布空白处：派发新增客户点事件（默认需求 1.5）
      const logical = canvasToLogical(cx, cy, vp, true);
      emit('add-node', {
        x: logical.x,
        y: logical.y,
        demand: props.defaultDemand,
      });
    } else {
      emit('select-node', null);
      emit('update:selectedNodeId', null);
    }
  }

  activePointerId.value = null;
  draggingNodeId.value = null;
  pointerDownPos.value = null;
  hasDragged.value = false;

  if (event.pointerType === 'touch') {
    hoveredNode.value = null;
    hoveredRoute.value = null;
  }
  syncRendererState();
}

function handlePointerLeave() {
  if (draggingNodeId.value) return;
  hoveredNode.value = null;
  hoveredRoute.value = null;
  cursorLogical.value = null;
  syncRendererState();
}

function handlePointerCancel(event: PointerEvent) {
  if (canvasRef.value?.hasPointerCapture?.(event.pointerId)) {
    canvasRef.value.releasePointerCapture(event.pointerId);
  }
  activePointerId.value = null;
  draggingNodeId.value = null;
  pointerDownPos.value = null;
  hasDragged.value = false;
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
      selectedNodeId: props.selectedNodeId,
      selectedVehicleIndex: props.selectedVehicleIndex,
      distanceScale: props.distanceScale,
      showAnimation: props.animating,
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
    props.selectedNodeId,
    props.selectedVehicleIndex,
    props.distanceScale,
    props.animationSpeed,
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
    ref="containerRef"
    class="relative h-full min-h-[260px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 select-none"
  >
    <canvas
      ref="canvasRef"
      :class="['block h-full w-full touch-none select-none', canvasCursorClass]"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerCancel"
      @pointerleave="handlePointerLeave"
    />

    <!-- 右下角实时逻辑坐标提示 -->
    <div
      :class="[
        'pointer-events-none absolute right-3 bottom-3 rounded-md border border-slate-200 bg-white/90 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600 shadow-2xs',
        cursorLogical ? 'block' : 'hidden sm:block',
      ]"
    >
      <template v-if="cursorLogical">
        坐标 ({{ cursorLogical.x.toFixed(0) }}, {{ cursorLogical.y.toFixed(0) }})
      </template>
      <template v-else>
        点击空白添加客户 (默认需求 {{ defaultDemand }}) · 拖拽移动节点
      </template>
    </div>

    <!-- 节点或车次悬浮 Tooltip -->
    <div
      v-if="hoveredNode || hoveredRoute"
      :style="tooltipStyle"
      class="pointer-events-none absolute z-20 w-52 rounded-lg border border-slate-200 bg-white/95 p-2.5 text-xs shadow-lg backdrop-blur-xs"
    >
      <template v-if="hoveredNode">
        <div class="flex items-center justify-between gap-2">
          <span class="truncate font-bold text-slate-900">
            {{ hoveredNode.label }}
          </span>
          <span
            :class="[
              'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
              hoveredNode.type === 'depot'
                ? 'bg-amber-100 text-amber-800'
                : unassignedSet.has(hoveredNode.id)
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-slate-100 text-slate-700',
            ]"
          >
            {{
              hoveredNode.type === 'depot'
                ? '配送中心'
                : unassignedSet.has(hoveredNode.id)
                  ? '未分配'
                  : '客户点'
            }}
          </span>
        </div>
        <div class="mt-1.5 space-y-0.5 text-[11px] text-slate-600 tabular-nums">
          <div class="flex justify-between">
            <span>节点编号</span>
            <span class="font-medium text-slate-800">{{ hoveredNode.id }}</span>
          </div>
          <div class="flex justify-between">
            <span>逻辑坐标</span>
            <span class="font-medium text-slate-800">
              ({{ hoveredNode.x.toFixed(1) }}, {{ hoveredNode.y.toFixed(1) }})
            </span>
          </div>
          <div v-if="hoveredNode.type === 'customer'" class="flex justify-between">
            <span>配送需求</span>
            <span
              :class="[
                'font-bold',
                hoveredNode.demand > maxCapacity
                  ? 'text-rose-600'
                  : 'text-slate-900',
              ]"
            >
              {{ hoveredNode.demand }}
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
            <span class="font-bold text-slate-900">
              车次 #{{ hoveredRoute.vehicleIndex + 1 }}
            </span>
          </div>
          <span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
            {{ Math.max(0, hoveredRoute.nodeIds.length - 2) }} 站点
          </span>
        </div>
        <div class="mt-1.5 space-y-0.5 text-[11px] text-slate-600 tabular-nums">
          <div class="flex justify-between">
            <span>路线总里程</span>
            <span class="font-semibold text-slate-900">
              {{ hoveredRoute.distance.toFixed(2) }} km
            </span>
          </div>
          <div class="flex justify-between">
            <span>装载 / 满载率</span>
            <span class="font-semibold text-slate-900">
              {{ hoveredRoute.totalLoad }} ({{ (hoveredRoute.loadRate * 100).toFixed(1) }}%)
            </span>
          </div>
          <div class="flex justify-between">
            <span>车次总成本</span>
            <span class="font-semibold text-slate-900">
              ¥{{ hoveredRoute.cost.toFixed(1) }}
            </span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
