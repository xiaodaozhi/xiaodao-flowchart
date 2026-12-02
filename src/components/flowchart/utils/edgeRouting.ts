import type { AnchorPosition } from '../types';
import type { Point, Rect } from './geometry';

const EXIT_MARGIN = 40;
const NODE_PADDING = 15;
const BEND_PENALTY = 20;

export interface NodeRect {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeOrthogonalWaypoints(
  source: Point,
  sourceAnchor: AnchorPosition,
  target: Point,
  targetAnchor: AnchorPosition,
  allNodes?: NodeRect[],
  excludeNodeIds?: string[],
  sourceRect?: Rect,
  targetRect?: Rect,
): Point[] {
  let points = buildSafeWaypoints(source, sourceAnchor, target, targetAnchor, sourceRect, targetRect);
  if (sourceRect && targetRect && !endpointZonesSafe(points, sourceRect, targetRect)) {
    const endpointRoute = routeAroundEndpointNodes(
      points,
      sourceAnchor,
      targetAnchor,
      sourceRect,
      targetRect,
    );
    if (endpointRoute) points = endpointRoute;
  }
  if (allNodes && allNodes.length > 0) {
    const endpoints: NodeRect[] = [];
    if (sourceRect) endpoints.push({ ...sourceRect, id: 'source', type: 'endpoint' });
    if (targetRect) endpoints.push({ ...targetRect, id: 'target', type: 'endpoint' });
    return avoidThirdPartyNodes(points, allNodes, excludeNodeIds ?? [], sourceAnchor, targetAnchor, endpoints);
  }
  return points;
}

// ─── Zone helpers ───────────────────────────────────────────────────────

interface Zone {
  xMin: number; xMax: number; yMin: number; yMax: number; empty: boolean;
}

interface ZonePair { src: Zone; tgt: Zone }

function makeZone(r?: Rect): Zone {
  if (!r) return { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity, empty: true };
  return {
    xMin: r.x - NODE_PADDING, xMax: r.x + r.width + NODE_PADDING,
    yMin: r.y - NODE_PADDING, yMax: r.y + r.height + NODE_PADDING,
    empty: false,
  };
}

function pairZone(src?: Rect, tgt?: Rect): ZonePair {
  return { src: makeZone(src), tgt: makeZone(tgt) };
}

/** Check if a horizontal or vertical segment intersects a single zone. */
function segHits(a: Point, b: Point, z: Zone): boolean {
  if (z.empty) return false;
  if (isHSeg(a, b)) {
    const y = a.y;
    if (y <= z.yMin || y >= z.yMax) return false;
    const sMin = Math.min(a.x, b.x), sMax = Math.max(a.x, b.x);
    return sMax > z.xMin && sMin < z.xMax;
  }
  if (isVSeg(a, b)) {
    const x = a.x;
    if (x <= z.xMin || x >= z.xMax) return false;
    const sMin = Math.min(a.y, b.y), sMax = Math.max(a.y, b.y);
    return sMax > z.yMin && sMin < z.yMax;
  }
  return false;
}

/** Check if a segment intersects either zone. */
function segHitsEither(a: Point, b: Point, pair: ZonePair): boolean {
  return segHits(a, b, pair.src) || segHits(a, b, pair.tgt);
}

/**
 * The direct corner is safe iff:
 * - p1→corner doesn't touch EITHER node body
 * - corner→pN doesn't touch EITHER node body
 * Checking individually (not merged) means gaps between the two nodes
 * are correctly recognized as safe passage.
 */
function cornerSafe(corner: Point, p1: Point, pN: Point, pair: ZonePair): boolean {
  return !segHitsEither(p1, corner, pair) && !segHitsEither(corner, pN, pair);
}

function pathSafe(points: Point[], pair: ZonePair): boolean {
  for (let i = 1; i < points.length; i++) {
    if (segHitsEither(points[i - 1]!, points[i]!, pair)) return false;
  }
  return true;
}

function pathLength(points: Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  return length;
}

/**
 * Find a coordinate on the given axis that:
 * 1. Lies between `a` and `b` (preferably midpoint)
 * 2. Avoids passing through EITHER individual zone
 * If both zones block the midpoint, pick the gap between them
 * or the nearer edge.
 */
function safeCrossCoord(axis: 'x' | 'y', a: number, b: number, pair: ZonePair): number {
  if (pair.src.empty && pair.tgt.empty) return (a + b) / 2;

  const rangeMin = Math.min(a, b);
  const rangeMax = Math.max(a, b);

  // Collect all forbidden intervals on this axis (from both zones, individually)
  const intervals: { min: number; max: number }[] = [];
  for (const z of [pair.src, pair.tgt]) {
    if (!z.empty) {
      const zMin = axis === 'y' ? z.yMin : z.xMin;
      const zMax = axis === 'y' ? z.yMax : z.xMax;
      if (zMax > rangeMin && zMin < rangeMax) {
        intervals.push({ min: zMin, max: zMax });
      }
    }
  }
  if (intervals.length === 0) return (a + b) / 2;

  // Sort intervals
  intervals.sort((x, y) => x.min - y.min);

  // Try midpoint first
  const mid = (a + b) / 2;
  let blocked = false;
  for (const int of intervals) {
    if (mid >= int.min && mid <= int.max) {
      blocked = true;
      break;
    }
  }
  if (!blocked) return mid;

  // intervals is non-empty after early return above
  const first = intervals[0]!;
  const last = intervals[intervals.length - 1]!;

  // Midpoint is blocked - find a path: go above the lowest interval or below the highest
  // Prefer going above (closer to the source-direction exit)
  if (rangeMin < first.min) {
    const gap = Math.max(rangeMin + EXIT_MARGIN, (rangeMin + first.min) / 2);
    if (gap < first.min) return gap;
  }

  if (rangeMax > last.max) {
    const gap = Math.min(rangeMax - EXIT_MARGIN, (rangeMax + last.max) / 2);
    if (gap > last.max) return gap;
  }

  // Also check gaps between intervals
  for (let i = 1; i < intervals.length; i++) {
    const prevMax = intervals[i - 1]!.max;
    const nextMin = intervals[i]!.min;
    if (nextMin - prevMax > EXIT_MARGIN * 2) {
      return (prevMax + nextMin) / 2;
    }
  }

  // Fallback: pick the nearer edge of the combined forbidden range
  return (mid - first.min) <= (last.max - mid) ? first.min : last.max;
}

// ─── Routing ────────────────────────────────────────────────────────────

function buildSafeWaypoints(
  source: Point, sourceAnchor: AnchorPosition,
  target: Point, targetAnchor: AnchorPosition,
  sourceRect?: Rect, targetRect?: Rect,
): Point[] {
  const paths: Point[] = [source];
  const srcDir = getDir(sourceAnchor);
  const tgtDir = getDir(targetAnchor);
  const z = pairZone(sourceRect, targetRect);

  // Opposite anchors perfectly aligned → straight line
  const forward = (target.x - source.x) * srcDir.x + (target.y - source.y) * srcDir.y;
  if (forward > 0 && areOppositeAnchors(sourceAnchor, targetAnchor) && aligned(source, sourceAnchor, target)) {
    paths.push(target);
    return paths;
  }

  const p1: Point = { x: source.x + srcDir.x * EXIT_MARGIN, y: source.y + srcDir.y * EXIT_MARGIN };
  paths.push(p1);
  const pN: Point = { x: target.x + tgtDir.x * EXIT_MARGIN, y: target.y + tgtDir.y * EXIT_MARGIN };

  const srcH = sourceAnchor === 'left' || sourceAnchor === 'right';
  const tgtH = targetAnchor === 'left' || targetAnchor === 'right';

  if (sourceAnchor === targetAnchor) {
    sameSide(paths, p1, pN, sourceAnchor, srcDir, z);
  } else if (srcH && tgtH) {
    bothH(paths, p1, pN, srcDir, z);
  } else if (!srcH && !tgtH) {
    bothV(paths, p1, pN, srcDir, z);
  } else if (srcH) {
    hToV(paths, p1, pN, srcDir, z);
  } else {
    vToH(paths, p1, pN, srcDir, z);
  }

  paths.push(pN);
  paths.push(target);
  return paths;
}

function endpointZonesSafe(points: Point[], sourceRect: Rect, targetRect: Rect): boolean {
  if (points.length < 2) return false;
  if (points.length === 2) {
    const inside = (r: Rect) => segHits(points[0]!, points[1]!, {
      xMin: r.x, xMax: r.x + r.width, yMin: r.y, yMax: r.y + r.height, empty: false,
    });
    return !inside(sourceRect) && !inside(targetRect);
  }

  const sourceZone = makeZone(sourceRect);
  const targetZone = makeZone(targetRect);
  const first = points[0]!;
  const firstExit = points[1]!;
  const lastExit = points[points.length - 2]!;
  const last = points[points.length - 1]!;

  if (segHits(first, firstExit, targetZone)) return false;
  if (segHits(lastExit, last, sourceZone)) return false;
  return pathSafe(points.slice(1, -1), { src: sourceZone, tgt: targetZone });
}

function routeAroundEndpointNodes(
  basePoints: Point[],
  sourceAnchor: AnchorPosition,
  targetAnchor: AnchorPosition,
  sourceRect: Rect,
  targetRect: Rect,
): Point[] | null {
  const source = basePoints[0]!;
  const target = basePoints[basePoints.length - 1]!;
  const sourceNode: NodeRect = { id: '__source__', type: 'endpoint', ...sourceRect };
  const targetNode: NodeRect = { id: '__target__', type: 'endpoint', ...targetRect };

  const startExit = chooseEndpoint(source, basePoints[1], sourceAnchor, [targetNode], 'source');
  const endExit = chooseEndpoint(
    target,
    basePoints[basePoints.length - 2],
    targetAnchor,
    [sourceNode],
    'target',
  );
  if (samePoint(startExit, source) || samePoint(endExit, target)) return null;

  const routed = findGridRoute(
    startExit,
    endExit,
    basePoints,
    [sourceNode, targetNode],
    targetAnchor === 'left' || targetAnchor === 'right' ? 'h' : 'v',
  );
  if (!routed) return null;

  const result = cleanPath([source, ...routed, target]);
  return endpointZonesSafe(result, sourceRect, targetRect) ? result : null;
}

// ─── Same side ──────────────────────────────────────────────────────────

function sameSide(paths: Point[], p1: Point, pN: Point, anchor: AnchorPosition, dir: Point, z: ZonePair) {
  const h = anchor === 'left' || anchor === 'right';
  const c = h ? 'x' : 'y';
  const perp = h ? 'y' : 'x';

  const directCorner: Point = h ? { x: p1.x, y: pN.y } : { x: pN.x, y: p1.y };
  if (cornerSafe(directCorner, p1, pN, z)) {
    paths.push(directCorner);
    return;
  }

  const alternateCorner: Point = h ? { x: pN.x, y: p1.y } : { x: p1.x, y: pN.y };
  if (cornerSafe(alternateCorner, p1, pN, z)) {
    paths.push(alternateCorner);
    return;
  }

  // Extend past the furthest node body edge
  const fwd = dir[c] > 0;
  let furthest: number;
  if (fwd) {
    furthest = Math.max(
      z.src.empty ? -Infinity : z.src[c + 'Max' as 'xMax' | 'yMax'],
      z.tgt.empty ? -Infinity : z.tgt[c + 'Max' as 'xMax' | 'yMax'],
      p1[c], pN[c],
    );
  } else {
    furthest = Math.min(
      z.src.empty ? Infinity : z.src[c + 'Min' as 'xMin' | 'yMin'],
      z.tgt.empty ? Infinity : z.tgt[c + 'Min' as 'xMin' | 'yMin'],
      p1[c], pN[c],
    );
  }
  const ext = furthest + dir[c] * EXIT_MARGIN;

  const cross = safeCrossCoord(perp as 'x' | 'y', p1[perp] as number, pN[perp] as number, z);

  if (h) {
    paths.push({ x: ext, y: p1.y });
    paths.push({ x: ext, y: cross });
    paths.push({ x: pN.x, y: cross });
  } else {
    paths.push({ x: p1.x, y: ext });
    paths.push({ x: cross, y: ext });
    paths.push({ x: cross, y: pN.y });
  }
}

// ─── Both horizontal ────────────────────────────────────────────────────

function bothH(paths: Point[], p1: Point, pN: Point, srcDir: Point, z: ZonePair) {
  const back = (srcDir.x > 0 && pN.x < p1.x) || (srcDir.x < 0 && pN.x > p1.x);
  if (!back) {
    const directCorner: Point = { x: p1.x, y: pN.y };
    if (cornerSafe(directCorner, p1, pN, z)) {
      paths.push(directCorner);
      return;
    }

    const alternateCorner: Point = { x: pN.x, y: p1.y };
    if (cornerSafe(alternateCorner, p1, pN, z)) {
      paths.push(alternateCorner);
      return;
    }
  }

  const crossY = safeCrossCoord('y', p1.y, pN.y, z);
  if (back) {
    const extX = p1.x + srcDir.x * EXIT_MARGIN;
    paths.push({ x: extX, y: p1.y });
    paths.push({ x: extX, y: crossY });
  } else {
    paths.push({ x: p1.x, y: crossY });
  }
  paths.push({ x: pN.x, y: crossY });
}

// ─── Both vertical ──────────────────────────────────────────────────────

function bothV(paths: Point[], p1: Point, pN: Point, srcDir: Point, z: ZonePair) {
  const back = (srcDir.y > 0 && pN.y < p1.y) || (srcDir.y < 0 && pN.y > p1.y);
  if (!back) {
    const directCorner: Point = { x: pN.x, y: p1.y };
    if (cornerSafe(directCorner, p1, pN, z)) {
      paths.push(directCorner);
      return;
    }

    const alternateCorner: Point = { x: p1.x, y: pN.y };
    if (cornerSafe(alternateCorner, p1, pN, z)) {
      paths.push(alternateCorner);
      return;
    }
  }

  const crossX = safeCrossCoord('x', p1.x, pN.x, z);
  if (back) {
    const extY = p1.y + srcDir.y * EXIT_MARGIN;
    paths.push({ x: p1.x, y: extY });
    paths.push({ x: crossX, y: extY });
  } else {
    paths.push({ x: crossX, y: p1.y });
  }
  paths.push({ x: crossX, y: pN.y });
}

// ─── Horizontal → Vertical ──────────────────────────────────────────────

/**
 * Source exits horizontally, target enters vertically.
 * Direct corner: (pN.x, p1.y).
 * Only 3 segments total when safe: source→p1→corner→pN→target.
 */
function hToV(paths: Point[], p1: Point, pN: Point, srcDir: Point, z: ZonePair) {
  const corner: Point = { x: pN.x, y: p1.y };
  if (cornerSafe(corner, p1, pN, z)) {
    paths.push(corner);
    return;
  }

  const alternateCorner: Point = { x: p1.x, y: pN.y };
  if (cornerSafe(alternateCorner, p1, pN, z)) {
    paths.push(alternateCorner);
    return;
  }

  // Try extend then corner: go further in src direction, then L-turn
  const extX = p1.x + srcDir.x * EXIT_MARGIN;
  const c2: Point = { x: extX, y: pN.y };
  if (cornerSafe(c2, { x: extX, y: p1.y }, pN, z)) {
    paths.push({ x: extX, y: p1.y });
    paths.push(c2);
    return;
  }
  // Need full detour
  detourHV(paths, p1, pN, 'h', z);
}

// ─── Vertical → Horizontal ──────────────────────────────────────────────

/**
 * Source exits vertically, target enters horizontally.
 * Direct corner: (p1.x, pN.y).
 * Only 3 segments total when safe: source→p1→corner→pN→target.
 */
function vToH(paths: Point[], p1: Point, pN: Point, srcDir: Point, z: ZonePair) {
  const corner: Point = { x: p1.x, y: pN.y };
  if (cornerSafe(corner, p1, pN, z)) {
    paths.push(corner);
    return;
  }

  const alternateCorner: Point = { x: pN.x, y: p1.y };
  if (cornerSafe(alternateCorner, p1, pN, z)) {
    paths.push(alternateCorner);
    return;
  }

  // Try extend then corner: go further in src direction, then L-turn
  const extY = p1.y + srcDir.y * EXIT_MARGIN;
  const c2: Point = { x: pN.x, y: extY };
  if (cornerSafe(c2, { x: p1.x, y: extY }, pN, z)) {
    paths.push({ x: p1.x, y: extY });
    paths.push(c2);
    return;
  }
  // Need full detour
  detourHV(paths, p1, pN, 'v', z);
}

// ─── Full detour when simple corner doesn't work ────────────────────────

/**
 * Route completely around the forbidden zones.
 * Escape perpendicularly first, then go in source direction past both zones,
 * then come back to pN.
 */
function detourHV(
  paths: Point[], p1: Point, pN: Point,
  srcType: 'h' | 'v', z: ZonePair,
) {
  const pc = srcType === 'h' ? 'y' : 'x';

  const zMin = Math.min(
    z.src.empty ? Infinity : z.src[pc + 'Min' as 'xMin' | 'yMin'],
    z.tgt.empty ? Infinity : z.tgt[pc + 'Min' as 'xMin' | 'yMin'],
  );
  const zMax = Math.max(
    z.src.empty ? -Infinity : z.src[pc + 'Max' as 'xMax' | 'yMax'],
    z.tgt.empty ? -Infinity : z.tgt[pc + 'Max' as 'xMax' | 'yMax'],
  );

  const escapeCoords = [zMin - EXIT_MARGIN, zMax + EXIT_MARGIN];
  const candidates = escapeCoords.map((perpEscape) => {
    return srcType === 'h'
      ? [{ x: p1.x, y: perpEscape }, { x: pN.x, y: perpEscape }]
      : [{ x: perpEscape, y: p1.y }, { x: perpEscape, y: pN.y }];
  });

  const safeCandidates = candidates.filter((candidate) => pathSafe([p1, ...candidate, pN], z));
  const [best] = (safeCandidates.length > 0 ? safeCandidates : candidates)
    .sort((a, b) => pathLength([p1, ...a, pN]) - pathLength([p1, ...b, pN]));

  paths.push(...best!);
}

// ─── Third-party node avoidance ─────────────────────────────────────────

function avoidThirdPartyNodes(
  points: Point[],
  nodes: NodeRect[],
  excludeIds: string[],
  sourceAnchor: AnchorPosition,
  targetAnchor: AnchorPosition,
  endpoints: NodeRect[],
): Point[] {
  const toAvoid = nodes.filter((n) => n.type !== 'text' && !excludeIds.includes(n.id));
  if (toAvoid.length === 0) return points;

  if (!pathBlocked(points, toAvoid)) return points;

  // Tight gaps can fit a line even when two padded rectangles overlap.
  for (const clearance of [NODE_PADDING, 4, 0]) {
    const inset = NODE_PADDING - clearance;
    const obstacle = (n: NodeRect) => inset === 0 ? n : {
      ...n, x: n.x + inset, y: n.y + inset, width: n.width - 2 * inset, height: n.height - 2 * inset,
    };
    const obstacles = toAvoid.map(obstacle);
    const ends = endpoints.map(obstacle);
    const nearby = new Set(obstacles.filter(node => pathBlocked(points, [node])));
    if (!nearby.size) return points;
    while (nearby.size) {
      const route = routeAroundAllNodes(points, [...nearby], sourceAnchor, targetAnchor, ends);
      if (!route) break;
      const blockers = obstacles.filter(node => !nearby.has(node) && pathBlocked(route, [node]));
      if (!blockers.length) return route;
      for (const node of blockers) nearby.add(node);
    }
  }
  // Overlapping shapes may make a collision-free route impossible.
  return points;
}

function routeAroundAllNodes(
  points: Point[],
  nodes: NodeRect[],
  sourceAnchor: AnchorPosition,
  targetAnchor: AnchorPosition,
  endpoints: NodeRect[],
): Point[] | null {
  const source = points[0]!;
  const target = points[points.length - 1]!;
  const startExit = chooseEndpoint(source, points[1], sourceAnchor, endpoints[1] ? [...nodes, endpoints[1]] : nodes, 'source');
  const endExit = chooseEndpoint(target, points[points.length - 2], targetAnchor, endpoints[0] ? [...nodes, endpoints[0]] : nodes, 'target');

  const prefix = startExit === source ? [] : [source];
  const suffix = endExit === target ? [] : [target];
  const endDir = endExit === target ? null : targetAnchor === 'left' || targetAnchor === 'right' ? 'v' : 'h';
  const obstacles = [...nodes, ...endpoints];
  const routed = findGridRoute(startExit, endExit, points, obstacles, endDir)
    ?? findGridRoute(startExit, endExit, points, obstacles, null);
  if (!routed) return null;

  return cleanPath([...prefix, ...routed, ...suffix]);
}

function chooseEndpoint(
  anchorPoint: Point,
  existingExit: Point | undefined,
  anchor: AnchorPosition,
  nodes: NodeRect[],
  role: 'source' | 'target',
): Point {
  const candidates: Point[] = [];


  const dir = getDir(anchor);
  if (existingExit && (dir.x ? existingExit.y === anchorPoint.y : existingExit.x === anchorPoint.x)
    && (existingExit.x - anchorPoint.x) * dir.x + (existingExit.y - anchorPoint.y) * dir.y > 0) {
    candidates.push(existingExit);
  }
  for (const margin of [EXIT_MARGIN, NODE_PADDING, 5, 1]) {
    candidates.push({ x: anchorPoint.x + dir.x * margin, y: anchorPoint.y + dir.y * margin });
  }

  for (const candidate of candidates) {
    const a = role === 'source' ? anchorPoint : candidate;
    const b = role === 'source' ? candidate : anchorPoint;
    if (!pointBlocked(candidate, nodes) && segmentClear(a, b, nodes)) return candidate;
  }
  return anchorPoint;
}

function findGridRoute(
  start: Point,
  end: Point,
  basePoints: Point[],
  nodes: NodeRect[],
  endDir: 'h' | 'v' | null,
): Point[] | null {
  const xCoords = [start.x, end.x, ...basePoints.map((p) => p.x)];
  const yCoords = [start.y, end.y, ...basePoints.map((p) => p.y)];

  for (const node of nodes) {
    const bounds = paddedBounds(node);
    xCoords.push(bounds.left, bounds.right);
    yCoords.push(bounds.top, bounds.bottom);
  }
  const xs = uniqueSorted(xCoords);
  const ys = uniqueSorted(yCoords);

  const valid = new Set<string>();
  const pointByKey = new Map<string, Point>();
  for (const x of xs) {
    for (const y of ys) {
      const point = { x, y };
      if (pointBlocked(point, nodes)) continue;
      const key = pointKey(point);
      valid.add(key);
      pointByKey.set(key, point);
    }
  }

  const startKey = pointKey(start);
  const endKey = pointKey(end);
  if (!valid.has(startKey) || !valid.has(endKey)) return null;

  const edges = new Map<string, { key: string; dir: 'h' | 'v'; cost: number }[]>();
  for (const y of ys) {
    const row = xs.map((x) => ({ x, y })).filter((p) => valid.has(pointKey(p)));
    for (let i = 1; i < row.length; i++) addGridEdge(row[i - 1]!, row[i]!, 'h', nodes, edges);
  }
  for (const x of xs) {
    const col = ys.map((y) => ({ x, y })).filter((p) => valid.has(pointKey(p)));
    for (let i = 1; i < col.length; i++) addGridEdge(col[i - 1]!, col[i]!, 'v', nodes, edges);
  }

  return runShortestPath(startKey, endKey, pointByKey, edges, endDir);
}

function addGridEdge(
  a: Point,
  b: Point,
  dir: 'h' | 'v',
  nodes: NodeRect[],
  edges: Map<string, { key: string; dir: 'h' | 'v'; cost: number }[]>,
) {
  if (!segmentClear(a, b, nodes)) return;
  const ak = pointKey(a);
  const bk = pointKey(b);
  const cost = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  if (!edges.has(ak)) edges.set(ak, []);
  if (!edges.has(bk)) edges.set(bk, []);
  edges.get(ak)!.push({ key: bk, dir, cost });
  edges.get(bk)!.push({ key: ak, dir, cost });
}

class MinQueue<T extends { cost: number }> {
  private items: T[] = [];

