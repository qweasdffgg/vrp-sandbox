<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  AlertTriangle,
  Dices,
  Layers,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Warehouse,
} from 'lucide-vue-next';
import {
  OPTIMIZATION_LEVEL_OPTIONS,
} from '../algorithms/clarkeWright2Opt';
import {
  generateRandomSeedString,
  type PresetScenario,
} from '../presets/scenarios';
import type {
  OptimizationLevel,
  UnservedClient,
  VehicleConfig,
  VrpNode,
} from '../types/vrp';
import type { CanvasViewMode } from '../utils/export';

const props = withDefaults(
  defineProps<{
    presets: readonly PresetScenario[];
    activeScenarioId: string;
    config: VehicleConfig;
    nodes: readonly VrpNode[];
    selectedNode: VrpNode | null;
    unservedClients: readonly UnservedClient[];
    randomSeed: string;
    optimizationLevel?: OptimizationLevel;
    viewMode: CanvasViewMode;
    animating: boolean;
    animationSpeed: number;
    canAnimate?: boolean;
    hideViewAndAnimationCard?: boolean;
  }>(),
  {
    optimizationLevel: 'cw_2opt_ls',
    canAnimate: true,
    hideViewAndAnimationCard: false,
  },
);

const emit = defineEmits<{
  (e: 'select-scenario', id: string): void;
  (e: 'generate-random', payload: { customerCount: number; seed: string }): void;
  (e: 'update:randomSeed', seed: string): void;
  (e: 'update:optimizationLevel', level: OptimizationLevel): void;
  (e: 'reset-scenario'): void;
  (e: 'update:config', config: VehicleConfig): void;
  (e: 'update:viewMode', mode: CanvasViewMode): void;
  (e: 'update:animating', value: boolean): void;
  (e: 'update:animationSpeed', speed: number): void;
  (e: 'reset-animation'): void;
  (
    e: 'update-node',
    payload: { id: string; label?: string; demand?: number },
  ): void;
  (e: 'delete-node', id: string): void;
  (e: 'select-node-by-id', id: string): void;
}>();

const randomCount = ref(28);

function clampRandomCount(): number {
  const raw = Number(randomCount.value);
  const clamped = Number.isFinite(raw)
    ? Math.max(15, Math.min(50, Math.round(raw)))
    : 28;
  randomCount.value = clamped;
  return clamped;
}

const activeOptimizationOption = computed(
  () =>
    OPTIMIZATION_LEVEL_OPTIONS.find(
      (opt) => opt.id === props.optimizationLevel,
    ) ?? OPTIMIZATION_LEVEL_OPTIONS[2],
);

const customers = computed(() =>
  props.nodes.filter((n) => n.type === 'customer'),
);

const totalDemand = computed(() =>
  Number(
    customers.value.reduce((sum, n) => sum + n.demand, 0).toFixed(1),
  ),
);

const fleetCapacity = computed(() =>
  Number((props.config.maxCapacity * props.config.maxVehicles).toFixed(1)),
);

const overloadClients = computed(() =>
  props.unservedClients.filter((c) => c.reason === 'overload'),
);

const fleetLimitClients = computed(() =>
  props.unservedClients.filter((c) => c.reason === 'fleet_limit'),
);

function handleGenerateRandomClick() {
  const count = clampRandomCount();
  emit('generate-random', {
    customerCount: count,
    seed: props.randomSeed,
  });
}

function handleRollNewSeed() {
  const count = clampRandomCount();
  const nextSeed = generateRandomSeedString();
  emit('update:randomSeed', nextSeed);
  emit('generate-random', {
    customerCount: count,
    seed: nextSeed,
  });
}

function updateConfigField(key: keyof VehicleConfig, rawValue: number) {
  if (!Number.isFinite(rawValue)) return;
  let value = rawValue;
  if (key === 'maxCapacity') value = Math.max(1, value);
  if (key === 'maxVehicles') value = Math.max(1, Math.round(value));
  if (key === 'distanceScale') value = Math.max(0.005, value);
  if (key === 'costPerKm') value = Math.max(0, value);
  if (key === 'fixedCostPerVehicle') value = Math.max(0, value);

  emit('update:config', {
    ...props.config,
    [key]: value,
  });
}

function handleCustomerDemandChange(raw: number) {
  if (!props.selectedNode || props.selectedNode.type !== 'customer') return;
  if (!Number.isFinite(raw)) return;
  emit('update-node', {
    id: props.selectedNode.id,
    demand: Math.max(0, Math.round(raw * 10) / 10),
  });
}

function handleNodeLabelChange(label: string) {
  if (!props.selectedNode) return;
  emit('update-node', {
    id: props.selectedNode.id,
    label,
  });
}
</script>

