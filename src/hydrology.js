// Accelerated water transport with an explicit, removable sediment layer.
// The masonry bed is immutable; extracted silt leaves the site rather than
// being deposited back onto a finished street.
export const GRID = 113,
  EXTENT = 42,
  HALF = 21;
export const landmarks = [
  {
    x: -9,
    z: 1,
    title: '钟楼街区',
    en: 'THE BELL QUARTER',
    depth: 1.8,
    story: '潮水没过第三级台阶时，我敲了三下钟。最后一条船解了缆，船上装的全是人，没装一箱货。',
    note: '01   守钟人的值班簿',
  },
  {
    x: 8,
    z: -6,
    title: '引水拱廊',
    en: 'THE WATER ARCADE',
    depth: 1.8,
    story: '我们把长凳抬上了拱廊。孩子们挤在窗前，轮流数海上的灯。数到天亮，还是少了一盏红的。',
    note: '02   拱廊上的便条',
  },
  {
    x: 4,
    z: 10,
    title: '海图馆街区',
    en: 'THE CARTOGRAPHERS',
    depth: 1.8,
    story: '海图背面有一行铅笔字。‘红帆船绕过外礁，要靠岸边三盏灯认路。只要灯还亮着，我们就能回来。’',
    note: '03   海图背面的字迹',
  },
];
export function noise(x, z) {
  return (
    Math.sin(x * 0.71 + Math.cos(z * 0.83)) * Math.cos(z * 0.53 - x * 0.14) * 0.48 +
    Math.sin(x * 1.93 + z * 1.34) * 0.17 +
    Math.sin(z * 3.17 - x * 2.7) * 0.07
  );
}
export function bedHeight(x, z) {
  const r = Math.hypot(x, z);
  return r < 19.25 ? 1.02 : 1.02 - (r - 19.25) * 2.15;
}
export function initialHeight(x, z) {
  const r = Math.hypot(x, z),
    cover = Math.max(0, Math.min(1, (19.7 - r) / 1.4));
  return (
    bedHeight(x, z) +
    cover * (1.55 + 0.65 * Math.sin(x * 0.16 + 1) * Math.cos(z * 0.21) + noise(x * 0.6, z * 0.6) * 0.32)
  );
}
export function districtAt(x, z) {
  let best = Infinity,
    id = 0;
  for (let i = 0; i < 3; i++) {
    const l = landmarks[i],
      d = (x - l.x) ** 2 + (z - l.z) ** 2;
    if (d < best) {
      best = d;
      id = i;
    }
  }
  return id;
}
export class Hydrology {
  constructor() {
    const n = GRID * GRID;
    for (const name of ['h', 'original', 'bed', 'water', 'sediment', 'wet', 'flow', 'deltaW', 'deltaS'])
      this[name] = new Float32Array(n);
    this.flux = new Float32Array(n * 4);
    this.mask = new Uint8Array(n);
    this.zone = new Uint8Array(n);
    this.data = new Float32Array(n * 4);
    this.baseData = new Float32Array(n * 4);
    this.progress = [0, 0, 0];
    this.depths = [0, 0, 0];
    this.finished = [false, false, false];
    this.reset();
  }
  pos(c) {
    return (c / (GRID - 1)) * EXTENT - HALF;
  }
  cell(x, z) {
    return (
      Math.max(0, Math.min(GRID - 1, Math.round(((z + HALF) / EXTENT) * (GRID - 1)))) * GRID +
      Math.max(0, Math.min(GRID - 1, Math.round(((x + HALF) / EXTENT) * (GRID - 1))))
    );
  }
  sample(x, z) {
    return this.h[this.cell(x, z)];
  }
  reset() {
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i,
          x = this.pos(i),
          z = this.pos(j),
          r = Math.hypot(x, z);
        this.bed[k] = bedHeight(x, z);
        this.h[k] = this.original[k] = initialHeight(x, z);
        this.mask[k] = r < 19.65 ? 1 : 0;
        this.zone[k] = districtAt(x, z);
        this.water[k] = Math.max(0, -0.7 - this.h[k]);
        this.wet[k] = 0;
        this.baseData[k * 4] = this.bed[k];
        this.baseData[k * 4 + 1] = this.original[k];
        this.baseData[k * 4 + 2] = this.zone[k];
        this.baseData[k * 4 + 3] = this.mask[k];
      }
    this.sediment.fill(0);
    this.flow.fill(0);
    this.progress.fill(0);
    this.depths.fill(0);
    this.finished.fill(false);
    this.time = 0;
    this.rainfall = 0;
    this.pack();
  }
  step(dt, rain, brush) {
    const rate = dt * 30;
    this.time += dt;
    this.rainfall += rain * dt * 0.1;
    const h = this.h,
      w = this.water,
      s = this.sediment,
      f = this.flux,
      dw = this.deltaW;
    dw.fill(0);
    f.fill(0);
    for (let j = 1; j < GRID - 1; j++)
      for (let i = 1; i < GRID - 1; i++) {
        const k = j * GRID + i;
        if (!this.mask[k]) continue;
        const locked = this.finished[this.zone[k]];
        if (!locked) w[k] += rain * 0.00012 * rate;
        if (brush && !locked) {
          const dist = Math.hypot(this.pos(i) - brush.x, this.pos(j) - brush.z),
            a = Math.max(0, 1 - dist / brush.radius),
            fall = Math.sqrt(a);
          if (a > 0) {
            if (brush.mode === 'rain') {
              w[k] += 0.012 * a * rain * rate;
              h[k] = Math.max(this.bed[k], h[k] - 0.095 * fall * rain * rate);
              this.wet[k] = 1;
              s[k] = Math.min(0.08, s[k] + 0.003 * a);
            } else if (brush.mode === 'channel') {
              h[k] = Math.max(this.bed[k], h[k] - 0.12 * fall * rate);
              this.wet[k] = Math.max(0.3, this.wet[k]);
            } else if (brush.mode === 'dam') {
              h[k] = Math.min(this.original[k] + 0.8, h[k] + 0.025 * fall * rate);
            } else if (brush.mode === 'pump') {
              w[k] = Math.max(0, w[k] - 0.13 * fall * rate);
              s[k] = 0;
            }
          }
        }
        const ns = [k - 1, k + 1, k - GRID, k + GRID];
        let sum = 0;
        for (let d = 0; d < 4; d++) {
          const v = Math.max(0, h[k] + w[k] - h[ns[d]] - w[ns[d]]);
          f[k * 4 + d] = v;
          sum += v;
        }
        if (sum < 1e-8 || w[k] < 1e-7) continue;
        const out = Math.min(w[k] * 0.48, sum * 0.11);
        for (let d = 0; d < 4; d++) {
          const q = (out * f[k * 4 + d]) / sum;
          dw[k] -= q;
          dw[ns[d]] += q;
        }
        this.flow[k] = this.flow[k] * 0.8 + out * 0.2;
      }
    for (let k = 0; k < h.length; k++) {
      if (!this.mask[k]) {
        w[k] = Math.max(0, -0.7 - h[k]);
        s[k] = 0;
        continue;
      }
      if (this.finished[this.zone[k]]) {
        h[k] = this.bed[k];
        w[k] = 0;
        s[k] = 0;
        this.wet[k] *= 0.996;
        continue;
      }
      w[k] = Math.max(0, w[k] + dw[k] - 0.0013 * rate);
      s[k] *= 0.93;
      this.wet[k] = Math.max(Math.min(1, w[k] * 4), this.wet[k] * 0.996);
      if (brush?.mode === 'rain' && this.flow[k] > 0.002)
        h[k] = Math.max(this.bed[k], h[k] - Math.min(0.002, this.flow[k] * 0.018) * rate);
    }
    this.measure();
  }
  measure() {
    const sums = [0, 0, 0],
      depth = [0, 0, 0],
      n = [0, 0, 0];
    for (let k = 0; k < this.h.length; k++) {
      if (!this.mask[k]) continue;
      const t = this.zone[k];
      n[t]++;
      sums[t] += Math.max(
        0,
        Math.min(1, (this.original[k] - this.h[k]) / Math.max(0.02, this.original[k] - this.bed[k])),
      );
      depth[t] += this.water[k];
    }
    for (let t = 0; t < 3; t++) {
      this.progress[t] = sums[t] / Math.max(1, n[t]);
      this.depths[t] = depth[t] / Math.max(1, n[t]);
    }
  }
  // A finishing pass removes the last thin seam of loose silt over the whole
  // measured district, including the street edges; no invisible 85% shortcut.
  finishDistrict(t) {
    this.finished[t] = true;
    for (let k = 0; k < this.h.length; k++)
      if (this.mask[k] && this.zone[k] === t) {
        this.h[k] = this.bed[k];
        this.water[k] = 0;
        this.sediment[k] = 0;
        this.wet[k] = 0;
      }
    this.measure();
    this.pack();
  }
  workTarget(t, mode = 'rain') {
    let best = -1,
      index = -1;
    for (let k = 0; k < this.h.length; k++) {
      if (!this.mask[k] || this.zone[k] !== t) continue;
      const score = mode === 'pump' ? this.water[k] : Math.max(0, this.h[k] - this.bed[k]);
      if (score > best) {
        best = score;
        index = k;
      }
    }
    return index < 0
      ? null
      : { mode, x: this.pos(index % GRID), z: this.pos(Math.floor(index / GRID)), radius: 6.3 };
  }
  snapshot() {
    const s = {};
    for (const n of ['h', 'water', 'sediment', 'wet', 'flow']) s[n] = this[n].slice();
    return {
      ...s,
      progress: [...this.progress],
      depths: [...this.depths],
      finished: [...this.finished],
      time: this.time,
      rainfall: this.rainfall,
    };
  }
  restore(s) {
    for (const n of ['h', 'water', 'sediment', 'wet', 'flow']) this[n].set(s[n]);
    this.progress = [...s.progress];
    this.depths = [...s.depths];
    this.finished = [...s.finished];
    this.time = s.time;
    this.rainfall = s.rainfall;
    this.pack();
  }
  pack() {
    for (let k = 0; k < this.h.length; k++) {
      this.data[k * 4] = this.h[k];
      this.data[k * 4 + 1] = this.water[k];
      this.data[k * 4 + 2] = this.wet[k];
      this.data[k * 4 + 3] = this.flow[k];
    }
  }
}
