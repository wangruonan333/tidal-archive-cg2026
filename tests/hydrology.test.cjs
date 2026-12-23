const test = require('node:test');
const assert = require('node:assert/strict');
const { transformSync } = require('esbuild');
const fs = require('fs');
const code = transformSync(fs.readFileSync(require('path').join(__dirname, '../src/hydrology.js'), 'utf8'), {
  format: 'cjs',
}).code;
const moduleShim = { exports: {} };
new Function('module', 'exports', code)(moduleShim, moduleShim.exports);
const { Hydrology, landmarks } = moduleShim.exports;
test('manual removal cannot deform immutable paving', () => {
  const sim = new Hydrology(),
    bed = sim.bed.slice(),
    l = landmarks[0],
    k = sim.cell(l.x, l.z),
    initial = sim.h[k];
  for (let i = 0; i < 60; i++) sim.step(1 / 30, 1, { mode: 'channel', x: l.x, z: l.z, radius: 8 });
  assert.ok(sim.h[k] < initial);
  assert.deepEqual(sim.bed, bed);
  for (let k = 0; k < sim.h.length; k++) assert.ok(sim.h[k] >= sim.bed[k] - 1e-6);
});
test('all three finished districts have exactly zero sediment and water, and remain protected', () => {
  const sim = new Hydrology();
  for (let zone = 0; zone < 3; zone++) {
    sim.finishDistrict(zone);
    assert.equal(sim.progress[zone], 1);
    assert.equal(sim.depths[zone], 0);
  }
  for (let i = 0; i < 12; i++) sim.step(1 / 30, 1, { mode: 'dam', x: 0, z: 0, radius: 40 });
  for (let k = 0; k < sim.h.length; k++)
    if (sim.mask[k]) {
      assert.equal(sim.h[k], sim.bed[k]);
      assert.equal(sim.water[k], 0);
      assert.equal(sim.sediment[k], 0);
    }
});
test('snapshot restores cleanup and finished state for undo and preview', () => {
  const sim = new Hydrology(),
    original = sim.snapshot();
  sim.finishDistrict(0);
  sim.restore(original);
  assert.deepEqual(sim.h, original.h);
  assert.deepEqual(sim.water, original.water);
  assert.deepEqual(sim.finished, [false, false, false]);
});
