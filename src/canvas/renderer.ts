import type { VehicleRoute, VrpNode, VrpSolution } from '../types/vrp';

export const LOGICAL_EXTENT = 1000;

export interface ViewportTransform {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  paddingPx: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface CanvasRenderState {
  nodes: readonly VrpNode[];
  solution: VrpSolution | null;
  baselineSolution?: VrpSolution | null;
  compareMode?: boolean;
  selectedNodeId?: string | null;
  hoveredNodeId?: string | null;
  selectedVehicleIndex?: number | null;
  hoveredVehicleIndex?: number | null;
  distanceScale?: number;
  showAnimation?: boolean;
  animationProgress?: number;
}

/**
 * 计算容器自适应的等比视口变换，保证 0 ~ 1000 逻辑坐标系不发生拉伸畸变
 */
export function computeViewportTransform(
  cssWidth: number,
  cssHeight: number,
  dpr = 1,
  paddingPx = 28,
): ViewportTransform {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const safePadding = Math.max(
    8,
    Math.min(paddingPx, Math.min(safeW, safeH) * 0.12),
  );

  const availW = Math.max(1, safeW - safePadding * 2);
  const availH = Math.max(1, safeH - safePadding * 2);
  const scale = Math.min(availW / LOGICAL_EXTENT, availH / LOGICAL_EXTENT);
  const stagePx = LOGICAL_EXTENT * scale;

  return {
    cssWidth: safeW,
    cssHeight: safeH,
    dpr: safeDpr,
    paddingPx: safePadding,
    scale,
    offsetX: (safeW - stagePx) / 2,
    offsetY: (safeH - stagePx) / 2,
  };
}

/** 逻辑坐标 (0 ~ 1000) -> Canvas CSS 像素坐标 */
export function logicalToCanvas(
  x: number,
  y: number,
  vp: ViewportTransform,
): { cx: number; cy: number } {
  return {
    cx: vp.offsetX + x * vp.scale,
    cy: vp.offsetY + y * vp.scale,
  };
}

/** Canvas CSS 像素坐标 -> 逻辑坐标 (0 ~ 1000) */
export function canvasToLogical(
  cx: number,
  cy: number,
  vp: ViewportTransform,
  clamp = true,
): { x: number; y: number } {
  const rawX = (cx - vp.offsetX) / vp.scale;
  const rawY = (cy - vp.offsetY) / vp.scale;
  const x = clamp ? Math.max(0, Math.min(LOGICAL_EXTENT, rawX)) : rawX;
  const y = clamp ? Math.max(0, Math.min(LOGICAL_EXTENT, rawY)) : rawY;
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  };
}

/** 判断 Canvas CSS 坐标是否落在逻辑舞台区域内 */
export function isPointInLogicalStage(
  cx: number,
  cy: number,
  vp: ViewportTransform,
  tolerancePx = 8,
): boolean {
  const stageSize = LOGICAL_EXTENT * vp.scale;
  return (
    cx >= vp.offsetX - tolerancePx &&
    cx <= vp.offsetX + stageSize + tolerancePx &&
    cy >= vp.offsetY - tolerancePx &&
    cy <= vp.offsetY + stageSize + tolerancePx
  );
}

/** 根据客户需求量动态微调客户圆点半径（像素） */
export function getCustomerRadiusPx(
  demand: number,
  vp: ViewportTransform,
): number {
  const baseScale = Math.max(0.75, Math.min(1.2, vp.scale / 0.55));
  const safeDemand = Math.max(0, demand);
  const rawRadius = (9.5 + Math.sqrt(safeDemand) * 2.4) * baseScale;
  return Math.max(8.5, Math.min(20, rawRadius));
}

export function getDepotHalfSizePx(vp: ViewportTransform): number {
  const baseScale = Math.max(0.8, Math.min(1.2, vp.scale / 0.55));
  return Math.max(12, Math.min(18, 14 * baseScale));
}

