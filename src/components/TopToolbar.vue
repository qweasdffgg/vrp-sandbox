<script setup lang="ts">
import { ref } from 'vue';
import {
  BookOpen,
  Compass,
  Cpu,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
  Upload,
  Zap,
} from 'lucide-vue-next';
import { OPTIMIZATION_LEVEL_OPTIONS } from '../algorithms/clarkeWright2Opt';
import type { PresetScenario } from '../presets/scenarios';
import type {
  OptimizationLevel,
  VehicleConfig,
  VrpNode,
  VrpSolution,
} from '../types/vrp';
import {
  PACK_SANDBOX_URL,
  downloadTextFile,
  exportDispatchCsv,
  exportScenarioJson,
  parseScenarioJson,
  type CanvasViewMode,
} from '../utils/export';

const props = defineProps<{
  presets: readonly PresetScenario[];
  activeScenarioId: string;
  activeScenarioName: string;
  customerCount: number;
  optimizationLevel: OptimizationLevel;
  viewMode: CanvasViewMode;
  isComputing: boolean;
  workerComputeTimeMs: number;
  animating: boolean;
  animationSpeed: number;
  canAnimate: boolean;
  canUndo: boolean;
  undoCount: number;
  canRedo: boolean;
  redoCount: number;
  leftPanelOpen: boolean;
  rightPanelCollapsed: boolean;
  nodes: readonly VrpNode[];
  config: VehicleConfig;
  exportSolution: VrpSolution;
}>();

const emit = defineEmits<{
  (e: 'select-scenario', id: string): void;
  (e: 'reset-scenario'): void;
  (e: 'update:optimizationLevel', level: OptimizationLevel): void;
  (e: 'update:viewMode', mode: CanvasViewMode): void;
  (e: 'run-solve'): void;
  (e: 'update:animating', value: boolean): void;
  (e: 'update:animationSpeed', speed: number): void;
  (e: 'reset-animation'): void;
  (e: 'undo'): void;
  (e: 'redo'): void;
  (
    e: 'import-scenario',
    payload: {
      nodes: VrpNode[];
      config?: Partial<VehicleConfig>;
      name?: string;
    },
  ): void;
  (e: 'io-notice', notice: { type: 'success' | 'error'; text: string }): void;
  (e: 'open-algorithm-modal'): void;
  (e: 'open-onboarding'): void;
  (e: 'toggle-left-panel'): void;
  (e: 'toggle-right-panel'): void;
}>();

const fileInputRef = ref<HTMLInputElement | null>(null);
const brandLogoUrl = `${import.meta.env.BASE_URL}favicon.svg?v=2`;

const viewModeOptions: readonly { id: CanvasViewMode; label: string }[] = [
  { id: 'split', label: '分屏' },
  { id: 'compare', label: '叠层' },
  { id: 'optimized', label: '优化' },
  { id: 'baseline', label: '基准' },
];

function handleExportCsv() {
  const csv = exportDispatchCsv(
    props.exportSolution,
    props.nodes,
    props.config,
  );
  downloadTextFile('派车调度单.csv', csv, 'text/csv;charset=utf-8;');
  emit('io-notice', {
    type: 'success',
    text: '已导出派车调度单 CSV（含 UTF-8 BOM）',
  });
}

function handleExportJson() {
  const json = exportScenarioJson(
    props.nodes,
    props.config,
    props.activeScenarioName,
  );
  downloadTextFile('vrp-scenario.json', json, 'application/json;charset=utf-8;');
  emit('io-notice', {
    type: 'success',
    text: '已导出 JSON 算例配置与路网文件',
  });
}

function triggerImportJson() {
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
      emit('io-notice', {
        type: 'success',
        text: `已导入算例「${parsed.name ?? file.name}」`,
      });
    } catch (err) {
      emit('io-notice', {
        type: 'error',
        text: err instanceof Error ? err.message : '导入 JSON 算例失败',
      });
    } finally {
      input.value = '';
    }
  };
  reader.readAsText(file, 'utf-8');
}
</script>

