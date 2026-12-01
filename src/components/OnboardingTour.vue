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
    title: '① 光标缩放与键鼠编辑',
    badge: '桌面交互',
    icon: MousePointerClick,
    description:
      '双击画布空白处新增客户点，左键拖拽节点可调整位置，空白处左键/中键/空格+左键拖拽平移视角，滚轮以光标为中心缩放，按 R 一键复位视角。',
  },
  {
    title: '② 分屏、叠层与 Tab 快切',
    badge: '空间效率',
    icon: GitCompareArrows,
    description:
      '1024–1440px 屏幕双算法对比自动折叠左栏并支持悬浮临时展开；随时按 Tab 在「左右分屏 ↔ 叠层对比 ↔ 单图优化 ↔ 单图基准」间循环切换。',
  },
  {
    title: '③ 迂回系数、下界与快捷键',
    badge: '透明口径',
    icon: BookOpen,
    description:
      '支持调节路网迂回系数 (1.0–1.6) 并查看理论最少车数下界与局部搜索降幅；全局支持 Ctrl+Z / Ctrl+Shift+Z 撤销重做、Space 重算与 Delete 删点。',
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
      aria-label="使用说明"
      data-testid="usage-guide-dialog"
      class="fixed top-16 right-4 z-50 w-[420px] rounded-2xl border border-indigo-500/40 bg-slate-900/95 p-4 text-slate-100 shadow-2xl backdrop-blur-xs"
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
              <span class="text-xs font-bold text-slate-50">使用说明与快捷键</span>
              <span
                class="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-300"
              >
                {{ stepIndex + 1 }} / {{ steps.length }}
              </span>
            </div>
            <p class="text-[10px] text-slate-400">可随时在顶部工具栏「使用说明」重新打开</p>
          </div>
        </div>

        <button
          type="button"
          aria-label="关闭操作指南"
          @click="handleSkipOrClose"
          class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="mt-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 text-xs font-bold text-slate-100">
            <component
              :is="currentStep.icon"
              class="h-4 w-4 shrink-0 text-indigo-400"
            />
            <span>{{ currentStep.title }}</span>
          </div>
          <span
            class="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300 ring-1 ring-indigo-500/30"
          >
            {{ currentStep.badge }}
          </span>
        </div>

        <p class="mt-1.5 text-xs leading-relaxed text-slate-400">
          {{ currentStep.description }}
        </p>
      </div>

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
                ? 'w-5 bg-indigo-500'
                : 'w-2 bg-slate-700 hover:bg-slate-600',
            ]"
          />
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            @click="handleSkipOrClose"
            class="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            跳过
          </button>

          <button
            v-if="!isFirst"
            type="button"
            @click="handlePrev"
            class="inline-flex items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <ChevronLeft class="h-3.5 w-3.5" />
            上一步
          </button>

          <button
            type="button"
            @click="handleNext"
            class="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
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
