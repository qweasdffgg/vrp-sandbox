import { describe, expect, it } from 'vitest';
import { solveClarkeWright2Opt } from '../../algorithms/clarkeWright2Opt';
import { solveNearestNeighbor } from '../../algorithms/nearestNeighbor';
import {
  DEFAULT_CAMERA,
  canvasToLogical,
  computeViewportTransform,
  focusCameraOnNode,
  hitTestNode,
  hitTestRoute,
  logicalToCanvas,
  panCameraByPixels,
  zoomCameraAtPoint,
} from '../../canvas/renderer';
import {
  PRESET_SCENARIOS,
  generateRandomScenario,
} from '../scenarios';

describe('Preset Logistics Scenarios & Random Generator', () => {
  it('provides 3 preset scenarios with exact depot & customer counts in 0~1000 space', () => {
    expect(PRESET_SCENARIOS).toHaveLength(3);

    const [urban, suburban, industrial] = PRESET_SCENARIOS;

    expect(urban.id).toBe('urban_uniform');
    expect(urban.nodes.filter((n) => n.type === 'depot')).toHaveLength(1);
    expect(urban.nodes.filter((n) => n.type === 'customer')).toHaveLength(24);

    expect(suburban.id).toBe('suburban_discrete');
    expect(suburban.nodes.filter((n) => n.type === 'depot')).toHaveLength(1);
    expect(suburban.nodes.filter((n) => n.type === 'customer')).toHaveLength(18);

    expect(industrial.id).toBe('industrial_clusters');
    expect(industrial.nodes.filter((n) => n.type === 'depot')).toHaveLength(1);
    expect(industrial.nodes.filter((n) => n.type === 'customer')).toHaveLength(36);

    for (const scenario of PRESET_SCENARIOS) {
      for (const node of scenario.nodes) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.x).toBeLessThanOrEqual(1000);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeLessThanOrEqual(1000);
        if (node.type === 'depot') {
          expect(node.demand).toBe(0);
        } else {
          expect(node.demand).toBeGreaterThan(0);
        }
      }
    }
  });

  it('industrial_clusters demonstrates Clarke-Wright + 2-Opt improvement over Nearest Neighbor', () => {
    const industrial = PRESET_SCENARIOS[2];
    const nn = solveNearestNeighbor(industrial.nodes, industrial.config);
    const cw = solveClarkeWright2Opt(industrial.nodes, industrial.config);

    expect(cw.unassignedNodeIds).toEqual([]);
    expect(cw.metrics.totalDistance).toBeLessThanOrEqual(nn.metrics.totalDistance);
  });

  it('generateRandomScenario generates 15~50 customers with clamping and deterministic seeds', () => {
    const low = generateRandomScenario(5);
    expect(low.nodes.filter((n) => n.type === 'customer')).toHaveLength(15);

    const midA = generateRandomScenario({ customerCount: 32, seed: 'alpha-42' });
    const midB = generateRandomScenario({ customerCount: 32, seed: 'alpha-42' });
    const midDiff = generateRandomScenario({ customerCount: 32, seed: 'beta-99' });

    expect(midA.nodes.filter((n) => n.type === 'customer')).toHaveLength(32);
    expect(midA.nodes).toEqual(midB.nodes);
    expect(midA.nodes).not.toEqual(midDiff.nodes);

    const high = generateRandomScenario(80);
    expect(high.nodes.filter((n) => n.type === 'customer')).toHaveLength(50);
  });
});

