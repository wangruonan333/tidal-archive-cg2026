// Six live views. Only the camera, solar preset and ship clock change.
// The cleanup solver and the 82-second story keep their own time.
import { shotAt } from './reel.js';
const views = [
  [
    5,
    '午后',
    '码头下的水光',
    'afternoon',
    [1, 1.24, 21.5, 13.8, 2.15, -0.29],
    [1.5, 1.2, 21.5, 12, 3.16, -0.82],
  ],
  [
    10,
    '雨后',
    '玻璃里的街角',
    'afternoon',
    [-4.25, 3.79, 12.54, 1.63, -0.066, 2.69],
    [-4.25, 3.79, 12.54, 1.38, -0.036, 3.07],
  ],
  [
    13,
    '临海的窗',
    '倒映在窗上的海',
    'afternoon',
    [-7.22, 3.9, 12.48, 1.85, -0.092, 0.56],
    [-7.22, 3.9, 12.48, 1.56, -0.024, 0.39],
  ],
  [
    16,
    '临海的窗',
    '屋里亮灯了',
    'blue',
    [-7.22, 3.9, 12.48, 1.56, -0.024, 0.39],
    [-7.22, 3.9, 12.48, 1.75, -0.056, 0.15],
  ],
  [21, '外港', '船驶过的地方', 'blue'],
  [26, '靠岸', '灯影随波散开', 'blue', [1, 1.4, 21.5, 14.4, 2.13, 0.75], [1, 1.72, 21.5, 14.65, 1.6, 0.424]],
];
export const detailLength = views.at(-1)[0];
export function detailAt(t) {
  const i = views.findIndex(([end]) => t < end);
  const idx = i < 0 ? views.length - 1 : i;
  const [end, location, title, light, a, b] = views[idx];
  const start = idx ? views[idx - 1][0] : 0;
  const u = (t - start) / (end - start);
  const v = u * (0.37 + 0.63 * u * (3 - 2 * u));
  const clock = a ? 77 + t : 66.9 + u * 5.6;
  const pose = a ? a.map((n, k) => n + (b[k] - n) * v) : shotAt(clock).pose;
  const travel = Math.max(0, Math.min(1, (clock - 61) / 14));
  return { location, title, light, pose, clock, travel, index: idx };
}