/** 命中检测：优先检测仓库与上层客户节点 */
export function hitTestNode(
  cx: number,
  cy: number,
  nodes: readonly VrpNode[],
  vp: ViewportTransform,
  hitPaddingPx = 6,
): VrpNode | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    const pos = logicalToCanvas(node.x, node.y, vp);
    if (node.type === 'depot') {
      const half = getDepotHalfSizePx(vp) + hitPaddingPx;
      if (
        Math.abs(cx - pos.cx) <= half &&
        Math.abs(cy - pos.cy) <= half
      ) {
        return node;
      }
    } else {
      const radius = getCustomerRadiusPx(node.demand, vp) + hitPaddingPx;
      if (Math.hypot(cx - pos.cx, cy - pos.cy) <= radius) {
        return node;
      }
    }
  }
  return null;
}

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/** 命中检测：检测鼠标或触控点是否落某条车次路径折线上 */
export function hitTestRoute(
  cx: number,
  cy: number,
  routes: readonly VehicleRoute[],
  nodeMap: ReadonlyMap<string, VrpNode>,
  vp: ViewportTransform,
  thresholdPx = 8,
): VehicleRoute | null {
  let bestRoute: VehicleRoute | null = null;
  let bestDist = thresholdPx;

  for (const route of routes) {
    for (let i = 0; i < route.nodeIds.length - 1; i++) {
      const a = nodeMap.get(route.nodeIds[i]);
      const b = nodeMap.get(route.nodeIds[i + 1]);
      if (!a || !b) continue;
      const pa = logicalToCanvas(a.x, a.y, vp);
      const pb = logicalToCanvas(b.x, b.y, vp);
      const dist = pointToSegmentDistance(cx, cy, pa.cx, pa.cy, pb.cx, pb.cy);
      if (dist <= bestDist) {
        bestDist = dist;
        bestRoute = route;
      }
    }
  }

  return bestRoute;
}

function formatDemandLabel(demand: number): string {
  if (Number.isInteger(demand)) return String(demand);
  return String(Number(demand.toFixed(1)));
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  fillColor: string,
  strokeColor = '#ffffff',
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.8, -size * 0.65);
  ctx.lineTo(-size * 0.4, 0);
  ctx.lineTo(-size * 0.8, size * 0.65);
  ctx.closePath();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();
}

function getTruckPoseOnRoute(
  route: VehicleRoute,
  nodeMap: ReadonlyMap<string, VrpNode>,
  vp: ViewportTransform,
  progress: number,
): { cx: number; cy: number; angle: number } | null {
  const segments: {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    len: number;
    cumStart: number;
  }[] = [];

  let totalLen = 0;
  for (let i = 0; i < route.nodeIds.length - 1; i++) {
    const a = nodeMap.get(route.nodeIds[i]);
    const b = nodeMap.get(route.nodeIds[i + 1]);
    if (!a || !b) continue;
    const pa = logicalToCanvas(a.x, a.y, vp);
    const pb = logicalToCanvas(b.x, b.y, vp);
    const len = Math.hypot(pb.cx - pa.cx, pb.cy - pa.cy);
    segments.push({
      ax: pa.cx,
      ay: pa.cy,
      bx: pb.cx,
      by: pb.cy,
      len,
      cumStart: totalLen,
    });
    totalLen += len;
  }

  if (segments.length === 0) return null;
  if (totalLen <= 1e-6) {
    return { cx: segments[0].ax, cy: segments[0].ay, angle: 0 };
  }

  const clamped = Math.max(0, Math.min(1, progress));
  const target = clamped * totalLen;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (target <= seg.cumStart + seg.len || i === segments.length - 1) {
      const t =
        seg.len > 1e-6
          ? Math.max(0, Math.min(1, (target - seg.cumStart) / seg.len))
          : 0;
      return {
        cx: seg.ax + (seg.bx - seg.ax) * t,
        cy: seg.ay + (seg.by - seg.ay) * t,
        angle: Math.atan2(seg.by - seg.ay, seg.bx - seg.ax),
      };
    }
  }

  return null;
}

export interface VrpRendererOptions {
  onAnimationProgress?: (progress: number) => void;
}

