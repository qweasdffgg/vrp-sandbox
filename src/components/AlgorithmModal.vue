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
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown);
      document.body.style.overflow = 'hidden';
    } else {
      window.removeEventListener('keydown', handleKeydown);
      document.body.style.overflow = '';
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeydown);
  }
  if (typeof document !== 'undefined') {
    document.body.style.overflow = '';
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
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
      @click.self="handleClose"
    >
      <div
        class="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <!-- 弹窗标题栏 -->
        <div
          class="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3 sm:px-6"
        >
          <div class="flex items-center gap-2.5">
            <div
              class="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white"
            >
              <BookOpen class="h-4 w-4" />
            </div>
            <div>
              <h2
                id="algorithm-modal-title"
                class="text-sm font-bold text-slate-900 sm:text-base"
              >
                调度算法原理与边界说明
              </h2>
              <p class="text-[11px] text-slate-500">
                CVRP 数学模型 · 最近邻基准 vs Clarke-Wright + 2-Opt 优化引擎
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="关闭算法说明"
            @click="handleClose"
            class="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <!-- 弹窗正文（移动端可平滑滚动） -->
        <div class="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 text-xs leading-relaxed text-slate-700 sm:px-6">
          <!-- (a) 问题定义 -->
          <section class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <h3 class="flex items-center gap-1.5 text-xs font-bold text-slate-900 sm:text-sm">
              <Compass class="h-4 w-4 shrink-0 text-indigo-600" />
              1. 问题定义：带容量约束的车辆路径问题（CVRP）
            </h3>
            <p class="mt-1.5 text-slate-600">
              沙盘在 <code class="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-slate-200">0 ~ 1000</code> 逻辑坐标系中调度 <strong>1 个配送中心</strong> 与多个 <strong>客户节点</strong>，每辆车均需从配送中心出发、完成配送后返回配送中心，且单车累计装载量不超过 <strong>单车最大载重</strong>、总派车数不超过 <strong>可用车辆上限</strong>。
            </p>
            <div class="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div class="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <div class="text-[11px] font-semibold text-slate-500">欧几里得里程换算</div>
                <div class="mt-0.5 font-mono text-[11px] font-semibold text-slate-800">
                  实际里程(km) = √(Δx² + Δy²) × 比例尺
                </div>
              </div>
              <div class="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <div class="text-[11px] font-semibold text-slate-500">单车运输成本模型</div>
                <div class="mt-0.5 font-mono text-[11px] font-semibold text-slate-800">
                  总成本 = 固定出车费 + 里程(km) × 每公里运费
                </div>
              </div>
            </div>
          </section>

          <!-- (b) 基准算法：最近邻贪心 -->
          <section class="rounded-xl border border-slate-200 bg-white p-3.5">
            <h3 class="flex items-center gap-1.5 text-xs font-bold text-slate-900 sm:text-sm">
              <Route class="h-4 w-4 shrink-0 text-slate-600" />
              2. 基准算法：最近邻贪心（Nearest Neighbor）
            </h3>
            <p class="mt-1.5 text-slate-600">
              模拟人工调度员凭经验<strong>“就近派单”</strong>的直觉逻辑：每辆车从仓库出发，循环挑选当前位置直线距离最近且装得下的未服务客户，装满后回仓再派下一辆车。
            </p>
            <p class="mt-1.5 rounded-lg bg-slate-100 px-3 py-2 text-[11px] text-slate-700">
              <strong>核心局限：</strong> 贪心策略只看眼前局部最优，容易在后期遗留分散远点，被迫跨区长距离折返，产生大量“8 字形”路径交叉与冗余空驶里程。
            </p>
          </section>

          <!-- (c) 优化算法：Clarke-Wright + 2-Opt -->
          <section class="rounded-xl border border-indigo-200 bg-indigo-50/45 p-3.5">
            <h3 class="flex items-center gap-1.5 text-xs font-bold text-indigo-950 sm:text-sm">
              <Sparkles class="h-4 w-4 shrink-0 text-indigo-600" />
              3. 优化算法：平行 Clarke-Wright 节约法 + 单路径 2-Opt
            </h3>

            <div class="mt-2 space-y-2.5 text-slate-700">
              <div>
                <p class="font-semibold text-slate-800">① Clarke-Wright 节约里程合并（跨区域拼车）：</p>
                <p class="mt-1 text-slate-600">
                  假设初始每个客户由专车单独往返配送，若将客户 <code class="font-mono font-semibold">i</code> 与 <code class="font-mono font-semibold">j</code> 合并到同一辆车顺路配送，可省去两趟回仓里程并新增一段直连边，其节约里程为：
                </p>
                <div class="mt-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-center font-mono text-xs font-bold text-indigo-700">
                  S(i, j) = d(0, i) + d(0, j) - d(i, j)
                </div>
                <p class="mt-1 text-[11px] text-slate-600">
                  算法按节约值 <strong>从大到小</strong> 平行合并满足载重限制且处于路径两端的客户对，优先把相邻商圈/园区聚簇拼入同一车次。
                </p>
              </div>

              <div class="border-t border-indigo-100 pt-2">
                <p class="font-semibold text-slate-800">② 单路径 2-Opt 局部搜索（消除“8 字形”交叉）：</p>
                <p class="mt-1 text-slate-600">
                  对合并后的每条路线枚举任意两段不相邻边，若将中间子路径反转后总边长严格缩短（即 <code class="font-mono text-[11px]">d(a-1, b) + d(a, b+1) &lt; d(a-1, a) + d(b, b+1)</code>），则立即反转该段路径顺序，直至消除全部“8 字形”自交叉。
                </p>
              </div>

              <div class="border-t border-indigo-100 pt-2">
                <p class="font-semibold text-slate-800">③ 跨路径 1-0 Relocate + 1-1 Swap 局部搜索（跨车调整边界）：</p>
                <p class="mt-1 text-slate-600">
                  针对 CW 贪心合并可能导致的车次划分次优问题，在满足单车限重的前提下迭代执行 <strong>单客户跨车迁移（1-0 Relocate，含腾空整车省出车费）</strong> 与 <strong>双车客户互换（1-1 Swap）</strong> 并复算 2-Opt；支持切换「仅 CW / CW+2-Opt / 跨路径增强」三档优化深度。
                </p>
              </div>
            </div>
          </section>

          <!-- (d) 业务边界说明 -->
          <section class="rounded-xl border border-rose-200 bg-rose-50/55 p-3.5">
            <h3 class="flex items-center gap-1.5 text-xs font-bold text-rose-950 sm:text-sm">
              <AlertTriangle class="h-4 w-4 shrink-0 text-rose-600" />
              4. 可行解判定、KPI 对比规则与随机复现
            </h3>
            <ul class="mt-1.5 list-disc space-y-1 pl-4 text-slate-700">
              <li>
                <strong>单点超载（Overload）：</strong> 单个客户需求量大于单车最大载重，属于硬约束冲突；需调高单车限重或拆分订单，并在未分配告警区归入「单点超载」，画布上以<strong>深红实线圈 + <code class="font-mono text-[10px]">!</code> 角标</strong>标出。
              </li>
              <li>
                <strong>运力不足（Fleet Limit）：</strong> 单点未超载，但受限于可用车辆上限或剩余装载空间无法纳入车队；需增加可用车辆数或调高单车限重，并在告警区归入「车数 / 总运力不足」，画布上以<strong>琥珀色虚线圈</strong>区分标注。
              </li>
              <li>
                <strong>KPI 同口径可比性校验：</strong> 遵循“先看覆盖率，再看成本”原则——仅当两方案均完成 100% 配送，或未分配客户集合完全一致时，才计算并展示「里程节省%」与「成本节省%」；若服务对象不同，自动隐藏节省比例并标注“部分配送 / 服务对象不同，暂不可直接对比节省率”。
              </li>
              <li>
                <strong>随机种子复现（Seed）：</strong> 随机场景采用确定性伪随机数生成器（<code class="rounded bg-white px-1 font-mono text-[11px] text-rose-700">Mulberry32</code>），相同场景参数与相同随机种子下生成的客户坐标与需求分布 100% 一致，便于算例分享与实验复现。
              </li>
            </ul>
          </section>
        </div>

        <!-- 底部关闭栏 -->
        <div
          class="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 sm:px-6"
        >
          <span class="text-[11px] text-slate-500">按 Esc 或点击遮罩层亦可关闭</span>
          <button
            type="button"
            @click="handleClose"
            class="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
