<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as echarts from 'echarts/core';
import { BarChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDollarSign,
  Crosshair,
  Gauge,
  Info,
  Route,
  TrendingDown,
  Truck,
} from 'lucide-vue-next';
import {
  DEFAULT_DETOUR_FACTOR,
  computeMinVehiclesLowerBound,
  evaluateSolutionComparison,
  resolveDetourFactor,
} from '../algorithms/distance';
import type {
  VehicleConfig,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';
import type { CanvasViewMode } from '../utils/export';
import {
  formatLocalSearchSummary,
  formatSignedDelta,
  normalizeZero,
} from '../utils/format';
import RouteTable from './RouteTable.vue';

echarts.use([
  BarChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
]);

const props = withDefaults(
  defineProps<{
    baselineSolution: VrpSolution;
    optimizedSolution: VrpSolution;
    nodes: readonly VrpNode[];
    config: VehicleConfig;
    viewMode: CanvasViewMode;
    optimizationShortLabel?: string;
    selectedRoute?: { scheme: 'optimized' | 'baseline'; vehicleIndex: number } | null;
    hoveredRoute?: { scheme: 'optimized' | 'baseline'; vehicleIndex: number } | null;
  }>(),
  {
    optimizationShortLabel: '跨路径增强',
    selectedRoute: null,
    hoveredRoute: null,
  },
);

const emit = defineEmits<{
  (
    e: 'select-route',
    payload: { scheme: 'optimized' | 'baseline'; vehicleIndex: number } | null,
  ): void;
  (
    e: 'hover-route',
    payload: { scheme: 'optimized' | 'baseline'; vehicleIndex: number } | null,
  ): void;
  (e: 'locate-node', nodeId: string): void;
  (e: 'export-route-pack', route: VehicleRoute): void;
}>();

const compareChartEl = ref<HTMLDivElement | null>(null);
const loadChartEl = ref<HTMLDivElement | null>(null);
const inspectedScheme = ref<'optimized' | 'baseline'>('optimized');

let compareChart: echarts.ECharts | null = null;
let loadChart: echarts.ECharts | null = null;
let chartResizeObserver: ResizeObserver | null = null;

watch(
  () => props.viewMode,
  (mode) => {
    if (mode === 'baseline') {
      inspectedScheme.value = 'baseline';
    } else if (mode === 'optimized') {
      inspectedScheme.value = 'optimized';
    }
  },
  { immediate: true },
);

watch(
  () => props.hoveredRoute,
  (hovered) => {
    if (hovered && props.viewMode === 'split') {
      inspectedScheme.value = hovered.scheme;
    }
  },
);

const comparison = computed(() =>
  evaluateSolutionComparison(props.baselineSolution, props.optimizedSolution),
);

const loadRateDiffPct = computed(() =>
  normalizeZero(comparison.value.loadRateDiff * 100),
);

const detourFactor = computed(() =>
  resolveDetourFactor(props.config.detourFactor, DEFAULT_DETOUR_FACTOR),
);

const minVehiclesLowerBound = computed(() =>
  computeMinVehiclesLowerBound(props.nodes, props.config.maxCapacity),
);

const localSearchStats = computed(
  () => props.optimizedSolution.localSearchStats ?? null,
);

const localSearchSummary = computed(() =>
  localSearchStats.value
    ? formatLocalSearchSummary(localSearchStats.value)
    : null,
);

const reachedVehicleLowerBound = computed(
  () =>
    props.optimizedSolution.unservedClients.length === 0 &&
    minVehiclesLowerBound.value > 0 &&
    props.optimizedSolution.metrics.vehiclesUsed === minVehiclesLowerBound.value,
);

const inspectedSolution = computed(() =>
  inspectedScheme.value === 'baseline'
    ? props.baselineSolution
    : props.optimizedSolution,
);

const alertSolution = computed(() =>
  props.viewMode === 'baseline'
    ? props.baselineSolution
    : props.viewMode === 'split'
      ? inspectedSolution.value
      : props.optimizedSolution,
);

const overloadClients = computed(() =>
  alertSolution.value.unservedClients.filter((c) => c.reason === 'overload'),
);

const fleetLimitClients = computed(() =>
  alertSolution.value.unservedClients.filter((c) => c.reason === 'fleet_limit'),
);

const activeSelectedIndexForInspected = computed(() =>
  props.selectedRoute?.scheme === inspectedScheme.value
    ? props.selectedRoute.vehicleIndex
    : null,
);

const activeHoveredIndexForInspected = computed(() =>
  props.hoveredRoute?.scheme === inspectedScheme.value
    ? props.hoveredRoute.vehicleIndex
    : null,
);

const compactOptAxisLabel = computed(() => {
  const level = props.optimizedSolution.optimizationLevel;
  if (level === 'cw_only') return '优化(CW)';
  if (level === 'cw_2opt') return '优化(2-Opt)';
  return '优化(跨路径)';
});

const compactOptTag = computed(() => {
  const level = props.optimizedSolution.optimizationLevel;
  if (level === 'cw_only') return '优化 · 仅CW';
  if (level === 'cw_2opt') return '优化 · 2-Opt';
  return '优化 · 跨路径';
});

function renderCompareChart() {
  if (!compareChart) return;
  const nn = props.baselineSolution.metrics;
  const cw = props.optimizedSolution.metrics;

  compareChart.setOption({
    backgroundColor: 'transparent',
    animationDuration: 260,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: '#0f172a',
      borderColor: '#334155',
      textStyle: { color: '#f1f5f9', fontSize: 11 },
    },
    legend: {
      top: 0,
      textStyle: { fontSize: 10.5, color: '#cbd5e1' },
      itemWidth: 10,
      itemHeight: 7,
    },
    grid: {
      left: 40,
      right: 44,
      top: 38,
      bottom: 24,
    },
    xAxis: {
      type: 'category',
      data: ['基准(最近邻)', compactOptAxisLabel.value],
      axisLabel: {
        interval: 0,
        fontSize: 10,
        color: '#cbd5e1',
        fontWeight: 600,
      },
      axisLine: { lineStyle: { color: '#334155' } },
    },
    yAxis: [
      {
        type: 'value',
        splitNumber: 4,
        axisLabel: { fontSize: 10, color: '#cbd5e1' },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      {
        type: 'value',
        splitNumber: 4,
        axisLabel: { fontSize: 10, color: '#cbd5e1' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '总里程 (km)',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 28,
        itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0] },
        label: {
          show: true,
          position: 'top',
          fontSize: 9.5,
          color: '#c7d2fe',
          formatter: ({ value }: { value: number }) => value.toFixed(1),
        },
        data: [
          Number(nn.totalDistance.toFixed(2)),
          Number(cw.totalDistance.toFixed(2)),
        ],
      },
      {
        name: '总成本 (元)',
        type: 'bar',
        yAxisIndex: 1,
        barMaxWidth: 28,
        itemStyle: { color: '#10b981', borderRadius: [4, 4, 0, 0] },
        label: {
          show: true,
          position: 'top',
          fontSize: 9.5,
          color: '#6ee7b7',
          formatter: ({ value }: { value: number }) => `¥${Math.round(value)}`,
        },
        data: [Number(nn.totalCost.toFixed(1)), Number(cw.totalCost.toFixed(1))],
      },
    ],
  });
}

