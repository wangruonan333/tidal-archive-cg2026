import { stage } from './stage.js';
import { Hydrology, landmarks } from './hydrology.js';
import { World } from './world.js';

const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const model = new Hydrology(),
  canvas = $('#world');
let world;
try {
  world = new World(canvas, model);
} catch (error) {
  $('#loading').innerHTML = '<span>无法启动三维场景，请使用支持 WebGL 的浏览器，并启用硬件加速。</span>';
  throw error;
}
const state = {
  running: false,
  paused: false,
  tool: 'view',
  rain: 70,
  size: 1,
  selected: 0,
  brush: null,
  painting: false,
  done: [false, false, false],
  time: 0,
  last: performance.now(),
  acc: 0,
  lastSync: 0,
  lastHud: 0,
  lastLabels: 0,
  flow: false,
  history: [],
  strokes: 0,
};
const modes = { view: '观察', rain: '冲洗', channel: '清铲', dam: '筑堤', pump: '抽水' };
const toolDescriptions = {
  view: '左键旋转 · 右键平移 · 滚轮缩放。',
  rain: '按住拖动冲洗泥层，石板路会从水下逐渐露出。',
  channel: '按住拖动直接铲走泥沙；不会破坏街道与建筑。',
  dam: '按住鼠标抬高地面，筑起土堤改变水流。',
  pump: '按住鼠标抽走积水。建议先点“停水”。',
};
const radiusFor = () => (({ rain: 6.2, channel: 2.8, dam: 2.65, pump: 6.6 })[state.tool] || 3) * state.size;
const dialogOpen = () => !!document.querySelector('dialog[open]');
let toastTimer,
  wasRunning = false,
  previewSnapshot = null,
  previewRun = null;