/**
 * 纯 HTML5 Canvas VRP 渲染与巡航动画控制器
 */
export class VrpCanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private viewport: ViewportTransform;
  private state: CanvasRenderState;

  private rafId: number | null = null;
  private animPlaying = false;
  private animProgress = 0;
  private animSpeed = 1;
  private lastTimestamp: number | null = null;
  private onAnimationProgress?: (progress: number) => void;

  constructor(
    canvas: HTMLCanvasElement,
    initialState: CanvasRenderState,
    options: VrpRendererOptions = {},
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法获取 Canvas 2D 渲染上下文');
    }
    this.canvas = canvas;
    this.ctx = ctx;
    this.state = initialState;
    this.onAnimationProgress = options.onAnimationProgress;
    this.viewport = computeViewportTransform(
      canvas.clientWidth || 600,
      canvas.clientHeight || 600,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    );
    this.syncResolution(
      this.viewport.cssWidth,
      this.viewport.cssHeight,
      this.viewport.dpr,
    );
  }

  public getViewport(): ViewportTransform {
    return this.viewport;
  }

  public getAnimationProgress(): number {
    return this.animProgress;
  }

  public isAnimating(): boolean {
    return this.animPlaying;
  }

  /** 根据容器 CSS 尺寸与 devicePixelRatio 同步画布像素缓冲区 */
  public syncResolution(
    cssWidth: number,
    cssHeight: number,
    dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  ): ViewportTransform {
    const safeDpr = Math.max(1, Number.isFinite(dpr) ? dpr : 1);
    const safeW = Math.max(1, cssWidth);
    const safeH = Math.max(1, cssHeight);

    const targetW = Math.round(safeW * safeDpr);
    const targetH = Math.round(safeH * safeDpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.viewport = computeViewportTransform(safeW, safeH, safeDpr);
    this.render();
    return this.viewport;
  }

  public setState(nextState: Partial<CanvasRenderState>): void {
    this.state = { ...this.state, ...nextState };
    if (nextState.animationProgress !== undefined) {
      this.animProgress = Math.max(0, Math.min(1, nextState.animationProgress));
    }
    this.render();
  }

  public setSpeed(speed: number): void {
    if (Number.isFinite(speed) && speed > 0) {
      this.animSpeed = speed;
    }
  }

  public startAnimation(): void {
    if (this.animProgress >= 0.999) {
      this.animProgress = 0;
    }
    this.resumeAnimation();
  }

  public resumeAnimation(): void {
    if (this.animPlaying) return;
    this.animPlaying = true;
    this.lastTimestamp = null;
    this.scheduleFrame();
  }

  public pauseAnimation(): void {
    this.animPlaying = false;
    this.lastTimestamp = null;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.render();
  }

  public toggleAnimation(): boolean {
    if (this.animPlaying) {
      this.pauseAnimation();
    } else {
      this.startAnimation();
    }
    return this.animPlaying;
  }

  public resetAnimation(): void {
    this.pauseAnimation();
    this.animProgress = 0;
    this.onAnimationProgress?.(0);
    this.render();
  }

  public destroy(): void {
    this.pauseAnimation();
  }

  private scheduleFrame(): void {
    if (!this.animPlaying || typeof requestAnimationFrame !== 'function') {
      return;
    }
    this.rafId = requestAnimationFrame((now) => {
      if (!this.animPlaying) return;
      if (this.lastTimestamp === null) {
        this.lastTimestamp = now;
      }
      const dt = now - this.lastTimestamp;
      this.lastTimestamp = now;

      const baseLoopMs = 9000;
      const nextProgress =
        this.animProgress + (dt * this.animSpeed) / baseLoopMs;

      if (nextProgress >= 1) {
        // 循环巡航：到达终点后平滑回到起点继续巡航
        this.animProgress = nextProgress % 1;
      } else {
        this.animProgress = nextProgress;
      }

      this.onAnimationProgress?.(this.animProgress);
      this.render();
      this.scheduleFrame();
    });
  }

  /** 执行完整帧绘制 */
  public render(): void {
    const ctx = this.ctx;
    const vp = this.viewport;

    ctx.save();
    ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);

    // 1. 清空外围背景并绘制 0~1000 逻辑坐标系网格
    this.drawGridBackground(ctx, vp);

    const nodeMap = new Map<string, VrpNode>(
      this.state.nodes.map((n) => [n.id, n]),
    );

    // 2. 双视图对比模式：背景浅灰虚线绘制基准算法（最近邻）路径
    if (this.state.compareMode && this.state.baselineSolution) {
      this.drawBaselineRoutes(ctx, vp, this.state.baselineSolution, nodeMap);
    }

    // 3. 前景彩色实线绘制优化路径（支持高亮单条车次）
    if (this.state.solution) {
      this.drawPrimaryRoutes(ctx, vp, this.state.solution, nodeMap);
    }

    // 4. 巡航货车动画标记
    const effectiveProgress =
      this.state.animationProgress ?? this.animProgress;
    const shouldShowTrucks =
      this.state.showAnimation ||
      this.animPlaying ||
      effectiveProgress > 0;
    if (shouldShowTrucks && this.state.solution) {
      this.drawCruisingTrucks(
        ctx,
        vp,
        this.state.solution.routes,
        nodeMap,
        effectiveProgress,
      );
    }

    // 5. 客户点、配送中心与未分配红色虚线告警圈
    this.drawNodes(ctx, vp);

    // 6. 对比图例与比例尺
    this.drawOverlayHud(ctx, vp);

    ctx.restore();
  }

  private drawGridBackground(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
  ): void {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, vp.cssWidth, vp.cssHeight);

    const stageSize = LOGICAL_EXTENT * vp.scale;

    // 逻辑舞台白色底板与微阴影
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.06)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(vp.offsetX, vp.offsetY, stageSize, stageSize);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(vp.offsetX, vp.offsetY, stageSize, stageSize);
    ctx.clip();

    // 50 单位次级网格
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let u = 50; u < LOGICAL_EXTENT; u += 100) {
      const p = logicalToCanvas(u, u, vp);
      ctx.moveTo(p.cx, vp.offsetY);
      ctx.lineTo(p.cx, vp.offsetY + stageSize);
      ctx.moveTo(vp.offsetX, p.cy);
      ctx.lineTo(vp.offsetX + stageSize, p.cy);
    }
    ctx.stroke();

    // 100 单位主网格
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let u = 100; u < LOGICAL_EXTENT; u += 100) {
      if (u === 500) continue;
      const p = logicalToCanvas(u, u, vp);
      ctx.moveTo(p.cx, vp.offsetY);
      ctx.lineTo(p.cx, vp.offsetY + stageSize);
      ctx.moveTo(vp.offsetX, p.cy);
      ctx.lineTo(vp.offsetX + stageSize, p.cy);
    }
    ctx.stroke();

    // 500 中轴虚线
    const center = logicalToCanvas(500, 500, vp);
    ctx.save();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(center.cx, vp.offsetY);
    ctx.lineTo(center.cx, vp.offsetY + stageSize);
    ctx.moveTo(vp.offsetX, center.cy);
    ctx.lineTo(vp.offsetX + stageSize, center.cy);
    ctx.stroke();
    ctx.restore();

    // 坐标刻度标注
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let u = 200; u <= 800; u += 200) {
      const p = logicalToCanvas(u, 0, vp);
      ctx.fillText(String(u), p.cx, vp.offsetY + 4);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let u = 200; u <= 800; u += 200) {
      const p = logicalToCanvas(0, u, vp);
      ctx.fillText(String(u), vp.offsetX + 5, p.cy);
    }

    ctx.restore();

    // 舞台外边框
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(vp.offsetX, vp.offsetY, stageSize, stageSize);
  }

  private drawBaselineRoutes(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
    baseline: VrpSolution,
    nodeMap: ReadonlyMap<string, VrpNode>,
  ): void {
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.65;
    ctx.setLineDash([6, 5]);

    for (const route of baseline.routes) {
      const pts = route.nodeIds
        .map((id) => nodeMap.get(id))
        .filter((n): n is VrpNode => Boolean(n))
        .map((n) => logicalToCanvas(n.x, n.y, vp));

      if (pts.length < 2) continue;

      ctx.beginPath();
      ctx.moveTo(pts[0].cx, pts[0].cy);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].cx, pts[i].cy);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawPrimaryRoutes(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
    solution: VrpSolution,
    nodeMap: ReadonlyMap<string, VrpNode>,
  ): void {
    const activeHighlight =
      this.state.hoveredVehicleIndex ?? this.state.selectedVehicleIndex ?? null;

    for (const route of solution.routes) {
      const pts = route.nodeIds
        .map((id) => nodeMap.get(id))
        .filter((n): n is VrpNode => Boolean(n))
        .map((n) => logicalToCanvas(n.x, n.y, vp));

      if (pts.length < 2) continue;

      const isHighlighted = activeHighlight === route.vehicleIndex;
      const isDimmed = activeHighlight !== null && !isHighlighted;

      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.18 : 1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 白色外描边增强重叠可读性
      ctx.beginPath();
      ctx.moveTo(pts[0].cx, pts[0].cy);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].cx, pts[i].cy);
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isHighlighted ? 8 : 5.5;
      ctx.stroke();

      // 车次主色实线
      ctx.strokeStyle = route.color;
      ctx.lineWidth = isHighlighted ? 4.4 : 2.8;
      ctx.stroke();

      // 线段中点方向箭头
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = Math.hypot(b.cx - a.cx, b.cy - a.cy);
        if (segLen < 28) continue;
        const midX = (a.cx + b.cx) / 2;
        const midY = (a.cy + b.cy) / 2;
        const angle = Math.atan2(b.cy - a.cy, b.cx - a.cx);
        drawArrowHead(
          ctx,
          midX,
          midY,
          angle,
          isHighlighted ? 7.5 : 6,
          route.color,
        );
      }

      ctx.restore();
    }
  }

  private drawCruisingTrucks(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
    routes: readonly VehicleRoute[],
    nodeMap: ReadonlyMap<string, VrpNode>,
    progress: number,
  ): void {
    const activeHighlight =
      this.state.hoveredVehicleIndex ?? this.state.selectedVehicleIndex ?? null;

    for (const route of routes) {
      const pose = getTruckPoseOnRoute(route, nodeMap, vp, progress);
      if (!pose) continue;

      const isDimmed =
        activeHighlight !== null && activeHighlight !== route.vehicleIndex;

      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.25 : 1;

      // 光晕圆环
      ctx.beginPath();
      ctx.arc(pose.cx, pose.cy, 13, 0, Math.PI * 2);
      ctx.fillStyle = route.color;
      ctx.globalAlpha = isDimmed ? 0.08 : 0.22;
      ctx.fill();

      ctx.globalAlpha = isDimmed ? 0.25 : 1;

      // 朝向车头的小货车图标
      ctx.save();
      ctx.translate(pose.cx, pose.cy);
      ctx.rotate(pose.angle);

      ctx.fillStyle = route.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-9, -6, 18, 12, 3);
      ctx.fill();
      ctx.stroke();

      // 车头车灯白点
      ctx.beginPath();
      ctx.arc(5.5, 0, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      // 车次号角标
      ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(`V${route.vehicleIndex + 1}`, pose.cx, pose.cy - 13);
      ctx.fillStyle = '#0f172a';
      ctx.fillText(`V${route.vehicleIndex + 1}`, pose.cx, pose.cy - 13);

      ctx.restore();
    }
  }

  private drawNodes(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
  ): void {
    const unassignedSet = new Set(this.state.solution?.unassignedNodeIds ?? []);

    // 先画客户点，最后画配送中心以确保中心仓始终置于最上层
    const sortedNodes = [...this.state.nodes].sort((a, b) => {
      if (a.type === b.type) return 0;
      return a.type === 'depot' ? 1 : -1;
    });

    for (const node of sortedNodes) {
      const pos = logicalToCanvas(node.x, node.y, vp);
      const isSelected = this.state.selectedNodeId === node.id;
      const isHovered = this.state.hoveredNodeId === node.id;
      const isUnassigned =
        node.type === 'customer' && unassignedSet.has(node.id);

      if (node.type === 'depot') {
        const half = getDepotHalfSizePx(vp);

        if (isSelected || isHovered) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(
            pos.cx - half - 5,
            pos.cy - half - 5,
            (half + 5) * 2,
            (half + 5) * 2,
            8,
          );
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }

        // 方形仓库标识
        ctx.save();
        ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(pos.cx - half, pos.cy - half, half * 2, half * 2, 6);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // 仓库屋顶图标
        ctx.save();
        ctx.translate(pos.cx, pos.cy);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, -half * 0.48);
        ctx.lineTo(half * 0.55, 0);
        ctx.lineTo(half * 0.55, half * 0.52);
        ctx.lineTo(-half * 0.55, half * 0.52);
        ctx.lineTo(-half * 0.55, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#d97706';
        ctx.fillRect(-half * 0.18, half * 0.1, half * 0.36, half * 0.42);
        ctx.restore();

        // 仓库名称标签
        ctx.save();
        ctx.font = '700 11.5px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#ffffff';
        ctx.strokeText(node.label, pos.cx, pos.cy + half + 5);
        ctx.fillStyle = '#78350f';
        ctx.fillText(node.label, pos.cx, pos.cy + half + 5);
        ctx.restore();
        continue;
      }

      // 客户节点
      const radius = getCustomerRadiusPx(node.demand, vp);

      // 未分配告警：红色虚线圈
      if (isUnassigned) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.cx, pos.cy, radius + 5.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4.5, 3.5]);
        ctx.stroke();
        ctx.restore();
      }

      if (isSelected || isHovered) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.cx, pos.cy, radius + 4, 0, Math.PI * 2);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.cx, pos.cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = isUnassigned ? '#dc2626' : '#1e293b';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();

      // 客户圆圈中心显示需求量数字
      ctx.save();
      ctx.font = `700 ${radius >= 13 ? 10.5 : 9.5}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(formatDemandLabel(node.demand), pos.cx, pos.cy + 0.5);
      ctx.restore();
    }
  }

  private drawOverlayHud(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
  ): void {
    const stageSize = LOGICAL_EXTENT * vp.scale;

    // 比例尺（左下角）
    const scaleKm = (200 * (this.state.distanceScale ?? 0.05)).toFixed(1);
    const barPx = 200 * vp.scale;
    const barX = vp.offsetX + 12;
    const barY = vp.offsetY + stageSize - 16;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(barX - 6, barY - 18, barPx + 96, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barX, barY - 4);
    ctx.lineTo(barX + barPx, barY - 4);
    ctx.moveTo(barX, barY - 8);
    ctx.lineTo(barX, barY);
    ctx.moveTo(barX + barPx, barY - 8);
    ctx.lineTo(barX + barPx, barY);
    ctx.stroke();

    ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`≈ ${scaleKm} km`, barX + barPx + 8, barY - 6);
    ctx.restore();

    // 双视图对比模式图例（顶部居中，避免遮挡角落聚簇节点）
    if (this.state.compareMode && this.state.baselineSolution) {
      const legendW = 216;
      const legendH = 22;
      const lx = vp.offsetX + Math.max(8, (stageSize - legendW) / 2);
      const ly = vp.offsetY + 6;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(lx, ly, legendW, legendH, 6);
      ctx.fill();
      ctx.stroke();

      // 灰虚线：最近邻基准
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(lx + 10, ly + 11);
      ctx.lineTo(lx + 30, ly + 11);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('最近邻基线', lx + 34, ly + 11);

      // 彩色实线：CW+2-Opt
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(lx + 104, ly + 11);
      ctx.lineTo(lx + 124, ly + 11);
      ctx.stroke();

      ctx.fillStyle = '#065f46';
      ctx.fillText('节约+2-Opt优化', lx + 128, ly + 11);
      ctx.restore();
    }
  }
}
