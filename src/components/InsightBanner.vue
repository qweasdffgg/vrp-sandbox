<script setup lang="ts">
import { computed } from 'vue';
import {
  AlertTriangle,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-vue-next';
import { evaluateSolutionComparison } from '../algorithms/distance';
import type { VrpSolution } from '../types/vrp';

const props = defineProps<{
  baselineSolution: VrpSolution;
  optimizedSolution: VrpSolution;
  unassignedCount: number;
  canUndo: boolean;
  undoCount: number;
  canRedo?: boolean;
  redoCount?: number;
}>();

const emit = defineEmits<{
  (e: 'undo'): void;
  (e: 'redo'): void;
  (e: 'restore-scenario'): void;
}>();

const comparison = computed(() =>
  evaluateSolutionComparison(props.baselineSolution, props.optimizedSolution),
);
</script>

<template>
  <div
    :class="[
      'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs shadow-2xs transition-colors',
      !comparison.comparable || unassignedCount > 0
        ? 'border-amber-200 bg-amber-50/90 text-amber-950'
        : 'border-indigo-200/80 bg-white text-slate-800',
    ]"
  >
    <!-- 左侧：核心对比结论或口径/运力告警 -->
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <div
        v-if="!comparison.comparable || unassignedCount > 0"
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
        v-if="!comparison.comparable"
        class="min-w-0 text-[11px] leading-snug font-semibold text-amber-900 sm:text-xs"
      >
        {{ comparison.incomparableReason }}（优化已服务 {{ optimizedSolution.servedCount }}/{{ optimizedSolution.totalCount }} · 基准已服务 {{ baselineSolution.servedCount }}/{{ baselineSolution.totalCount }}）
      </p>

      <p
        v-else-if="unassignedCount > 0"
        class="min-w-0 text-[11px] leading-snug font-semibold text-rose-800 sm:text-xs"
      >
        运力受限：两方案均未分配 {{ unassignedCount }} 个客户（已服务 {{ optimizedSolution.servedCount }}/{{ optimizedSolution.totalCount }}），同口径对比下较基准节省
        {{ comparison.distanceSavedPercent?.toFixed(1) ?? '0.0' }}% 里程
      </p>

      <p
        v-else
        class="min-w-0 text-[11px] leading-snug text-slate-700 sm:text-xs"
      >
        <template
          v-if="
            comparison.distanceSaved !== null &&
            comparison.distanceSavedPercent !== null &&
            comparison.distanceSaved >= 0
          "
        >
          当前优化方案较基准节省
          <strong class="font-bold text-emerald-700 tabular-nums">
            {{ comparison.distanceSavedPercent.toFixed(1) }}%
          </strong>
          里程（-{{ comparison.distanceSaved.toFixed(1) }} km）·
          <template v-if="comparison.costSaved !== null && comparison.costSaved >= 0">
            节省成本
            <strong class="font-bold text-indigo-700 tabular-nums">
              ¥{{ comparison.costSaved.toFixed(0) }}
            </strong>
          </template>
          <template v-else-if="comparison.costSaved !== null">
            成本变动 +¥{{ Math.abs(comparison.costSaved).toFixed(0) }}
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
          v-if="comparison.vehiclesSaved > 0"
          class="ml-1.5 hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 sm:inline-block"
        >
          少派 {{ comparison.vehiclesSaved }} 车
        </span>
      </p>
    </div>

    <!-- 右侧：撤销、重做与还原当前场景按钮 -->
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
        :disabled="!canRedo"
        title="重做下一步操作 (Ctrl+Y / Ctrl+Shift+Z)"
        @click="emit('redo')"
        :class="[
          'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition',
          canRedo
            ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'
            : 'cursor-not-allowed border-slate-100 bg-slate-50/50 text-slate-300',
        ]"
      >
        <Redo2 class="h-3.5 w-3.5" />
        <span>重做</span>
        <span
          v-if="redoCount && redoCount > 0"
          class="rounded bg-indigo-100 px-1 text-[10px] font-bold tabular-nums text-indigo-700"
        >
          {{ redoCount }}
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
