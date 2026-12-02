import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRoundedPath, computeOrthogonalWaypoints, routeLabelPoint } from '../src/components/flowchart/utils/edgeRouting.ts';
import { getAnchorPoint } from '../src/components/flowchart/utils/anchorUtils.ts';

const rect = (id, x, y, width = 90, height = 60) => ({ id, type: 'rectangle', x, y, width, height });
const sides = ['left', 'right', 'top', 'bottom'];
function crosses(a, b, r) {
  if (a.x === b.x) return a.x > r.x && a.x < r.x + r.width && Math.max(a.y, b.y) > r.y && Math.min(a.y, b.y) < r.y + r.height;
  if (a.y === b.y) return a.y > r.y && a.y < r.y + r.height && Math.max(a.x, b.x) > r.x && Math.min(a.x, b.x) < r.x + r.width;
  return true;
}

test('orthogonal segments clear both endpoints and nearby obstacles for every anchor pair', () => {
  const s = rect('s', 0, 0);
  for (const t of [rect('t', 150, 0), rect('t', 0, 180), rect('t', 300, 120)]) {
    for (const other of [[], [rect('o', 0, -75, 60, 60)], [rect('o', 105, 0, 30, 60)]]) {
      for (const from of sides) for (const to of sides) {
        const a = getAnchorPoint(s, from), b = getAnchorPoint(t, to);
        const nodes = [s, t, ...other];
        const route = computeOrthogonalWaypoints(a, from, b, to, nodes, [s.id, t.id], s, t);
        assert.deepEqual(route[0], a);
        assert.deepEqual(route.at(-1), b);
        for (let i = 1; i < route.length; i++) {
          for (const n of nodes) assert.ok(!crosses(route[i - 1], route[i], n), JSON.stringify({ from, to, n, route }));
        }
      }
    }
  }
});

test('corner radius changes the path and labels follow a routed segment', () => {
  const points = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 70 }];
  assert.equal(buildRoundedPath(points, 0), 'M 0 0 L 20 0 L 20 70');
  assert.match(buildRoundedPath(points, 8), /Q 20 0 20 8/);
  assert.equal(buildRoundedPath(points, 8, [{x:12, y:0, width:8, height:8}]), buildRoundedPath(points, 0));
  assert.deepEqual(routeLabelPoint(points), { x: 20, y: 35 });
});
