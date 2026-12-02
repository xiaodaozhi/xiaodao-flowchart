import { computed } from 'vue';
import type { FlowchartEdge, FlowchartNode } from '../types';
import { getAnchorPoint } from '../utils/anchorUtils';
import { buildRoundedPath, computeOrthogonalWaypoints } from '../utils/edgeRouting';
import type { Point, Rect } from '../utils/geometry';

interface Route {
  edge: FlowchartEdge;
  source: FlowchartNode;
  target: FlowchartNode;
  bounds: Rect;
  points: Point[];
  path: string;
}

function sameGeometry(a: FlowchartNode | undefined, b: FlowchartNode) {
  return a === b || (a && a.id === b.id && a.type === b.type && a.x === b.x && a.y === b.y
    && a.width === b.width && a.height === b.height);
}

function intersects(a: Rect, b: Rect) {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}

function routeBounds(points: Point[]): Rect {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  // Include the outward anchor stubs and the router's clearance on either side.
  const margin = 55;
  return { x: x - margin, y: y - margin, width: Math.max(...xs) - x + 2 * margin, height: Math.max(...ys) - y + 2 * margin };
}

export function useEdgeRoutes(props: { nodes: FlowchartNode[]; edges: FlowchartEdge[] }) {
  const nodeMap = computed(() => new Map(props.nodes.map(n => [n.id, n])));
  let previousNodes = new Map<string, FlowchartNode>();
  let cache = new Map<string, Route>();

  const routes = computed(() => {
    const nodes = nodeMap.value;
    const changed: Rect[] = [];
    if (nodes !== previousNodes) {
      for (const n of nodes.values()) {
        const old = previousNodes.get(n.id);
        if (sameGeometry(old, n)) continue;
        if (old && old.type !== 'text') changed.push(old);
        if (n.type !== 'text') changed.push(n);
      }
      for (const n of previousNodes.values()) {
        if (!nodes.has(n.id) && n.type !== 'text') changed.push(n);
      }
    }
    const next = new Map<string, Route>();
    for (const edge of props.edges) {
      const source = nodes.get(edge.sourceNodeId), target = nodes.get(edge.targetNodeId);
      if (!source || !target) continue;
      const old = cache.get(edge.id);
      let points: Point[], bounds: Rect;
      if (old && sameGeometry(old.source, source) && sameGeometry(old.target, target)
        && old.edge.sourceAnchor === edge.sourceAnchor && old.edge.targetAnchor === edge.targetAnchor
        && !changed.some(rect => intersects(rect, old.bounds))) {
        points = old.points;
        bounds = old.bounds;
      } else {
        points = computeOrthogonalWaypoints(getAnchorPoint(source, edge.sourceAnchor), edge.sourceAnchor,
          getAnchorPoint(target, edge.targetAnchor), edge.targetAnchor, props.nodes, [source.id, target.id], source, target);
        bounds = routeBounds(points);
      }
      const radius = edge.style?.cornerRadius ?? 8;
      const path = old && points === old.points && radius === (old.edge.style?.cornerRadius ?? 8)
        ? old.path
        : buildRoundedPath(points, radius, points.length > 2
          ? props.nodes.filter(n => n.type !== 'text' || n.id === source.id || n.id === target.id) : []);
      next.set(edge.id, { edge, source, target, points, bounds, path });
    }
    previousNodes = nodes;
    cache = next;
    return next;
  });
  return { nodeMap, routes };
}
