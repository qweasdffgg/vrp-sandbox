<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import {
  ChevronDown,
  ChevronRight,
  Dices,
  Keyboard,
  MapPin,
  Ruler,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Warehouse,
} from 'lucide-vue-next';
import {
  DEFAULT_DETOUR_FACTOR,
  MAX_DETOUR_FACTOR,
  MIN_DETOUR_FACTOR,
  resolveDetourFactor,
} from '../algorithms/distance';
import { generateRandomSeedString } from '../presets/scenarios';
import type { VehicleConfig, VrpNode } from '../types/vrp';

const props = defineProps<{
  config: VehicleConfig;
  nodes: readonly VrpNode[];
  selectedNode: VrpNode | null;
  randomSeed: string;
}>();

const emit = defineEmits<{
  (e: 'generate-random', payload: { customerCount: number; seed: string }): void;
  (e: 'update:randomSeed', seed: string): void;
  (e: 'update:config', config: VehicleConfig): void;
  (
    e: 'update-node',
    payload: { id: string; label?: string; demand?: number },
  ): void;
  (e: 'delete-node', id: string): void;
  (e: 'slider-drag-change', active: boolean): void;
}>();

const randomCount = ref(28);

// 低频高级参数默认折叠，确保高频参数在 720px 视口高度下无需滚动即可操作
const showScaleAdvanced = ref(false);
const showRandomGenerator = ref(false);
const showShortcutCheat = ref(false);

let sliderDragging = false;

function endSliderDrag() {
  if (!sliderDragging) return;
  sliderDragging = false;
  window.removeEventListener('pointerup', endSliderDrag);
  window.removeEventListener('mouseup', endSliderDrag);
  window.removeEventListener('pointercancel', endSliderDrag);
  window.removeEventListener('blur', endSliderDrag);
  emit('slider-drag-change', false);
}

function startSliderDrag() {
  if (sliderDragging) return;
  sliderDragging = true;
  emit('slider-drag-change', true);
  window.addEventListener('pointerup', endSliderDrag);
  window.addEventListener('mouseup', endSliderDrag);
  window.addEventListener('pointercancel', endSliderDrag);
  window.addEventListener('blur', endSliderDrag);
}

onBeforeUnmount(() => {
  endSliderDrag();
});

const customers = computed(() =>
  props.nodes.filter((n) => n.type === 'customer'),
);

const totalDemand = computed(() =>
  Number(customers.value.reduce((sum, n) => sum + n.demand, 0).toFixed(1)),
);

const fleetCapacity = computed(() =>
  Number((props.config.maxCapacity * props.config.maxVehicles).toFixed(1)),
);

const capacityLoadPercent = computed(() => {
  if (fleetCapacity.value <= 0) return 100;
  return Math.min(100, (totalDemand.value / fleetCapacity.value) * 100);
});

const detourFactor = computed(() =>
  resolveDetourFactor(props.config.detourFactor, DEFAULT_DETOUR_FACTOR),
);

