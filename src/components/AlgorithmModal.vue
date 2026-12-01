<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import {
  AlertTriangle,
  BookOpen,
  Compass,
  Route,
  Sparkles,
  X,
} from 'lucide-vue-next';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'update:open', value: boolean): void;
}>();

function handleClose() {
  emit('close');
  emit('update:open', false);
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) {
    handleClose();
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (typeof window === 'undefined') return;
    if (isOpen) {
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
    <div
      v-if="open"
      role="dialog"
      aria-modal="true"
      aria-labelledby="algorithm-modal-title"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-xs"
      @click.self="handleClose"
    >
      <div
        class="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-200 shadow-2xl"
      >
        <div
          class="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/80 px-6 py-3.5"
        >
          <div class="flex items-center gap-3">
            <div
              class="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white"
            >
              <BookOpen class="h-4 w-4" />
            </div>
            <div>
              <h2
                id="algorithm-modal-title"
                class="text-base font-bold text-slate-50"
              >
                调度算法原理与桌面工作台指南
              </h2>
              <p class="text-[11px] text-slate-400">
                CVRP 数学模型 · 最近邻基准 vs Clarke-Wright + 2-Opt + 跨路径搜索
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="关闭算法说明"
            @click="handleClose"
            class="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <div class="workbench-scroll flex-1 space-y-3.5 overflow-y-auto px-6 py-4 text-xs leading-relaxed">
          <!-- 顶部启发式算法对比与模型边界声明 -->
          <section
            data-testid="heuristic-disclaimer-banner"
            class="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-amber-100"
          >
            <div class="flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <AlertTriangle class="h-4 w-4 shrink-0" />
              启发式算法对比与模型边界声明
            </div>
            <p class="mt-1.5 text-[11.5px] leading-relaxed text-amber-100/90">
              本沙盘展示的「最近邻贪心」与「Clarke-Wright + 2-Opt + 跨路径局部搜索」均为<strong>多项式时间启发式算法对比</strong>，用于教学演示与策略评估，<strong>并非全局最优解（Exact Optimal）的数学证明</strong>。
            </p>
            <ul class="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-amber-200/85">
              <li>
                <strong>估算里程口径：</strong> 估算里程 = 平面欧氏直线距离 × 比例尺 × 路网迂回系数（默认 1.25，可在 1.0–1.6 调节），<strong>不含真实道路拓扑、实时交通拥堵或客户时间窗约束</strong>。
              </li>
              <li>
                <strong>参考基准指标：</strong> 右侧看板同步提供「理论最少车数下界 ⌈总需求 / 单车载重⌉」与「局部搜索较 CW 初始解的里程降幅」，便于客观评估当前启发式解的收敛质量。
              </li>
            </ul>
          </section>

          <section class="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <h3 class="flex items-center gap-1.5 text-sm font-bold text-slate-100">
              <Compass class="h-4 w-4 shrink-0 text-indigo-400" />
              1. 问题定义：带容量约束的车辆路径问题（CVRP）
            </h3>
            <p class="mt-1.5 text-slate-400">
              沙盘在 <code class="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300 ring-1 ring-slate-700">0 ~ 1000</code> 逻辑坐标系中调度 <strong class="text-slate-200">1 个配送中心</strong> 与多个 <strong class="text-slate-200">客户节点</strong>，每辆车均需从配送中心出发、完成配送后返回配送中心，且单车累计装载量不超过 <strong class="text-slate-200">单车最大载重</strong>、总派车数不超过 <strong class="text-slate-200">可用车辆上限</strong>。
            </p>
            <div class="mt-2.5 grid grid-cols-2 gap-2.5">
              <div class="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2">
                <div class="text-[11px] font-semibold text-slate-400">估算路网里程换算</div>
                <div class="mt-0.5 font-mono text-[11px] font-semibold text-slate-100">
                  估算里程 = √(Δx² + Δy²) × 比例尺 × 迂回系数
                </div>
              </div>
              <div class="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2">
                <div class="text-[11px] font-semibold text-slate-400">单车运输成本模型</div>
                <div class="mt-0.5 font-mono text-[11px] font-semibold text-slate-100">
                  总成本 = 固定出车费 + 估算里程(km) × 每公里运费
                </div>
              </div>
            </div>
          </section>

          <section class="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <h3 class="flex items-center gap-1.5 text-sm font-bold text-slate-100">
              <Route class="h-4 w-4 shrink-0 text-sky-400" />
              2. 基准算法：最近邻贪心（Nearest Neighbor）
            </h3>
            <p class="mt-1.5 text-slate-400">
              模拟人工调度员凭经验<strong class="text-slate-200">“就近派单”</strong>的直觉逻辑：每辆车从仓库出发，循环挑选当前位置直线距离最近且装得下的未服务客户，装满后回仓再派下一辆车。
            </p>
          </section>

          <section class="rounded-xl border border-indigo-500/30 bg-indigo-950/25 p-4">
            <h3 class="flex items-center gap-1.5 text-sm font-bold text-indigo-200">
              <Sparkles class="h-4 w-4 shrink-0 text-indigo-400" />
              3. 优化引擎：Clarke-Wright + 2-Opt + 跨路径局部搜索
            </h3>
            <div class="mt-2 space-y-2.5 text-slate-300">
              <div>
                <p class="font-semibold text-slate-100">① Clarke-Wright 节约里程合并：</p>
                <p class="mt-1 text-slate-400">
                  将客户 <code class="font-mono text-indigo-300">i</code> 与 <code class="font-mono text-indigo-300">j</code> 合并到同一辆车顺路配送，其节约里程为：
                </p>
                <div class="mt-1.5 rounded-lg border border-indigo-500/30 bg-slate-950 px-3 py-2 text-center font-mono text-xs font-bold text-indigo-300">
                  S(i, j) = d(0, i) + d(0, j) - d(i, j)
                </div>
              </div>
              <div class="border-t border-slate-800 pt-2">
                <p class="font-semibold text-slate-100">② 单路径 2-Opt 局部搜索（消除自交叉）：</p>
                <p class="mt-1 text-slate-400">
                  对每条路线枚举不相邻边并反转中间子路径，当 <code class="font-mono text-[11px] text-indigo-300">d(a-1, b) + d(a, b+1) &lt; d(a-1, a) + d(b, b+1)</code> 时立即交换。
                </p>
              </div>
              <div class="border-t border-slate-800 pt-2">
                <p class="font-semibold text-slate-100">③ 跨路径 1-0 Relocate + 1-1 Swap（跨车调整边界）：</p>
                <p class="mt-1 text-slate-400">
                  在不超载前提下迭代执行单客户跨车迁移（含腾空整车省固定出车费）与双车客户互换，并可切换「仅 CW / 2-Opt / 跨路径增强」三档优化深度。
                </p>
              </div>
            </div>
          </section>

          <section class="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4">
            <h3 class="flex items-center gap-1.5 text-sm font-bold text-rose-200">
              <AlertTriangle class="h-4 w-4 shrink-0 text-rose-400" />
              4. 可行解判定、诊断定位与 KPI 同口径规则
            </h3>
            <ul class="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
              <li>
                <strong class="text-rose-300">单点超载（overload）：</strong> 需求大于单车最大载重，画布以<strong>深红实线圈 + <code class="font-mono text-[10px]">!</code> 角标</strong>标出。
              </li>
              <li>
                <strong class="text-amber-300">运力不足（fleet_limit）：</strong> 单点未超载但受限于可用车辆数或余量，画布以<strong>琥珀虚线圈</strong>标出。点击右侧任意诊断条目可一键缩放定位到该节点。
              </li>
              <li>
                <strong class="text-slate-100">KPI 同口径校验：</strong> 仅当两方案均 100% 配送或未分配集合完全一致时，才展示里程与成本节省率，避免“漏点虚降”误导。
              </li>
            </ul>
          </section>
        </div>

        <div
          class="flex shrink-0 items-center justify-between border-t border-slate-800 bg-slate-950 px-6 py-3"
        >
          <span class="text-[11px] text-slate-400">按 Esc 或点击遮罩层亦可关闭</span>
          <button
            type="button"
            @click="handleClose"
            class="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
