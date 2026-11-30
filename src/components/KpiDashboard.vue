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
  CircleDollarSign,
  Gauge,
  Route,
  TrendingDown,
  Truck,
} from 'lucide-vue-next';
import type { VehicleConfig, VrpSolution } from '../types/vrp';

echarts.use([
  BarChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
]);

const props = defineProps<{
  baselineSolution: VrpSolution;
  optimizedSolution: VrpSolution;
  config: VehicleConfig;
  selectedVehicleIndex?: number | null;
}>();

const emit = defineEmits<{
  (e: 'select-route', vehicleIndex: number | null): void;
}>();

const compareChartEl = ref<HTMLDivElement | null>(null);
const loadChartEl = ref<HTMLDivElement | null>(null);

// 保持纯 JS 变量存放 ECharts 实例，避免 Vue 响应式代理干扰
let compareChart: echarts.ECharts | null = null;
let loadChart: echarts.ECharts | null = null;
let chartResizeObserver: ResizeObserver | null = null;

const distSaved = computed(
  () =>
    props.baselineSolution.metrics.totalDistance -
    props.optimizedSolution.metrics.totalDistance,
);
const distSavedPct = computed(() =>
  props.baselineSolution.metrics.totalDistance > 0
    ? (distSaved.value / props.baselineSolution.metrics.totalDistance) * 100
    : 0,
);

const costSaved = computed(
  () =>
    props.baselineSolution.metrics.totalCost -
    props.optimizedSolution.metrics.totalCost,
);
const costSavedPct = computed(() =>
  props.baselineSolution.metrics.totalCost > 0
    ? (costSaved.value / props.baselineSolution.metrics.totalCost) * 100
    : 0,
);

const vehiclesDiff = computed(
  () =>
    props.baselineSolution.metrics.vehiclesUsed -
    props.optimizedSolution.metrics.vehiclesUsed,
);

const loadRateDiffPct = computed(
  () =>
    (props.optimizedSolution.metrics.avgLoadRate -
      props.baselineSolution.metrics.avgLoadRate) *
    100,
);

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
      data: ['基准(最近邻)', '优化(CW+2-Opt)'],
      axisLabel: {
        interval: 0,
        fontSize: 10.5,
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
  const routes = props.optimizedSolution.routes;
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
            position: 'insideEndTop',
            distance: 2,
            formatter: `限重 ${props.config.maxCapacity}`,
            fontSize: 10,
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
        itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0], opacity: 0.78 },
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
          const route = props.optimizedSolution.routes[params.dataIndex];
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
  ],
  () => {
    syncAndRenderCharts();
  },
  { deep: true },
);
</script>

<template>
  <div class="space-y-3">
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
          <span
            :class="[
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold',
              distSaved >= 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700',
            ]"
          >
            <TrendingDown class="h-3 w-3" />
            {{ distSaved >= 0 ? `降 ${distSavedPct.toFixed(1)}%` : `增 ${Math.abs(distSavedPct).toFixed(1)}%` }}
          </span>
          <span class="truncate text-slate-400">
            ({{ distSaved >= 0 ? `-${distSaved.toFixed(1)}` : `+${Math.abs(distSaved).toFixed(1)}` }} km)
          </span>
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
          <span
            :class="[
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold',
              costSaved >= 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700',
            ]"
          >
            {{ costSaved >= 0 ? `省 ${costSavedPct.toFixed(1)}%` : `增 ${Math.abs(costSavedPct).toFixed(1)}%` }}
          </span>
          <span class="truncate text-slate-400">
            ({{ costSaved >= 0 ? `-¥${costSaved.toFixed(0)}` : `+¥${Math.abs(costSaved).toFixed(0)}` }})
          </span>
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
          <span
            :class="[
              'rounded-full px-1.5 py-0.5 font-semibold',
              vehiclesDiff > 0
                ? 'bg-emerald-50 text-emerald-700'
                : vehiclesDiff === 0
                  ? 'bg-slate-100 text-slate-600'
                  : 'bg-amber-50 text-amber-700',
            ]"
          >
            {{
              vehiclesDiff > 0
                ? `少用 ${vehiclesDiff} 辆`
                : vehiclesDiff === 0
                  ? '车数持平'
                  : `多用 ${Math.abs(vehiclesDiff)} 辆`
            }}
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

    <!-- ECharts 图表 (b): 优化方案各车次装载量与满载率 -->
    <div class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div class="mb-1 flex items-center justify-between">
        <h3 class="text-xs font-bold text-slate-800">
          优化方案 · 各车次装载量与满载率
        </h3>
        <span class="text-[10px] text-slate-400">点击柱条高亮路线</span>
      </div>
      <div ref="loadChartEl" class="h-44 w-full" />
    </div>
  </div>
</template>
