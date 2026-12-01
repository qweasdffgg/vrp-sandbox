<script setup lang="ts">
import { Monitor } from 'lucide-vue-next';

defineProps<{
  viewportWidth: number;
}>();
</script>

<template>
  <div
    data-testid="desktop-viewport-guard"
    class="fixed inset-0 z-50 flex h-screen w-screen items-center justify-center bg-slate-950 p-8 text-slate-100"
  >
    <div
      class="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 p-8 text-center shadow-2xl"
    >
      <div
        class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-400"
      >
        <Monitor class="h-7 w-7" />
      </div>

      <h1 class="mt-5 text-lg font-bold tracking-tight text-slate-50">
        请在桌面端大屏环境下使用
      </h1>
      <p class="mt-2.5 text-sm leading-relaxed text-slate-400">
        智途 VRP 已升级为高密度专业桌面工作台（支持左右分屏对比、光标缩放平移及多栏协同诊断）。建议在宽度 <strong class="text-slate-200">1280px 及以上</strong> 的桌面端浏览器中打开。
      </p>

      <div
        class="mt-6 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-xs tabular-nums text-slate-300"
      >
        当前视口宽度：<span class="font-bold text-amber-400">{{ viewportWidth }}px</span>
        <span class="mx-2 text-slate-600">|</span>
        最低支持：<span class="font-semibold text-slate-200">1024px</span>
        <span class="mx-2 text-slate-600">|</span>
        推荐：<span class="font-semibold text-emerald-400">≥ 1280px</span>
      </div>
    </div>
  </div>
</template>
