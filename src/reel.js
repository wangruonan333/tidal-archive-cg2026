import { Hydrology } from './hydrology.js';

// Solve a separate run so seeking never edits the visitor's own work.
// Store 10 samples/sec in 16-bit fixed point; the trajectory is deterministic.
export function solve() {
  const m = new Hydrology(),
    runs = [];
  function encode() {
    const n = m.h.length,
      data = new Uint16Array(n * 3);
    for (let k = 0; k < n; k++) {
      data[k] = Math.round((m.h[k] - m.bed[k]) * 10000);
      data[n + k] = Math.round(m.water[k] * 10000);
      data[n * 2 + k] = Math.round(m.wet[k] * 10000);
    }
    return data;
  }
  for (let d = 0; d < 3; d++) {
    const frames = [encode()];
    let b = null;
    for (let k = 0; k < 1200; k++) {
      const pump = m.progress[d] >= 0.97;
      if (pump && m.depths[d] <= 0.1) break;
      const mode = pump ? 'pump' : 'rain';
      if (!b || b.mode !== mode || k % 10 === 0) {
        const j = b ? m.cell(b.x, b.z) : 0;
        if (!b || b.mode !== mode || (pump ? m.water[j] : m.h[j] - m.bed[j]) < 0.025) b = m.workTarget(d, mode);
      }
      m.step(1 / 30, pump ? 0 : 0.8, b);
      if (k % 3 === 2) frames.push(encode());
    }
    if (m.progress[d] < 0.97 || m.depths[d] > 0.1) throw new Error('清理路线未达到收尾条件');
    frames.push(encode());
    m.finishDistrict(d);
    frames.push(encode());
    runs.push(frames);
  }
  return runs;
}
export function applyFrame(m, runs, chapter, phase) {
  if (chapter === 0 && phase <= 0) {
    m.reset();
    return;
  }
  const track = runs[chapter],
    x = Math.min(1, Math.max(0, phase)) * (track.length - 1);
  const a = track[Math.floor(x)],
    b = track[Math.ceil(x)],
    t = x % 1,
    n = m.h.length;
  const sample = (k) => (a[k] + (b[k] - a[k]) * t) * 0.0001;
  for (let k = 0; k < n; k++) {
    m.h[k] = m.bed[k] + sample(k);
    m.water[k] = sample(n + k);
    m.wet[k] = sample(2 * n + k);
    m.flow[k] = 0;
  }
  m.finished = [0, 1, 2].map((i) => i < chapter || (i === chapter && phase >= 1));
  m.measure();
  m.pack();
}
export const shots = [
  // end, district, progress, camera targets [x,y,z,radius,relative height,azimuth], caption
  [7, 0, 0, 0, [0, 3, 0, 54, 30, 0.12], [0, 3, 0, 39, 20, 0.63], '沉没的街区', '退潮以后，港口少了一条船。'],
  [
    13,
    0,
    0,
    0,
    [-9, 7, 1, 18, 5, -0.72],
    [-9, 7.4, 1, 13, 3.8, -0.22],
    '守钟人的值班簿',
    '“我敲了三下钟。最后一条船，全坐满了人。”',
  ],
  [
    20,
    0,
    0,
    0.55,
    [-8, 2.6, 0, 16, 17, 0.7],
    [-8, 2.6, 0, 14, 20, 1.12],
    '钟楼街区',
    '泥厚等值线相隔 0.25 个场景单位。',
  ],
  [
    27,
    0,
    0.55,
    1,
    [-8, 2.6, 0, 14, 20, 1.12],
    [-8, 2.6, 0, 16, 14, 1.45],
    '钟楼街区',
    '冲开泥层，露出钟楼下的石板路。',
  ],
  [
    33,
    1,
    0,
    0,
    [8, 3.4, -6, 15, 8.6, 5.28],
    [8, 3.4, -6, 11, 6.3, 5.86],
    '拱廊上的便条',
    '“孩子们轮流数海上的灯。到天亮，还少一盏红的。”',
  ],
  [
    44,
    1,
    0,
    1,
    [7, 2, -5, 21, 21, 5.97],
    [7, 2, -5, 16, 17, 6.7],
    '引水拱廊',
    '水沿地势流向低处，街角的灯重新亮起。',
  ],
  [
    50,
    2,
    0,
    0,
    [4, 4, 10, 17, 5, 0.65],
    [4, 4, 10, 13, 2.65, 0.06],
    '海图背面的字迹',
    '“绕过外礁，靠岸上的灯认路。”',
  ],
  [60, 2, 0, 1, [4, 2, 9, 23, 20, 0.28], [4, 2, 9, 21, 15, -0.49], '海图馆街区', '最后一段台阶，通往码头。'],
  [66, 2, 1, 1, [0, 3, 0, 37, 22, -0.59], [0, 3, 0, 43, 18, -0.04], '入夜', '灯亮了。'],
  [74, 2, 1, 1, [10, 2, 34, 20, 5, 1.03], [3, 2, 23, 17, 4, 0.95], '外港', '有一面红帆，正绕过外礁。'],
  [82, 2, 1, 1, [1, 3, 14, 24, 5, 0.46], [0, 3, 4, 49, 15, 0.71], '归航', '“人都到齐了。明天，照常开船。”'],
];
export const length = shots.at(-1)[0];
export function shotAt(time) {
  const i = shots.findIndex((q) => time < q[0]),
    index = i < 0 ? shots.length - 1 : i;
  const [end, d, a, b, p, q, title, line] = shots[index],
    start = index ? shots[index - 1][0] : 0;
  const u = (time - start) / (end - start),
    v = u * u * (3 - 2 * u);
  return { index, d, phase: a + (b - a) * u, pose: p.map((x, k) => x + v * (q[k] - x)), title, line };
}
