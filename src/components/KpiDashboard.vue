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
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Gauge,
  Route,
  TrendingDown,
  Truck,
} from 'lucide-vue-next';
import { evaluateSolutionComparison } from '../algorithms/distance';
import type { VehicleConfig, VrpSolution } from '../types/vrp';
import type { CanvasViewMode } from '../utils/export';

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
    config: VehicleConfig;
    selectedVehicleIndex?: number | null;
    viewMode?: CanvasViewMode;
    optimizationShortLabel?: string;
  }>(),
  {
    selectedVehicleIndex: null,
    viewMode: 'compare',
    optimizationShortLabel: 'CW+跨路径',
  },
);

const emit = defineEmits<{
  (e: 'select-route', vehicleIndex: number | null): void;
}>();

const compareChartEl = ref<HTMLDivElement | null>(null);
const loadChartEl = ref<HTMLDivElement | null>(null);
const showOptUnserved = ref(false);
const showBaseUnserved = ref(false);

// 保持纯 JS 变量存放 ECharts 实例，避免 Vue 响应式代理干扰
let compareChart: echarts.ECharts | null = null;
let loadChart: echarts.ECharts | null = null;
let chartResizeObserver: ResizeObserver | null = null;

const comparison = computed(() =>
  evaluateSolutionComparison(props.baselineSolution, props.optimizedSolution),
);

const loadRateDiffPct = computed(() => comparison.value.loadRateDiff * 100);

const loadChartSolution = computed(() =>
  props.viewMode === 'baseline'
    ? props.baselineSolution
    : props.optimizedSolution,
);

const isBaselineLoadView = computed(() => props.viewMode === 'baseline');

