<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  Dices,
  Keyboard,
  MapPin,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Warehouse,
} from 'lucide-vue-next';
import {
  generateRandomSeedString,
} from '../presets/scenarios';
import type {
  VehicleConfig,
  VrpNode,
} from '../types/vrp';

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
}>();

const randomCount = ref(28);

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
  <div class="space-y-3 text-xs text-slate-200">
    <!-- 随机算例生成与 Seed 控制 -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
      <div class="mb-2 flex items-center justify-between">
        <h2 class="text-[11px] font-bold tracking-wide text-slate-200">
          随机路网与可复现种子
        </h2>
        <span class="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
          Mulberry32
        </span>
      </div>

      <div class="space-y-2">
        <div class="flex items-center gap-2">
          <div class="flex flex-1 items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px]">
            <span class="text-slate-400">点数 (15~50)</span>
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
            随机生成
          </button>
        </div>

        <div class="flex items-center gap-1.5">
          <div class="flex flex-1 items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px]">
            <span class="shrink-0 text-slate-400">种子</span>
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

    <!-- 车辆与成本约束参数 -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
      <div class="mb-2 flex items-center justify-between">
        <h2 class="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-200">
          <SlidersHorizontal class="h-3.5 w-3.5 text-indigo-400" />
          车辆与成本约束
        </h2>
        <span
          :class="[
            'rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums',
            totalDemand > fleetCapacity
              ? 'bg-rose-500/20 text-rose-300'
              : 'bg-indigo-500/20 text-indigo-300',
          ]"
        >
          {{ totalDemand }} / {{ fleetCapacity }}
        </span>
      </div>

      <!-- 总运力覆盖条 -->
      <div class="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          :class="[
            'h-full rounded-full transition-all',
            totalDemand > fleetCapacity ? 'bg-rose-500' : 'bg-indigo-500',
          ]"
          :style="{ width: `${capacityLoadPercent}%` }"
        />
      </div>

      <div class="space-y-3 text-[11px]">
        <!-- 单车最大载重 -->
        <div>
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-400">单车最大载重</span>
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
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-400">可用车辆上限 (辆)</span>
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
            @input="
              updateConfigField(
                'maxVehicles',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />
        </div>

        <!-- 比例尺 (km/单位) -->
        <div>
          <div class="mb-1 flex items-center justify-between">
            <span class="text-slate-400">
              比例尺 (全图 = {{ (1000 * config.distanceScale).toFixed(0) }} km)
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
            @input="
              updateConfigField(
                'distanceScale',
                Number(($event.target as HTMLInputElement).value),
              )
            "
            class="w-full accent-indigo-500"
          />
        </div>

        <!-- 每公里运费 & 单车固定出车费 -->
        <div class="grid grid-cols-2 gap-2 pt-0.5">
          <label class="block">
            <span class="mb-1 block text-[10.5px] text-slate-400">
              每公里运费 (元)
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
              class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-[10.5px] text-slate-400">
              固定出车费 (元)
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
              class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>
        </div>
      </div>
    </section>

    <!-- 节点绘制与编辑面板 -->
    <section class="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
      <h2 class="mb-2 flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-200">
        <MapPin class="h-3.5 w-3.5 text-indigo-400" />
        节点属性与绘图区 ({{ customers.length }} 客户)
      </h2>

      <div v-if="selectedNode" class="space-y-2.5 text-[11px]">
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
          <span class="font-mono text-[10.5px] tabular-nums text-slate-400">
            ({{ selectedNode.x.toFixed(0) }}, {{ selectedNode.y.toFixed(0) }})
          </span>
        </div>

        <label class="block">
          <span class="mb-1 block text-[10.5px] text-slate-400">节点名称</span>
          <input
            type="text"
            :value="selectedNode.label"
            @input="
              handleNodeLabelChange(($event.target as HTMLInputElement).value)
            "
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 outline-none focus:border-indigo-500"
          />
        </label>

        <div v-if="selectedNode.type === 'customer'" class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[10.5px] text-slate-400">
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
              class="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-semibold tabular-nums text-slate-100 outline-none focus:border-indigo-500"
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

        <p v-else class="text-[10.5px] text-slate-400">
          配送中心需求量固定为 0，直接在画布中左键拖拽即可调整位置。
        </p>
      </div>

      <!-- 桌面键鼠快捷键速查卡 -->
      <div
        v-else
        class="space-y-1.5 rounded-lg border border-dashed border-slate-800 bg-slate-950/70 p-2.5 text-[10.5px] text-slate-400"
      >
        <div class="flex items-center gap-1.5 font-semibold text-slate-300">
          <Keyboard class="h-3.5 w-3.5 text-indigo-400" />
          桌面键鼠交互指南
        </div>
        <div class="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px]">
          <span><strong class="text-slate-200">双击空白</strong>：新增客户</span>
          <span><strong class="text-slate-200">滚轮</strong>：光标缩放</span>
          <span><strong class="text-slate-200">中键/空格拖</strong>：平移视角</span>
          <span><strong class="text-slate-200">R</strong>：视角复位 100%</span>
          <span><strong class="text-slate-200">Space</strong>：运行/重算</span>
          <span><strong class="text-slate-200">Del</strong>：删选中节点</span>
          <span class="col-span-2"><strong class="text-slate-200">Ctrl+Z / Ctrl+Shift+Z</strong>：撤销 / 重做</span>
        </div>
      </div>
    </section>
  </div>
</template>