describe('Canvas Viewport Transform & Hit Testing', () => {
  it('preserves 1:1 aspect ratio on rectangular viewports and round-trips coordinates', () => {
    const vp = computeViewportTransform(1200, 680, 2, 28);
    expect(vp.dpr).toBe(2);
    expect(vp.scale).toBeCloseTo((680 - 56) / 1000, 6);

    const pt = { x: 245.5, y: 780.2 };
    const canvasPt = logicalToCanvas(pt.x, pt.y, vp);
    const back = canvasToLogical(canvasPt.cx, canvasPt.cy, vp, true);

    expect(back.x).toBeCloseTo(pt.x, 1);
    expect(back.y).toBeCloseTo(pt.y, 1);
  });

  it('hits nodes and route segments accurately', () => {
    const urban = PRESET_SCENARIOS[0];
    const cw = solveClarkeWright2Opt(urban.nodes, urban.config);
    const vp = computeViewportTransform(800, 800, 1, 28);
    const nodeMap = new Map(urban.nodes.map((n) => [n.id, n]));

    const depot = urban.nodes[0];
    const depotCanvas = logicalToCanvas(depot.x, depot.y, vp);
    expect(hitTestNode(depotCanvas.cx, depotCanvas.cy, urban.nodes, vp)?.id).toBe(
      'depot',
    );

    const firstRoute = cw.routes[0];
    const a = nodeMap.get(firstRoute.nodeIds[0])!;
    const b = nodeMap.get(firstRoute.nodeIds[1])!;
    const pa = logicalToCanvas(a.x, a.y, vp);
    const pb = logicalToCanvas(b.x, b.y, vp);
    const midHit = hitTestRoute(
      (pa.cx + pb.cx) / 2,
      (pa.cy + pb.cy) / 2,
      cw.routes,
      nodeMap,
      vp,
    );
    expect(midHit?.vehicleIndex).toBe(firstRoute.vehicleIndex);
  });

  it('keeps CSS pointer coordinate mapping invariant across HiDPI (dpr = 1, 2, 3)', () => {
    const vp1 = computeViewportTransform(596.7, 578.7, 1, 28);
    const vp2 = computeViewportTransform(596.7, 578.7, 2, 28);
    const vp3 = computeViewportTransform(596.7, 578.7, 3, 28);

    expect(vp1.scale).toBeCloseTo(vp2.scale, 8);
    expect(vp2.scale).toBeCloseTo(vp3.scale, 8);
    expect(vp1.offsetX).toBeCloseTo(vp3.offsetX, 8);

    const p1 = logicalToCanvas(312.4, 688.9, vp1);
    const p3 = logicalToCanvas(312.4, 688.9, vp3);
    expect(p1.cx).toBeCloseTo(p3.cx, 6);
    expect(p1.cy).toBeCloseTo(p3.cy, 6);

    const back3 = canvasToLogical(p3.cx, p3.cy, vp3, true);
    expect(back3.x).toBeCloseTo(312.4, 1);
    expect(back3.y).toBeCloseTo(688.9, 1);
  });

  it('supports cursor-anchored wheel zoom, pixel panning, and node focus across HiDPI', () => {
    const vp = computeViewportTransform(900, 680, 2, 24, DEFAULT_CAMERA);
    const cursorPx = { cx: 610, cy: 240 };
    const anchorBefore = canvasToLogical(cursorPx.cx, cursorPx.cy, vp, false);

    const zoomedCam = zoomCameraAtPoint(
      DEFAULT_CAMERA,
      cursorPx.cx,
      cursorPx.cy,
      1.6,
      vp,
    );
    expect(zoomedCam.zoom).toBeCloseTo(1.6, 3);

    const vpZoomed = computeViewportTransform(900, 680, 2, 24, zoomedCam);
    const anchorAfter = canvasToLogical(cursorPx.cx, cursorPx.cy, vpZoomed, false);
    expect(anchorAfter.x).toBeCloseTo(anchorBefore.x, 1);
    expect(anchorAfter.y).toBeCloseTo(anchorBefore.y, 1);

    const panned = panCameraByPixels(zoomedCam, 80, -40, vpZoomed);
    expect(panned.centerX).toBeLessThan(zoomedCam.centerX);
    expect(panned.centerY).toBeGreaterThan(zoomedCam.centerY);

    const focused = focusCameraOnNode({ x: 185, y: 820 }, 1);
    expect(focused.zoom).toBeCloseTo(2.2, 4);
    expect(focused.centerX).toBe(185);
    expect(focused.centerY).toBe(820);
  });
});