  push(value: T) {
    let i = this.items.length;
    this.items.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent]!.cost <= value.cost) break;
      this.items[i] = this.items[parent]!;
      i = parent;
    }
    this.items[i] = value;
  }

  pop(): T | undefined {
    const first = this.items[0];
    const last = this.items.pop();
    if (!last || !this.items.length) return first;
    let i = 0;
    while (2 * i + 1 < this.items.length) {
      let child = 2 * i + 1;
      if (child + 1 < this.items.length && this.items[child + 1]!.cost < this.items[child]!.cost) child++;
      if (last.cost <= this.items[child]!.cost) break;
      this.items[i] = this.items[child]!;
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

function runShortestPath(
  startKey: string,
  endKey: string,
  pointByKey: Map<string, Point>,
  edges: Map<string, { key: string; dir: 'h' | 'v'; cost: number }[]>,
  endDir: 'h' | 'v' | null,
): Point[] | null {
  type Dir = 'h' | 'v' | 'start';
  interface State { key: string; dir: Dir }

  const stateKey = (state: State) => `${state.key}|${state.dir}`;
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const initial: State = { key: startKey, dir: 'start' };
  const queue = new MinQueue<{ state: State; cost: number }>();
  queue.push({ state: initial, cost: 0 });
  dist.set(stateKey(initial), 0);

  let finalState: string | null = null;
  for (let current = queue.pop(); current; current = queue.pop()) {
    const currentKey = stateKey(current.state);
    if (current.cost !== dist.get(currentKey)) continue;
    if (current.state.key === endKey && (!endDir || current.state.dir === endDir || current.state.dir === 'start')) {
      finalState = currentKey;
      break;
    }

    for (const edge of edges.get(current.state.key) ?? []) {
      const turnCost = current.state.dir !== 'start' && current.state.dir !== edge.dir ? BEND_PENALTY : 0;
      const nextState: State = { key: edge.key, dir: edge.dir };
      const nextKey = stateKey(nextState);
      const nextCost = current.cost + edge.cost + turnCost;
      if (nextCost >= (dist.get(nextKey) ?? Infinity)) continue;
      dist.set(nextKey, nextCost);
      prev.set(nextKey, currentKey);
      queue.push({ state: nextState, cost: nextCost });
    }
  }

  if (!finalState) return null;

  const keys: string[] = [];
  for (let key: string | undefined = finalState; key; key = prev.get(key)) {
    keys.push(key.split('|')[0]!);
  }
  keys.reverse();
  return cleanPath(keys.map((key) => pointByKey.get(key)!));
}

function pathBlocked(points: Point[], nodes: NodeRect[]): boolean {
  return points.some((p, i) => i > 0 && !segmentClear(points[i - 1]!, p, nodes));
}

function segmentNodeHitDistance(a: Point, b: Point, node: NodeRect): number | null {
  const bounds = paddedBounds(node);
  if (isHSeg(a, b)) {
    if (a.y <= bounds.top || a.y >= bounds.bottom) return null;
    const segMin = Math.min(a.x, b.x);
    const segMax = Math.max(a.x, b.x);
    if (segMax <= bounds.left || segMin >= bounds.right) return null;
    const entryX = b.x >= a.x ? Math.max(a.x, bounds.left) : Math.min(a.x, bounds.right);
    return Math.abs(entryX - a.x);
  }
  if (isVSeg(a, b)) {
    if (a.x <= bounds.left || a.x >= bounds.right) return null;
    const segMin = Math.min(a.y, b.y);
    const segMax = Math.max(a.y, b.y);
    if (segMax <= bounds.top || segMin >= bounds.bottom) return null;
    const entryY = b.y >= a.y ? Math.max(a.y, bounds.top) : Math.min(a.y, bounds.bottom);
    return Math.abs(entryY - a.y);
  }
  return null;
}

function paddedBounds(node: NodeRect) {
  return {
    left: node.x - NODE_PADDING,
    right: node.x + node.width + NODE_PADDING,
    top: node.y - NODE_PADDING,
    bottom: node.y + node.height + NODE_PADDING,
  };
}

function pointBlocked(point: Point, nodes: NodeRect[]): boolean {
  return nodes.some((node) => {
    const bounds = paddedBounds(node);
    return point.x > bounds.left && point.x < bounds.right && point.y > bounds.top && point.y < bounds.bottom;
  });
}

function segmentClear(a: Point, b: Point, nodes: NodeRect[]): boolean {
  return !nodes.some((node) => segmentNodeHitDistance(a, b, node) !== null);
}

function cleanPath(points: Point[]): Point[] {
  const cleaned: Point[] = [];
  for (const point of points) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || prev.x !== point.x || prev.y !== point.y) cleaned.push(point);
  }

  const simplified: Point[] = [];
  for (const point of cleaned) {
    simplified.push(point);
    while (simplified.length >= 3) {
      const a = simplified[simplified.length - 3]!;
      const b = simplified[simplified.length - 2]!;
      const c = simplified[simplified.length - 1]!;
      if ((isHSeg(a, b) && isHSeg(b, c) && (b.x - a.x) * (c.x - b.x) >= 0)
        || (isVSeg(a, b) && isVSeg(b, c) && (b.y - a.y) * (c.y - b.y) >= 0)) {
        simplified.splice(simplified.length - 2, 1);
      } else {
        break;
      }
    }
  }
  return simplified;
}

