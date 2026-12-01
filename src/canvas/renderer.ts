import type {
  UnservedReason,
  VehicleRoute,
  VrpNode,
  VrpSolution,
} from '../types/vrp';

export const LOGICAL_EXTENT = 1000;
export const MIN_CAMERA_ZOOM = 0.5;
export const MAX_CAMERA_ZOOM = 8;

export interface CanvasCamera {
  zoom: number;
  centerX: number;
  centerY: number;
}

export const DEFAULT_CAMERA: CanvasCamera = {
  zoom: 1,
  centerX: LOGICAL_EXTENT / 2,
  centerY: LOGICAL_EXTENT / 2,
};

export interface ViewportTransform {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  paddingPx: number;
  baseScale: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  camera: CanvasCamera;
}

export interface CanvasRenderState {
  nodes: readonly VrpNode[];
  solution: VrpSolution | null;
  baselineSolution?: VrpSolution | null;
  compareMode?: boolean;
  camera?: CanvasCamera;
  selectedNodeId?: string | null;
  locatedNodeId?: string | null;
  hoveredNodeId?: string | null;
  selectedVehicleIndex?: number | null;
  hoveredVehicleIndex?: number | null;
  distanceScale?: number;
  showAnimation?: boolean;
  animationProgress?: number;
  showNodeIds?: boolean;
  altPeekBaseline?: boolean;
}

function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, zoom));
}

function clampCenter(value: number): number {
  if (!Number.isFinite(value)) return LOGICAL_EXTENT / 2;
  return Math.max(-250, Math.min(LOGICAL_EXTENT + 250, value));
}

/**
 * 计算容器自适应的等比视口变换，支持桌面端相机缩放与平移
 */
export function computeViewportTransform(
  cssWidth: number,
  cssHeight: number,
  dpr = 1,
  paddingPx = 28,
  camera: CanvasCamera = DEFAULT_CAMERA,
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
  const baseScale = Math.min(availW / LOGICAL_EXTENT, availH / LOGICAL_EXTENT);
  const safeCamera: CanvasCamera = {
    zoom: clampZoom(camera.zoom),
    centerX: clampCenter(camera.centerX),
    centerY: clampCenter(camera.centerY),
  };
  const scale = baseScale * safeCamera.zoom;

  return {
    cssWidth: safeW,
    cssHeight: safeH,
    dpr: safeDpr,
    paddingPx: safePadding,
    baseScale,
    scale,
    offsetX: safeW / 2 - safeCamera.centerX * scale,
    offsetY: safeH / 2 - safeCamera.centerY * scale,
    camera: safeCamera,
  };
}

/**
 * 以画布指针像素坐标 (cx, cy) 为中心进行缩放，保持指针下的逻辑坐标点静止
 */
export function zoomCameraAtPoint(
  camera: CanvasCamera,
  cx: number,
  cy: number,
  zoomFactor: number,
  vp: ViewportTransform,
): CanvasCamera {
  const nextZoom = clampZoom(camera.zoom * zoomFactor);
  const nextScale = vp.baseScale * nextZoom;
  if (nextScale <= 1e-9 || vp.scale <= 1e-9) {
    return { ...camera, zoom: nextZoom };
  }
  const anchorX = (cx - vp.offsetX) / vp.scale;
  const anchorY = (cy - vp.offsetY) / vp.scale;
  const nextOffsetX = cx - anchorX * nextScale;
  const nextOffsetY = cy - anchorY * nextScale;
  return {
    zoom: Number(nextZoom.toFixed(4)),
    centerX: clampCenter((vp.cssWidth / 2 - nextOffsetX) / nextScale),
    centerY: clampCenter((vp.cssHeight / 2 - nextOffsetY) / nextScale),
  };
}

/**
 * 按屏幕像素位移平移相机
 */
export function panCameraByPixels(
  camera: CanvasCamera,
  dxPx: number,
  dyPx: number,
  vp: ViewportTransform,
): CanvasCamera {
  if (vp.scale <= 1e-9) return camera;
  return {
    zoom: clampZoom(camera.zoom),
    centerX: clampCenter(camera.centerX - dxPx / vp.scale),
    centerY: clampCenter(camera.centerY - dyPx / vp.scale),
  };
}

/**
 * 将相机定位聚焦到指定节点
 */
