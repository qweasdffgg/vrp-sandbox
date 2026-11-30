<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  GitCompareArrows,
  MousePointerClick,
  X,
} from 'lucide-vue-next';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'complete'): void;
}>();

const stepIndex = ref(0);

const steps = [
  {
    title: '① 交互画布与就地编辑',
    badge: '实时重算',
    icon: MousePointerClick,
    description:
      '单击画布空白处可新增客户点，单击已有节点直接在画布上方就地修改需求或删除；支持拖拽移动节点及 Ctrl+Z 撤销 / Ctrl+Y 重做。',
  },
  {
    title: '② 视图与优化深度对比',
    badge: '跨路径搜索',
    icon: GitCompareArrows,
    description:
      '切换「叠加对比」直观对比最近邻基准与优化路线；在左侧面板还可切换「仅 CW / CW+2-Opt / 跨路径增强」，体验不同局部搜索算子的降本差异。',
  },
  {
    title: '③ 算法原理',
    badge: '数学建模',
    icon: BookOpen,
    description:
      '点击顶部「算法说明」随时查看 CVRP 成本模型、节约里程公式 S(i,j) = d(0,i)+d(0,j)-d(i,j) 以及单点超载/车队上限告警机制。',
  },
] as const;

const currentStep = computed(() => steps[stepIndex.value]);
const isFirst = computed(() => stepIndex.value === 0);
const isLast = computed(() => stepIndex.value === steps.length - 1);

function handleSkipOrClose() {
  emit('close');
}

function handleNext() {
  if (isLast.value) {
    emit('complete');
    return;
  }
  stepIndex.value++;
}

function handlePrev() {
  if (!isFirst.value) {
    stepIndex.value--;
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) {
    handleSkipOrClose();
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (typeof window === 'undefined') return;
    if (isOpen) {
      stepIndex.value = 0;
      window.addEventListener('keydown', handleKeydown);
    } else {
      window.removeEventListener('keydown', handleKeydown);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeydown);
  }
});
</script>

<template>
  <Teleport to="body">
    <aside
      v-if="open"
      role="dialog"
      aria-label="新手引导"
      class="fixed right-3 bottom-3 left-3 z-40 mx-auto w-auto max-w-md rounded-2xl border border-indigo-200 bg-white/95 p-4 shadow-2xl backdrop-blur-xs sm:right-auto sm:bottom-5 sm:left-1/2 sm:mx-0 sm:w-[400px] sm:-translate-x-1/2"
    >
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-2">
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white"
          >
            <Compass class="h-4 w-4" />
          </div>
          <div>
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-bold text-slate-900">快速上手引导</span>
              <span
                class="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
              >
                {{ stepIndex + 1 }} / {{ steps.length }}
              </span>
            </div>
            <p class="text-[10px] text-slate-400">3 步玩转物流路径优化沙盘</p>
          </div>
        </div>

        <button
          type="button"
          aria-label="关闭新手引导"
          @click="handleSkipOrClose"
          class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <!-- 步骤内容卡片 -->
      <div class="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <component
              :is="currentStep.icon"
              class="h-4 w-4 shrink-0 text-indigo-600"
            />
            <span>{{ currentStep.title }}</span>
          </div>
          <span
            class="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-100"
          >
            {{ currentStep.badge }}
          </span>
        </div>

        <p class="mt-1.5 text-xs leading-relaxed text-slate-600">
          {{ currentStep.description }}
        </p>
      </div>

      <!-- 进度点与操作按钮 -->
      <div class="mt-3 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <button
            v-for="(s, idx) in steps"
            :key="s.title"
            type="button"
            :aria-label="`跳转到第 ${idx + 1} 步`"
            @click="stepIndex = idx"
            :class="[
              'h-2 rounded-full transition-all',
              idx === stepIndex
                ? 'w-5 bg-indigo-600'
                : 'w-2 bg-slate-200 hover:bg-slate-300',
            ]"
          />
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            @click="handleSkipOrClose"
            class="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            跳过
          </button>

          <button
            v-if="!isFirst"
            type="button"
            @click="handlePrev"
            class="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ChevronLeft class="h-3.5 w-3.5" />
            上一步
          </button>

          <button
            type="button"
            @click="handleNext"
            class="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700"
          >
            <span>{{ isLast ? '完成' : '下一步' }}</span>
            <Check v-if="isLast" class="h-3.5 w-3.5" />
            <ChevronRight v-else class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  </Teleport>
</template>
