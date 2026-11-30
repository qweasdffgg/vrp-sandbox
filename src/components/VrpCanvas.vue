<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import { Minus, Plus, Trash2, X } from 'lucide-vue-next';
import type {
  UnservedReason,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';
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
    optimizationShortLabel?: string;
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
    optimizationShortLabel: 'CW + 跨路径增强',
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
  (
    e: 'update-node',
    payload: { id: string; label?: string; demand?: number },
  ): void;
  (e: 'delete-node', id: string): void;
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

const selectedNode = computed(
  () => (props.selectedNodeId ? nodeMap.value.get(props.selectedNodeId) ?? null : null),
);

const selectedRoute = computed(
  () =>
    props.selectedVehicleIndex !== null && props.selectedVehicleIndex !== undefined
      ? props.solution?.routes.find(
          (r) => r.vehicleIndex === props.selectedVehicleIndex,
        ) ?? null
      : null,
);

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

const canvasCursorClass = computed(() => {
  if (draggingNodeId.value) return 'cursor-grabbing';
  if (hoveredNode.value) return 'cursor-grab';
  if (hoveredRoute.value) return 'cursor-pointer';
  if (props.selectedVehicleIndex !== null || props.selectedNodeId !== null) {
    return 'cursor-default';
  }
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
    } else if (
      props.selectedVehicleIndex !== null ||
      props.selectedNodeId !== null
    ) {
      // 有选中节点或高亮路线时，点空白处先取消高亮/选中，避免手滑误增客户点
      if (props.selectedVehicleIndex !== null) {
        emit('select-route', null);
      }
      if (props.selectedNodeId !== null) {
        clearSelectedNode();
      }
    } else if (isPointInLogicalStage(cx, cy, vp, 4)) {
      // 点击画布空白处：派发新增客户点事件（默认需求 1.5）
      const logical = canvasToLogical(cx, cy, vp, true);
      emit('add-node', {
        x: logical.x,
        y: logical.y,
        demand: props.defaultDemand,
      });
    } else {
      clearSelectedNode();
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
    class="flex h-full min-h-[260px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white select-none"
  >
    <!-- 画布外置顶部窄图例与高亮状态条（绝不遮挡绘图区节点） -->
    <div
      class="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5 text-[10px] sm:text-[11px]"
    >
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-600">
        <span
          v-if="compareMode && baselineSolution"
          class="inline-flex items-center gap-1"
        >
          <span class="inline-block w-3.5 border-t-2 border-dashed border-slate-400" />
          <span>最近邻基线</span>
        </span>
        <span class="inline-flex items-center gap-1 font-semibold text-emerald-700">
          <span class="inline-block w-3.5 border-t-2 border-emerald-500" />
          <span>
            {{
              solution?.algorithm === 'nearest_neighbor'
                ? '基准（最近邻）'
                : optimizationShortLabel
            }}
          </span>
        </span>

        <span
          v-if="overloadCount > 0"
          class="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-rose-600" />
          超载 {{ overloadCount }}
        </span>
        <span
          v-if="fleetLimitCount > 0"
          class="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200"
        >
          <span class="h-1.5 w-1.5 rounded-full border border-dashed border-amber-600 bg-amber-500" />
          缺车 {{ fleetLimitCount }}
        </span>
      </div>

      <button
        v-if="selectedRoute"
        type="button"
        data-testid="clear-route-highlight"
        @click="emit('select-route', null)"
        class="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
      >
        <span
          class="h-2 w-2 rounded-full"
          :style="{ backgroundColor: selectedRoute.color }"
        />
        <span>车次 #{{ selectedRoute.vehicleIndex + 1 }}</span>
        <X class="h-3 w-3" />
        <span>取消高亮</span>
      </button>
    </div>

    <!-- 就地悬浮编辑条（选中任意节点后直接展示在画布上方，桌面与移动端均免滚动可操作） -->
    <div
      v-if="selectedNode"
      data-testid="inline-node-editor"
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-indigo-200/80 bg-indigo-50/75 px-2.5 py-1.5 text-[11px]"
    >
      <div class="flex min-w-0 flex-1 items-center gap-1.5">
        <span
          :class="[
            'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold',
            selectedNode.type === 'depot'
              ? 'bg-amber-100 text-amber-800'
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
          class="min-w-0 flex-1 rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 outline-none focus:border-indigo-500 sm:max-w-[160px]"
        />
        <span class="hidden text-[10px] tabular-nums text-slate-500 sm:inline">
          ({{ selectedNode.x.toFixed(0) }}, {{ selectedNode.y.toFixed(0) }})
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <template v-if="selectedNode.type === 'customer'">
          <span class="text-[10px] text-slate-600">需求</span>
          <div class="inline-flex items-center overflow-hidden rounded border border-indigo-200 bg-white">
            <button
              type="button"
              aria-label="减少需求"
              @click="stepSelectedDemand(-0.5)"
              class="px-1.5 py-0.5 text-slate-600 transition hover:bg-slate-100"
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
              class="w-11 border-x border-indigo-100 bg-white py-0.5 text-center text-[11px] font-bold tabular-nums text-slate-800 outline-none"
            />
            <button
              type="button"
              aria-label="增加需求"
              @click="stepSelectedDemand(0.5)"
              class="px-1.5 py-0.5 text-slate-600 transition hover:bg-slate-100"
            >
              <Plus class="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            data-testid="inline-delete-node"
            aria-label="删除选中客户"
            @click="emit('delete-node', selectedNode.id)"
            class="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
          >
            <Trash2 class="h-3 w-3" />
            <span>删除</span>
          </button>
        </template>

        <span v-else class="text-[10px] font-medium text-amber-800">
          中心仓需求固定 0（可拖拽移动）
        </span>

        <button
          type="button"
          aria-label="关闭节点编辑"
          @click="clearSelectedNode"
          class="rounded p-0.5 text-slate-400 transition hover:bg-indigo-100 hover:text-slate-700"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <!-- 纯净画布绘图区 -->
    <div ref="containerRef" class="relative min-h-0 flex-1 bg-slate-100">
      <canvas
        ref="canvasRef"
        :class="['block h-full w-full touch-none select-none', canvasCursorClass]"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerCancel"
        @pointerleave="handlePointerLeave"
      />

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
                  : unservedReasonMap.get(hoveredNode.id) === 'overload'
                    ? 'bg-rose-100 text-rose-700'
                    : unservedReasonMap.get(hoveredNode.id) === 'fleet_limit'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-700',
              ]"
            >
              {{
                hoveredNode.type === 'depot'
                  ? '配送中心'
                  : unservedReasonMap.get(hoveredNode.id) === 'overload'
                    ? '超载未分配'
                    : unservedReasonMap.get(hoveredNode.id) === 'fleet_limit'
                      ? '缺车未分配'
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

    <!-- 画布外置底部比例尺与坐标栏 -->
    <div
      class="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-2.5 py-1 text-[10px] tabular-nums text-slate-600 sm:text-[11px]"
    >
      <div class="flex items-center gap-1.5 font-medium">
        <span class="inline-block h-1.5 w-5 border-x-2 border-b-2 border-slate-600" />
        <span>200 单位 ≈ {{ (200 * distanceScale).toFixed(1) }} km</span>
      </div>
      <div class="truncate text-slate-500">
        <template v-if="cursorLogical">
          坐标 ({{ cursorLogical.x.toFixed(0) }}, {{ cursorLogical.y.toFixed(0) }})
        </template>
        <template v-else-if="selectedVehicleIndex !== null || selectedNodeId !== null">
          点空白处取消选中 · 拖拽移动节点
        </template>
        <template v-else>
          点空白加客户 ({{ defaultDemand }}) · 拖拽移动
        </template>
      </div>
    </div>
  </div>
</template>
