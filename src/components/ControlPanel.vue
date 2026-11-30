<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  AlertTriangle,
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
import type { PresetScenario } from '../presets/scenarios';
import type { VehicleConfig, VrpNode } from '../types/vrp';
import type { CanvasViewMode } from '../utils/export';

const props = defineProps<{
  presets: readonly PresetScenario[];
  activeScenarioId: string;
  config: VehicleConfig;
  nodes: readonly VrpNode[];
  selectedNode: VrpNode | null;
  unassignedNodeIds: readonly string[];
  viewMode: CanvasViewMode;
  animating: boolean;
  animationSpeed: number;
}>();

const emit = defineEmits<{
  (e: 'select-scenario', id: string): void;
  (e: 'generate-random', customerCount: number): void;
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

const nodeMap = computed(
  () => new Map(props.nodes.map((n) => [n.id, n])),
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

const unassignedNodes = computed(() =>
  props.unassignedNodeIds
    .map((id) => nodeMap.value.get(id))
    .filter((n): n is VrpNode => Boolean(n)),
);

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
    <!-- 顶部未分配告警提示 -->
    <section
      v-if="unassignedNodes.length > 0"
      role="alert"
      class="rounded-xl border border-rose-200 bg-rose-50 p-3.5 shadow-2xs"
    >
      <div class="flex items-start gap-2">
        <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
        <div class="min-w-0 flex-1">
          <h3 class="text-xs font-bold text-rose-900">
            存在 {{ unassignedNodes.length }} 个未分配客户节点
          </h3>
          <p class="mt-1 text-[11px] leading-relaxed text-rose-700">
            原因可能为单点需求超过载重上限 ({{ config.maxCapacity }}) 或可用车数不足 ({{ config.maxVehicles }} 辆)。点击下方标签可快速调整：
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              v-for="node in unassignedNodes"
              :key="node.id"
              type="button"
              @click="emit('select-node-by-id', node.id)"
              class="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-800 transition hover:bg-rose-100"
            >
              <span>{{ node.label }}</span>
              <span class="font-semibold text-rose-600">
                ({{ node.demand > config.maxCapacity ? '超载' : '缺车' }} {{ node.demand }})
              </span>
            </button>
          </div>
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

      <div class="mt-2.5 flex items-center gap-2">
        <div class="flex flex-1 items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]">
          <span class="text-slate-500">随机点数</span>
          <input
            v-model.number="randomCount"
            type="number"
            min="15"
            max="50"
            aria-label="随机客户点数"
            class="w-12 rounded border border-slate-200 bg-white px-1 py-0.5 text-center font-semibold text-slate-800 outline-none focus:border-indigo-500"
          />
        </div>
        <button
          type="button"
          @click="emit('generate-random', randomCount)"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-indigo-700 active:scale-[0.98]"
        >
          <Shuffle class="h-3.5 w-3.5" />
          随机生成
        </button>
      </div>
    </section>

    <!-- 视图模式与动画播放控制 -->
    <section class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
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
          @click="emit('update:animating', !animating)"
          :class="[
            'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition',
            animating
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