export function focusCameraOnNode(
  node: Pick<VrpNode, 'x' | 'y'>,
  currentZoom = 1,
): CanvasCamera {
  return {
    zoom: clampZoom(Math.max(currentZoom, 2.2)),
    centerX: clampCenter(node.x),
    centerY: clampCenter(node.y),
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
  const baseScale = Math.max(0.75, Math.min(1.25, vp.scale / 0.55));
  const safeDemand = Math.max(0, demand);
  const rawRadius = (9.5 + Math.sqrt(safeDemand) * 2.4) * baseScale;
  return Math.max(8.5, Math.min(22, rawRadius));
}

export function getDepotHalfSizePx(vp: ViewportTransform): number {
  const baseScale = Math.max(0.8, Math.min(1.25, vp.scale / 0.55));
  return Math.max(12, Math.min(20, 14 * baseScale));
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
  strokeColor = '#020617',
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
      24,
      initialState.camera ?? DEFAULT_CAMERA,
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

    this.viewport = computeViewportTransform(
      safeW,
      safeH,
      safeDpr,
      24,
      this.state.camera ?? DEFAULT_CAMERA,
    );
    this.render();
    return this.viewport;
  }

  public setState(nextState: Partial<CanvasRenderState>): void {
    const prevCam = this.state.camera;
    this.state = { ...this.state, ...nextState };
    if (nextState.animationProgress !== undefined) {
      this.animProgress = Math.max(0, Math.min(1, nextState.animationProgress));
    }
    const nextCam = this.state.camera ?? DEFAULT_CAMERA;
    if (
      prevCam?.zoom !== nextCam.zoom ||
      prevCam?.centerX !== nextCam.centerX ||
      prevCam?.centerY !== nextCam.centerY
    ) {
      this.viewport = computeViewportTransform(
        this.viewport.cssWidth,
        this.viewport.cssHeight,
        this.viewport.dpr,
        24,
        nextCam,
      );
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

    // 5. 客户点、配送中心与分类未分配告警圈（图例与比例尺已外移至画布工具栏，避免遮挡节点）
    this.drawNodes(ctx, vp);

    ctx.restore();
  }

  private drawGridBackground(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
  ): void {
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, vp.cssWidth, vp.cssHeight);

    const stageSize = LOGICAL_EXTENT * vp.scale;

    // 逻辑舞台深色底板与微阴影
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(vp.offsetX, vp.offsetY, stageSize, stageSize);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(vp.offsetX, vp.offsetY, stageSize, stageSize);
    ctx.clip();

    // 50 单位次级网格
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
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
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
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
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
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
    ctx.fillStyle = '#64748b';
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
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(vp.offsetX, vp.offsetY, stageSize, stageSize);
  }

  private drawBaselineRoutes(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
    baseline: VrpSolution,
    nodeMap: ReadonlyMap<string, VrpNode>,
  ): void {
    const NORMAL_OFFSET_PX = 2.5;
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = this.state.altPeekBaseline ? 2.5 : 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = this.state.altPeekBaseline ? 0.95 : 0.72;
    ctx.setLineDash([7, 5]);

    for (const route of baseline.routes) {
      const pts = route.nodeIds
        .map((id) => nodeMap.get(id))
        .filter((n): n is VrpNode => Boolean(n))
        .map((n) => logicalToCanvas(n.x, n.y, vp));

      if (pts.length < 2) continue;

      ctx.beginPath();
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const len = Math.hypot(dx, dy);
        if (len <= 1e-4) continue;
        const nx = (-dy / len) * NORMAL_OFFSET_PX;
        const ny = (dx / len) * NORMAL_OFFSET_PX;
        ctx.moveTo(a.cx + nx, a.cy + ny);
        ctx.lineTo(b.cx + nx, b.cy + ny);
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
    const altDimmed = Boolean(
      this.state.compareMode && this.state.altPeekBaseline,
    );

    for (const route of solution.routes) {
      const pts = route.nodeIds
        .map((id) => nodeMap.get(id))
        .filter((n): n is VrpNode => Boolean(n))
        .map((n) => logicalToCanvas(n.x, n.y, vp));

      if (pts.length < 2) continue;

      const isHighlighted = !altDimmed && activeHighlight === route.vehicleIndex;
      const isDimmed = !altDimmed && activeHighlight !== null && !isHighlighted;

      ctx.save();
      ctx.globalAlpha = altDimmed ? 0.15 : isDimmed ? 0.16 : 1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 深色外描边增强暗色底图下的重叠可读性
      ctx.beginPath();
      ctx.moveTo(pts[0].cx, pts[0].cy);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].cx, pts[i].cy);
      }
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.lineWidth = isHighlighted ? 8.5 : 6;
      ctx.stroke();

      // 车次主色实线
      ctx.strokeStyle = route.color;
      ctx.lineWidth = isHighlighted ? 4.4 : 2.6;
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
          '#020617',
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
    const altDimmed = Boolean(
      this.state.compareMode && this.state.altPeekBaseline,
    );

    for (const route of routes) {
      const pose = getTruckPoseOnRoute(route, nodeMap, vp, progress);
      if (!pose) continue;

      const isDimmed =
        !altDimmed &&
        activeHighlight !== null &&
        activeHighlight !== route.vehicleIndex;

      ctx.save();
      ctx.globalAlpha = altDimmed ? 0.15 : isDimmed ? 0.25 : 1;

      // 光晕圆环
      ctx.beginPath();
      ctx.arc(pose.cx, pose.cy, 13, 0, Math.PI * 2);
      ctx.fillStyle = route.color;
      ctx.globalAlpha = altDimmed ? 0.05 : isDimmed ? 0.08 : 0.26;
      ctx.fill();

      ctx.globalAlpha = altDimmed ? 0.15 : isDimmed ? 0.25 : 1;

      // 朝向车头的小货车图标
      ctx.save();
      ctx.translate(pose.cx, pose.cy);
      ctx.rotate(pose.angle);

      ctx.fillStyle = route.color;
      ctx.strokeStyle = '#020617';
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
      ctx.strokeStyle = '#020617';
      ctx.strokeText(`V${route.vehicleIndex + 1}`, pose.cx, pose.cy - 13);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`V${route.vehicleIndex + 1}`, pose.cx, pose.cy - 13);

      ctx.restore();
    }
  }

  private drawNodes(
    ctx: CanvasRenderingContext2D,
    vp: ViewportTransform,
  ): void {
    const unservedReasonMap = new Map<string, UnservedReason>();
    for (const id of this.state.solution?.unassignedNodeIds ?? []) {
      unservedReasonMap.set(id, 'overload');
    }
    for (const client of this.state.solution?.unservedClients ?? []) {
      unservedReasonMap.set(client.id, client.reason);
    }

    // 先画客户点，最后画配送中心以确保中心仓始终置于最上层
    const sortedNodes = [...this.state.nodes].sort((a, b) => {
      if (a.type === b.type) return 0;
      return a.type === 'depot' ? 1 : -1;
    });

    for (const node of sortedNodes) {
      const pos = logicalToCanvas(node.x, node.y, vp);
      const isSelected = this.state.selectedNodeId === node.id;
      const isLocated = this.state.locatedNodeId === node.id;
      const isHovered = this.state.hoveredNodeId === node.id;
      const unservedReason =
        node.type === 'customer' ? unservedReasonMap.get(node.id) ?? null : null;

      if (node.type === 'depot') {
        const half = getDepotHalfSizePx(vp);

        if (isLocated) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(pos.cx, pos.cy, half + 12, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
          ctx.fill();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.restore();
        }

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
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }

        // 方形仓库标识
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#020617';
        ctx.lineWidth = 2.2;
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
        ctx.strokeStyle = '#020617';
        ctx.strokeText(node.label, pos.cx, pos.cy + half + 4);
        ctx.fillStyle = '#fcd34d';
        ctx.fillText(node.label, pos.cx, pos.cy + half + 4);
        ctx.restore();
        continue;
      }

      // 客户节点
      const radius = getCustomerRadiusPx(node.demand, vp);

      // 点击告警定位脉冲圈
      if (isLocated) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.cx, pos.cy, radius + 12, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      // 分类未分配告警环：overload 用深红实线光环，fleet_limit 用琥珀虚线圈
      if (unservedReason === 'overload') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.cx, pos.cy, radius + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.fill();
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      } else if (unservedReason === 'fleet_limit') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.cx, pos.cy, radius + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.fill();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4.5, 3.5]);
        ctx.stroke();
        ctx.restore();
      }

      if (isSelected || isHovered) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.cx, pos.cy, radius + 4, 0, Math.PI * 2);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.cx, pos.cy, radius, 0, Math.PI * 2);
      ctx.fillStyle =
        unservedReason === 'overload'
          ? '#dc2626'
          : unservedReason === 'fleet_limit'
            ? '#d97706'
            : '#1e293b';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle =
        unservedReason === 'overload'
          ? '#fecaca'
          : unservedReason === 'fleet_limit'
            ? '#fde68a'
            : '#cbd5e1';
      ctx.stroke();
      ctx.restore();

      // 客户圆圈中心显示需求量数字
      const fontSize = radius >= 13 ? 10.5 : 9.5;
      ctx.save();
      ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(formatDemandLabel(node.demand), pos.cx, pos.cy + 0.5);
      ctx.restore();

      // 开启“显示编号”时在节点下方绘制清晰客户 ID（如 c1、c2）
      if (this.state.showNodeIds) {
        ctx.save();
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#020617';
        ctx.strokeText(node.id, pos.cx, pos.cy + radius + 3);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(node.id, pos.cx, pos.cy + radius + 3);
        ctx.restore();
      }

      // 单点超载右上角加红色 `!` 警戒角标，强化与缺车的视觉区分
      if (unservedReason === 'overload') {
        const badgeR = radius >= 10 ? 5.2 : 4.6;
        const bx = pos.cx + radius * 0.72;
        const by = pos.cy - radius * 0.72;
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = '#b91c1c';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.font = `800 ${badgeR >= 5 ? 8 : 7}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('!', bx, by + 0.5);
        ctx.restore();
      }
    }
  }
}
