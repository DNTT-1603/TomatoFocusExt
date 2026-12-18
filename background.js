// Focus Tomato - background service worker
// Runs the Pomodoro cycle and turns site blocking on (focus) and off (breaks).

const DEFAULT_SETTINGS = {
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  longEvery: 4,          // long break after this many focus sessions
  autoStartBreak: true,
  autoStartFocus: true,
  strict: false          // no pause / skip / reset / unblocking during focus
};

const DEFAULT_SITES = [
  'facebook.com',
  'messenger.com',
  'instagram.com',
  'reddit.com',
  'youtube.com'
];

const IDLE_STATE = {
  phase: 'idle',         // idle | focus | shortBreak | longBreak
  running: false,
  active: false,         // the phase has actually been started
  endTime: null,
  remainingMs: null,
  completedFocus: 0
};

const BLOCKED_PAGE = chrome.runtime.getURL('blocked.html');
const LOCK_MSG = 'Strict mode is on. This focus session can\u2019t be stopped. You\u2019ve got this!';

// ---------- helpers ----------

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function load() {
  const d = await chrome.storage.local.get(['settings', 'sites', 'state', 'stats']);
  let stats = d.stats;
  if (!stats || stats.day !== today()) stats = { day: today(), focusDone: 0, blocked: 0 };
  return {
    settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) },
    sites: Array.isArray(d.sites) ? d.sites : [...DEFAULT_SITES],
    state: { ...IDLE_STATE, ...(d.state || {}) },
    stats
  };
}

function durationMs(phase, s) {
  const min = phase === 'shortBreak' ? s.shortMin : phase === 'longBreak' ? s.longMin : s.focusMin;
  return min * 60000;
}

const isBlocking = (state) => state.phase === 'focus' && state.active;
const isLocked = (state, settings) => settings.strict && isBlocking(state);

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSite(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/^www\./, '');
    if (!host.includes('.') || !/^[a-z0-9.-]+$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

function hostMatches(url, sites) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return false;
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    return sites.some((s) => h === s || h.endsWith('.' + s));
  } catch {
    return false;
  }
}

function clampInt(v, min, max, def) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

function sanitizeSettings(s = {}) {
  return {
    focusMin: clampInt(s.focusMin, 1, 180, DEFAULT_SETTINGS.focusMin),
    shortMin: clampInt(s.shortMin, 1, 60, DEFAULT_SETTINGS.shortMin),
    longMin: clampInt(s.longMin, 1, 90, DEFAULT_SETTINGS.longMin),
    longEvery: clampInt(s.longEvery, 1, 12, DEFAULT_SETTINGS.longEvery),
    autoStartBreak: !!s.autoStartBreak,
    autoStartFocus: !!s.autoStartFocus,
    strict: !!s.strict
  };
}

// ---------- blocking ----------

async function applyBlocking(state, sites) {
  const block = isBlocking(state);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = block
    ? sites.map((site, i) => ({
        id: i + 1,
        priority: 1,
        action: { type: 'redirect', redirect: { regexSubstitution: BLOCKED_PAGE + '#\\0' } },
        condition: {
          regexFilter: '^https?://([^/]*\\.)?' + escapeRe(site) + '(:[0-9]+)?(/.*)?$',
          resourceTypes: ['main_frame']
        }
      }))
    : [];
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((r) => r.id),
    addRules
  });

  // Tabs that are already open on a blocked site get sent to the block page too.
  if (block) {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      if (t.url && hostMatches(t.url, sites)) {
        chrome.tabs.update(t.id, { url: BLOCKED_PAGE + '#' + t.url }).catch(() => {});
      }
    }
  }
}

// ---------- badge, alarms, notifications ----------

async function updateBadge(state) {
  if (state.phase === 'idle') {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  let text;
  if (state.running) text = Math.ceil(Math.max(0, state.endTime - Date.now()) / 60000) + 'm';
  else if (state.active) text = 'II';
  else text = '\u25B6';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: state.phase === 'focus' ? '#E5533D' : '#2E9E5B' });
}

async function syncAlarms(state) {
  await chrome.alarms.clear('phase-end');
  await chrome.alarms.clear('tick');
  if (state.running) {
    await chrome.alarms.create('phase-end', { when: state.endTime });
    await chrome.alarms.create('tick', { periodInMinutes: 0.5 });
  }
}

function notify(title, message) {
  try {
    chrome.notifications.create('', {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
      priority: 2
    });
  } catch (e) {
    /* notifications are optional */
  }
}

// Blocking rules are updated before the state is saved, so a block page that
// reacts to the state change never bounces back into a rule that is about to go.
async function commit(state, sites) {
  await applyBlocking(state, sites);
  await chrome.storage.local.set({ state });
  await updateBadge(state);
  await syncAlarms(state);
}

