const $ = (id) => document.getElementById(id);

// The blocked address is passed after the "#".
const target = location.hash.slice(1);
const safeTarget = /^https?:\/\//i.test(target) ? target : null;
try {
  if (safeTarget) $('site').textContent = new URL(safeTarget).hostname.replace(/^www\./, '');
} catch { /* keep default text */ }

let state = null;
let counted = false;
let released = false;

const isBlocking = (s) => s.phase === 'focus' && s.active;

function fmt(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

function render() {
  if (!state || released) return;
  if (state.running) {
    $('count').textContent = fmt(state.endTime - Date.now());
    $('countLabel').textContent = 'until your break';
  } else {
    $('count').textContent = fmt(state.remainingMs ?? 0);
    $('countLabel').textContent = 'focus is paused. Resume it from the tomato button.';
  }
}

function release() {
  released = true;
  document.body.classList.add('free');
  $('title').textContent = 'Break time!';
  $('lead').textContent = 'is open again.';
  $('count').textContent = '\uD83C\uDF89';
  $('countLabel').textContent = safeTarget ? 'Taking you back\u2026' : 'Enjoy your break.';
  if (safeTarget) setTimeout(() => location.replace(safeTarget), 900);
}

async function load() {
  const r = await chrome.runtime.sendMessage({ type: 'get' });
  if (!r?.ok) return;
  state = r.state;
  if (!isBlocking(state)) {
    if (!released) release();
    return;
  }
  if (!counted) {
    counted = true;
    chrome.runtime.sendMessage({ type: 'blockedHit' });
  }
  render();
}

$('close').addEventListener('click', () => {
  chrome.tabs.getCurrent((tab) => {
    if (tab) chrome.tabs.remove(tab.id);
    else window.close();
  });
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.state) load();
});

load();
setInterval(render, 1000);
