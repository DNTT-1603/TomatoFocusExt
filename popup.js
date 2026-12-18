const $ = (id) => document.getElementById(id);
const CIRC = 2 * Math.PI * 52;
const LABEL = { idle: 'Ready', focus: 'Focus', shortBreak: 'Short break', longBreak: 'Long break' };

let data = null;
let settingsFilled = false;
let msgTimer = null;
let currentHost = null;

const send = (msg) => chrome.runtime.sendMessage(msg);

function durationMs(phase, s) {
  const min = phase === 'shortBreak' ? s.shortMin : phase === 'longBreak' ? s.longMin : s.focusMin;
  return min * 60000;
}

function fmt(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

function showMsg(text) {
  const el = $('msg');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => (el.hidden = true), 4000);
}

async function act(msg) {
  const r = await send(msg);
  if (!r?.ok) {
    showMsg(r?.error || 'Something went wrong.');
    return false;
  }
  data = r;
  render();
  return true;
}

async function refresh() {
  const r = await send({ type: 'get' });
  if (r?.ok) {
    data = r;
    render();
  }
}

function render() {
  if (!data) return;
  const { state, settings, sites, stats } = data;
  const phase = state.phase;
  const shownPhase = phase === 'idle' ? 'focus' : phase;
  const total = durationMs(shownPhase, settings);
  const left = phase === 'idle' ? total
    : state.running ? state.endTime - Date.now()
    : (state.remainingMs ?? total);
  const locked = settings.strict && phase === 'focus' && state.active;

  document.body.dataset.phase = shownPhase;

  // timer ring
  $('time').textContent = fmt(left);
  const frac = phase === 'idle' ? 0 : Math.min(1, Math.max(0, 1 - left / total));
  const ring = $('progress');
  ring.style.strokeDasharray = CIRC;
  ring.style.strokeDashoffset = CIRC * (1 - frac);

  // labels
  const every = settings.longEvery;
  const sessionNo = (state.completedFocus % every) + 1;
  let pill, sub;
  if (phase === 'idle') {
    pill = 'Ready';
    sub = `${sites.length} site${sites.length === 1 ? '' : 's'} will be blocked`;
  } else if (phase === 'focus') {
    pill = !state.active ? 'Up next: Focus' : state.running ? 'Focus' : 'Paused';
    sub = state.active ? `Sites blocked \u00B7 session ${sessionNo} of ${every}` : `Press Start to focus`;
  } else {
    pill = !state.active ? `Up next: ${LABEL[phase]}` : state.running ? LABEL[phase] : 'Paused';
    sub = state.active ? 'Sites unblocked \u00B7 relax' : 'Press Start for your break';
  }
  $('phasePill').textContent = locked ? 'Focus \uD83D\uDD12' : pill;
  $('sub').textContent = sub;

  // progress dots
  const filled = phase === 'longBreak' && state.completedFocus > 0 && state.completedFocus % every === 0
    ? every : state.completedFocus % every;
  $('dots').innerHTML = '';
  for (let i = 0; i < every; i++) {
    const d = document.createElement('span');
    d.className = 'dot' + (i < filled ? ' done' : '');
    $('dots').appendChild(d);
  }

  // buttons
  const startBtn = $('startBtn');
  if (state.running) {
    startBtn.textContent = locked ? 'Locked \uD83D\uDD12' : 'Pause';
    startBtn.disabled = locked;
  } else {
    startBtn.disabled = false;
    startBtn.textContent = phase === 'idle' ? 'Start focus'
      : state.active ? 'Resume'
      : phase === 'focus' ? 'Start focus' : 'Start break';
  }
  $('skipBtn').disabled = phase === 'idle' || locked;
  $('resetBtn').disabled = phase === 'idle' || locked;

  // site list
  const list = $('siteList');
  list.innerHTML = '';
  if (!sites.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No sites yet. Add one above.';
    list.appendChild(li);
  }
  for (const s of sites) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = s;
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = '\u00D7';
    x.title = locked ? 'Locked during strict focus' : `Remove ${s}`;
    x.disabled = locked;
    x.addEventListener('click', () => act({ type: 'removeSite', site: s }));
    li.append(name, x);
    list.appendChild(li);
  }

  // "block this site" shortcut for the current tab
  const covered = currentHost && sites.some((s) => currentHost === s || currentHost.endsWith('.' + s));
  $('addCurrent').hidden = !currentHost || covered;
  if (currentHost) $('curHost').textContent = currentHost;

  // settings (fill once so typing isn't overwritten)
  if (!settingsFilled) {
    for (const k of ['focusMin', 'shortMin', 'longMin', 'longEvery']) $(k).value = settings[k];
    for (const k of ['autoStartBreak', 'autoStartFocus', 'strict']) $(k).checked = settings[k];
    settingsFilled = true;
  }
  $('saveSettings').disabled = locked;

  $('stats').textContent =
    `Today: ${stats.focusDone} focus session${stats.focusDone === 1 ? '' : 's'} \uD83C\uDF45 \u00B7 ${stats.blocked} distraction${stats.blocked === 1 ? '' : 's'} blocked`;
}

// ---------- events ----------

$('startBtn').addEventListener('click', () => act({ type: data?.state.running ? 'pause' : 'start' }));
$('skipBtn').addEventListener('click', () => act({ type: 'skip' }));
$('resetBtn').addEventListener('click', () => act({ type: 'reset' }));

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('siteInput').value;
  if (!v.trim()) return;
  if (await act({ type: 'addSite', site: v })) $('siteInput').value = '';
});

$('addCurrent').addEventListener('click', () => currentHost && act({ type: 'addSite', site: currentHost }));

$('saveSettings').addEventListener('click', async () => {
  const settings = {};
  for (const k of ['focusMin', 'shortMin', 'longMin', 'longEvery']) settings[k] = $(k).value;
  for (const k of ['autoStartBreak', 'autoStartFocus', 'strict']) settings[k] = $(k).checked;
  if (await act({ type: 'saveSettings', settings })) {
    settingsFilled = false;
    render();
    showMsg('Settings saved. New times apply from the next session.');
  }
});

chrome.storage.onChanged.addListener(refresh);

chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  try {
    const u = new URL(tab?.url || '');
    if (/^https?:$/.test(u.protocol)) currentHost = u.hostname.replace(/^www\./, '');
  } catch { /* not a normal web page */ }
  render();
});

refresh();
setInterval(render, 500);