<template>
  <div class="space-y-3">
    <!-- 顶部按原因分类的未分配告警提示 -->
    <section
      v-if="unservedClients.length > 0"
      role="alert"
      class="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 shadow-2xs"
    >
      <div class="flex items-center gap-2">
        <AlertTriangle class="h-4 w-4 shrink-0 text-rose-600" />
        <h3 class="text-xs font-bold text-rose-950">
          未分配客户告警（共 {{ unservedClients.length }} 个）
        </h3>
      </div>

      <!-- 原因 1：单点超载 -->
      <div
        v-if="overloadClients.length > 0"
        class="rounded-lg border border-rose-200 bg-white/90 p-2.5"
      >
        <div class="flex items-center justify-between gap-1 text-[11px]">
          <span class="font-bold text-rose-800">
            单点超载 ({{ overloadClients.length }} 个)
          </span>
          <span class="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
            overload
          </span>
        </div>
        <p class="mt-1 text-[11px] text-rose-700">
          单点需求超过单车限重 ({{ config.maxCapacity }})，<strong>需提高单车限重或拆分订单</strong>：
        </p>
        <div class="mt-1.5 flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-0.5">
          <button
            v-for="client in overloadClients"
            :key="`ov-${client.id}`"
            type="button"
            @click="emit('select-node-by-id', client.id)"
            class="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 transition hover:bg-rose-100"
          >
            <span>{{ client.id }} · {{ client.label }}</span>
            <span class="tabular-nums text-rose-600">({{ client.demand }})</span>
          </button>
        </div>
      </div>

      <!-- 原因 2：车数 / 总运力不足 -->
      <div
        v-if="fleetLimitClients.length > 0"
        class="rounded-lg border border-amber-200 bg-white/90 p-2.5"
      >
        <div class="flex items-center justify-between gap-1 text-[11px]">
          <span class="font-bold text-amber-900">
            车数/总运力不足 ({{ fleetLimitClients.length }} 个)
          </span>
          <span class="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            fleet_limit
          </span>
        </div>
        <p class="mt-1 text-[11px] text-amber-800">
          受限于最大车辆数 ({{ config.maxVehicles }} 辆) 或剩余空间，<strong>需增加可用车辆数或调高单车限重</strong>：
        </p>
        <div class="mt-1.5 flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-0.5">
          <button
            v-for="client in fleetLimitClients"
            :key="`fl-${client.id}`"
            type="button"
            @click="emit('select-node-by-id', client.id)"
            class="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 transition hover:bg-amber-100"
          >
            <span>{{ client.id }} · {{ client.label }}</span>
            <span class="tabular-nums text-amber-700">({{ client.demand }})</span>
          </button>
        </div>
      </div>
    </section>

    <!-- 场景切换与随机生成 -->
    <section class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div class="mb-2.5 flex items-center justify-between">
        <h2 class="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <Layers class="h-3.5 w-3.5 text-indigo-600" />
          配送场景与路网
        </h2>
        <button
          type="button"
          @click="emit('reset-scenario')"
          class="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <RotateCcw class="h-3 w-3" />
          重置
        </button>
      </div>

      <select
        aria-label="选择配送场景"
        :value="activeScenarioId"
        @change="
          emit('select-scenario', ($event.target as HTMLSelectElement).value)
        "
        class="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
      >
        <option
          v-for="preset in presets"
          :key="preset.id"
          :value="preset.id"
        >
          {{ preset.name }}
        </option>
        <option v-if="activeScenarioId === 'custom'" value="custom">
          自定义 / 导入算例
        </option>
        <option v-if="activeScenarioId.startsWith('random_')" :value="activeScenarioId">
          随机路网 ({{ customers.length }} 客户点)
        </option>
      </select>

      <div class="mt-2.5 space-y-2">
        <div class="flex items-center gap-2">
          <div class="flex flex-1 items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]">
            <span class="text-slate-500">随机点数 (15~50)</span>
            <input
              v-model.number="randomCount"
              type="number"
              min="15"
              max="50"
              aria-label="随机客户点数"
              @blur="clampRandomCount"
              class="w-12 rounded border border-slate-200 bg-white px-1 py-0.5 text-center font-semibold text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="button"
            @click="handleGenerateRandomClick"
            class="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-indigo-700 active:scale-[0.98]"
          >
            <Shuffle class="h-3.5 w-3.5" />
            随机生成
          </button>
        </div>

        <!-- 确定性随机种子控制 -->
        <div class="flex items-center gap-1.5">
          <div class="flex flex-1 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]">
            <span class="shrink-0 text-slate-500">随机种子</span>
            <input
              type="text"
              aria-label="随机种子"
              placeholder="输入数字或字符"
              :value="randomSeed"
              @input="
                emit(
                  'update:randomSeed',
                  ($event.target as HTMLInputElement).value,
                )
              "
              class="w-full min-w-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-left font-mono text-[11px] font-semibold text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="button"
            title="生成新种子并刷新路网"
            @click="handleRollNewSeed"
            class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <Dices class="h-3.5 w-3.5 text-indigo-600" />
            换一个
          </button>
        </div>
      </div>

      <!-- 优化引擎局部搜索深度 -->
      <div class="mt-3 border-t border-slate-100 pt-2.5">
        <div class="mb-1.5 flex items-center justify-between text-[11px]">
          <span class="font-semibold text-slate-700">优化引擎算法等级</span>
          <span class="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
            {{ activeOptimizationOption.shortLabel }}
          </span>
        </div>
        <div class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
          <button
            v-for="opt in OPTIMIZATION_LEVEL_OPTIONS"
            :key="opt.id"
            type="button"
            :data-testid="`opt-level-${opt.id}`"
            @click="emit('update:optimizationLevel', opt.id)"
            :class="[
              'rounded-md px-1 py-1.5 text-[10.5px] font-semibold transition',
              optimizationLevel === opt.id
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900',
            ]"
          >
            {{ opt.id === 'cw_2opt_ls' ? '跨路径增强' : opt.shortLabel }}
          </button>
        </div>
        <p class="mt-1 text-[10.5px] leading-snug text-slate-500">
          {{ activeOptimizationOption.description }}
        </p>
      </div>
    </section>

    <!-- 视图模式与动画播放控制（移动端顶部已有快捷栏，可自动折叠防重复） -->
    <section
      v-if="!hideViewAndAnimationCard"
      class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
    >
      <h2 class="mb-2.5 text-xs font-bold text-slate-800">视图模式与巡航仿真</h2>

      <div class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        <button
          v-for="mode in (
            [
              { id: 'optimized', label: '优化方案' },
              { id: 'baseline', label: '基准方案' },
              { id: 'compare', label: '叠加对比' },
            ] as const
          )"
          :key="mode.id"
          type="button"
          @click="emit('update:viewMode', mode.id)"
          :class="[
            'rounded-md py-1.5 text-[11px] font-semibold transition',
            viewMode === mode.id
              ? 'bg-indigo-600 text-white shadow-2xs'
              : 'text-slate-600 hover:text-slate-900',
          ]"
        >
          {{ mode.label }}
        </button>
      </div>

      <div class="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          :disabled="!canAnimate"
          @click="emit('update:animating', !animating)"
          :class="[
            'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition',
            !canAnimate
              ? 'cursor-not-allowed bg-slate-300 text-slate-500'
              : animating
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-indigo-600 hover:bg-indigo-700',
          ]"
        >
          <Pause v-if="animating" class="h-3.5 w-3.5 fill-current" />
          <Play v-else class="h-3.5 w-3.5 fill-current" />
          {{ animating ? '暂停货车巡航' : '播放货车巡航' }}
        </button>

        <select
          aria-label="动画倍速"
          :value="animationSpeed"
          @change="
            emit(
              'update:animationSpeed',
              Number(($event.target as HTMLSelectElement).value),
            )
          "
          class="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500"
        >
          <option :value="0.5">0.5x</option>
          <option :value="1">1x</option>
          <option :value="2">2x</option>
          <option :value="3">3x</option>
        </select>

        <button
          type="button"
          title="重置动画进度"
          @click="emit('reset-animation')"
          class="rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <RotateCcw class="h-3.5 w-3.5" />
        </button>
      </div>
    </section>

    <!-- 车辆与成本约束参数 -->
    <section class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div class="mb-2.5 flex items-center justify-between">
        <h2 class="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <SlidersHorizontal class="h-3.5 w-3.5 text-indigo-600" />
          车辆与成本约束
        </h2>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums',
            totalDemand > fleetCapacity
              ? 'bg-rose-50 text-rose-700'
              : 'bg-indigo-50 text-indigo-700',
          ]"
        >
          需求 {{ totalDemand }} / 运力 {{ fleetCapacity }}
        </span>
      </div>

      <div class="space-y-3 text-xs">
        <!-- 单车最大载重 -->
        <div>
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-600">单车最大载重</span>
            <input
              type="number"
              min="1"
              max="100"
              step="0.5"
              aria-label="单车最大载重"
              :value="config.maxCapacity"
              @input="
                updateConfigField(
                  'maxCapacity',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="4"
            max="50"
            step="0.5"
            aria-label="单车最大载重滑块"
            :value="Math.min(50, config.maxCapacity)"
            @input="
              updateConfigField(
                'maxCapacity',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-600"
          />
        </div>

        <!-- 可用车辆上限 -->
        <div>
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-600">可用车辆上限 (辆)</span>
            <input
              type="number"
              min="1"
              max="30"
              step="1"
              aria-label="可用车辆上限"
              :value="config.maxVehicles"
              @input="
                updateConfigField(
                  'maxVehicles',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="1"
            max="16"
            step="1"
            aria-label="可用车辆上限滑块"
            :value="Math.min(16, config.maxVehicles)"
            @input="
              updateConfigField(
                'maxVehicles',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-600"
          />
        </div>

        <!-- 比例尺 (km/单位) -->
        <div>
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-600">
              比例尺 (1000 单位 = {{ (1000 * config.distanceScale).toFixed(0) }} km)
            </span>
            <input
              type="number"
              min="0.005"
              max="0.5"
              step="0.005"
              aria-label="比例尺"
              :value="config.distanceScale"
              @input="
                updateConfigField(
                  'distanceScale',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="0.01"
            max="0.2"
            step="0.005"
            aria-label="比例尺滑块"
            :value="Math.min(0.2, config.distanceScale)"
            @input="
              updateConfigField(
                'distanceScale',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-600"
          />
        </div>

        <!-- 每公里运费 & 单车固定出车费 -->
        <div class="grid grid-cols-2 gap-2.5 pt-0.5">
          <label class="block">
            <span class="mb-1 block text-[11px] text-slate-500">
              每公里运费 (元/km)
            </span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              :value="config.costPerKm"
              @input="
                updateConfigField(
                  'costPerKm',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold tabular-nums text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-[11px] text-slate-500">
              固定出车费 (元/车)
            </span>
            <input
              type="number"
              min="0"
              max="5000"
              step="10"
              :value="config.fixedCostPerVehicle"
              @input="
                updateConfigField(
                  'fixedCostPerVehicle',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold tabular-nums text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
            />
          </label>
        </div>
      </div>
    </section>

    <!-- 节点编辑区 -->
    <section class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <h2 class="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
        <MapPin class="h-3.5 w-3.5 text-indigo-600" />
        选中节点编辑
      </h2>

      <div v-if="selectedNode" class="space-y-2.5 text-xs">
        <div class="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-2">
          <div class="flex items-center gap-1.5">
            <Warehouse
              v-if="selectedNode.type === 'depot'"
              class="h-4 w-4 text-amber-600"
            />
            <span
              v-else
              class="h-2.5 w-2.5 rounded-full bg-indigo-600"
            />
            <span class="font-bold text-slate-800">{{ selectedNode.id }}</span>
          </div>
          <span class="text-[11px] tabular-nums text-slate-500">
            ({{ selectedNode.x.toFixed(0) }}, {{ selectedNode.y.toFixed(0) }})
          </span>
        </div>

        <label class="block">
          <span class="mb-1 block text-[11px] text-slate-500">节点名称</span>
          <input
            type="text"
            :value="selectedNode.label"
            @input="
              handleNodeLabelChange(($event.target as HTMLInputElement).value)
            "
            class="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-800 outline-none focus:border-indigo-500"
          />
        </label>

        <div v-if="selectedNode.type === 'customer'" class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] text-slate-500">
              客户需求量 (限重 {{ config.maxCapacity }})
            </span>
            <input
              type="number"
              min="0"
              max="200"
              step="0.5"
              aria-label="选中客户需求量"
              :value="selectedNode.demand"
              @input="
                handleCustomerDemandChange(
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-800 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="0.5"
            :max="Math.max(20, config.maxCapacity + 5)"
            step="0.5"
            :value="selectedNode.demand"
            @input="
              handleCustomerDemandChange(
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-600"
          />

          <button
            type="button"
            @click="emit('delete-node', selectedNode.id)"
            class="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
          >
            <Trash2 class="h-3.5 w-3.5" />
            删除该客户节点
          </button>
        </div>

        <p v-else class="text-[11px] text-slate-500">
          配送中心需求量固定为 0，可在画布中直接拖拽调整位置。
        </p>
      </div>

      <div
        v-else
        class="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3 text-[11px] leading-relaxed text-slate-500"
      >
        当前共 <strong class="text-slate-700">{{ customers.length }}</strong> 个客户点。点击画布节点可选中并修改需求量或删除；点击空白处可新增客户点（默认需求 1.5）。
      </div>
    </section>
  </div>
</template>