function clampRandomCount(): number {
  const raw = Number(randomCount.value);
  const clamped = Number.isFinite(raw)
    ? Math.max(15, Math.min(50, Math.round(raw)))
    : 28;
  randomCount.value = clamped;
  return clamped;
}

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
  if (key === 'detourFactor') {
    value = resolveDetourFactor(value, DEFAULT_DETOUR_FACTOR);
  }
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
  <div class="space-y-2.5 text-xs text-slate-200">
    <!-- 核心高频参数：运力约束 + 路网迂回系数 + 运价（720px 高度一屏无需滚动可操作） -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5">
      <div class="mb-2 flex items-center justify-between gap-1">
        <h2 class="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-100">
          <SlidersHorizontal class="h-3.5 w-3.5 text-indigo-400" />
          核心运力与运价参数
        </h2>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap tabular-nums',
            totalDemand > fleetCapacity
              ? 'bg-rose-500/20 text-rose-300'
              : 'bg-indigo-500/20 text-indigo-300',
          ]"
        >
          需求 {{ totalDemand }}t / 运力 {{ fleetCapacity }}t
        </span>
      </div>

      <!-- 总运力覆盖条 -->
      <div class="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          :class="[
            'h-full rounded-full transition-all',
            totalDemand > fleetCapacity ? 'bg-rose-500' : 'bg-indigo-500',
          ]"
          :style="{ width: `${capacityLoadPercent}%` }"
        />
      </div>

      <div class="space-y-2 text-[11px]">
        <!-- 单车最大载重 -->
        <div>
          <div class="mb-0.5 flex items-center justify-between">
            <span class="text-slate-200">单车最大载重 (t)</span>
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
              class="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="1"
            max="50"
            step="0.5"
            aria-label="单车最大载重滑块"
            :value="Math.min(50, config.maxCapacity)"
            @pointerdown="startSliderDrag"
            @mousedown="startSliderDrag"
            @input="
              updateConfigField(
                'maxCapacity',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />
        </div>

        <!-- 可用车辆上限 -->
        <div>
          <div class="mb-0.5 flex items-center justify-between">
            <span class="text-slate-200">可用车辆上限 (辆)</span>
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
              class="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="1"
            max="16"
            step="1"
            aria-label="可用车辆上限滑块"
            :value="Math.min(16, config.maxVehicles)"
            @pointerdown="startSliderDrag"
            @mousedown="startSliderDrag"
            @input="
              updateConfigField(
                'maxVehicles',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />
        </div>

        <!-- 路网迂回系数 -->
        <div class="rounded-lg border border-slate-800/90 bg-slate-950/60 p-2">
          <div class="mb-0.5 flex items-center justify-between">
            <span class="font-medium text-slate-200">路网迂回系数</span>
            <input
              type="number"
              :min="MIN_DETOUR_FACTOR"
              :max="MAX_DETOUR_FACTOR"
              step="0.05"
              data-testid="detour-factor-input"
              aria-label="路网迂回系数"
              :value="detourFactor"
              @input="
                updateConfigField(
                  'detourFactor',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right font-semibold tabular-nums text-indigo-300 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            :min="MIN_DETOUR_FACTOR"
            :max="MAX_DETOUR_FACTOR"
            step="0.05"
            aria-label="路网迂回系数滑块"
            :value="detourFactor"
            @pointerdown="startSliderDrag"
            @mousedown="startSliderDrag"
            @input="
              updateConfigField(
                'detourFactor',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />
          <p class="mt-0.5 text-[10px] leading-snug text-slate-300">
            估算里程 = 直线距离 × 比例尺 × <strong class="text-slate-100">{{ detourFactor.toFixed(2) }}</strong>（1.0–1.6）
          </p>
        </div>

        <!-- 高频运价参数：每公里运费 & 固定出车费 -->
        <div class="grid grid-cols-2 gap-2 pt-0.5">
          <label class="block">
            <span class="mb-0.5 block text-[10px] text-slate-300">
              每公里运费 (元/km)
            </span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              aria-label="每公里运费"
              :value="config.costPerKm"
              @input="
                updateConfigField(
                  'costPerKm',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>
          <label class="block">
            <span class="mb-0.5 block text-[10px] text-slate-300">
              固定出车费 (元/辆)
            </span>
            <input
              type="number"
              min="0"
              max="5000"
              step="10"
              aria-label="固定出车费"
              :value="config.fixedCostPerVehicle"
              @input="
                updateConfigField(
                  'fixedCostPerVehicle',
                  Number(($event.target as HTMLInputElement).value),
                )
              "
              class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>
        </div>
      </div>
    </section>

    <!-- 选中节点编辑（仅选中时展开，平时保持面板清爽留白） -->
    <section
      v-if="selectedNode"
      class="rounded-xl border border-indigo-500/35 bg-slate-900/90 p-2.5"
    >
      <h2 class="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-100">
        <MapPin class="h-3.5 w-3.5 text-indigo-400" />
        选中节点属性
      </h2>

      <div class="space-y-2 text-[11px]">
        <div class="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5">
          <div class="flex items-center gap-1.5">
            <Warehouse
              v-if="selectedNode.type === 'depot'"
              class="h-4 w-4 text-amber-400"
            />
            <span
              v-else
              class="h-2.5 w-2.5 rounded-full bg-indigo-500"
            />
            <span class="font-bold text-slate-100">{{ selectedNode.id }}</span>
          </div>
          <span class="font-mono text-[10.5px] tabular-nums text-slate-300">
            ({{ selectedNode.x.toFixed(0) }}, {{ selectedNode.y.toFixed(0) }})
          </span>
        </div>

        <label class="block">
          <span class="mb-1 block text-[10.5px] text-slate-300">节点名称</span>
          <input
            type="text"
            :value="selectedNode.label"
            @input="
              handleNodeLabelChange(($event.target as HTMLInputElement).value)
            "
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-100 outline-none focus:border-indigo-500"
          />
        </label>

        <div v-if="selectedNode.type === 'customer'" class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[10.5px] text-slate-300">
              客户需求量 (t · 限重 {{ config.maxCapacity }}t)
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
              class="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="0.5"
            :max="Math.max(20, config.maxCapacity + 5)"
            step="0.5"
            :value="selectedNode.demand"
            @pointerdown="startSliderDrag"
            @mousedown="startSliderDrag"
            @input="
              handleCustomerDemandChange(
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />

          <button
            type="button"
            @click="emit('delete-node', selectedNode.id)"
            class="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 py-1.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/25"
          >
            <Trash2 class="h-3.5 w-3.5" />
            删除该客户节点 (Delete)
          </button>
        </div>

        <p v-else class="text-[10.5px] text-slate-300">
          配送中心需求量固定为 0t，可在画布中左键拖拽调整位置。
        </p>
      </div>
    </section>

    <!-- 低频折叠面板 1：比例尺设置 -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/80">
      <button
        type="button"
        data-testid="accordion-cost-params"
        @click="showScaleAdvanced = !showScaleAdvanced"
        class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-slate-800/50"
      >
        <div class="flex items-center gap-1.5">
          <ChevronDown v-if="showScaleAdvanced" class="h-3.5 w-3.5 text-slate-400" />
          <ChevronRight v-else class="h-3.5 w-3.5 text-slate-400" />
          <Ruler class="h-3.5 w-3.5 text-amber-400" />
          <span class="text-[11px] font-semibold text-slate-200">地图比例尺</span>
        </div>
        <span class="font-mono text-[10px] tabular-nums text-slate-300">
          全图 {{ (1000 * config.distanceScale).toFixed(0) }} km
        </span>
      </button>

      <div
        v-if="showScaleAdvanced"
        class="space-y-2 border-t border-slate-800 px-3 pt-2.5 pb-3 text-[11px]"
      >
        <div>
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-300">
              比例尺 (全图直线 = {{ (1000 * config.distanceScale).toFixed(0) }} km)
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
              class="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>
          <input
            type="range"
            min="0.01"
            max="0.2"
            step="0.005"
            aria-label="比例尺滑块"
            :value="Math.min(0.2, config.distanceScale)"
            @pointerdown="startSliderDrag"
            @mousedown="startSliderDrag"
            @input="
              updateConfigField(
                'distanceScale',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />
        </div>
      </div>
    </section>

    <!-- 低频折叠面板 2：随机算例与可复现种子 -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/80">
      <button
        type="button"
        data-testid="accordion-random-gen"
        @click="showRandomGenerator = !showRandomGenerator"
        class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-slate-800/50"
      >
        <div class="flex items-center gap-1.5">
          <ChevronDown v-if="showRandomGenerator" class="h-3.5 w-3.5 text-slate-400" />
          <ChevronRight v-else class="h-3.5 w-3.5 text-slate-400" />
          <Shuffle class="h-3.5 w-3.5 text-indigo-400" />
          <span class="text-[11px] font-semibold text-slate-200">随机路网生成器</span>
        </div>
        <span class="font-mono text-[10px] text-slate-300">
          Seed: {{ randomSeed }}
        </span>
      </button>

      <div
        v-if="showRandomGenerator"
        class="space-y-2 border-t border-slate-800 px-3 pt-2.5 pb-3"
      >
        <div class="flex items-center gap-2">
          <div class="flex flex-1 items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px]">
            <span class="text-slate-300">点数 (15~50)</span>
            <input
              v-model.number="randomCount"
              type="number"
              min="15"
              max="50"
              aria-label="随机客户点数"
              @blur="clampRandomCount"
              class="w-12 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-center font-semibold text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="button"
            @click="handleGenerateRandomClick"
            class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
          >
            <Shuffle class="h-3.5 w-3.5" />
            生成
          </button>
        </div>

        <div class="flex items-center gap-1.5">
          <div class="flex flex-1 items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px]">
            <span class="shrink-0 text-slate-300">种子</span>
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
              class="w-full min-w-0 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-left font-mono text-[11px] font-semibold text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>
          <button
            type="button"
            title="生成新种子并刷新路网"
            @click="handleRollNewSeed"
            class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-indigo-500/50 hover:bg-slate-700"
          >
            <Dices class="h-3.5 w-3.5 text-indigo-400" />
            换一个
          </button>
        </div>
      </div>
    </section>

    <!-- 低频折叠面板 3：快捷键参考（默认折叠） -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/80">
      <button
        type="button"
        data-testid="accordion-shortcuts"
        @click="showShortcutCheat = !showShortcutCheat"
        class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-slate-800/50"
      >
        <div class="flex items-center gap-1.5">
          <ChevronDown v-if="showShortcutCheat" class="h-3.5 w-3.5 text-slate-400" />
          <ChevronRight v-else class="h-3.5 w-3.5 text-slate-400" />
          <Keyboard class="h-3.5 w-3.5 text-sky-400" />
          <span class="text-[11px] font-semibold text-slate-200">键鼠快捷键速查</span>
        </div>
        <span class="text-[10px] text-slate-400">{{ customers.length }} 客户</span>
      </button>

      <div
        v-if="showShortcutCheat"
        class="grid grid-cols-2 gap-x-2 gap-y-1.5 border-t border-slate-800 px-3 pt-2.5 pb-3 text-[10.5px] text-slate-300"
      >
        <span><strong class="text-slate-100">双击空白</strong>：新增客户</span>
        <span><strong class="text-slate-100">滚轮</strong>：光标缩放</span>
        <span><strong class="text-slate-100">左键/中键/空格拖</strong>：平移</span>
        <span><strong class="text-slate-100">Tab</strong>：切换对比视图</span>
        <span><strong class="text-slate-100">Alt (叠层)</strong>：透视基准</span>
        <span><strong class="text-slate-100">Space</strong>：立即重算</span>
        <span><strong class="text-slate-100">R</strong>：视角复位 100%</span>
        <span><strong class="text-slate-100">Del</strong>：删选中节点</span>
        <span class="col-span-2"><strong class="text-slate-100">Ctrl+Z / Ctrl+Shift+Z</strong>：撤销 / 重做</span>
      </div>
    </section>
  </div>
</template>