// ---------- Pomodoro cycle ----------

function phaseState(state, phase, run, settings) {
  const dur = durationMs(phase, settings);
  return {
    ...state,
    phase,
    running: run,
    active: run,
    endTime: run ? Date.now() + dur : null,
    remainingMs: run ? null : dur
  };
}

async function endPhase(d, completed) {
  let { state, settings, sites, stats } = d;
  let title, msg;

  if (state.phase === 'focus') {
    if (completed) {
      state = { ...state, completedFocus: (state.completedFocus || 0) + 1 };
      stats = { ...stats, focusDone: stats.focusDone + 1 };
    }
    const long = completed && state.completedFocus % settings.longEvery === 0;
    state = phaseState(state, long ? 'longBreak' : 'shortBreak', settings.autoStartBreak, settings);
    title = 'Focus done! \uD83C\uDF45';
    msg = `Take a ${long ? settings.longMin : settings.shortMin}-minute break. Your sites are unblocked.` +
      (settings.autoStartBreak ? '' : ' Press Start when you are ready.');
  } else {
    state = phaseState(state, 'focus', settings.autoStartFocus, settings);
    title = 'Break is over';
    msg = settings.autoStartFocus
      ? `Back to focus for ${settings.focusMin} minutes. Distracting sites are blocked again.`
      : 'Press Start to begin the next focus session.';
  }

  await chrome.storage.local.set({ stats });
  await commit(state, sites);
  if (completed) notify(title, msg);
}

async function recover() {
  const d = await load();
  if (d.state.running && Date.now() >= d.state.endTime) await endPhase(d, true);
  else await commit(d.state, d.sites);
}

// ---------- messages from popup / block page ----------

async function handle(msg) {
  const d = await load();
  let { state, settings, sites, stats } = d;
  const locked = isLocked(state, settings);

  switch (msg.type) {
    case 'get':
      return { ok: true, ...d };

    case 'start': {
      if (state.phase === 'idle') {
        state = phaseState(state, 'focus', true, settings);
      } else if (!state.running) {
        const ms = state.remainingMs ?? durationMs(state.phase, settings);
        state = { ...state, running: true, active: true, endTime: Date.now() + ms, remainingMs: null };
      }
      await commit(state, sites);
      break;
    }

    case 'pause':
      if (locked) return { ok: false, error: LOCK_MSG };
      if (state.running) {
        state = { ...state, running: false, remainingMs: Math.max(0, state.endTime - Date.now()), endTime: null };
        await commit(state, sites);
      }
      break;

    case 'skip':
      if (locked) return { ok: false, error: LOCK_MSG };
      if (state.phase !== 'idle') await endPhase(d, false);
      break;

    case 'reset':
      if (locked) return { ok: false, error: LOCK_MSG };
      await commit({ ...IDLE_STATE }, sites);
      break;

    case 'addSite': {
      const s = normalizeSite(msg.site);
      if (!s) return { ok: false, error: 'That doesn\u2019t look like a website. Try something like reddit.com' };
      if (sites.includes(s)) return { ok: false, error: `${s} is already on your list.` };
      sites = [...sites, s];
      await chrome.storage.local.set({ sites });
      await applyBlocking(state, sites);
      break;
    }

    case 'removeSite':
      if (locked) return { ok: false, error: LOCK_MSG };
      sites = sites.filter((x) => x !== msg.site);
      await chrome.storage.local.set({ sites });
      await applyBlocking(state, sites);
      break;

    case 'saveSettings':
      if (locked) return { ok: false, error: LOCK_MSG };
      settings = sanitizeSettings(msg.settings);
      await chrome.storage.local.set({ settings });
      if (!state.active && state.phase !== 'idle') {
        state = { ...state, remainingMs: durationMs(state.phase, settings) };
        await commit(state, sites);
      }
      break;

    case 'blockedHit':
      if (isBlocking(state)) await chrome.storage.local.set({ stats: { ...stats, blocked: stats.blocked + 1 } });
      break;

    default:
      return { ok: false, error: 'Unknown request' };
  }
  return { ok: true, ...(await load()) };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handle(msg).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const d = await load();
  if (alarm.name === 'phase-end') {
    if (d.state.running && Date.now() >= d.state.endTime - 1500) await endPhase(d, true);
    else await syncAlarms(d.state);
  } else if (alarm.name === 'tick') {
    await updateBadge(d.state);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const d = await chrome.storage.local.get(['settings', 'sites']);
  const init = {};
  if (!d.settings) init.settings = DEFAULT_SETTINGS;
  if (!d.sites) init.sites = DEFAULT_SITES;
  await chrome.storage.local.set(init);
  await recover();
});

chrome.runtime.onStartup.addListener(recover);
