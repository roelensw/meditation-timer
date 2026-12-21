const PRESETS = [10, 15, 20, 25, 30];
const COUNTDOWN_STEP = 5;
const MAX_COUNTDOWN = 60;
const MAX_BELLS = 10;
const DEFAULT_INSTRUCTION = 'Say your mantra';
const MAX_INSTRUCTION = 40;

const MIN_GAP = 1;
const MAX_GAP = 20;

// Five instruments used to open a sitting, each a real recording (see CREDITS.md).
// The MP3s are trimmed and loudness-matched, so one strike is one file playback.
const icon = (paths) => `<svg viewBox="0 0 32 32" aria-hidden="true">${paths}</svg>`;
const SOUNDS = {
  large: {
    label: 'Large', full: 'Large bowl', file: 'sounds/large-bowl.mp3',
    icon: icon('<path d="M2 12h28c0 8-6 14-14 14S2 20 2 12z"/><path d="M11 29h10"/>'),
  },
  small: {
    label: 'Small', full: 'Small bowl', file: 'sounds/small-bowl.mp3',
    icon: icon('<path d="M8 15h16c0 6-3.5 10-8 10s-8-4-8-10z"/><path d="M12 28h8"/>'),
  },
  crystal: {
    label: 'Crystal', full: 'Crystal bowl', file: 'sounds/crystal-bowl.mp3',
    icon: icon('<ellipse cx="16" cy="11" rx="11" ry="3"/><path d="M5 11v11c0 3 5 5 11 5s11-2 11-5V11"/><path d="M27 2v5M24.5 4.5h5"/>'),
  },
  rin: {
    label: 'Rin', full: 'Rin', file: 'sounds/rin.mp3',
    icon: icon('<path d="M6 10h20c0 6-4 10-10 10S6 16 6 10z"/><ellipse cx="16" cy="26" rx="12" ry="3"/><path d="M26 2l-6 6"/>'),
  },
  tingsha: {
    label: 'Tingsha', full: 'Tingsha', file: 'sounds/tingsha.mp3',
    icon: icon('<circle cx="9" cy="22" r="6.5"/><circle cx="23" cy="22" r="6.5"/><circle cx="9" cy="22" r="2"/><circle cx="23" cy="22" r="2"/><path d="M9 22C9 4 23 4 23 22"/>'),
  },
};
const DEFAULT_SOUND = 'large';

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
};

const settings = {
  minutes: store.get('minutes', 20),
  sound: store.get('sound', DEFAULT_SOUND),
  bells: store.get('bells', 3),
  countdown: store.get('countdown', 10),
  muted: store.get('muted', false) === true,
  instruction: store.get('instruction', DEFAULT_INSTRUCTION),
  gap: store.get('gap', 5),
};
if (!PRESETS.includes(settings.minutes)) settings.minutes = 20;
if (!SOUNDS[settings.sound]) settings.sound = DEFAULT_SOUND;
settings.bells = Math.min(Math.max(Math.round(settings.bells) || 3, 1), MAX_BELLS);
settings.gap = Math.min(Math.max(Math.round(settings.gap) || 5, MIN_GAP), MAX_GAP);
settings.countdown = Math.min(Math.max(Math.round(settings.countdown) || 0, 0), MAX_COUNTDOWN);
if (typeof settings.instruction !== 'string') settings.instruction = DEFAULT_INSTRUCTION;

// --- audio ---
let ctx;
async function unlockAudio() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  return ctx.state === 'running';
}

// Recordings are fetched up front (the service worker caches them anyway) and decoded
// once the AudioContext exists, so scheduled strikes start exactly `settings.gap` apart.
const soundData = {};
const soundBuffers = {};
function fetchSound(sound) {
  soundData[sound] ??= fetch(SOUNDS[sound].file).then((r) => {
    if (!r.ok) throw new Error(`${SOUNDS[sound].file}: HTTP ${r.status}`);
    return r.arrayBuffer();
  });
  return soundData[sound];
}
async function loadSound(sound) {
  soundBuffers[sound] ??= fetchSound(sound).then((data) => ctx.decodeAudioData(data));
  try {
    return await soundBuffers[sound];
  } catch (err) {
    // Allow a retry on the next attempt instead of caching the failure forever.
    delete soundData[sound];
    delete soundBuffers[sound];
    throw err;
  }
}
for (const sound of Object.keys(SOUNDS)) fetchSound(sound).catch(() => {});

