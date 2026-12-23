import * as T from 'three';
import { GRID } from './hydrology.js';
// A live section along an actual grid row. Each vertex, column, and label is
// read from the same sample, so vertical exaggeration never affects simulation.
export function section(w) {
  const c = document.createElement('canvas');
  c.id = 'cross';
  c.width = 640;
  c.height = 244;
  c.setAttribute('aria-label', '东西向泥层与积水剖面');
  document.body.append(c);
  const ctx = c.getContext('2d'),
    m = w.model;
  const g = new T.BufferGeometry(),
    attr = new T.BufferAttribute(new Float32Array(GRID * 3), 3);
  g.setAttribute('position', attr);
  const path = new T.Line(
    g,
    new T.LineBasicMaterial({ color: 0xfff1ae, transparent: true, opacity: 0.87, depthWrite: false }),
  );
  path.frustumCulled = false;
  w.scene.add(path);
  return () => {
    path.visible = !!w.chart.value;
    c.hidden = !path.visible;
    if (!path.visible) return;
    const z = w.film?.row ?? w.hit?.z ?? [1, -6, 10][w.selectedSite ?? 0];
    const row = Math.round(m.cell(-21, z) / GRID),
      offset = row * GRID;
    let left = 0,
      right = GRID - 1;
    while (left < GRID - 1 && !m.mask[offset + left]) left++;
    while (right > 0 && !m.mask[offset + right]) right--;
    if (left >= right) {
      path.visible = false;
      c.hidden = true;
      return;
    }
    g.setDrawRange(left, right - left + 1);
    ctx.clearRect(0, 0, 640, 244);
    ctx.font = '23px Microsoft YaHei';
    ctx.fillStyle = '#ffebc2';
    ctx.fillText('东西剖面     Z = ' + m.pos(row).toFixed(2), 28, 42);
    let peak = 0;
    const x = (i) => 30 + (580 * i) / (GRID - 1),
      y = (k, water) => 198 - 36 * (m.h[k] - m.bed[k] + (water ? m.water[k] : 0));
    for (let i = left; i <= right; i++) {
      const k = offset + i;
      peak = Math.max(peak, m.h[k] - m.bed[k]);
      attr.setXYZ(i, m.pos(i), m.h[k] + m.water[k] + 0.09, m.pos(row));
    }
    attr.needsUpdate = true;
    ctx.fillStyle = '#bfd7e0';
    ctx.font = '20px Microsoft YaHei';
    ctx.fillText('最大泥厚  ' + peak.toFixed(2), 450, 42);
    for (const water of [true, false]) {
      ctx.beginPath();
      ctx.moveTo(x(left), 198);
      for (let i = left; i <= right; i++) ctx.lineTo(x(i), y(offset + i, water));
      ctx.lineTo(x(right), 198);
      ctx.closePath();
      ctx.fillStyle = water ? '#59e3fb' : '#d3995d';
      ctx.fill();
      if (water) {
        ctx.strokeStyle = '#59e3fb';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#ecc389';
    ctx.fillRect(30, 198, 580, 2);
    ctx.font = '18px Microsoft YaHei';
    ctx.fillText('西', 28, 226);
    ctx.fillText('东', 590, 226);
    ctx.fillText('泥层', 218, 226);
    ctx.fillStyle = '#6de2f7';
    ctx.fillText('积水', 366, 226);
  };
}