function renderLoadChart() {
  if (!loadChart) return;
  const routes = inspectedSolution.value.routes;
  const labels = routes.map((r) => `V${r.vehicleIndex + 1}`);
  const highlightIdx =
    activeHoveredIndexForInspected.value ?? activeSelectedIndexForInspected.value;

  loadChart.setOption({
    backgroundColor: 'transparent',
    animationDuration: 260,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: '#0f172a',
      borderColor: '#334155',
      textStyle: { color: '#f1f5f9', fontSize: 11 },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params];
        const first = list[0] as { dataIndex?: number } | undefined;
        const route =
          first?.dataIndex !== undefined ? routes[first.dataIndex] : undefined;
        if (!route) return '';
        return [
          `<strong>车次 #${route.vehicleIndex + 1}</strong>`,
          `装载量：${route.totalLoad.toFixed(1)} / ${props.config.maxCapacity} t`,
          `满载率：${(route.loadRate * 100).toFixed(1)}%`,
          `里程：${route.distance.toFixed(2)} km`,
        ].join('<br/>');
      },
    },
    legend: {
      top: 0,
      textStyle: { fontSize: 10.5, color: '#cbd5e1' },
      itemWidth: 10,
      itemHeight: 7,
    },
    grid: {
      left: 34,
      right: 40,
      top: 38,
      bottom: 24,
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { fontSize: 10.5, color: '#cbd5e1', fontWeight: 600 },
      axisLine: { lineStyle: { color: '#334155' } },
    },
    yAxis: [
      {
        type: 'value',
        max: (val: { max: number }) =>
          Math.max(props.config.maxCapacity, Math.ceil(val.max)),
        axisLabel: { fontSize: 10, color: '#cbd5e1' },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      {
        type: 'value',
        min: 0,
        max: 100,
        axisLabel: { fontSize: 10, color: '#cbd5e1', formatter: '{value}%' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '实际装载量 (t)',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 22,
        color: '#38bdf8',
        data: routes.map((r) => ({
          value: Number(r.totalLoad.toFixed(2)),
          itemStyle: {
            color: r.color,
            borderRadius: [4, 4, 0, 0],
            opacity:
              highlightIdx !== null && highlightIdx !== r.vehicleIndex ? 0.3 : 1,
          },
        })),
        markLine: {
          symbol: 'none',
          silent: true,
          lineStyle: { color: '#f43f5e', type: 'dashed', width: 1.4 },
          label: {
            position: 'insideStartTop',
            distance: 4,
            formatter: `限重 ${props.config.maxCapacity}t`,
            fontSize: 10,
            fontWeight: 600,
            color: '#fda4af',
          },
          data: [{ yAxis: props.config.maxCapacity }],
        },
      },
      {
        name: '满载率 (%)',
        type: 'bar',
        yAxisIndex: 1,
        barMaxWidth: 14,
        color: '#8b5cf6',
        itemStyle: { color: '#8b5cf6', borderRadius: [4, 4, 0, 0], opacity: 0.72 },
        data: routes.map((r) => Number((r.loadRate * 100).toFixed(1))),
      },
    ],
  });
}