let output;
function audioOutput() {
  if (output) return output;
  const compressor = ctx.createDynamicsCompressor();
  compressor.connect(ctx.destination);
  output = ctx.createGain();
  output.gain.value = .9;
  output.connect(compressor);
  return output;
}

async function playBells(sound, count) {
  if (settings.muted) return true;
  if (!await unlockAudio()) return false;
  let buffer;
  try {
    buffer = await loadSound(sound);
  } catch (err) {
    console.error('Could not load bell recording', err);
    $('audio-note').textContent = 'The bell recording could not be loaded.';
    return false;
  }
  const start = ctx.currentTime + .05;
  for (let i = 0; i < count; i++) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioOutput());
    source.start(start + i * settings.gap);
  }
  return true;
}

// --- setup UI ---
function choice(container, items, isSelected, onPick) {
  container.replaceChildren(...items.map(([value, label, top]) => {
    const b = document.createElement('button');
    if (top) {
      b.classList.add('tile');
      b.insertAdjacentHTML('afterbegin', top);
      const name = document.createElement('span');
      name.textContent = label;
      b.append(name);
    } else {
      b.textContent = label;
    }
    b.classList.toggle('selected', isSelected(value));
    b.addEventListener('click', () => { onPick(value); renderSetup(); });
    return b;
  }));
}

function renderSetup() {
  choice($('presets'), PRESETS.map((m) => [m, 'min', `<strong>${m}</strong>`]), (m) => m === settings.minutes, (m) => { settings.minutes = m; store.set('minutes', m); });
  choice($('sounds'), Object.entries(SOUNDS).map(([k, s]) => [k, s.label, s.icon]), (k) => k === settings.sound, (k) => { settings.sound = k; store.set('sound', k); });
  $('duration').textContent = `${settings.minutes} min`;
  $('sound-summary').classList.toggle('off', settings.muted);
  $('sound-name').textContent = settings.muted ? 'Off' : SOUNDS[settings.sound].full;
  $('mute').textContent = settings.muted ? 'Off' : 'On';
  $('mute').classList.toggle('selected', !settings.muted);
  $('mute').setAttribute('aria-pressed', !settings.muted);
  $('sounds').parentElement.classList.toggle('muted', settings.muted);
  $('bells-count').textContent = settings.bells;
  $('gap-count').textContent = `${settings.gap} s`;
  $('countdown-count').textContent = `${settings.countdown} s`;
}

function changeBells(delta) {
  settings.bells = Math.min(Math.max(settings.bells + delta, 1), MAX_BELLS);
  store.set('bells', settings.bells);
  renderSetup();
}
function changeGap(delta) {
  settings.gap = Math.min(Math.max(settings.gap + delta, MIN_GAP), MAX_GAP);
  store.set('gap', settings.gap);
  renderSetup();
}
$('gap-minus').addEventListener('click', () => changeGap(-1));
$('gap-plus').addEventListener('click', () => changeGap(1));

function changeCountdown(delta) {
  settings.countdown = Math.min(Math.max(settings.countdown + delta, 0), MAX_COUNTDOWN);
  store.set('countdown', settings.countdown);
  renderSetup();
}
$('countdown-minus').addEventListener('click', () => changeCountdown(-COUNTDOWN_STEP));
$('countdown-plus').addEventListener('click', () => changeCountdown(COUNTDOWN_STEP));
$('bells-minus').addEventListener('click', () => changeBells(-1));
$('bells-plus').addEventListener('click', () => changeBells(1));
$('mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  store.set('muted', settings.muted);
  $('audio-note').textContent = '';
  renderSetup();
});
async function preview(count) {
  if (settings.muted) { $('audio-note').textContent = 'Sound is off.'; return; }
  const ok = await playBells(settings.sound, count);
  $('audio-note').textContent = ok ? '' : 'Audio is blocked by the browser. Check the volume and the mute/silent switch.';
}
$('preview').addEventListener('click', () => preview(1));

// --- session ---
let timer = null;
let paused = false;
let togglePause = null;
let wakeLock = null;

async function holdScreen() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
function releaseScreen() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && timer) holdScreen();
});

function formatTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function setPaused(value) {
  paused = value;
  $('pause').querySelector('span').textContent = value ? 'Resume' : 'Pause';
  $('session').classList.toggle('paused', value);
}

// The completion view reuses the session screen: the ring stays full around the tree.
function showComplete(complete) {
  if (complete) { shownQuotes.clear(); showQuote(); }
  for (const id of ['tree', 'thanks', 'quote', 'close']) $(id).hidden = !complete;
  for (const id of ['phase', 'time', 'pause', 'cancel']) $(id).hidden = complete;
}

// Each quote appears once per completion screen, until all have been shown.
const shownQuotes = new Set();

function showQuote() {
  if (shownQuotes.size >= QUOTES.length) shownQuotes.clear();
  let i;
  do { i = Math.floor(Math.random() * QUOTES.length); } while (shownQuotes.has(i));
  shownQuotes.add(i);
  [$('quote-author').textContent, $('quote-text').textContent] = QUOTES[i];
}

function show(running) {
  $('setup').hidden = running;
  $('session').hidden = !running;
}

function startSession() {
  showComplete(false);
  $('ring').style.strokeDashoffset = 100;
  setPaused(false);
  if (!settings.muted) unlockAudio().then((ok) => { if (ok) loadSound(settings.sound).catch(() => {}); });
  holdScreen();
  show(true);

  // Deadlines are absolute timestamps, so the display stays correct after the app was in the background.
  let countdownEnd = Date.now() + settings.countdown * 1000;
  let sessionEnd = countdownEnd + settings.minutes * 60 * 1000;
  let startBellsPlayed = false;
  let pausedAt = 0;

  const update = () => {
    const now = Date.now();
    if (now < countdownEnd) {
      const left = Math.ceil((countdownEnd - now) / 1000);
      $('phase').textContent = 'Settle in';
      $('time').textContent = left;
    } else if (now < sessionEnd) {
      if (!startBellsPlayed) { startBellsPlayed = true; playBells(settings.sound, settings.bells); }
      $('phase').textContent = settings.instruction.trim() || DEFAULT_INSTRUCTION;
      $('time').textContent = formatTime(Math.ceil((sessionEnd - now) / 1000));
      $('ring').style.strokeDashoffset = 100 - 100 * (now - countdownEnd) / (sessionEnd - countdownEnd);
    } else {
      finish();
    }
  };

  const finish = () => {
    endTimer();
    $('ring').style.strokeDashoffset = 0;
    showComplete(true);
    playBells(settings.sound, settings.bells);
  };

  // Pausing suspends the audio clock too, so bells that are still scheduled wait with the timer.
  togglePause = () => {
    if (!paused) {
      pausedAt = Date.now();
      setPaused(true);
      $('phase').textContent = 'Paused';
      ctx?.suspend().catch(() => {});
    } else {
      const away = Date.now() - pausedAt;
      countdownEnd += away;
      sessionEnd += away;
      setPaused(false);
      ctx?.resume().catch(() => {});
      update();
    }
  };

  timer = setInterval(() => { if (!paused) update(); }, 250);
  update();
}

function endTimer() {
  clearInterval(timer);
  timer = null;
  togglePause = null;
  if (paused) {
    // Drop the suspended context so its pending bells don't ring at the next playback.
    ctx?.close().catch(() => {});
    ctx = output = undefined;
    setPaused(false);
  }
  releaseScreen();
}

function stopSession() {
  endTimer();
  show(false);
}

$('settings-toggle').addEventListener('click', () => {
  const open = $('options').hidden;
  $('options').hidden = !open;
  $('settings-toggle').setAttribute('aria-expanded', open);
});

$('start').addEventListener('click', startSession);
$('pause').addEventListener('click', () => togglePause?.());
$('cancel').addEventListener('click', () => { endTimer(); showComplete(true); });
$('close').addEventListener('click', stopSession);
$('quote-next').addEventListener('click', (e) => {
  showQuote();
  e.currentTarget.classList.toggle('spin');
});

$('instruction').maxLength = MAX_INSTRUCTION;
$('instruction').placeholder = DEFAULT_INSTRUCTION;
$('instruction').value = settings.instruction;
$('instruction').addEventListener('input', (e) => {
  settings.instruction = e.target.value;
  store.set('instruction', settings.instruction);
});

renderSetup();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