function pointKey(point: Point): string {
  return `${point.x},${point.y}`;
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function uniqueSorted(values: number[]): number[] {
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

// ─── Geometry helpers ────────────────────────────────────────────────────

function isHSeg(a: Point, b: Point): boolean {
  return Math.abs(a.y - b.y) < 0.5;
}
function isVSeg(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 0.5;
}

export function buildRoundedPath(points: Point[], cornerRadius: number, obstacles: Rect[] = []): string {
  const path = cleanPath(points);
  if (path.length < 2) return '';
  let d = `M ${path[0]!.x} ${path[0]!.y}`;
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1]!, b = path[i]!, c = path[i + 1]!;
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    const after = Math.hypot(c.x - b.x, c.y - b.y);
    let r = Math.min(cornerRadius, before / 2, after / 2);
    // The curve stays inside the square between its two tangent points. Limit
    // that square only when an actual shape occupies the inside of this turn.
    const right = Math.max(a.x, c.x) > b.x;
    const down = Math.max(a.y, c.y) > b.y;
    for (const n of obstacles) {
      if (right ? n.x + n.width <= b.x : n.x >= b.x) continue;
      if (down ? n.y + n.height <= b.y : n.y >= b.y) continue;
      const dx = right ? n.x - b.x : b.x - n.x - n.width;
      const dy = down ? n.y - b.y : b.y - n.y - n.height;
      r = Math.min(r, Math.max(0, dx, dy));
    }
    if (r > 0 && ((a.x === b.x) !== (b.x === c.x))) {
      const x1 = b.x + (a.x - b.x) * r / before, y1 = b.y + (a.y - b.y) * r / before;
      const x2 = b.x + (c.x - b.x) * r / after, y2 = b.y + (c.y - b.y) * r / after;
      d += ` L ${x1} ${y1} Q ${b.x} ${b.y} ${x2} ${y2}`;
    } else d += ` L ${b.x} ${b.y}`;
  }
  const last = path[path.length - 1]!;
  return `${d} L ${last.x} ${last.y}`;
}

export function routeLabelPoint(points: Point[]): Point {
  let longest = -1;
  let midpoint = points[0] ?? { x: 0, y: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > longest) {
      longest = length;
      midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return midpoint;
}

function getDir(anchor: AnchorPosition): Point {
  switch (anchor) {
    case 'top': return { x: 0, y: -1 };
    case 'right': return { x: 1, y: 0 };
    case 'bottom': return { x: 0, y: 1 };
    case 'left': return { x: -1, y: 0 };
  }
}

function areOppositeAnchors(a: AnchorPosition, b: AnchorPosition): boolean {
  return (a === 'top' && b === 'bottom') || (a === 'bottom' && b === 'top')
    || (a === 'left' && b === 'right') || (a === 'right' && b === 'left');
}

function aligned(source: Point, sourceAnchor: AnchorPosition, target: Point): boolean {
  if (sourceAnchor === 'left' || sourceAnchor === 'right') return source.y === target.y;
  return source.x === target.x;
}
