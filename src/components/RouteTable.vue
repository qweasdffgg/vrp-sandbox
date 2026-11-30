<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  Download,
  FileJson,
  FileSpreadsheet,
  Truck,
  Upload,
} from 'lucide-vue-next';
import type { VehicleConfig, VrpNode, VrpSolution } from '../types/vrp';
import {
  downloadTextFile,
  exportDispatchCsv,
  exportScenarioJson,
  parseScenarioJson,
} from '../utils/export';

const props = withDefaults(
  defineProps<{
    solution: VrpSolution;
    nodes: readonly VrpNode[];
    config: VehicleConfig;
    scenarioName: string;
    selectedVehicleIndex?: number | null;
    optimizationShortLabel?: string;
  }>(),
  {
    selectedVehicleIndex: null,
    optimizationShortLabel: 'CW + 跨路径增强',
  },
);

const customerCount = computed(
  () => props.nodes.filter((n) => n.type === 'customer').length,
);

const emit = defineEmits<{
  (e: 'select-route', vehicleIndex: number | null): void;
  (
    e: 'import-scenario',
    payload: {
      nodes: VrpNode[];
      config?: Partial<VehicleConfig>;
      name?: string;
    },
  ): void;
}>();

const fileInputRef = ref<HTMLInputElement | null>(null);
const ioNotice = ref<{ type: 'success' | 'error'; text: string } | null>(null);

const nodeMap = computed(
  () => new Map(props.nodes.map((n) => [n.id, n])),
);

const isOptimized = computed(
  () => props.solution.algorithm === 'clarke_wright_2opt',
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

function handleExportCsv() {
  const csv = exportDispatchCsv(props.solution, props.nodes, props.config);
  downloadTextFile('派车调度单.csv', csv, 'text/csv;charset=utf-8;');
  ioNotice.value = { type: 'success', text: '已导出派车单 CSV（含 UTF-8 BOM）' };
}

function handleExportJson() {
  const json = exportScenarioJson(
    props.nodes,
    props.config,
    props.scenarioName,
  );
  downloadTextFile('vrp-scenario.json', json, 'application/json;charset=utf-8;');
  ioNotice.value = { type: 'success', text: '已导出 JSON 算例文件' };
}

function triggerImportJson() {
  ioNotice.value = null;
  fileInputRef.value?.click();
}

function handleJsonFileSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = parseScenarioJson(String(reader.result ?? ''));
      emit('import-scenario', parsed);
      ioNotice.value = {
        type: 'success',
        text: `已成功导入算例「${parsed.name ?? file.name}」`,
      };
    } catch (err) {
      ioNotice.value = {
        type: 'error',
        text: err instanceof Error ? err.message : '导入 JSON 算例失败',
      };
    } finally {
      input.value = '';
    }
  };
  reader.readAsText(file, 'utf-8');
}
</script>