state.assist = false;
state.autoBrush = null;
state.autoClock = 0;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2600);
}
function release() {
  state.painting = false;
  state.brush = null;
  world.setTool(state.tool);
}
function setTool(tool) {
  if (previewSnapshot) return;
  stopAssist();
  release();
  state.tool = tool;
  world.setTool(tool);
  world.brushRadius = radiusFor();
  document.body.dataset.mode = tool;
  $$('.tool[data-tool]').forEach((b) => {
    const active = b.dataset.tool === tool;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', active);
  });
  updateHud();
}
function setRain(value) {
  state.rain = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  $('#rain').value = state.rain;
  $('#rain-value').textContent = state.rain;
  $$('[data-rain]').forEach((b) => {
    const active = +b.dataset.rain === state.rain;
    b.classList.toggle('selected', active);
    b.setAttribute('aria-pressed', active);
  });
}
function selectSite(i, { focus = true } = {}) {
  if (previewSnapshot) togglePreview();
  stopAssist();
  release();
  state.selected = i;
  world.selectedSite = i;
  if (focus) world.focus(i);
  updateHud();
}
function remember() {
  state.history.push({
    light: world.lightMode,
    rain: state.rain,
    model: model.snapshot(),
    done: [...state.done],
    time: state.time,
    strokes: state.strokes,
  });
  if (state.history.length > 8) state.history.shift();
  state.strokes++;
  $('#undo').disabled = false;
}
function undo() {
  if (!state.history.length) return;
  if (previewSnapshot) togglePreview();
  stopAssist();
  release();
  const s = state.history.pop();
  model.restore(s.model);
  state.done = [...s.done];
  state.time = s.time;
  state.strokes = s.strokes;
  world.reset();
  director.lighting(s.light);
  setRain(s.rain);
  world.completed = state.done.every(Boolean);
  state.done.forEach((done, i) => {
    if (done) world.recover(i);
  });
  world.syncTerrain();
  state.running = false;
  state.paused = true;
  state.acc = 0;
  selectSite(state.selected);
  toast('已撤销上一次操作，并暂停模拟。');
  updateHud();
}
function nextIndex() {
  return state.done.findIndex((done) => !done);
}
function startFirst() {
  if ($('#help').open) $('#help').close();
  selectSite(nextIndex() < 0 ? 0 : nextIndex());
  setRain(80);
  setTool('rain');
  closeConsole();
  toast('按住拖动冲洗街道，或点击“连续清理此区”自动逐片清淤。');
}
function closeConsole() {
  document.body.classList.remove('console-open');
  $('#mobile-console').setAttribute('aria-expanded', 'false');
}
function openHelp() {
  stopAssist();
  release();
  wasRunning = state.running && !state.paused;
  state.paused = true;
  $('#help').showModal();
  updateHud();
}
function closeHelp() {
  if ($('#help').open) $('#help').close();
  if (wasRunning) {
    state.running = true;
    state.paused = false;
  }
  updateHud();
}
function showStory(i) {
  release();
  state.paused = true;
  const l = landmarks[i];
  $('#story-title').textContent = l.title;
  $('#story-en').textContent = l.en;
  $('#story-copy').textContent = l.story;
  $('#story-note').textContent = l.note;
  $('#story-next').textContent = state.done.every(Boolean) ? '查看完成记录 ↗' : '前往下一处 ↗';
  $('#story').showModal();
  updateHud();
}
function closeStory() {
  if ($('#story').open) $('#story').close();
  if (state.done.every(Boolean)) showCompletion();
}
function showCompletion() {
  state.paused = true;
  director.lighting('blue');
  world.finish();
  world.harbor.travel = 0;
  $('#completion-copy').textContent =
    `三个街区的灯都亮了。外礁那边，红帆正向码头驶来。模拟用时 ${formatTime(state.time)}，共 ${state.strokes} 次操作。`;
  if (!$('#completion').open) $('#completion').showModal();
}
function formatTime(value) {
  const s = Math.floor(value);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function survey() {
  stopAssist();
  const i = state.selected;
  if (state.done[i]) {
    showStory(i);
    return;
  }
  if (model.progress[i] < 0.97 || model.depths[i] > 0.1) {
    toast('先清理整区至 97%，并将积水降到 0.10 以下，再进行最后收尾。');
    return;
  }
  remember();
  clearTimeout(toastTimer);
  $('#toast').classList.remove('show');
  model.finishDistrict(i);
  state.done[i] = true;
  world.recover(i);
  director.bell(i);
  setTool('view');
  showStory(i);
  updateHud();
}
function reset() {
  returnToTown();
  if (world.chart.value) $('#chart').click();
  if (state.flow) $('#flow-toggle').click();
  if (previewSnapshot) togglePreview();
  stopAssist();
  release();
  for (const d of $$('dialog[open]')) d.close();
  model.reset();
  world.reset();
  world.harbor.lit.value.setScalar(0);
  director.lighting('afternoon');
  Object.assign(state, {
    running: false,
    paused: false,
    time: 0,
    acc: 0,
    done: [false, false, false],
    history: [],
    strokes: 0,
  });
  setRain(80);
  setTool('view');
  selectSite(0, { focus: false });
  world.resetView();
  updateHud();
  toast('已重新开始。点击“开始清理”可快速定位。');
}
function updateHud() {
  $('#assist').textContent = state.assist ? '停止连续清理' : '连续清理此区';
  $('#assist').classList.toggle('working', state.assist);
  $('#assist').disabled = state.done[state.selected] || !!previewSnapshot;
  $('#preview').textContent = previewSnapshot ? '返回清理' : '复原预览';
  document.body.classList.toggle('previewing', !!previewSnapshot);
  const found = state.done.filter(Boolean).length,
    i = state.selected,
    progress = model.progress[i],
    water = model.depths[i],
    cleared = progress >= 0.97,
    dry = water <= 0.1;
  $('#found').textContent = String(found).padStart(2, '0');
  $('#flow-state').textContent = previewSnapshot
    ? '复原预览'
    : state.paused
      ? '模拟已暂停'
      : state.running
        ? state.rain === 0
          ? '已停水'
          : '运行中'
        : '尚未开始';
  $('#play').innerHTML = state.running && !state.paused ? '暂停' : state.time > 0 ? '继续模拟' : '开始模拟';
  $('#undo').disabled = state.history.length === 0;
  $('#target-name').textContent = landmarks[i].title;
  $('#clear-value').textContent = `${Math.floor(progress * 100 + 0.0001)}%`;
  $('#water-value').textContent = water.toFixed(2);
  $('#clear-req').classList.toggle('met', cleared);
  $('#water-req').classList.toggle('met', dry);
  const ready = cleared && dry;
  $('#survey').disabled = !!previewSnapshot || (!state.done[i] && !ready);
  $('#survey').classList.toggle('ready', !state.done[i] && ready);
  $('#survey').textContent = state.done[i]
    ? '阅读遗址档案 ↗'
    : ready
      ? '收尾并完成此区 ↗'
      : !cleared
        ? '清理整区至 97%'
        : '先排水，再收尾';
  const tip = state.done[i]
    ? '整区泥沙已移除，石板路与建筑全部显露。'
    : !cleared
      ? '按住拖动清洗街巷，或使用连续清理自动完成清淤与排水。'
      : !dry
        ? '泥层已清除。停雨后抽水，或用连续清理自动排水。'
        : '点击收尾，移除街角余泥并完成整区。';
  $('#target-tip').textContent = previewSnapshot
    ? '当前为完整街区预览。点击右上角“返回清理”，继续原来的进度。'
    : tip;
  $('#instruction').textContent = previewSnapshot
    ? '完整街区预览 · 左键旋转，滚轮靠近查看建筑细节。'
    : state.done.every(Boolean)
      ? '全部泥沙已清除。现在可以自由探索这座滨海街区。'
      : state.done[i]
        ? `${landmarks[i].title}已完成。继续清理下一处。`
        : !cleared
          ? `${landmarks[i].title}：冲洗泥层，让石板街重新显露。`
          : !dry
            ? `${landmarks[i].title}：停水，然后抽走积水。`
            : `${landmarks[i].title}：现在可以进行最后收尾。`;
  $('#feedback').textContent = state.assist
    ? `自动${state.autoBrush?.mode === 'pump' ? '排水' : '清洗'}中 · 可随时停止或接手`
    : state.painting
      ? `${modes[state.tool]}正在作用 · 松开鼠标立即停止`
      : state.paused
        ? '模拟暂停。点击“继续模拟”，或按住地形施放工具自动继续。'
        : `${modes[state.tool]}：${toolDescriptions[state.tool]}`;
  $$('[data-memory]').forEach((b) => {
    const j = +b.dataset.memory,
      done = state.done[j];
    b.classList.toggle('found', done);
    b.classList.toggle('selected', i === j);
    b.setAttribute('aria-pressed', i === j);
    b.querySelector('.memory-state').textContent = done
      ? '已完成'
      : model.progress[j] >= 0.97
        ? model.depths[j] > 0.1
          ? '待排水'
          : '可收尾'
        : `${Math.floor(model.progress[j] * 100 + 0.0001)}%`;
    b.querySelector('.memory-bar i').style.transform = `scaleX(${done ? 1 : model.progress[j]})`;
  });
  $$('[data-site]').forEach((b) => {
    const j = +b.dataset.site;
    b.classList.toggle('selected', i === j);
    b.classList.toggle('found', state.done[j]);
    b.querySelector('i').textContent = state.done[j]
      ? '已完成'
      : model.progress[j] >= 0.97
        ? model.depths[j] > 0.1
          ? '待排水'
          : '可收尾'
        : `已清理 ${Math.floor(model.progress[j] * 100 + 0.0001)}%`;
  });
}

const mobileButton = document.createElement('button');
mobileButton.id = 'mobile-console';
mobileButton.className = 'mobile-console';
mobileButton.textContent = '任务';
mobileButton.setAttribute('aria-expanded', 'false');
mobileButton.setAttribute('aria-controls', 'control-panel');
$('.right-rail').id = 'control-panel';
document.body.appendChild(mobileButton);
mobileButton.addEventListener('click', () => {
  const open = document.body.classList.toggle('console-open');
  mobileButton.setAttribute('aria-expanded', open);
});
$('#play').onclick = () => {
  if (previewSnapshot) togglePreview();
  release();
  state.running = true;
  state.paused = !state.paused && state.time > 0;
  if (state.time === 0) state.paused = false;
  updateHud();
};
$('#lighting').onchange = (e) => {
  world.setLighting(e.target.value);
};
$('#preview').onclick = togglePreview;
$('#assist').onclick = toggleAssist;
$('#reset').onclick = reset;
$('#undo').onclick = undo;
$('#survey').onclick = survey;
$('#rain').addEventListener('input', (e) => setRain(e.target.value));
$('#rain').addEventListener('change', (e) => setRain(e.target.value));
$$('[data-rain]').forEach((b) => (b.onclick = () => setRain(b.dataset.rain)));
$('#brush-size').onchange = (e) => {
  state.size = +e.target.value;
  world.brushRadius = radiusFor();
  if (state.brush) state.brush.radius = radiusFor();
};
$('#flow-toggle').onclick = () => {
  state.flow = !state.flow;
  world.showFlow = state.flow;
  if (state.flow) world.updateFlow();
  $('#flow-toggle').setAttribute('aria-pressed', state.flow);
  $('#flow-toggle').textContent = state.flow ? '隐藏流向' : '显示流向';
  if (state.flow) toast('水面上的箭头表示当前水流方向。');
};
$$('.tool[data-tool]').forEach(
  (b) =>
    (b.onclick = () => {
      setTool(b.dataset.tool);
      if (innerWidth <= 760) toast(`已选${modes[state.tool]}。收起控制台后，在地形上按住拖动。`);
    }),
);
$$('[data-memory]').forEach(
  (b) =>
    (b.onclick = () => {
      selectSite(+b.dataset.memory);
      if (innerWidth <= 760) closeConsole();
    }),
);
$$('[data-site]').forEach((b) => (b.onclick = () => selectSite(+b.dataset.site)));
$('#locate').onclick = () => {
  selectSite(state.selected);
  closeConsole();
};
$('#home').onclick = () => {
  release();
  world.resetView();
};
$('#home-brand').onclick = (e) => {
  e.preventDefault();
  release();
  world.resetView();
};
$('#quick-start').onclick = startFirst;
$('#help-start').onclick = startFirst;
$('#help-explore').onclick = closeHelp;
$('#help-close').onclick = closeHelp;
$('#help-open').onclick = openHelp;
$('#help').addEventListener('cancel', (e) => {
  e.preventDefault();
  closeHelp();
});
$('#story-close').onclick = closeStory;
$('#story').addEventListener('cancel', (e) => {
  e.preventDefault();
  closeStory();
});
$('#story-next').onclick = () => {
  closeStory();
  if (!state.done.every(Boolean)) {
    selectSite(nextIndex());
    setTool('rain');
    if (state.rain === 0) setRain(70);
  }
};
let dockTimer;
function returnToTown() {
  document.body.classList.remove('watching');
  clearTimeout(dockTimer);
}
const back = document.createElement('button');
back.id = 'back-to-town';
back.textContent = '返回街区　×';
back.onclick = returnToTown;
document.body.append(back);
window.addEventListener(
  'keydown',
  (e) => {
    if (document.body.classList.contains('watching')) {
      returnToTown();
      e.stopImmediatePropagation();
    }
  },
  true,
);
$('#continue').onclick = () => {
  document.body.classList.add('watching');
  clearTimeout(dockTimer);
  dockTimer = setTimeout(returnToTown, 15000);
  $('#completion').close();
  setTool('view');
  world.harbor.travel = 0;
  world.focusTween = null;
  world.camera.clearViewOffset();
  world.controls.target.set(10, 2, 34);
  world.camera.position.set(32, 9, 48);
  world.focusTween = {
    elapsed: 0,
    duration: 10,
    fromPos: world.camera.position.clone(),
    fromTarget: world.controls.target.clone(),
    toTarget: world.controls.target.clone().set(3, 2, 23),
    toPos: world.camera.position.clone().set(18, 7, 34),
  };
};
$('#restart-ending').onclick = reset;
$('#completion').addEventListener('cancel', () => setTool('view'));
function stopAssist() {
  state.assist = false;
  state.autoBrush = null;
  state.autoClock = 0;
}
function toggleAssist() {
  if (previewSnapshot) return;
  if (state.assist) {
    stopAssist();
    updateHud();
    return;
  }
  if (state.done[state.selected]) return;
  remember();
  release();
  setTool(model.progress[state.selected] >= 0.97 ? 'pump' : 'rain');
  if (state.tool === 'rain') setRain(Math.max(80, state.rain));
  else setRain(0);
  state.assist = true;
  state.autoClock = 1;
  state.running = true;
  state.paused = false;
  closeConsole();
  toast('连续清理已启动：逐片冲洗街道，随后自动排水。');
  updateHud();
}
function updateAssist(dt) {
  if (!state.assist) return;
  const i = state.selected;
  if (model.progress[i] >= 0.97) {
    if (model.depths[i] <= 0.1) {
      stopAssist();
      setRain(0);
      world.syncTerrain();
      toast('整区已清理就绪。点击“收尾并完成此区”，去除最后余泥。');
      return;
    }
    if (state.tool !== 'pump') {
      state.tool = 'pump';
      world.setTool('pump');
      setRain(0);
      document.body.dataset.mode = 'pump';
      $$('.tool[data-tool]').forEach((b) => {
        b.classList.toggle('active', b.dataset.tool === 'pump');
        b.setAttribute('aria-pressed', b.dataset.tool === 'pump');
      });
      state.autoClock = 1;
    }
  }
  state.autoClock += dt;
  if (state.autoClock > 0.32 || !state.autoBrush) {
    state.autoClock = 0;
    const k = state.autoBrush ? model.cell(state.autoBrush.x, state.autoBrush.z) : -1;
    const remaining = k < 0 ? 0 : state.tool === 'pump' ? model.water[k] : model.h[k] - model.bed[k];
    if (!state.autoBrush || state.autoBrush.mode !== state.tool || remaining < 0.025)
      state.autoBrush = model.workTarget(i, state.tool);
  }
}
function togglePreview() {
  stopAssist();
  release();
  if (!previewSnapshot) {
    previewSnapshot = model.snapshot();
    previewRun = { running: state.running, paused: state.paused };
    state.paused = true;
    for (let i = 0; i < 3; i++) model.finishDistrict(i);
    world.syncTerrain();
    world.reflectionRefresh = true;
    world.resetView();
    toast('复原预览：查看无泥沙的完整街区。再次点击“返回清理”恢复进度。');
  } else {
    model.restore(previewSnapshot);
    previewSnapshot = null;
    state.running = previewRun.running;
    state.paused = previewRun.paused;
    world.syncTerrain();
    world.reflectionRefresh = true;
  }
  world.setTool('view');
  state.tool = 'view';
  document.body.dataset.mode = 'view';
  $$('.tool[data-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tool === 'view');
    b.setAttribute('aria-pressed', b.dataset.tool === 'view');
  });
  updateHud();
}
function brushAt(p) {
  return { mode: state.tool, x: p.x, z: p.z, radius: radiusFor() };
}
canvas.addEventListener(
  'pointerdown',
  (e) => {
    if (director.mode !== 'game') return;
    if (e.altKey && e.button === 0) {
      world.controls.mouseButtons.LEFT = 0;
      return;
    }
    if (previewSnapshot || state.tool === 'view' || e.button !== 0 || dialogOpen()) return;
    const p = world.pick(e.clientX, e.clientY);
    if (!p) return;
    stopAssist();
    if (state.tool === 'rain' && state.rain === 0) {
      toast('水量为 0。调高冲洗水量，或使用清铲、抽水。');
      return;
    }
    remember();
    world.focusTween = null;
    state.painting = true;
    state.running = true;
    state.paused = false;
    state.brush = brushAt(p);
    canvas.setPointerCapture(e.pointerId);
    updateHud();
  },
  { capture: true },
);
canvas.addEventListener('pointermove', (e) => {
  if (director.mode !== 'game') return;
  const p = world.pick(e.clientX, e.clientY);
  if (p) {
    if (state.painting) state.brush = brushAt(p);
  } else if (state.painting) state.brush = null;
});
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('pointerleave', () => {
  if (!state.painting) {
    world.hit = null;
    world.brush.visible = false;
  }
});
window.addEventListener('pointerup', () => {
  if (director.mode === 'game') release();
});
window.addEventListener('blur', () => {
  if (director.mode !== 'game') return;
  release();
  if (state.running) state.paused = true;
  updateHud();
});
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable) return;
  if (dialogOpen()) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    $('#play').click();
  }
  const tool = { 0: 'view', 1: 'rain', 2: 'channel', 3: 'dam', 4: 'pump' }[e.key];
  if (tool) setTool(tool);
  if (e.key === '?' || e.key.toLowerCase() === 'h') {
    e.preventDefault();
    openHelp();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'Alt') world.setTool(state.tool);
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => world.resize(), 60);
});
document.addEventListener('visibilitychange', () => {
  state.last = performance.now();
  state.acc = 0;
  if (document.hidden && director.mode === 'game') {
    release();
    if (state.running) state.paused = true;
  }
});

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min((now - state.last) / 1000, 0.12);
  state.last = now;
  if (director.update(dt)) return;
  if (state.running && !state.paused && !dialogOpen() && !previewSnapshot) {
    updateAssist(dt);
    state.time += dt;
    state.acc += dt;
    let steps = 0;
    while (state.acc >= 1 / 30 && steps++ < 4) {
      model.step(
        1 / 30,
        state.rain / 100,
        state.assist ? state.autoBrush : state.painting ? state.brush : null,
      );
      state.acc -= 1 / 30;
    }
    if (now - state.lastSync > 90) {
      world.syncTerrain();
      state.lastSync = now;
    }
  } else state.acc = 0;
  if (now - state.lastHud > 180) {
    updateHud();
    state.lastHud = now;
  }
  world.brushRadius = radiusFor();
  world.selectedSite = state.selected;
  world.render(
    dt,
    state.assist ? state.autoBrush : state.painting ? state.brush : null,
    state.rain / 100,
    state.paused || dialogOpen(),
  );
  if (now - state.lastLabels > 50) {
    const points = world.projectLandmarks();
    $$('[data-site]').forEach((el, j) => {
      const p = points[j];
      el.hidden = !p.visible || p.x < 12 || p.x > innerWidth - 12 || p.y < 80 || p.y > innerHeight - 90;
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y - 20}px`;
    });
    state.lastLabels = now;
  }
  $('#loading').classList.add('done');
}
const director = stage(world, model, state, {
  hud: updateHud,
  toast,
  start: startFirst,
  prepare() {
    if (previewSnapshot) togglePreview();
    release();
    stopAssist();
    closeConsole();
  },
});
setRain(80);
setTool('view');
updateHud();
requestAnimationFrame(tick);