<template>
  <header
    class="workbench-scroll flex h-12 shrink-0 items-center justify-between gap-1.5 overflow-x-auto overflow-y-hidden border-b border-slate-800 bg-slate-900/95 px-2.5 text-xs text-slate-200 select-none"
  >
    <!-- 左侧：参数栏开关 + 品牌 + 预设切换 + 优化深度 + 视图模式 -->
    <div class="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        data-testid="toggle-left-panel"
        :title="leftPanelOpen ? '收起参数与约束面板' : '展开参数与约束面板'"
        @click="emit('toggle-left-panel')"
        :class="[
          'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold whitespace-nowrap transition',
          leftPanelOpen
            ? 'border-indigo-500/60 bg-indigo-600/25 text-indigo-100 hover:bg-indigo-600/35'
            : 'border-indigo-500/40 bg-slate-800/90 text-indigo-200 hover:border-indigo-400 hover:bg-indigo-950/80 hover:text-white',
        ]"
      >
        <PanelLeftClose v-if="leftPanelOpen" class="h-3.5 w-3.5 text-indigo-300" />
        <PanelLeftOpen v-else class="h-3.5 w-3.5 text-indigo-300" />
        <span>参数</span>
      </button>

      <div class="flex shrink-0 items-center gap-1.5">
        <img
          :src="brandLogoUrl"
          alt="智途 VRP 品牌图标"
          width="28"
          height="28"
          data-testid="brand-logo-icon"
          class="h-7 w-7 shrink-0 rounded-lg shadow-xs"
        />
        <span class="text-xs font-bold tracking-tight whitespace-nowrap text-slate-50">
          智途 VRP
        </span>
      </div>

      <!-- 智途双件套暗色模块切换胶囊 -->
      <nav
        aria-label="智途双件套模块切换"
        data-testid="dual-suite-nav"
        class="flex shrink-0 items-center rounded-full border border-slate-800 bg-slate-950 p-0.5 text-[10.5px]"
      >
        <span
          class="rounded-full border border-indigo-500/40 bg-indigo-500/20 px-2 py-0.5 font-semibold whitespace-nowrap text-indigo-200"
        >
          路径规划 VRP
        </span>
        <a
          :href="PACK_SANDBOX_URL"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="link-pack-sandbox"
          title="在新标签页打开智途 3D 智能装箱沙盘（pack-sandbox.pages.dev）"
          class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium whitespace-nowrap text-slate-400 transition hover:text-cyan-300"
        >
          <span>3D 智能装箱</span>
          <ExternalLink class="h-3 w-3 opacity-80" />
        </a>
      </nav>

      <div class="h-5 w-px shrink-0 bg-slate-800" />

      <!-- 场景预设 -->
      <div class="flex shrink-0 items-center gap-1">
        <select
          aria-label="选择配送场景"
          :value="activeScenarioId"
          @change="
            emit('select-scenario', ($event.target as HTMLSelectElement).value)
          "
          class="h-7 w-32 rounded-md border border-slate-700 bg-slate-950 px-1.5 text-[11px] font-semibold text-slate-100 outline-none focus:border-indigo-500"
        >
          <option
            v-for="preset in presets"
            :key="preset.id"
            :value="preset.id"
          >
            {{ preset.name }}
          </option>
          <option v-if="activeScenarioId === 'custom'" value="custom">
            自定义 ({{ customerCount }}点)
          </option>
          <option
            v-if="activeScenarioId.startsWith('random_')"
            :value="activeScenarioId"
          >
            随机 ({{ customerCount }}点)
          </option>
        </select>
        <button
          type="button"
          title="重置当前场景"
          @click="emit('reset-scenario')"
          class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-800/80 text-slate-300 transition hover:border-slate-600 hover:bg-slate-700 hover:text-white"
        >
          <RotateCcw class="h-3.5 w-3.5" />
        </button>
      </div>

      <!-- 算法优化深度切换 -->
      <div
        class="flex shrink-0 items-center rounded-md border border-slate-800 bg-slate-950 p-0.5 text-[10px]"
        title="切换优化引擎算法等级"
      >
        <button
          v-for="opt in OPTIMIZATION_LEVEL_OPTIONS"
          :key="opt.id"
          type="button"
          :data-testid="`opt-level-${opt.id}`"
          :title="opt.description"
          @click="emit('update:optimizationLevel', opt.id)"
          :class="[
            'rounded px-1.5 py-1 font-semibold whitespace-nowrap transition',
            optimizationLevel === opt.id
              ? 'bg-indigo-600 text-white'
              : 'text-slate-400 hover:text-slate-200',
          ]"
        >
          {{ opt.id === 'cw_2opt_ls' ? '跨路径' : opt.id === 'cw_2opt' ? '2-Opt' : '仅CW' }}
        </button>
      </div>

      <!-- 视图模式（含左右分屏与叠层/单图切换，快捷键 Tab） -->
      <div
        class="flex shrink-0 items-center rounded-md border border-slate-800 bg-slate-950 p-0.5 text-[10px]"
        title="切换对比视图模式（快捷键 Tab）"
      >
        <button
          v-for="mode in viewModeOptions"
          :key="mode.id"
          type="button"
          :data-testid="`view-mode-${mode.id}`"
          @click="emit('update:viewMode', mode.id)"
          :class="[
            'rounded px-1.5 py-1 font-semibold whitespace-nowrap transition',
            viewMode === mode.id
              ? 'bg-emerald-600 text-white'
              : 'text-slate-400 hover:text-slate-200',
          ]"
        >
          {{ mode.label }}
        </button>
      </div>
    </div>

    <!-- 中间：运行控制 + 巡航 + 撤销重做 -->
    <div class="flex shrink-0 items-center gap-1">
      <button
        type="button"
        data-testid="toolbar-run-solve"
        title="立即触发后台重算 (Space)"
        @click="emit('run-solve')"
        class="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2 text-[11px] font-semibold whitespace-nowrap text-white transition hover:bg-indigo-500"
      >
        <Zap class="h-3.5 w-3.5" />
        <span>运行</span>
      </button>

      <span
        data-testid="worker-status-badge"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-1.5 text-[10px] font-medium whitespace-nowrap tabular-nums text-slate-300"
      >
        <Cpu
          :class="[
            'h-3 w-3',
            isComputing ? 'animate-spin text-indigo-400' : 'text-emerald-400',
          ]"
        />
        <span>
          {{ isComputing ? '计算中' : `${workerComputeTimeMs.toFixed(1)}ms` }}
        </span>
      </span>

      <div class="flex items-center gap-0.5 rounded-md border border-slate-800 bg-slate-950 p-0.5">
        <button
          type="button"
          :disabled="!canAnimate"
          :title="animating ? '暂停巡航' : '播放货车巡航'"
          @click="emit('update:animating', !animating)"
          :class="[
            'inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10px] font-semibold whitespace-nowrap transition',
            !canAnimate
              ? 'cursor-not-allowed text-slate-600'
              : animating
                ? 'bg-amber-600 text-white'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700',
          ]"
        >
          <Pause v-if="animating" class="h-3 w-3 fill-current" />
          <Play v-else class="h-3 w-3 fill-current" />
          <span>{{ animating ? '暂停' : '巡航' }}</span>
        </button>

        <select
          aria-label="巡航倍速"
          :value="animationSpeed"
          @change="
            emit(
              'update:animationSpeed',
              Number(($event.target as HTMLSelectElement).value),
            )
          "
          class="h-6 rounded bg-slate-900 px-0.5 text-[10px] font-semibold text-slate-300 outline-none"
        >
          <option :value="0.5">0.5x</option>
          <option :value="1">1x</option>
          <option :value="2">2x</option>
          <option :value="3">3x</option>
        </select>

        <button
          type="button"
          title="重置巡航进度"
          @click="emit('reset-animation')"
          class="inline-flex h-6 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <RotateCcw class="h-3 w-3" />
        </button>
      </div>

      <button
        type="button"
        data-testid="toolbar-undo"
        :disabled="!canUndo"
        :title="
          undoCount > 0
            ? `撤销 (Ctrl+Z) · 可撤回 ${undoCount} 步`
            : '撤销 (Ctrl+Z) · 暂无可撤回操作'
        "
        @click="emit('undo')"
        :class="[
          'inline-flex h-7 w-7 items-center justify-center rounded-md border transition',
          canUndo
            ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-indigo-500/50 hover:text-white'
            : 'cursor-not-allowed border-slate-800 bg-slate-950/50 text-slate-600',
        ]"
      >
        <Undo2 class="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        data-testid="toolbar-redo"
        :disabled="!canRedo"
        :title="
          redoCount > 0
            ? `重做 (Ctrl+Shift+Z) · 可重做 ${redoCount} 步`
            : '重做 (Ctrl+Shift+Z) · 暂无可重做操作'
        "
        @click="emit('redo')"
        :class="[
          'inline-flex h-7 w-7 items-center justify-center rounded-md border transition',
          canRedo
            ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-indigo-500/50 hover:text-white'
            : 'cursor-not-allowed border-slate-800 bg-slate-950/50 text-slate-600',
        ]"
      >
        <Redo2 class="h-3.5 w-3.5" />
      </button>
    </div>

    <!-- 右侧：数据导入导出 + 算法文档 + 使用说明 + 折叠右侧栏 -->
    <div class="flex shrink-0 items-center gap-1">
      <input
        ref="fileInputRef"
        type="file"
        data-testid="import-json-input"
        accept=".json,application/json"
        class="hidden"
        @change="handleJsonFileSelected"
      />

      <button
        type="button"
        data-testid="export-csv-btn"
        title="导出当前方案派车调度单 CSV（含 UTF-8 BOM 与口径说明）"
        @click="handleExportCsv"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-1.5 text-[10.5px] font-semibold whitespace-nowrap text-slate-200 transition hover:border-indigo-500/50 hover:bg-slate-700"
      >
        <FileSpreadsheet class="h-3.5 w-3.5 text-emerald-400" />
        <span>CSV</span>
      </button>

      <button
        type="button"
        data-testid="export-json-btn"
        title="导出路网与参数 JSON 算例"
        @click="handleExportJson"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-1.5 text-[10.5px] font-medium whitespace-nowrap text-slate-300 transition hover:border-slate-600 hover:bg-slate-700"
      >
        <FileJson class="h-3.5 w-3.5 text-indigo-400" />
        <span>JSON</span>
      </button>

      <button
        type="button"
        data-testid="import-json-btn"
        title="导入 JSON 算例文件"
        @click="triggerImportJson"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-1.5 text-[10.5px] font-medium whitespace-nowrap text-slate-300 transition hover:border-slate-600 hover:bg-slate-700"
      >
        <Upload class="h-3.5 w-3.5 text-slate-300" />
        <span>导入</span>
      </button>

      <div class="h-5 w-px bg-slate-800" />

      <button
        type="button"
        data-testid="open-algorithm-docs"
        title="查看启发式算法原理与模型边界"
        @click="emit('open-algorithm-modal')"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-1.5 text-[10.5px] font-semibold whitespace-nowrap text-indigo-200 transition hover:bg-indigo-500/25"
      >
        <BookOpen class="h-3.5 w-3.5" />
        <span>文档</span>
      </button>

      <button
        type="button"
        data-testid="open-usage-guide"
        title="查看交互与快捷键使用说明"
        @click="emit('open-onboarding')"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-1.5 text-[10.5px] font-semibold whitespace-nowrap text-slate-200 transition hover:bg-slate-700 hover:text-white"
      >
        <Compass class="h-3.5 w-3.5 text-sky-400" />
        <span>使用说明</span>
      </button>

      <button
        type="button"
        data-testid="toggle-right-panel"
        :title="rightPanelCollapsed ? '展开 KPI 与诊断面板' : '折叠 KPI 与诊断面板'"
        @click="emit('toggle-right-panel')"
        class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-800/80 text-indigo-300 transition hover:border-slate-600 hover:bg-slate-700 hover:text-white"
      >
        <PanelRightOpen v-if="rightPanelCollapsed" class="h-3.5 w-3.5" />
        <PanelRightClose v-else class="h-3.5 w-3.5" />
      </button>
    </div>
  </header>
</template>
