<script setup lang="ts">
import { computed } from 'vue';
import { Truck } from 'lucide-vue-next';
import type { VehicleConfig, VrpNode, VrpSolution } from '../types/vrp';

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
    optimizationShortLabel: '跨路径增强',
  },
);

const emit = defineEmits<{
  (e: 'update:activeScheme', scheme: 'optimized' | 'baseline'): void;
  (e: 'select-route', vehicleIndex: number | null): void;
  (e: 'hover-route', vehicleIndex: number | null): void;
}>();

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

function handleRowClick(vehicleIndex: number) {
  emit(
    'select-route',
    props.selectedVehicleIndex === vehicleIndex ? null : vehicleIndex,
  );
}
</script>

<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs">
    <div class="mb-2 flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <Truck class="h-3.5 w-3.5 text-indigo-400" />
        <h3 class="text-[11px] font-bold text-slate-100">
          派车车次明细 ({{ solution.routes.length }})
        </h3>
      </div>

      <div
        v-if="allowSchemeSwitch && baselineSolution"
        class="inline-flex rounded-md border border-slate-800 bg-slate-950 p-0.5 text-[10px]"
      >
        <button
          type="button"
          @click="emit('update:activeScheme', 'optimized')"
          :class="[
            'rounded px-2 py-0.5 font-semibold transition',
            activeScheme === 'optimized'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-400 hover:text-slate-200',
          ]"
        >
          {{ optimizationShortLabel }}
        </button>
        <button
          type="button"
          @click="emit('update:activeScheme', 'baseline')"
          :class="[
            'rounded px-2 py-0.5 font-semibold transition',
            activeScheme === 'baseline'
              ? 'bg-sky-600 text-white'
              : 'text-slate-400 hover:text-slate-200',
          ]"
        >
          基准最近邻
        </button>
      </div>
    </div>

    <div
      v-if="solution.routes.length === 0"
      class="rounded-lg border border-dashed border-slate-800 bg-slate-950/60 px-3 py-5 text-center text-[11px] text-slate-400"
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
            <span
              class="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
              :style="{ backgroundColor: route.color }"
            />
            <span class="text-[11px]">车次 #{{ route.vehicleIndex + 1 }}</span>
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              {{ Math.max(0, route.nodeIds.length - 2) }} 站
            </span>
          </div>

          <div class="flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-slate-300">
            <span>{{ route.distance.toFixed(1) }} km</span>
            <span class="text-slate-600">·</span>
            <span class="font-semibold text-slate-100">¥{{ route.cost.toFixed(0) }}</span>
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
          <span class="text-[10px] font-semibold tabular-nums text-slate-300">
            {{ route.totalLoad.toFixed(1) }}/{{ config.maxCapacity }} ({{ (route.loadRate * 100).toFixed(0) }}%)
          </span>
        </div>

        <p
          class="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-400"
          :title="formatRouteSequence(route.nodeIds)"
        >
          {{ formatRouteSequence(route.nodeIds) }}
        </p>
      </div>
    </div>
  </section>
</template>