function syncAndRenderCharts() {
  if (
    compareChartEl.value &&
    compareChartEl.value.clientWidth > 0 &&
    compareChartEl.value.clientHeight > 0
  ) {
    if (!compareChart) {
      compareChart = echarts.init(compareChartEl.value);
    } else {
      compareChart.resize();
    }
    renderCompareChart();
  }

  if (
    loadChartEl.value &&
    loadChartEl.value.clientWidth > 0 &&
    loadChartEl.value.clientHeight > 0
  ) {
    if (!loadChart) {
      loadChart = echarts.init(loadChartEl.value);
      loadChart.on('click', (params) => {
        if (typeof params.dataIndex === 'number') {
          const route = inspectedSolution.value.routes[params.dataIndex];
          if (route) {
            const nextSelected =
              activeSelectedIndexForInspected.value === route.vehicleIndex
                ? null
                : {
                    scheme: inspectedScheme.value,
                    vehicleIndex: route.vehicleIndex,
                  };
            emit('select-route', nextSelected);
          }
        }
      });
      loadChart.on('mouseover', (params) => {
        if (typeof params.dataIndex === 'number') {
          const route = inspectedSolution.value.routes[params.dataIndex];
          if (route) {
            emit('hover-route', {
              scheme: inspectedScheme.value,
              vehicleIndex: route.vehicleIndex,
            });
          }
        }
      });
      loadChart.on('mouseout', () => {
        emit('hover-route', null);
      });
    } else {
      loadChart.resize();
    }
    renderLoadChart();
  }
}