<template>
  <section class="rounded-xl border border-slate-200 bg-white shadow-2xs">
    <!-- 顶部栏与导出按钮组 -->
    <div class="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-4 py-3">
      <div class="flex items-center gap-2">
        <Truck class="h-4 w-4 text-indigo-600" />
        <h2 class="text-sm font-bold text-slate-900">派车调度明细表</h2>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-[11px] font-semibold',
            isOptimized
              ? 'bg-indigo-50 text-indigo-700'
              : 'bg-slate-100 text-slate-700',
          ]"
        >
          {{ isOptimized ? `优化方案 (${optimizationShortLabel})` : '基准方案 (最近邻)' }}
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json"
          class="hidden"
          @change="handleJsonFileSelected"
        />

        <button
          type="button"
          @click="handleExportCsv"
          class="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-indigo-700"
        >
          <FileSpreadsheet class="h-3.5 w-3.5" />
          导出派车单 CSV
        </button>

        <button
          type="button"
          @click="handleExportJson"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <FileJson class="h-3.5 w-3.5 text-indigo-600" />
          导出 JSON 算例
        </button>

        <button
          type="button"
          @click="triggerImportJson"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <Upload class="h-3.5 w-3.5 text-slate-600" />
          导入 JSON 算例
        </button>
      </div>
    </div>

    <div
      v-if="ioNotice"
      :class="[
        'flex items-center justify-between border-b px-4 py-2 text-xs',
        ioNotice.type === 'error'
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'border-emerald-200 bg-emerald-50 text-emerald-700',
      ]"
    >
      <span class="flex items-center gap-1.5 font-medium">
        <Download v-if="ioNotice.type === 'success'" class="h-3.5 w-3.5" />
        {{ ioNotice.text }}
      </span>
      <button
        type="button"
        @click="ioNotice = null"
        class="text-[11px] underline opacity-80 hover:opacity-100"
      >
        关闭
      </button>
    </div>

    <!-- 移动端横向滑动提示 -->
    <div
      v-if="solution.routes.length > 0"
      class="flex items-center justify-center border-b border-slate-100 bg-slate-50/70 px-3 py-1 text-[10px] text-slate-400 sm:hidden"
    >
      ← 左右滑动查看完整路径、里程与成本 →
    </div>

    <!-- 明细表格 -->
    <div class="overflow-x-auto">
      <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
        <thead class="bg-slate-50 text-[11px] font-semibold text-slate-500">
          <tr>
            <th class="whitespace-nowrap px-4 py-2.5">车次编号</th>
            <th class="min-w-[240px] px-4 py-2.5">配送路径序列</th>
            <th class="whitespace-nowrap px-4 py-2.5">装载量 / 满载率</th>
            <th class="whitespace-nowrap px-4 py-2.5 text-right">里程 (km)</th>
            <th class="whitespace-nowrap px-4 py-2.5 text-right">车次成本 (元)</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 bg-white">
          <tr v-if="solution.routes.length === 0">
            <td colspan="5" class="px-4 py-8 text-center text-slate-400">
              {{
                customerCount === 0
                  ? '当前画布暂无客户节点，单击画布空白处可新增客户'
                  : '当前约束条件下暂无可行派车路线'
              }}
            </td>
          </tr>

          <tr
            v-for="route in solution.routes"
            :key="route.vehicleIndex"
            @click="handleRowClick(route.vehicleIndex)"
            :class="[
              'cursor-pointer transition',
              selectedVehicleIndex === route.vehicleIndex
                ? 'bg-indigo-50/80 ring-1 ring-inset ring-indigo-300'
                : 'hover:bg-slate-50',
            ]"
          >
            <td class="whitespace-nowrap px-4 py-2.5">
              <div class="flex items-center gap-2 font-bold text-slate-800">
                <span
                  class="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  :style="{ backgroundColor: route.color }"
                />
                <span>车次 #{{ route.vehicleIndex + 1 }}</span>
                <span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                  {{ Math.max(0, route.nodeIds.length - 2) }} 点
                </span>
              </div>
            </td>

            <td class="px-4 py-2.5">
              <div class="max-w-xl text-[11px] leading-relaxed text-slate-700">
                {{ formatRouteSequence(route.nodeIds) }}
              </div>
            </td>

            <td class="whitespace-nowrap px-4 py-2.5">
              <div class="flex items-center gap-2">
                <div class="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                  <div
                    class="h-full rounded-full transition-all"
                    :style="{
                      width: `${Math.min(100, route.loadRate * 100)}%`,
                      backgroundColor: route.color,
                    }"
                  />
                </div>
                <span class="font-semibold tabular-nums text-slate-800">
                  {{ route.totalLoad.toFixed(1) }} / {{ config.maxCapacity }}
                </span>
                <span class="text-[11px] tabular-nums text-slate-500">
                  ({{ (route.loadRate * 100).toFixed(1) }}%)
                </span>
              </div>
            </td>

            <td class="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-slate-800">
              {{ route.distance.toFixed(2) }}
            </td>

            <td class="whitespace-nowrap px-4 py-2.5 text-right font-bold tabular-nums text-indigo-700">
              ¥{{ route.cost.toFixed(1) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