function renderCompareChart() {
  if (!compareChart) return;
  const nn = props.baselineSolution.metrics;
  const cw = props.optimizedSolution.metrics;

  compareChart.setOption({
    animationDuration: 300,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
    },
    legend: {
      top: 0,
      textStyle: { fontSize: 11, color: '#475569' },
      itemWidth: 12,
      itemHeight: 8,
    },
    grid: {
      left: 48,
      right: 54,
      top: 36,
      bottom: 28,
    },
    xAxis: {
      type: 'category',
      data: ['基准(最近邻)', `优化(${props.optimizationShortLabel})`],
      axisLabel: {
        interval: 0,
        fontSize: 10,
        color: '#334155',
        fontWeight: 600,
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
    },
    yAxis: [
      {
        type: 'value',
        name: '里程(km)',
        splitNumber: 4,
        nameTextStyle: { fontSize: 10, color: '#64748b' },
        axisLabel: { fontSize: 10, color: '#64748b' },
        splitLine: { lineStyle: { color: '#f1f5f9' } },
      },
      {
        type: 'value',
        name: '成本(元)',
        splitNumber: 4,
        nameTextStyle: { fontSize: 10, color: '#64748b' },
        axisLabel: { fontSize: 10, color: '#64748b' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '总里程 (km)',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 32,
        itemStyle: { color: '#4f46e5', borderRadius: [5, 5, 0, 0] },
        label: {
          show: true,
          position: 'top',
          fontSize: 10,
          color: '#312e81',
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
        barMaxWidth: 32,
        itemStyle: { color: '#10b981', borderRadius: [5, 5, 0, 0] },
        label: {
          show: true,
          position: 'top',
          fontSize: 10,
          color: '#065f46',
          formatter: ({ value }: { value: number }) => `¥${Math.round(value)}`,
        },
        data: [Number(nn.totalCost.toFixed(1)), Number(cw.totalCost.toFixed(1))],
      },
    ],
  });
}

function renderLoadChart() {
  if (!loadChart) return;
  const routes = loadChartSolution.value.routes;
  const labels = routes.map((r) => `V${r.vehicleIndex + 1}`);

  loadChart.setOption({
    animationDuration: 300,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params];
        const first = list[0] as { dataIndex?: number } | undefined;
        const route =
          first?.dataIndex !== undefined ? routes[first.dataIndex] : undefined;
        if (!route) return '';
        return [
          `<strong>车次 #${route.vehicleIndex + 1}</strong>`,
          `装载量：${route.totalLoad.toFixed(1)} / ${props.config.maxCapacity}`,
          `满载率：${(route.loadRate * 100).toFixed(1)}%`,
          `里程：${route.distance.toFixed(2)} km`,
        ].join('<br/>');
      },
    },
    legend: {
      top: 0,
      textStyle: { fontSize: 11, color: '#475569' },
      itemWidth: 12,
      itemHeight: 8,
    },
    grid: {
      left: 40,
      right: 46,
      top: 38,
      bottom: 26,
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { fontSize: 11, color: '#334155', fontWeight: 600 },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
    },
    yAxis: [
      {
        type: 'value',
        name: '载重',
        max: (val: { max: number }) =>
          Math.max(props.config.maxCapacity, Math.ceil(val.max)),
        nameTextStyle: { fontSize: 10, color: '#64748b' },
        axisLabel: { fontSize: 10, color: '#64748b' },
        splitLine: { lineStyle: { color: '#f1f5f9' } },
      },
      {
        type: 'value',
        name: '满载(%)',
        min: 0,
        max: 100,
        nameTextStyle: { fontSize: 10, color: '#64748b' },
        axisLabel: { fontSize: 10, color: '#64748b', formatter: '{value}%' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '实际装载量',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 24,
        color: '#3b82f6',
        data: routes.map((r) => ({
          value: Number(r.totalLoad.toFixed(2)),
          itemStyle: {
            color: r.color,
            borderRadius: [4, 4, 0, 0],
            opacity:
              props.selectedVehicleIndex !== null &&
              props.selectedVehicleIndex !== undefined &&
              props.selectedVehicleIndex !== r.vehicleIndex
                ? 0.35
                : 1,
          },
        })),
        markLine: {
          symbol: 'none',
          silent: true,
          lineStyle: { color: '#f43f5e', type: 'dashed', width: 1.4 },
          label: {
            position: 'insideStartTop',
            distance: 4,
            formatter: `限重 ${props.config.maxCapacity}`,
            fontSize: 10,
            fontWeight: 600,
            color: '#e11d48',
          },
          data: [{ yAxis: props.config.maxCapacity }],
        },
      },
      {
        name: '满载率 (%)',
        type: 'bar',
        yAxisIndex: 1,
        barMaxWidth: 16,
        color: '#8b5cf6',
        itemStyle: { color: '#8b5cf6', borderRadius: [4, 4, 0, 0], opacity: 0.78 },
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
          const route = loadChartSolution.value.routes[params.dataIndex];
          if (route) {
            emit(
              'select-route',
              props.selectedVehicleIndex === route.vehicleIndex
                ? null
                : route.vehicleIndex,
            );
          }
        }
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
    props.selectedVehicleIndex,
    props.viewMode,
    props.optimizationShortLabel,
  ],
  () => {
    syncAndRenderCharts();
  },
  { deep: true },
);
</script>

<template>
  <div class="space-y-3">
    <!-- 双方案服务覆盖率与同口径可比性校验卡片 -->
    <div class="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-bold text-slate-800">客户覆盖率与对比口径</span>
        <span
          v-if="!comparison.comparable"
          data-testid="incomparable-badge"
          class="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800"
        >
          <AlertTriangle class="h-3 w-3 shrink-0 text-amber-600" />
          {{ comparison.incomparableReason }}
        </span>
        <span
          v-else-if="comparison.bothFullyServed"
          class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
        >
          <CheckCircle2 class="h-3 w-3" />
          100% 全覆盖可比
        </span>
        <span
          v-else
          class="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
        >
          服务对象一致 · 同口径可比
        </span>
      </div>

      <div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <!-- 优化方案覆盖率 -->
        <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-[11px]">
          <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span class="whitespace-nowrap font-semibold text-indigo-700">
              优化 ({{ optimizationShortLabel }})
            </span>
            <span class="whitespace-nowrap font-bold tabular-nums text-slate-800">
              已服务：{{ optimizedSolution.servedCount }} / {{ optimizedSolution.totalCount }} 个客户
            </span>
          </div>
          <div
            v-if="optimizedSolution.unservedClients.length > 0"
            class="mt-1.5"
          >
            <button
              type="button"
              @click="showOptUnserved = !showOptUnserved"
              class="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline"
            >
              <span>未分配 {{ optimizedSolution.unservedClients.length }} 个</span>
              <ChevronUp v-if="showOptUnserved" class="h-3 w-3" />
              <ChevronDown v-else class="h-3 w-3" />
            </button>
            <div
              v-if="showOptUnserved"
              class="mt-1.5 max-h-24 space-y-1 overflow-y-auto rounded border border-rose-200 bg-white p-1.5"
            >
              <div
                v-for="client in optimizedSolution.unservedClients"
                :key="`opt-${client.id}`"
                class="flex items-center justify-between gap-1 text-[10px]"
              >
                <span class="truncate font-medium text-slate-700">
                  {{ client.id }} ({{ client.label }})
                </span>
                <span class="shrink-0 tabular-nums text-rose-700">
                  需求 {{ client.demand }} ·
                  {{ client.reason === 'overload' ? '超载' : '运力不足' }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- 基准方案覆盖率 -->
        <div class="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-[11px]">
          <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span class="whitespace-nowrap font-semibold text-slate-700">基准 (最近邻)</span>
            <span class="whitespace-nowrap font-bold tabular-nums text-slate-800">
              已服务：{{ baselineSolution.servedCount }} / {{ baselineSolution.totalCount }} 个客户
            </span>
          </div>
          <div
            v-if="baselineSolution.unservedClients.length > 0"
            class="mt-1.5"
          >
            <button
              type="button"
              @click="showBaseUnserved = !showBaseUnserved"
              class="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline"
            >
              <span>未分配 {{ baselineSolution.unservedClients.length }} 个</span>
              <ChevronUp v-if="showBaseUnserved" class="h-3 w-3" />
              <ChevronDown v-else class="h-3 w-3" />
            </button>
            <div
              v-if="showBaseUnserved"
              class="mt-1.5 max-h-24 space-y-1 overflow-y-auto rounded border border-rose-200 bg-white p-1.5"
            >
              <div
                v-for="client in baselineSolution.unservedClients"
                :key="`base-${client.id}`"
                class="flex items-center justify-between gap-1 text-[10px]"
              >
                <span class="truncate font-medium text-slate-700">
                  {{ client.id }} ({{ client.label }})
                </span>
                <span class="shrink-0 tabular-nums text-rose-700">
                  需求 {{ client.demand }} ·
                  {{ client.reason === 'overload' ? '超载' : '运力不足' }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 4 张核心 KPI 对比卡片 -->
    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-2">
      <!-- KPI 1: 总配送里程 -->
      <div class="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
        <div class="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>总配送里程</span>
          <Route class="h-3.5 w-3.5 text-indigo-600" />
        </div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class="text-lg font-bold tabular-nums text-slate-900">
            {{ optimizedSolution.metrics.totalDistance.toFixed(2) }}
          </span>
          <span class="text-[11px] text-slate-500">km</span>
        </div>
        <div class="mt-1.5 flex items-center gap-1 text-[11px]">
          <template v-if="comparison.comparable && comparison.distanceSaved !== null && comparison.distanceSavedPercent !== null">
            <span
              :class="[
                'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold',
                comparison.distanceSaved >= 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700',
              ]"
            >
              <TrendingDown class="h-3 w-3" />
              {{
                comparison.distanceSaved >= 0
                  ? `降 ${comparison.distanceSavedPercent.toFixed(1)}%`
                  : `增 ${Math.abs(comparison.distanceSavedPercent).toFixed(1)}%`
              }}
            </span>
            <span class="truncate text-slate-400">
              ({{
                comparison.distanceSaved >= 0
                  ? `-${comparison.distanceSaved.toFixed(1)}`
                  : `+${Math.abs(comparison.distanceSaved).toFixed(1)}`
              }} km)
            </span>
          </template>
          <template v-else>
            <span class="rounded-full bg-slate-100 px-1.5 py-0.5 font-medium text-slate-400">
              暂不可比
            </span>
            <span class="truncate text-slate-400">
              基准 {{ baselineSolution.metrics.totalDistance.toFixed(1) }} km
            </span>
          </template>
        </div>
      </div>

      <!-- KPI 2: 总配送成本 -->
      <div class="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
        <div class="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>总配送成本</span>
          <CircleDollarSign class="h-3.5 w-3.5 text-emerald-600" />
        </div>
        <div class="mt-1 flex items-baseline gap-0.5">
          <span class="text-xs font-semibold text-slate-500">¥</span>
          <span class="text-lg font-bold tabular-nums text-slate-900">
            {{ optimizedSolution.metrics.totalCost.toFixed(1) }}
          </span>
        </div>
        <div class="mt-1.5 flex items-center gap-1 text-[11px]">
          <template v-if="comparison.comparable && comparison.costSaved !== null && comparison.costSavedPercent !== null">
            <span
              :class="[
                'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold',
                comparison.costSaved >= 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700',
              ]"
            >
              {{
                comparison.costSaved >= 0
                  ? `省 ${comparison.costSavedPercent.toFixed(1)}%`
                  : `增 ${Math.abs(comparison.costSavedPercent).toFixed(1)}%`
              }}
            </span>
            <span class="truncate text-slate-400">
              ({{
                comparison.costSaved >= 0
                  ? `-¥${comparison.costSaved.toFixed(0)}`
                  : `+¥${Math.abs(comparison.costSaved).toFixed(0)}`
              }})
            </span>
          </template>
          <template v-else>
            <span class="rounded-full bg-slate-100 px-1.5 py-0.5 font-medium text-slate-400">
              暂不可比
            </span>
            <span class="truncate text-slate-400">
              基准 ¥{{ baselineSolution.metrics.totalCost.toFixed(0) }}
            </span>
          </template>
        </div>
      </div>

      <!-- KPI 3: 派车数量 -->
      <div class="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
        <div class="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>派车数量</span>
          <Truck class="h-3.5 w-3.5 text-indigo-600" />
        </div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class="text-lg font-bold tabular-nums text-slate-900">
            {{ optimizedSolution.metrics.vehiclesUsed }}
          </span>
          <span class="text-[11px] text-slate-500">
            / {{ config.maxVehicles }} 辆
          </span>
        </div>
        <div class="mt-1.5 flex items-center gap-1 text-[11px]">
          <template v-if="comparison.comparable">
            <span
              :class="[
                'rounded-full px-1.5 py-0.5 font-semibold',
                comparison.vehiclesSaved > 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : comparison.vehiclesSaved === 0
                    ? 'bg-slate-100 text-slate-600'
                    : 'bg-amber-50 text-amber-700',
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
          <span
            v-else
            class="rounded-full bg-slate-100 px-1.5 py-0.5 font-medium text-slate-400"
          >
            暂不可比
          </span>
          <span class="truncate text-slate-400">
            基线 {{ baselineSolution.metrics.vehiclesUsed }} 辆
          </span>
        </div>
      </div>

      <!-- KPI 4: 平均满载率 -->
      <div class="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
        <div class="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>平均满载率</span>
          <Gauge class="h-3.5 w-3.5 text-amber-600" />
        </div>
        <div class="mt-1 flex items-baseline gap-1">
          <span class="text-lg font-bold tabular-nums text-slate-900">
            {{ (optimizedSolution.metrics.avgLoadRate * 100).toFixed(1) }}
          </span>
          <span class="text-[11px] text-slate-500">%</span>
        </div>
        <div class="mt-1.5 flex items-center gap-1 text-[11px]">
          <template v-if="comparison.comparable">
            <span
              :class="[
                'rounded-full px-1.5 py-0.5 font-semibold',
                loadRateDiffPct >= 0
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'bg-slate-100 text-slate-600',
              ]"
            >
              {{ loadRateDiffPct >= 0 ? `+${loadRateDiffPct.toFixed(1)}%` : `${loadRateDiffPct.toFixed(1)}%` }}
            </span>
          </template>
          <span
            v-else
            class="rounded-full bg-slate-100 px-1.5 py-0.5 font-medium text-slate-400"
          >
            暂不可比
          </span>
          <span class="truncate text-slate-400">
            基线 {{ (baselineSolution.metrics.avgLoadRate * 100).toFixed(1) }}%
          </span>
        </div>
      </div>
    </div>

    <!-- ECharts 图表 (a): 基准 vs 优化方案对比 -->
    <div class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div class="mb-1 flex items-center justify-between">
        <h3 class="text-xs font-bold text-slate-800">
          基准 vs 优化 · 总里程与总成本对比
        </h3>
        <span class="text-[10px] text-slate-400">ECharts 双轴柱状图</span>
      </div>
      <div ref="compareChartEl" class="h-44 w-full" />
    </div>

    <!-- ECharts 图表 (b): 当前视图对应方案各车次装载量与满载率 -->
    <div class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div class="mb-1 flex items-center justify-between">
        <h3 class="text-xs font-bold text-slate-800">
          {{ isBaselineLoadView ? '基准方案' : '优化方案' }} · 各车次装载量与满载率
        </h3>
        <span class="text-[10px] text-slate-400">点击柱条高亮路线</span>
      </div>
      <div ref="loadChartEl" class="h-44 w-full" />
    </div>
  </div>
</template>