onMounted(() => {
  syncAndRenderCharts();
  if (typeof ResizeObserver !== 'undefined') {
    chartResizeObserver = new ResizeObserver(() => {
      syncAndRenderCharts();
    });
    if (compareChartEl.value) chartResizeObserver.observe(compareChartEl.value);
    if (loadChartEl.value) chartResizeObserver.observe(loadChartEl.value);
  }
  window.addEventListener('resize', syncAndRenderCharts);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncAndRenderCharts);
  chartResizeObserver?.disconnect();
  compareChart?.dispose();
  loadChart?.dispose();
  compareChart = null;
  loadChart = null;
});

watch(
  () => [
    props.baselineSolution,
    props.optimizedSolution,
    props.config,
    props.viewMode,
    props.selectedRoute,
    props.hoveredRoute,
    props.optimizationShortLabel,
    inspectedScheme.value,
  ],
  () => {
    syncAndRenderCharts();
  },
  { deep: true },
);
</script>

<template>
  <div class="space-y-3 text-xs text-slate-200">
    <!-- 1. 客户覆盖率与同口径校验 -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <span class="text-[11px] font-bold text-slate-100">覆盖率与同口径校验</span>
        <span
          v-if="!comparison.comparable"
          data-testid="incomparable-badge"
          class="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300"
        >
          <AlertTriangle class="h-3 w-3 shrink-0" />
          {{ comparison.incomparableReason }}
        </span>
        <span
          v-else-if="comparison.bothFullyServed"
          class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30"
        >
          <CheckCircle2 class="h-3 w-3" />
          100% 全覆盖可比
        </span>
        <span
          v-else
          class="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300 ring-1 ring-indigo-500/30"
        >
          服务对象一致 · 同口径可比
        </span>
      </div>

      <div class="mt-2 grid grid-cols-2 gap-2 text-[11px]">
        <div class="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5">
          <div class="truncate text-[10px] font-semibold whitespace-nowrap text-indigo-300">
            {{ compactOptTag }}
          </div>
          <div class="mt-0.5 font-bold whitespace-nowrap tabular-nums text-slate-100">
            {{ optimizedSolution.servedCount }} / {{ optimizedSolution.totalCount }} 个客户
          </div>
        </div>
        <div class="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5">
          <div class="truncate text-[10px] font-semibold whitespace-nowrap text-sky-300">
            基准 · 最近邻
          </div>
          <div class="mt-0.5 font-bold whitespace-nowrap tabular-nums text-slate-100">
            {{ baselineSolution.servedCount }} / {{ baselineSolution.totalCount }} 个客户
          </div>
        </div>
      </div>
    </section>

    <!-- 2. 按原因分类的未分配客户诊断告警（点击条目自动定位画布节点） -->
    <section
      v-if="alertSolution.unservedClients.length > 0"
      role="alert"
      data-testid="unserved-diagnostic-panel"
      class="space-y-2 rounded-xl border border-rose-500/35 bg-rose-950/25 p-3"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <AlertTriangle class="h-3.5 w-3.5 shrink-0 text-rose-400" />
          <h3 class="text-[11px] font-bold text-rose-200">
            未分配诊断 ({{ alertSolution.unservedClients.length }} 个)
          </h3>
        </div>
        <span class="text-[10px] text-slate-300">点击定位节点</span>
      </div>

      <!-- overload -->
      <div
        v-if="overloadClients.length > 0"
        class="rounded-lg border border-rose-500/30 bg-slate-950/75 p-2"
      >
        <div class="flex items-center justify-between text-[10.5px]">
          <span class="font-bold text-rose-300">
            单点超载 ({{ overloadClients.length }})
          </span>
          <span class="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9.5px] text-rose-300">
            overload
          </span>
        </div>
        <p class="mt-0.5 text-[10px] text-rose-200/90">
          需求超单车限重 ({{ config.maxCapacity }}t)，需调高限重或拆单：
        </p>
        <div class="workbench-scroll mt-1.5 flex max-h-24 flex-wrap gap-1 overflow-y-auto pr-0.5">
          <button
            v-for="client in overloadClients"
            :key="`diag-ov-${client.id}`"
            type="button"
            :data-testid="`locate-unserved-${client.id}`"
            @click="emit('locate-node', client.id)"
            class="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 transition hover:bg-rose-500/30"
          >
            <Crosshair class="h-2.5 w-2.5 text-rose-300" />
            <span>{{ client.id }}·{{ client.label }}</span>
            <span class="tabular-nums text-rose-300">({{ client.demand }}t)</span>
          </button>
        </div>
      </div>

      <!-- fleet_limit -->
      <div
        v-if="fleetLimitClients.length > 0"
        class="rounded-lg border border-amber-500/30 bg-slate-950/75 p-2"
      >
        <div class="flex items-center justify-between text-[10.5px]">
          <span class="font-bold text-amber-300">
            车数/总运力不足 ({{ fleetLimitClients.length }})
          </span>
          <span class="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-300">
            fleet_limit
          </span>
        </div>
        <p class="mt-0.5 text-[10px] text-amber-200/90">
          受限车辆上限 ({{ config.maxVehicles }} 辆) 或余量，需增车或提限重：
        </p>
        <div class="workbench-scroll mt-1.5 flex max-h-24 flex-wrap gap-1 overflow-y-auto pr-0.5">
          <button
            v-for="client in fleetLimitClients"
            :key="`diag-fl-${client.id}`"
            type="button"
            :data-testid="`locate-unserved-${client.id}`"
            @click="emit('locate-node', client.id)"
            class="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/30"
          >
            <Crosshair class="h-2.5 w-2.5 text-amber-300" />
            <span>{{ client.id }}·{{ client.label }}</span>
            <span class="tabular-nums text-amber-300">({{ client.demand }}t)</span>
          </button>
        </div>
      </div>
    </section>

    <!-- 3. 4 张核心 KPI 对比卡片 -->
    <div class="grid grid-cols-2 gap-2">
      <!-- KPI 1 -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
        <div class="flex items-center justify-between text-[10.5px] text-slate-300">
          <span>总配送里程</span>
          <Route class="h-3.5 w-3.5 text-indigo-400" />
        </div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class="text-base font-bold tabular-nums text-slate-50">
            {{ optimizedSolution.metrics.totalDistance.toFixed(2) }}
          </span>
          <span class="text-[10.5px] text-slate-300">km</span>
        </div>
        <div class="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
          <template v-if="comparison.comparable && comparison.distanceSaved !== null && comparison.distanceSavedPercent !== null">
            <span
              :class="[
                'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold whitespace-nowrap',
                comparison.distanceSaved >= 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300',
              ]"
            >
              <TrendingDown class="h-2.5 w-2.5" />
              {{
                normalizeZero(comparison.distanceSaved) >= 0
                  ? `降 ${Math.abs(normalizeZero(comparison.distanceSavedPercent)).toFixed(1)}%`
                  : `增 ${Math.abs(normalizeZero(comparison.distanceSavedPercent)).toFixed(1)}%`
              }}
            </span>
          </template>
          <span v-else class="rounded-full bg-slate-800 px-1.5 py-0.5 whitespace-nowrap text-slate-300">
            暂不可比
          </span>
          <span class="whitespace-nowrap tabular-nums text-slate-300">
            基线 {{ baselineSolution.metrics.totalDistance.toFixed(1) }}
          </span>
        </div>
      </div>

      <!-- KPI 2 -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
        <div class="flex items-center justify-between text-[10.5px] text-slate-300">
          <span>总配送成本</span>
          <CircleDollarSign class="h-3.5 w-3.5 text-emerald-400" />
        </div>
        <div class="mt-1 flex items-baseline gap-0.5">
          <span class="text-[11px] text-slate-300">¥</span>
          <span class="text-base font-bold tabular-nums text-slate-50">
            {{ optimizedSolution.metrics.totalCost.toFixed(1) }}
          </span>
        </div>
        <div class="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
          <template v-if="comparison.comparable && comparison.costSaved !== null && comparison.costSavedPercent !== null">
            <span
              :class="[
                'rounded-full px-1.5 py-0.5 font-semibold whitespace-nowrap',
                comparison.costSaved >= 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300',
              ]"
            >
              {{
                normalizeZero(comparison.costSaved) >= 0
                  ? `省 ${Math.abs(normalizeZero(comparison.costSavedPercent)).toFixed(1)}%`
                  : `增 ${Math.abs(normalizeZero(comparison.costSavedPercent)).toFixed(1)}%`
              }}
            </span>
          </template>
          <span v-else class="rounded-full bg-slate-800 px-1.5 py-0.5 whitespace-nowrap text-slate-300">
            暂不可比
          </span>
          <span class="whitespace-nowrap tabular-nums text-slate-300">
            基线 ¥{{ baselineSolution.metrics.totalCost.toFixed(0) }}
          </span>
        </div>
      </div>

      <!-- KPI 3 -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
        <div class="flex items-center justify-between text-[10.5px] text-slate-300">
          <span>派车数量</span>
          <Truck class="h-3.5 w-3.5 text-indigo-400" />
        </div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class="text-base font-bold tabular-nums text-slate-50">
            {{ optimizedSolution.metrics.vehiclesUsed }}
          </span>
          <span class="text-[10.5px] text-slate-300">/ {{ config.maxVehicles }} 辆</span>
        </div>
        <div class="mt-1 flex items-center gap-1 text-[10px]">
          <template v-if="comparison.comparable">
            <span
              :class="[
                'rounded-full px-1.5 py-0.5 font-semibold whitespace-nowrap',
                comparison.vehiclesSaved > 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : comparison.vehiclesSaved === 0
                    ? 'bg-slate-800 text-slate-200'
                    : 'bg-amber-500/15 text-amber-300',
              ]"
            >
              {{
                comparison.vehiclesSaved > 0
                  ? `少用 ${comparison.vehiclesSaved} 辆`
                  : comparison.vehiclesSaved === 0
                    ? '车数持平'
                    : `多用 ${Math.abs(comparison.vehiclesSaved)} 辆`
              }}
            </span>
          </template>
          <span v-else class="rounded-full bg-slate-800 px-1.5 py-0.5 whitespace-nowrap text-slate-300">
            暂不可比
          </span>
          <span class="truncate text-slate-300">
            基线 {{ baselineSolution.metrics.vehiclesUsed }} 辆
          </span>
        </div>
      </div>

      <!-- KPI 4 -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
        <div class="flex items-center justify-between text-[10.5px] text-slate-300">
          <span>平均满载率</span>
          <Gauge class="h-3.5 w-3.5 text-amber-400" />
        </div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class="text-base font-bold tabular-nums text-slate-50">
            {{ (optimizedSolution.metrics.avgLoadRate * 100).toFixed(1) }}
          </span>
          <span class="text-[10.5px] text-slate-300">%</span>
        </div>
        <div class="mt-1 flex items-center gap-1 text-[10px]">
          <template v-if="comparison.comparable">
            <span
              :class="[
                'rounded-full px-1.5 py-0.5 font-semibold whitespace-nowrap',
                loadRateDiffPct >= 0
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : 'bg-slate-800 text-slate-200',
              ]"
            >
              {{ formatSignedDelta(loadRateDiffPct, 1, '%') }}
            </span>
          </template>
          <span v-else class="rounded-full bg-slate-800 px-1.5 py-0.5 whitespace-nowrap text-slate-300">
            暂不可比
          </span>
          <span class="truncate text-slate-300">
            基线 {{ (baselineSolution.metrics.avgLoadRate * 100).toFixed(1) }}%
          </span>
        </div>
      </div>
    </div>

    <!-- 3.5 启发式下界、局部搜索降幅与估算口径透明化说明 -->
    <section
      data-testid="heuristic-diagnostics-card"
      class="space-y-2 rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 text-[10.5px]"
    >
      <div class="grid grid-cols-2 gap-2">
        <div class="rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5">
          <div class="text-[10px] text-slate-300">理论最少车数下界</div>
          <div class="mt-0.5 flex items-center justify-between gap-1">
            <span class="font-bold tabular-nums text-slate-100">
              {{ minVehiclesLowerBound }} 辆
            </span>
            <span
              v-if="reachedVehicleLowerBound"
              class="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold whitespace-nowrap text-emerald-300"
            >
              已达下界
            </span>
            <span
              v-else-if="minVehiclesLowerBound > 0"
              class="text-[9.5px] tabular-nums text-slate-400"
            >
              ⌈Σq/Q⌉
            </span>
          </div>
        </div>

        <div class="rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5">
          <div class="text-[10px] text-slate-300">局部搜索较初始解</div>
          <div class="mt-0.5 font-bold tabular-nums">
            <template v-if="optimizedSolution.optimizationLevel === 'cw_only'">
              <span class="text-[10px] font-medium text-slate-400">仅 CW 初始解</span>
            </template>
            <template
              v-else-if="
                localSearchStats &&
                localSearchStats.finalServedCount > localSearchStats.initialServedCount
              "
            >
              <span class="text-emerald-300">
                增覆盖 +{{ localSearchStats.finalServedCount - localSearchStats.initialServedCount }} 点
              </span>
            </template>
            <template v-else-if="localSearchSummary">
              <span
                data-testid="local-search-summary-primary"
                :class="[
                  localSearchSummary.isZero
                    ? 'text-[10px] font-medium text-slate-300'
                    : localSearchSummary.isImproved
                      ? 'text-emerald-300'
                      : 'text-amber-300',
                ]"
              >
                {{ localSearchSummary.primaryText }}
              </span>
              <span
                v-if="localSearchSummary.secondaryText"
                data-testid="local-search-summary-secondary"
                class="ml-1 text-[9.5px] font-normal text-slate-300"
              >
                {{ localSearchSummary.secondaryText }}
              </span>
            </template>
            <template v-else>
              <span class="text-slate-400">—</span>
            </template>
          </div>
        </div>
      </div>

      <div
        class="flex items-start gap-1.5 rounded-lg border border-slate-800/80 bg-slate-950/60 px-2 py-1.5 text-[10px] leading-snug text-slate-300"
      >
        <Info class="mt-0.5 h-3 w-3 shrink-0 text-sky-400" />
        <span>
          估算里程 = 平面直线距离 × 迂回系数 (<strong class="text-slate-100">{{ detourFactor.toFixed(2) }}</strong>)，不含真实路网/交通/时间窗约束；当前为启发式对比而非全局最优证明。
        </span>
      </div>
    </section>

    <!-- 4. ECharts 图表 (a) -->
    <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
      <div class="mb-1 flex items-center justify-between">
        <h3 class="text-[11px] font-bold text-slate-100">
          基准 vs 优化 · 总里程与总成本
        </h3>
        <span class="text-[10px] text-slate-400">ECharts 双轴图</span>
      </div>
      <div ref="compareChartEl" class="h-36 w-full" />
    </div>

    <!-- 5. ECharts 图表 (b) -->
    <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
      <div class="mb-1 flex items-center justify-between">
        <h3 class="text-[11px] font-bold text-slate-100">
          {{ inspectedScheme === 'baseline' ? '基准方案' : '优化方案' }} · 车次装载与满载率
        </h3>
        <span class="text-[10px] text-slate-400">悬停/点击联动</span>
      </div>
      <div ref="loadChartEl" class="h-36 w-full" />
    </div>

    <!-- 6. 双向高亮车次明细列表 -->
    <RouteTable
      :solution="inspectedSolution"
      :baseline-solution="baselineSolution"
      :nodes="nodes"
      :config="config"
      :active-scheme="inspectedScheme"
      :allow-scheme-switch="viewMode === 'split' || viewMode === 'compare'"
      :selected-vehicle-index="activeSelectedIndexForInspected"
      :hovered-vehicle-index="activeHoveredIndexForInspected"
      :optimization-short-label="compactOptTag"
      @update:active-scheme="inspectedScheme = $event"
      @select-route="
        emit(
          'select-route',
          $event === null ? null : { scheme: inspectedScheme, vehicleIndex: $event },
        )
      "
      @hover-route="
        emit(
          'hover-route',
          $event === null ? null : { scheme: inspectedScheme, vehicleIndex: $event },
        )
      "
      @export-route-pack="emit('export-route-pack', $event)"
    />
  </div>
</template>
