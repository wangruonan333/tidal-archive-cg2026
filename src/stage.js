import { detailAt, detailLength } from './details.js';
import { solve, applyFrame, shotAt, length } from './reel.js';
import { score, ring } from './chimes.js';
const $ = (q) => document.querySelector(q),
  body = document.body;
const clock = (t) =>
  String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0');
export function stage(w, m, s, api) {
  let mode = 'cover',
    runs = null,
    saved = null,
    time = 0,
    play = true,
    pinned = false,
    override = null,
    compare = false,
    lastKey = '',
    previous = -1,
    arrival = 0;
  let audio = null,
    enabled = false;
  function enable(on) {
    if (!window.AudioContext) return;
    audio ??= new AudioContext();
    enabled = on;
    if (on) audio.resume();
    else audio.suspend();
    $('#sound').textContent = on ? '声音开' : '声音关';
    $('#sound').setAttribute('aria-pressed', on);
  }
  function bell(i) {
    if (enabled) ring(audio, audio.currentTime, [293.66, 440, 587.33][i]);
  }
  $('#sound').onclick = () => {
    enable(!enabled);
    bell(0);
  };
  function lighting(l) {
    if (w.lightMode !== l) w.setLighting(l);
    $('#lighting').value = l;
  }
  function pose([x, y, z, r, h, a], offset = 0, yoff = 0) {
    w.focusTween = null;
    const W = innerWidth,
      H = innerHeight;
    w.camera.setViewOffset(W, H, W * offset, H * yoff, W, H);
    w.controls.target.set(x, y, z);
    w.camera.position.set(x + r * Math.sin(a), y + h, z + r * Math.cos(a));
  }
  function chart(on) {
    w.chart.value = +on;
    $('#chart').setAttribute('aria-pressed', on);
    $('#lines').setAttribute('aria-pressed', on);
    body.classList.toggle('charting', on);
  }
  $('#chart').onclick = () => {
    chart(!w.chart.value);
    api.toast(w.chart.value ? '泥厚等值线间隔 0.25，青色薄，橙色厚。' : '已关闭等值线。');
  };
  $('#eco').onclick = () => {
    w.eco = !w.eco;
    w.resize();
    $('#eco').setAttribute('aria-pressed', !!w.eco);
    $('#eco').textContent = w.eco ? '恢复画质' : '省电模式';
  };
  function begin() {
    if (mode !== 'cover') return;
    mode = 'game';
    body.classList.remove('arrival');
    w.harbor.travel = 0;
    w.controls.enabled = true;
    w.film = null;
    m.reset();
    w.syncTerrain();
    w.harbor.lit.value.setScalar(0);
    lighting('afternoon');
    w.camera.clearViewOffset();
    w.resetView();
    api.hud();
  }
  let limits;
  const duration = () => (mode === 'detail' ? detailLength : length);
  function detailView(t) {
    time = Math.max(0, Math.min(detailLength, t));
    const f = detailAt(time);
    lighting(f.light);
    if (!pinned) {
      const portrait = innerWidth < innerHeight;
      if (portrait) f.pose[3] *= Math.min(1.65, innerHeight / innerWidth);
      pose(f.pose, 0, portrait ? 0.04 : 0);
    }
    w.film = { clock: f.clock, travel: f.travel, ship: true };
    $('#slate').textContent = String(f.index + 1).padStart(2, '0') + '　/　' + f.location;
    $('#shot').textContent = f.title;
    $('#voice').textContent = '';
    $('#seek').value = time;
    $('#timecode').textContent = clock(time) + ' / ' + clock(detailLength);
    if (time >= detailLength) toggle(false);
  }
  $('#details').onclick = () => {
    if (mode !== 'cover') return;
    limits = { minDistance: w.controls.minDistance, maxPolarAngle: w.controls.maxPolarAngle };
    w.controls.minDistance = 0.9;
    w.controls.maxPolarAngle = 1.8;
    mode = 'detail';
    body.classList.remove('arrival');
    body.classList.add('showing', 'detail');
    $('#filmbar span').textContent = '水与玻璃　 /　 材质特写';
    $('#leave').textContent = '←　返回封面';
    $('#seek').max = detailLength;
    $('#playing').textContent = '暂停';
    $('#inspect').textContent = '固定机位';
    $('#inspect').setAttribute('aria-pressed', false);
    compare = pinned = false;
    play = true;
    detailView(0);
  };
  function exit() {
    if (mode === 'detail') {
      mode = 'cover';
      Object.assign(w.controls, limits);
      body.classList.remove('showing', 'detail');
      body.classList.add('arrival');
      $('#filmbar span').textContent = '归航　 /　 模拟回放';
      $('#leave').textContent = '←　退出放映';
      $('#seek').max = length;
      cover();
      return;
    }
    if (mode !== 'film') return;
    body.classList.remove('showing');
    mode = 'game';
    w.controls.enabled = true;
    w.film = null;
    w.harbor.lit.value.fromArray(saved.model.finished.map(Number));
    w.showFlow = saved.flow;
    m.restore(saved.model);
    w.syncTerrain();
    w.waterSystem.reset();
    w.harbor.travel = saved.travel;
    lighting(saved.lighting);
    w.camera.copy(saved.camera);
    w.controls.target.copy(saved.target);
    w.focusTween = null;
    w.resize();
    chart(saved.chart);
    w.setTool(s.tool);
    s.paused = saved.paused;
    s.acc = saved.acc;
    w.reflectionRefresh = true;
    api.hud();
  }
  function enter() {
    if (mode === 'film') return;
    begin();
    api.prepare();
    saved = {
      model: m.snapshot(),
      lighting: w.lightMode,
      camera: w.camera.clone(),
      target: w.controls.target.clone(),
      paused: s.paused,
      chart: !!w.chart.value,
      travel: w.harbor.travel,
      acc: s.acc,
    };
    s.paused = true;
    mode = 'film';
    time = 0;
    previous = -1;
    play = true;
    pinned = false;
    override = null;
    compare = false;
    $('#ab').setAttribute('aria-pressed', false);
    $('#ab').textContent = '清理前对照';
    lastKey = '';
    body.classList.add('showing');
    w.hit = null;
    w.controls.enabled = false;
    w.setTool('view');
    w.film = { travel: 0, ship: false };
    $('#playing').textContent = '暂停';
    $('#inspect').textContent = '固定机位';
    $('#inspect').setAttribute('aria-pressed', false);
    saved.flow = w.showFlow;
    w.showFlow = false;
    runs ??= solve();
    w.waterSystem.reset();
    seek(0);
  }
  function seek(t) {
    if (mode === 'detail') return detailView(t);
    time = Math.min(length, Math.max(0, t));
    const q = shotAt(time);
    if (enabled && time > previous && time - previous < 0.25)
      for (const [beat, hz] of score) if (previous < beat && time >= beat) ring(audio, audio.currentTime, hz);
    previous = time;
    const key = compare ? 'before' : q.d + ':' + q.phase;
    if (key !== lastKey) {
      applyFrame(m, runs, compare ? 0 : q.d, compare ? 0 : q.phase);
      w.syncTerrain();
      lastKey = key;
    }
    chart(override ?? (time >= 13 && time < 20));
    lighting(time >= 60 ? 'blue' : time >= 44 ? 'sunset' : 'afternoon');
    if (!pinned) {
      const poseNow = q.pose.slice();
      if (innerWidth < innerHeight) {
        const ratio = Math.min(1.57, innerHeight / innerWidth);
        poseNow[3] *= ratio;
        poseNow[4] *= ratio;
      }
      pose(poseNow, 0, innerWidth < innerHeight ? 0.07 : -0.048);
    }
    w.film = {
      travel: Math.min(1, Math.max(0, (time - 61) / 14)),
      row: [1, -6, 10][q.d],
      clock: time,
      ship: !compare && time >= 60,
    };
    $('#slate').textContent =
      '潮汐档案　 /　 ' +
      String(q.index + 1).padStart(2, '0') +
      '　　 ' +
      (q.phase > 0 && q.phase < 1 ? '已清理 ' + Math.floor(100 * m.progress[q.d]) + '%' : '');
    $('#shot').textContent = q.title;
    $('#voice').textContent = q.line;
    if (compare) {
      $('#slate').textContent = '同机位对照　 /　 初始地表';
      $('#shot').textContent = '清理前';
      $('#voice').textContent = '保持相机和光线不变，再按 B 返回当前进度。';
    }
    $('#timecode').textContent = clock(time) + ' / 01:22';
    $('#seek').value = time;
    if (time === length) toggle(false);
  }
  function compareAtTime() {
    compare = !compare;
    $('#ab').setAttribute('aria-pressed', compare);
    $('#ab').textContent = compare ? '返回当前进度' : '清理前对照';
    toggle(false);
    const lock = pinned;
    pinned = true;
    seek(time);
    pinned = lock;
  }
  $('#ab').onclick = compareAtTime;
  function toggle(value = !play) {
    if (value && compare) compareAtTime();
    if (value && time >= duration()) seek(0);
    play = value;
    $('#playing').textContent = play ? '暂停' : time >= duration() ? '重播' : '播放';
  }
  $('#seek').oninput = (e) => {
    if (compare) compareAtTime();
    toggle(false);
    seek(+e.target.value);
  };
  $('#playing').onclick = () => toggle();
  $('#leave').onclick = exit;
  $('#lines').onclick = () => {
    override = !w.chart.value;
    chart(override);
  };
  $('#inspect').onclick = () => {
    pinned = !pinned;
    w.controls.enabled = pinned;
    $('#inspect').textContent = pinned ? '跟随镜头' : '固定机位';
    $('#inspect').setAttribute('aria-pressed', pinned);
    if (!pinned) seek(time);
  };
  $('#movie').onclick = enter;
  $('#screen').onclick = () => {
    enable(true);
    enter();
  };
  $('#enter').onclick = () => {
    enable(true);
    begin();
    api.start();
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (mode === 'game') {
        if (body.classList.contains('watching')) return;
        if (e.code === 'KeyM' && !e.repeat && !document.querySelector('dialog[open]')) $('#chart').click();
        return;
      }
      if (e.key === 'Tab') return;
      e.stopImmediatePropagation();
      if (e.target.tagName === 'BUTTON' && e.key === 'Enter') return;
      if (mode === 'cover') {
        if (e.key === 'Enter') $('#enter').click();
        return;
      }
      if (e.key === 'Escape') {
        exit();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        toggle();
      }
      if (mode === 'film' && e.code === 'KeyM') $('#lines').click();
      if (mode === 'film' && e.code === 'KeyB' && !e.repeat) compareAtTime();
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        if (compare) compareAtTime();
        toggle(false);
        seek(time + (e.key === 'ArrowLeft' ? -1 : 1));
      }
    },
    true,
  );
  function cover() {
    w.film = { ship: true, travel: 1 };
    w.controls.enabled = false;
    for (let i = 0; i < 3; i++) m.finishDistrict(i);
    w.syncTerrain();
    lighting('blue');
    w.harbor.lit.value.setScalar(1);
  }
  cover();
  return {
    bell,
    lighting,
    seek,
    get mode() {
      return mode;
    },
    update(dt) {
      if (mode === 'game') return false;
      if (mode === 'cover') {
        arrival += dt;
        const portrait = innerWidth < innerHeight;
        pose(
          [0, 3, 2, portrait ? 73 : 48, portrait ? 39 : 23, 0.46 + 0.19 * Math.sin(arrival * 0.18)],
          portrait ? 0 : -0.146,
          portrait ? 0.17 : 0.026,
        );
      } else if (play) seek(time + dt);
      w.render(dt, null, 0, true);
      $('#loading').classList.add('done');
      return true;
    },
  };
}
