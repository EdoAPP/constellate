// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_EDGES, asterism, asterismSize } from '../../web/sky/asterism.js';

test('joins the brightest shown stars of a directory with a spanning tree', () => {
  const files = Int32Array.from([10, 11, 12, 13, 14, 15]);
  const shown = new Uint8Array(16);
  const weight = new Float64Array(16);
  const x = new Float64Array(16);
  const y = new Float64Array(16);
  for (const [i, f] of [...files].entries()) {
    shown[f] = f === 12 ? 0 : 1;
    weight[f] = 100 - i;
    x[f] = i;
  }
  const out = new Int32Array(2 * MAX_EDGES);
  const edges = asterism(files, 0, files.length, shown, weight, x, y, out);
  const k = asterismSize(5);
  assert.equal(edges, k - 1);
  const used = new Set(out.slice(0, 2 * edges));
  assert.ok(!used.has(12), 'hidden stars are left out');
  assert.deepEqual([...out.slice(0, 2 * edges)], [10, 11, 11, 13, 13, 14, 14, 15].slice(0, 2 * edges), 'a chain along the line');
});

test('a lone star makes no figure, and big directories keep to the brightest few', () => {
  const out = new Int32Array(2 * MAX_EDGES);
  assert.equal(asterism(Int32Array.from([0]), 0, 1, [1], [5], [0], [0], out), 0);
  const n = 400;
  const files = Int32Array.from({ length: n }, (_, i) => i);
  const weight = Float64Array.from({ length: n }, (_, i) => (i * 7919) % n);
  const xs = Float64Array.from({ length: n }, (_, i) => Math.cos(i));
  const ys = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 1.3));
  const edges = asterism(files, 0, n, new Uint8Array(n).fill(1), weight, xs, ys, out);
  assert.equal(edges, MAX_EDGES);
  const brightest = [...files].sort((a, b) => weight[b] - weight[a]).slice(0, MAX_EDGES + 1);
  assert.deepEqual([...new Set(out.slice(0, 2 * edges))].sort((a, b) => a - b), brightest.sort((a, b) => a - b));
});
