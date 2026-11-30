<script setup lang="ts">
import { computed } from 'vue';
import {
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-vue-next';
import type { VrpSolution } from '../types/vrp';

const props = defineProps<{
  baselineSolution: VrpSolution;
  optimizedSolution: VrpSolution;
  unassignedCount: number;
  canUndo: boolean;
  undoCount: number;
}>();

const emit = defineEmits<{
  (e: 'undo'): void;
  (e: 'restore-scenario'): void;
}>();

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

const vehicleSaved = computed(
  () =>
    props.baselineSolution.metrics.vehiclesUsed -
    props.optimizedSolution.metrics.vehiclesUsed,
);
</script>

<template>
  <div
    :class="[
      'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs shadow-2xs transition-colors',
      unassignedCount > 0
        ? 'border-rose-200 bg-rose-50/90 text-rose-900'
        : 'border-indigo-200/80 bg-white text-slate-800',
    ]"
  >
    <!-- 左侧：核心对比结论或运力告警 -->
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <div
        v-if="unassignedCount > 0"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white"
      >
        <AlertTriangle class="h-3.5 w-3.5" />
      </div>
      <div
        v-else
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white"
      >
        <Sparkles class="h-3.5 w-3.5" />
      </div>

      <p
        v-if="unassignedCount > 0"
        class="min-w-0 text-[11px] leading-snug font-semibold text-rose-800 sm:text-xs"
      >
        运力不足告警：当前有 <strong>{{ unassignedCount }}</strong> 个客户未分配（单点超载或车辆上限不足），请调高限重或增加车辆数
      </p>

      <p
        v-else
        class="min-w-0 text-[11px] leading-snug text-slate-700 sm:text-xs"
      >
        <template v-if="distSaved >= 0">
          当前优化方案较基准节省
          <strong class="font-bold text-emerald-700 tabular-nums">
            {{ distSavedPct.toFixed(1) }}%
          </strong>
          里程（-{{ distSaved.toFixed(1) }} km）·
          <template v-if="costSaved >= 0">
            节省成本
            <strong class="font-bold text-indigo-700 tabular-nums">
              ¥{{ costSaved.toFixed(0) }}
            </strong>
          </template>
          <template v-else>
            成本变动 +¥{{ Math.abs(costSaved).toFixed(0) }}
          </template>
        </template>
        <template v-else>
          当前优化总里程
          <strong class="font-bold text-slate-900 tabular-nums">
            {{ optimizedSolution.metrics.totalDistance.toFixed(1) }} km
          </strong>
          · 总成本
          <strong class="font-bold text-indigo-700 tabular-nums">
            ¥{{ optimizedSolution.metrics.totalCost.toFixed(0) }}
          </strong>
        </template>
        <span
          v-if="vehicleSaved > 0"
          class="ml-1.5 hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 sm:inline-block"
        >
          少派 {{ vehicleSaved }} 车
        </span>
      </p>
    </div>

    <!-- 右侧：撤销与还原当前场景按钮 -->
    <div class="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        :disabled="!canUndo"
        title="撤销上一步操作 (Ctrl+Z / Cmd+Z)"
        @click="emit('undo')"
        :class="[
          'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition',
          canUndo
            ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'
            : 'cursor-not-allowed border-slate-100 bg-slate-50/50 text-slate-300',
        ]"
      >
        <Undo2 class="h-3.5 w-3.5" />
        <span>撤销</span>
        <span
          v-if="undoCount > 0"
          class="rounded bg-indigo-100 px-1 text-[10px] font-bold tabular-nums text-indigo-700"
        >
          {{ undoCount }}
        </span>
      </button>

      <button
        type="button"
        title="还原当前场景初始状态"
        @click="emit('restore-scenario')"
        class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
      >
        <RotateCcw class="h-3.5 w-3.5" />
        <span>还原当前场景</span>
      </button>
    </div>
  </div>
</template>
