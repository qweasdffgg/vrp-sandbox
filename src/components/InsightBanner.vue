<script setup lang="ts">
import { computed } from 'vue';
import {
  AlertTriangle,
  RotateCcw,
  Sparkles,
} from 'lucide-vue-next';
import { evaluateSolutionComparison } from '../algorithms/distance';
import type { VrpSolution } from '../types/vrp';

const props = defineProps<{
  baselineSolution: VrpSolution;
  optimizedSolution: VrpSolution;
  unassignedCount: number;
  zoomPercent: number;
  isDefaultCamera: boolean;
  ioNotice?: { type: 'success' | 'error'; text: string } | null;
}>();

const emit = defineEmits<{
  (e: 'reset-camera'): void;
  (e: 'dismiss-notice'): void;
}>();

const comparison = computed(() =>
  evaluateSolutionComparison(props.baselineSolution, props.optimizedSolution),
);
</script>

<template>
  <div
    :class="[
      'flex shrink-0 items-center justify-between gap-3 rounded-xl border px-3 py-1.5 text-xs transition-colors',
      !comparison.comparable || unassignedCount > 0
        ? 'border-amber-500/35 bg-amber-950/35 text-amber-100'
        : 'border-slate-800 bg-slate-900/90 text-slate-200',
    ]"
  >
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <div
        v-if="!comparison.comparable || unassignedCount > 0"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
      >
        <AlertTriangle class="h-3.5 w-3.5" />
      </div>
      <div
        v-else
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
      >
        <Sparkles class="h-3.5 w-3.5" />
      </div>

      <p
        v-if="!comparison.comparable"
        class="truncate text-[11px] font-semibold text-amber-200"
      >
        {{ comparison.incomparableReason }}（优化 {{ optimizedSolution.servedCount }}/{{ optimizedSolution.totalCount }} · 基准 {{ baselineSolution.servedCount }}/{{ baselineSolution.totalCount }}）
      </p>

      <p
        v-else-if="unassignedCount > 0"
        class="truncate text-[11px] font-semibold text-rose-200"
      >
        运力受限：两方案均未分配 {{ unassignedCount }} 个客户（已服务 {{ optimizedSolution.servedCount }}/{{ optimizedSolution.totalCount }}），同口径较基准节省 {{ comparison.distanceSavedPercent?.toFixed(1) ?? '0.0' }}% 里程
      </p>

      <p v-else class="truncate text-[11px] text-slate-300">
        <template
          v-if="
            comparison.distanceSaved !== null &&
            comparison.distanceSavedPercent !== null &&
            comparison.distanceSaved >= 0
          "
        >
          当前优化方案较基准节省
          <strong class="font-bold text-emerald-400 tabular-nums">
            {{ comparison.distanceSavedPercent.toFixed(1) }}%
          </strong>
          里程（-{{ comparison.distanceSaved.toFixed(1) }} km）·
          <template v-if="comparison.costSaved !== null && comparison.costSaved >= 0">
            节省成本
            <strong class="font-bold text-indigo-300 tabular-nums">
              ¥{{ comparison.costSaved.toFixed(0) }}
            </strong>
          </template>
          <template v-else-if="comparison.costSaved !== null">
            成本变动 +¥{{ Math.abs(comparison.costSaved).toFixed(0) }}
          </template>
        </template>
        <template v-else>
          优化总里程
          <strong class="font-bold text-slate-100 tabular-nums">
            {{ optimizedSolution.metrics.totalDistance.toFixed(1) }} km
          </strong>
          · 总成本
          <strong class="font-bold text-indigo-300 tabular-nums">
            ¥{{ optimizedSolution.metrics.totalCost.toFixed(0) }}
          </strong>
        </template>
      </p>

      <span
        v-if="comparison.vehiclesSaved > 0 && comparison.comparable"
        class="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30"
      >
        少派 {{ comparison.vehiclesSaved }} 车
      </span>
    </div>

    <div class="flex shrink-0 items-center gap-2">
      <div
        v-if="ioNotice"
        :class="[
          'flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-medium',
          ioNotice.type === 'error'
            ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
            : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
        ]"
      >
        <span>{{ ioNotice.text }}</span>
        <button
          type="button"
          @click="emit('dismiss-notice')"
          class="underline opacity-80 hover:opacity-100"
        >
          关闭
        </button>
      </div>

      <button
        type="button"
        title="视角复位 (R)"
        @click="emit('reset-camera')"
        :class="[
          'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-semibold transition',
          isDefaultCamera
            ? 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25',
        ]"
      >
        <RotateCcw class="h-3 w-3" />
        <span class="tabular-nums">复位视角 ({{ zoomPercent }}%)</span>
      </button>
    </div>
  </div>
</template>
