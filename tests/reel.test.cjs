const test = require('node:test'),
  assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
function load(path) {
  const out = buildSync({ entryPoints: [path], format: 'cjs', platform: 'node', bundle: true, write: false });
  const scope = { exports: {} };
  new Function('module', 'exports', out.outputFiles[0].text)(scope, scope.exports);
  return scope.exports;
}
const R = load('src/reel.js'),
  { Hydrology } = load('src/hydrology.js');
const tracks = R.solve();
test('each demonstration chapter finishes dry without modifying the next chapter', () => {
  const m = new Hydrology();
  for (let i = 0; i < 3; i++) {
    R.applyFrame(m, tracks, i, 1);
    assert.equal(m.depths[i], 0);
    assert.equal(m.progress[i], 1);
    if (i < 2) {
      const prev = m.h.slice();
      R.applyFrame(m, tracks, i + 1, 0);
      assert.deepEqual(prev, m.h);
    }
  }
});
test('seek backwards and forwards produces the same height, water, wetness and completion', () => {
  const m = new Hydrology();
  const jump = (t) => {
    const s = R.shotAt(t);
    R.applyFrame(m, tracks, s.d, s.phase);
  };
  jump(18);
  const saved = m.snapshot();
  jump(81);
  jump(5);
  jump(18);
  for (const k of ['h', 'water', 'wet', 'finished']) assert.deepEqual(m[k], saved[k]);
});
test('sampling 82 seconds at 4Hz keeps a fixed bed and bounded water', () => {
  const m = new Hydrology();
  for (let t = 0; t <= R.length; t += 0.25) {
    const q = R.shotAt(t);
    R.applyFrame(m, tracks, q.d, q.phase);
    for (let k = 0; k < m.h.length; k++) {
      if (!(m.h[k] >= m.bed[k] && m.water[k] >= 0 && Number.isFinite(m.h[k] + m.water[k])))
        assert.fail('invalid sample');
    }
  }
  console.log(
    'encoded frames',
    tracks.map((t) => t.length),
    'bytes',
    tracks.flat().reduce((n, x) => n + x.byteLength, 0),
  );
});

const detail = load('src/details.js');
test('all six close-ups stay inside the camera limits when seeking in either direction', () => {
  const seen = new Set();
  for (let i = detail.detailLength * 25; i >= 0; i--) {
    const view = detail.detailAt(i / 25);
    seen.add(view.index);
    assert.ok(view.pose.every(Number.isFinite));
    assert.ok(view.pose[3] > 0.9 && view.pose[3] < 91);
    assert.ok(view.travel >= 0 && view.travel <= 1);
    assert.ok(Math.atan2(view.pose[3], view.pose[4]) < 1.8);
    assert.deepEqual(view, detail.detailAt(i / 25));
  }
  assert.equal(seen.size, 6);
});
test('the pane remains in the same position across the lighting cut', () => {
  const before = detail.detailAt(13 - 1e-6),
    after = detail.detailAt(13);
  assert.notEqual(before.light, after.light);
  before.pose.forEach((n, k) => assert.ok(Math.abs(n - after.pose[k]) < 1e-5));
});
