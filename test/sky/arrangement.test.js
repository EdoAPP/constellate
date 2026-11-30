// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTTOM_RESERVE, DISK_EXTENT, arrange, diskView } from '../../web/sky/arrangement.js';

test('a lone realm keeps the original framing', () => {
  const a = arrange(1, 1440, 900);
  assert.deepEqual(a.centers, [{ x: 0, y: 0 }]);
  assert.equal(a.cx, 720);
  assert.equal(a.cy, (900 - BOTTOM_RESERVE) / 2);
  assert.equal(a.R, 0.44 * (900 - BOTTOM_RESERVE));
  assert.deepEqual(diskView(a, 0, 1440, 900), { width: 1440, height: 900, cx: 720, cy: 395, R: a.R, scale: a.R / 360 });
});

test('two realms sit side by side on a wide screen and stack on a tall one', () => {
  const wide = arrange(2, 1440, 900, { top: 150 });
  assert.ok(wide.centers[0].x < wide.centers[1].x && wide.centers[0].y === wide.centers[1].y);
  assert.ok(wide.R >= 285, `radius ${wide.R}`);
  assert.equal(wide.joints.length, 1);
  const tall = arrange(2, 430, 932, { top: 220 });
  assert.ok(tall.centers[0].y > tall.centers[1].y && tall.centers[0].x === tall.centers[1].x);
});

for (const count of [2, 3, 4]) {
  for (const [width, height] of [[1440, 900], [1920, 1080], [430, 932], [1024, 1366]]) {
    test(`${count} realms at ${width}×${height}: disks stay apart and on screen`, () => {
      const a = arrange(count, width, height, { top: 140 });
      assert.equal(a.centers.length, count);
      for (const [i, c] of a.centers.entries()) {
        const v = diskView(a, i, width, height);
        const reach = DISK_EXTENT * v.R;
        assert.ok(v.cx - reach >= -1 && v.cx + reach <= width + 1, `disk ${i} fits across`);
        assert.ok(v.cy - reach >= 139 && v.cy + reach <= height - BOTTOM_RESERVE + 1, `disk ${i} fits down`);
        for (const d of a.centers.slice(i + 1)) assert.ok(Math.hypot(c.x - d.x, c.y - d.y) >= 2 * DISK_EXTENT - 1e-9, 'no overlap');
      }
    });
  }
}
