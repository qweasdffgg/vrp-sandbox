<script setup lang="ts">
import { computed, ref } from 'vue';
import { Box, ChevronDown, ChevronRight, Truck } from 'lucide-vue-next';
import type {
  VehicleConfig,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';

const props = withDefaults(
  defineProps<{
    solution: VrpSolution;
    baselineSolution?: VrpSolution | null;
    nodes: readonly VrpNode[];
    config: VehicleConfig;
    activeScheme: 'optimized' | 'baseline';
    allowSchemeSwitch?: boolean;
    selectedVehicleIndex?: number | null;
    hoveredVehicleIndex?: number | null;
    optimizationShortLabel?: string;
  }>(),
  {
    baselineSolution: null,
    allowSchemeSwitch: false,
    selectedVehicleIndex: null,
    hoveredVehicleIndex: null,
    optimizationShortLabel: '优化 · 跨路径',
  },
);

const emit = defineEmits<{
  (e: 'update:activeScheme', scheme: 'optimized' | 'baseline'): void;
  (e: 'select-route', vehicleIndex: number | null): void;
  (e: 'hover-route', vehicleIndex: number | null): void;
  (e: 'export-route-pack', route: VehicleRoute): void;
}>();

const expandedKeys = ref<Set<string>>(new Set());

const nodeMap = computed(
  () => new Map(props.nodes.map((n) => [n.id, n])),
);

const customerCount = computed(
  () => props.nodes.filter((n) => n.type === 'customer').length,
);

function formatRouteSequence(nodeIds: string[]): string {
  return nodeIds
    .map((id) => nodeMap.value.get(id)?.label ?? id)
    .join(' → ');
}

function getRouteKey(vehicleIndex: number): string {
  return `${props.activeScheme}-${vehicleIndex}`;
}

function isRouteExpanded(vehicleIndex: number): boolean {
  return expandedKeys.value.has(getRouteKey(vehicleIndex));
}

interface RouteStopDetail {
  key: string;
  badge: string;
  id: string;
  label: string;
  isDepot: boolean;
  demand: number;
  cumulativeLoad: number;
}

function getRouteStopDetails(nodeIds: string[]): RouteStopDetail[] {
  const details: RouteStopDetail[] = [];
  let cumulative = 0;
  let stopOrder = 0;

  nodeIds.forEach((id, idx) => {
    const node = nodeMap.value.get(id);
    const isDepot = node?.type === 'depot' || id === 'depot';
    const isStart = idx === 0;
    const isEnd = idx === nodeIds.length - 1;
    const demand = isDepot ? 0 : (node?.demand ?? 0);

    if (!isDepot) {
      stopOrder++;
      cumulative = Math.round((cumulative + demand) * 100) / 100;
    }

    details.push({
      key: `${idx}-${id}`,
      badge: isDepot ? (isStart ? '起' : isEnd ? '终' : '仓') : String(stopOrder),
      id,
      label: node?.label ?? id,
      isDepot,
      demand,
      cumulativeLoad: cumulative,
    });
  });

  return details;
}

function handleRowClick(vehicleIndex: number) {
  const key = getRouteKey(vehicleIndex);
  const next = new Set(expandedKeys.value);
  const willExpand = !next.has(key);
  if (willExpand) {
    next.add(key);
  } else {
    next.delete(key);
  }
  expandedKeys.value = next;

  emit(
    'select-route',
    willExpand
      ? vehicleIndex
      : props.selectedVehicleIndex === vehicleIndex
        ? null
        : vehicleIndex,
  );
}
</script>

<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 text-xs">
    <div class="mb-2 flex flex-wrap items-center justify-between gap-1.5">
      <div class="flex shrink-0 items-center gap-1.5">
        <Truck class="h-3.5 w-3.5 text-indigo-400" />
        <h3 class="text-[11px] font-bold whitespace-nowrap text-slate-100">
          派车车次明细 ({{ solution.routes.length }})
        </h3>
      </div>

      <div
        v-if="allowSchemeSwitch && baselineSolution"
        class="inline-flex shrink-0 rounded-md border border-slate-800 bg-slate-950 p-0.5 text-[10px]"
      >
        <button
          type="button"
          data-testid="route-scheme-optimized"
          @click="emit('update:activeScheme', 'optimized')"
          :class="[
            'rounded px-1.5 py-0.5 font-semibold whitespace-nowrap transition',
            activeScheme === 'optimized'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-300 hover:text-white',
          ]"
        >
          {{ optimizationShortLabel }}
        </button>
        <button
          type="button"
          data-testid="route-scheme-baseline"
          @click="emit('update:activeScheme', 'baseline')"
          :class="[
            'rounded px-1.5 py-0.5 font-semibold whitespace-nowrap transition',
            activeScheme === 'baseline'
              ? 'bg-sky-600 text-white'
              : 'text-slate-300 hover:text-white',
          ]"
        >
          基准 · 最近邻
        </button>
      </div>
    </div>

    <div
      v-if="solution.routes.length === 0"
      class="rounded-lg border border-dashed border-slate-800 bg-slate-950/60 px-3 py-5 text-center text-[11px] text-slate-300"
    >
      {{
        customerCount === 0
          ? '当前画布暂无客户节点，双击画布空白处可新增客户'
          : '当前约束条件下暂无可行派车路线'
      }}
    </div>

    <div v-else class="space-y-1.5">
      <div
        v-for="route in solution.routes"
        :key="`${activeScheme}-${route.vehicleIndex}`"
        :data-testid="`route-row-${activeScheme}-${route.vehicleIndex}`"
        @click="handleRowClick(route.vehicleIndex)"
        @mouseenter="emit('hover-route', route.vehicleIndex)"
        @mouseleave="emit('hover-route', null)"
        :class="[
          'cursor-pointer rounded-lg border px-2.5 py-2 transition',
          selectedVehicleIndex === route.vehicleIndex
            ? 'border-indigo-500/70 bg-indigo-500/15 ring-1 ring-indigo-500/40'
            : hoveredVehicleIndex === route.vehicleIndex
              ? 'border-sky-500/60 bg-slate-800/90'
              : 'border-slate-800 bg-slate-950/65 hover:border-slate-700 hover:bg-slate-800/60',
        ]"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 font-bold text-slate-100">
            <ChevronDown
              v-if="isRouteExpanded(route.vehicleIndex)"
              class="h-3.5 w-3.5 shrink-0 text-indigo-300"
            />
            <ChevronRight
              v-else
              class="h-3.5 w-3.5 shrink-0 text-slate-400"
            />
            <span
              class="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
              :style="{ backgroundColor: route.color }"
            />
            <span class="text-[11px] whitespace-nowrap">车次 #{{ route.vehicleIndex + 1 }}</span>
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-slate-200">
              {{ Math.max(0, route.nodeIds.length - 2) }} 站
            </span>
          </div>

          <div class="flex items-center gap-1.5 font-mono text-[10.5px] whitespace-nowrap tabular-nums text-slate-200">
            <span>{{ route.distance.toFixed(1) }} km</span>
            <span class="text-slate-500">·</span>
            <span class="font-semibold text-slate-50">¥{{ route.cost.toFixed(0) }}</span>
          </div>
        </div>

        <div class="mt-1.5 flex items-center gap-2">
          <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
            <div
              class="h-full rounded-full transition-all"
              :style="{
                width: `${Math.min(100, route.loadRate * 100)}%`,
                backgroundColor: route.color,
              }"
            />
          </div>
          <span class="text-[10px] font-semibold whitespace-nowrap tabular-nums text-slate-200">
            {{ route.totalLoad.toFixed(1) }}/{{ config.maxCapacity }}t ({{ (route.loadRate * 100).toFixed(0) }}%)
          </span>
        </div>

        <!-- 路线明细操作栏：一键导出单车货单至 3D 装箱沙盘 -->
        <div class="mt-1.5 flex items-center justify-between gap-2">
          <span class="text-[9.5px] text-slate-400">
            {{ isRouteExpanded(route.vehicleIndex) ? '点击收起站点明细' : '点击展开站点明细' }}
          </span>
          <button
            type="button"
            :data-testid="`export-route-pack-${activeScheme}-${route.vehicleIndex}`"
            :disabled="Math.max(0, route.nodeIds.length - 2) === 0"
            title="导出本车客户需求为 zhitu-pack-v1 JSON，可直接导入智途 3D 智能装箱沙盘"
            @click.stop="emit('export-route-pack', route)"
            class="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-500/20 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Box class="h-3 w-3 text-cyan-300" />
            <span>导出至 3D 装箱</span>
          </button>
        </div>

        <!-- 收起态：简洁预览 + 展开提示 -->
        <p
          v-if="!isRouteExpanded(route.vehicleIndex)"
          class="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-300"
          :title="`${formatRouteSequence(route.nodeIds)}（点击展开完整站点明细）`"
        >
          {{ formatRouteSequence(route.nodeIds) }}
        </p>

        <!-- 展开态：完整停靠序列、各站需求量与累计装载 -->
        <div
          v-else
          :data-testid="`route-expanded-stops-${activeScheme}-${route.vehicleIndex}`"
          class="mt-2 space-y-1 border-t border-slate-800/90 pt-2 text-[10px]"
        >
          <div
            v-for="stop in getRouteStopDetails(route.nodeIds)"
            :key="stop.key"
            class="flex items-center justify-between gap-2 rounded bg-slate-900/80 px-2 py-1"
          >
            <div class="flex min-w-0 items-center gap-1.5">
              <span
                :class="[
                  'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold',
                  stop.isDepot
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-indigo-500/25 text-indigo-200',
                ]"
              >
                {{ stop.badge }}
              </span>
              <span class="truncate font-medium text-slate-100">
                <template v-if="!stop.isDepot">{{ stop.id }}·</template>{{ stop.label }}
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-2 font-mono whitespace-nowrap tabular-nums">
              <template v-if="!stop.isDepot">
                <span class="text-sky-300">+{{ stop.demand.toFixed(1) }}t</span>
                <span class="text-slate-300">累计 {{ stop.cumulativeLoad.toFixed(1) }}t</span>
              </template>
              <span v-else class="text-amber-300/90">
                {{ stop.badge === '起' ? '发车 0.0t' : `返仓 ${stop.cumulativeLoad.toFixed(1)}t` }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
