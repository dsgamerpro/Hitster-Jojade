import { parseCard, parseSongsCsv, extractSpotifyId, parseTime, formatTime, spotifyTrackUrl, sleep } from './common.js?v=3';
import * as sp from './spotify.js?v=3';
import { Scanner, decodeImageFile } from './scanner.js?v=3';

const $ = (s) => document.querySelector(s);
const el = {
  turntable: $('#turntable'),
  vinyl: $('#vinyl'),
  labelText: $('#labelText'),
  status: $('#status'),
  time: $('#time'),
  controls: $('#controls'),
  btnRestart: $('#btnRestart'),
  btnReveal: $('#btnReveal'),
  reveal: $('#reveal'),
  alert: $('#alert'),
  alertText: $('#alertText'),
  alertLink: $('#alertLink'),
  alertRetry: $('#alertRetry'),
  alertDevices: $('#alertDevices'),
  btnScan: $('#btnScan'),
  btnScanText: $('#btnScanText'),
  scanner: $('#scanner'),
  camera: $('#camera'),
  scanHint: $('#scanHint'),
  btnTorch: $('#btnTorch'),
  btnCloseScan: $('#btnCloseScan'),
  photoInput: $('#photoInput'),
  manualForm: $('#manualForm'),
  manualInput: $('#manualInput'),
  toast: $('#toast'),
  spOpen: $('#spOpen'),
  spOpenText: $('#spOpenText'),
};

// ---------------------------------------------------------------- Einstellungen

const SETTINGS_KEY = 'jojade.settings';
// playMode: 'app' = Song in der Spotify-App öffnen (ohne Einrichtung),
//           'direct' = Song direkt hier abspielen, Titel bleibt geheim (Premium + Client ID)
const settings = { playMode: 'app', startMode: 'card', stopAfter: 0, autoplay: true, device: 'browser' };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* egal */ }
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const directMode = () => settings.playMode === 'direct';

const IS_ANDROID = /Android/i.test(navigator.userAgent);
const IS_MOBILE = IS_ANDROID || /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// ---------------------------------------------------------------- Songliste (songs.csv)
// Optional: Steht eine Kartennummer in songs.csv, gilt der Spotify-Link dort. So lassen sich
// Songs austauschen, ohne die Karte neu zu drucken.

let songListPromise = null;
function getSongList() {
  if (!songListPromise) {
    songListPromise = fetch('songs.csv', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.text() : ''))
      .then(parseSongsCsv)
      .catch(() => []);
  }
  return songListPromise;
}

async function resolveCard(card) {
  const list = await getSongList();
  let entry = null;
  if (card.k) entry = list.find((s) => String(parseInt(s.nr, 10)) === card.k) || null;
  if (!entry && card.sp) entry = list.find((s) => extractSpotifyId(s.spotify) === card.sp) || null;

  let id = card.sp;
  let s = card.s;
  const listId = entry ? extractSpotifyId(entry.spotify) : null;
  if (listId && listId !== card.sp) { id = listId; s = parseTime(entry.start); }
  else if (entry && String(entry.start || '').trim() !== '') s = parseTime(entry.start);
  return { k: card.k, sp: id, s, info: entry };
}

// ---------------------------------------------------------------- Wiedergabe

let current = null; // { k, sp, s, info, startPos }
let view = 'idle';
let target = null; // { type: 'sdk' | 'remote', id, name }
let sdkDeviceId = null;
let hasPlayed = false;
let activeTrackId = null;
let lastState = null;
let ignoreUntil = 0;
let playToken = 0;
let pollTimer = 0;
let tickTimer = 0;
let watchTimer = 0;
let playedMs = 0;
let playingSince = 0;
let limitOff = false;
let timeUp = false;

const sdkHandlers = {
  name: 'Jojade',
  onState: (s) => {
    if (target && target.type === 'sdk' && current && s) applyState(normalizeSdk(s));
  },
  onAutoplayFailed: () => {
    if (current && target && target.type === 'sdk') setView('tap');
  },
};

function startSdk() {
  return sp.initSdk(sdkHandlers).then((id) => { sdkDeviceId = id; return id; });
}

async function getDevices() {
  const r = await sp.api('/me/player/devices');
  return ((r && r.devices) || []).filter((d) => d.id);
}

class PlaybackError extends Error {
  constructor(message, { devices = false } = {}) { super(message); this.devices = devices; }
}

async function resolveTarget() {
  const pref = settings.device;
  if (!pref || pref === 'browser') {
    try {
      const id = await startSdk();
      return { type: 'sdk', id, name: 'Dieses Handy' };
    } catch (e) {
      const list = await getDevices().catch(() => []);
      const d = list.find((x) => x.is_active && x.id !== sdkDeviceId) || list.find((x) => !x.is_restricted && x.id !== sdkDeviceId);
      if (d) {
        toast(`Spiele auf „${d.name}“`);
        return { type: 'remote', id: d.id, name: d.name };
      }
      throw new PlaybackError(`${e.message} Öffne die Spotify-App und wähl sie unter „Gerät wählen“ aus.`, { devices: true });
    }
  }
  const list = await getDevices();
  const d = list.find((x) => x.id === pref.id) || list.find((x) => x.name === pref.name);
  if (!d) throw new PlaybackError(`„${pref.name}“ ist gerade nicht erreichbar. Öffne Spotify auf dem Gerät oder wähl ein anderes.`, { devices: true });
  if (d.id !== pref.id) { settings.device = { id: d.id, name: d.name }; saveSettings(); }
  return { type: 'remote', id: d.id, name: d.name };
}

async function playTrack(t, trackId, posMs) {
  for (let i = 0; ; i++) {
    try {
      await sp.api('/me/player/play', {
        method: 'PUT',
        query: { device_id: t.id },
        body: { uris: ['spotify:track:' + trackId], position_ms: Math.max(0, Math.floor(posMs)) },
      });
      return;
    } catch (e) {
      // Ein frisch gestarteter Browser-Player ist bei Spotify manchmal erst nach einer Sekunde bekannt.
      if (e.status === 404 && i < 2) { await sleep(1200); continue; }
      throw e;
    }
  }
}

async function startPlayback() {
  if (!current) return;
  const token = ++playToken;
  hideAlert();
  setView('loading');
  stopPolling();
  try {
    target = await resolveTarget();
    if (token !== playToken) return;
    let posMs = (current.startPos || 0) * 1000;
    if (settings.startMode === 'random') {
      const tr = await sp.getTrack(current.sp).catch(() => null);
      const d = (tr && tr.duration_ms) || 0;
      if (d > 45000) posMs = Math.floor(d * (0.15 + Math.random() * 0.45));
    }
    hasPlayed = false;
    activeTrackId = null;
    await playTrack(target, current.sp, posMs);
    if (token !== playToken) return;
    startPolling();
    armWatch();
  } catch (e) {
    if (token !== playToken) return;
    handlePlaybackError(e);
  }
}

function handlePlaybackError(e) {
  stopPolling();
  clearTimeout(watchTimer);
  releaseWakeLock();
  const msg = e instanceof PlaybackError ? e.message : sp.explainError(e);
  if (e.status === 401 && !sp.isLoggedIn()) refreshMain();
  showAlert(msg, {
    retry: !!current,
    devices: (e instanceof PlaybackError && e.devices) || e.status === 404,
    link: current && current.sp,
  });
  setView(current ? 'error' : 'idle');
}

/** Läuft nach ein paar Sekunden noch nichts, braucht das Handy einen Tipp (Autoplay-Sperre). */
function armWatch(ms = 6000) {
  clearTimeout(watchTimer);
  watchTimer = setTimeout(() => {
    if (!current || hasPlayed || view === 'error') return;
    if (target && target.type === 'sdk') setView('tap');
    else showAlert(`Spotify startet nicht auf „${target ? target.name : 'dem Gerät'}“. Ist Spotify dort geöffnet?`, { retry: true, devices: true });
  }, ms);
}

function normalizeSdk(s) {
  const tr = s.track_window && s.track_window.current_track;
  return { playing: !s.paused, position: s.position || 0, duration: s.duration || 0, trackId: tr ? tr.id : null };
}

async function readState() {
  if (target.type === 'sdk' && sp.sdkPlayer) {
    const s = await sp.sdkPlayer.getCurrentState();
    return s ? normalizeSdk(s) : { playing: false, position: lastState ? lastState.position : 0, duration: 0, trackId: null };
  }
  const s = await sp.api('/me/player');
  if (!s) return { playing: false, position: lastState ? lastState.position : 0, duration: 0, trackId: null };
  if (s.device && s.device.id && s.device.id !== target.id) {
    return { playing: false, position: s.progress_ms || 0, duration: 0, trackId: null, elsewhere: true };
  }
  return {
    playing: !!s.is_playing,
    position: s.progress_ms || 0,
    duration: (s.item && s.item.duration_ms) || 0,
    trackId: (s.item && s.item.id) || null,
  };
}

function applyState(st) {
  st.at = performance.now();
  lastState = st;
  if (performance.now() < ignoreUntil) return;
  if (st.playing) {
    if (!hasPlayed) {
      hasPlayed = true;
      activeTrackId = st.trackId;
      clearTimeout(watchTimer);
      hideAlert();
    } else if (activeTrackId && st.trackId && st.trackId !== activeTrackId) {
      // Spotify ist von selbst zum nächsten Song gesprungen
      pausePlayback('ended');
      return;
    }
    if (!playingSince) playingSince = performance.now();
    if (view !== 'playing') setView('playing');
  } else {
    accumulate();
    if (hasPlayed && view === 'playing') {
      const atEnd = st.position === 0 || (st.duration && st.position >= st.duration - 1500);
      setView(timeUp ? 'timeup' : atEnd ? 'ended' : 'paused');
    }
  }
}

function startPolling() {
  stopPolling();
  pollOnce();
}
function stopPolling() { clearTimeout(pollTimer); }
async function pollOnce() {
  clearTimeout(pollTimer);
  if (!current || !target) return;
  try {
    const st = await readState();
    if (st) applyState(st);
  } catch (e) {
    if (e.status === 401 && !sp.isLoggedIn()) { handlePlaybackError(e); return; }
  }
  let interval = target.type === 'sdk' ? 1000 : 2000;
  if (view !== 'playing' && view !== 'loading') interval = 4000;
  if (document.visibilityState !== 'visible') interval = 6000;
  pollTimer = setTimeout(pollOnce, interval);
}

function accumulate() {
  if (playingSince) playedMs += performance.now() - playingSince;
  playingSince = 0;
}

function startTick() {
  clearInterval(tickTimer);
  tickTimer = setInterval(() => {
    if (lastState) {
      const pos = lastState.position + (view === 'playing' && lastState.playing ? performance.now() - lastState.at : 0);
      el.time.textContent = formatTime(pos / 1000);
    }
    if (view === 'playing' && settings.stopAfter > 0 && !limitOff && playingSince) {
      if (playedMs + (performance.now() - playingSince) >= settings.stopAfter * 1000) {
        timeUp = true;
        pausePlayback('timeup');
      }
    }
  }, 250);
}

async function pausePlayback(nextView = 'paused') {
  if (!target) return;
  ignoreUntil = performance.now() + 1800;
  accumulate();
  setView(nextView);
  releaseWakeLock();
  try {
    if (target.type === 'sdk' && sp.sdkPlayer) await sp.sdkPlayer.pause();
    else await sp.api('/me/player/pause', { method: 'PUT', query: { device_id: target.id } });
  } catch (e) {
    if (e.status && e.status !== 403) handlePlaybackError(e);
  }
}

async function resumePlayback() {
  if (!target) { startPlayback(); return; }
  ignoreUntil = performance.now() + 1800;
  if (!playingSince) playingSince = performance.now();
  setView('playing');
  try {
    if (target.type === 'sdk' && sp.sdkPlayer && (await sp.sdkPlayer.getCurrentState())) {
      await sp.sdkPlayer.resume();
    } else if (target.type === 'sdk') {
      await playTrack(target, current.sp, lastState ? lastState.position : current.startPos * 1000);
    } else {
      await sp.api('/me/player/play', { method: 'PUT', query: { device_id: target.id } });
    }
    if (!hasPlayed) armWatch();
    if (!pollTimer || view === 'playing') startPolling();
  } catch (e) {
    if (e.status !== 403) handlePlaybackError(e);
  }
}

async function restart() {
  if (!current) return;
  sp.activateSdkElement();
  hideReveal();
  playedMs = 0; playingSince = 0; timeUp = false; limitOff = false;
  if (!target) { startPlayback(); return; }
  ignoreUntil = performance.now() + 1800;
  setView('playing');
  playingSince = performance.now();
  try {
    await playTrack(target, current.sp, current.startPos * 1000);
    lastState = { playing: true, position: current.startPos * 1000, duration: 0, trackId: activeTrackId, at: performance.now() };
    startPolling();
  } catch (e) {
    handlePlaybackError(e);
  }
}

// ---------------------------------------------------------------- Spotify-App-Modus
// Der Song wird in der Spotify-App geöffnet. Webseiten dürfen andere Apps nur nach einem
// Tipp öffnen, deshalb gibt es den grünen Knopf. Auf Android klappt es oft auch von selbst,
// wenn der Scan kurz nach dem Tipp auf „Karte scannen“ fertig ist.

let openedAt = 0;

function prepareSpotifyLink() {
  el.spOpen.href = spotifyTrackUrl(current.sp);
  if (IS_MOBILE) { el.spOpen.removeAttribute('target'); el.spOpen.removeAttribute('rel'); }
  else { el.spOpen.target = '_blank'; el.spOpen.rel = 'noopener'; }
}

function tryAutoOpen() {
  if (!IS_ANDROID || !current) return;
  openedAt = Date.now();
  // Intent-Link: Wird er blockiert, bleibt die Seite einfach stehen und der Knopf hilft.
  location.href = `intent://track/${current.sp}#Intent;scheme=spotify;package=com.spotify.music;end`;
}

el.spOpen.addEventListener('click', () => {
  openedAt = Date.now();
  setTimeout(() => { if (current && view === 'spotify') setView('external'); }, 400);
});

document.addEventListener('visibilitychange', () => {
  // Seite wurde kurz nach dem Öffnen verlassen → Spotify ist aufgegangen
  if (document.visibilityState === 'hidden' && view === 'spotify' && Date.now() - openedAt < 4000) setView('external');
});

async function onVinylClick() {
  sp.activateSdkElement();
  if (!directMode()) {
    if (!current) startScan();
    else el.spOpen.click();
    return;
  }
  if (!sp.isConfigured() || !sp.isLoggedIn()) { mainAction(); return; }
  if (!current) { startScan(); return; }
  switch (view) {
    case 'loading': return;
    case 'error':
    case 'ready': startPlayback(); return;
    case 'playing': pausePlayback(); return;
    case 'ended': restart(); return;
    default:
      if (timeUp) { timeUp = false; limitOff = true; }
      resumePlayback();
  }
}

async function loadCard(raw) {
  hideAlert();
  hideReveal();
  if (!directMode()) {
    const card = await resolveCard(raw);
    if (!card.sp) {
      showAlert(`Karte Nr. ${card.k} steht nicht in songs.csv und enthält keinen Spotify-Link.`);
      return;
    }
    stopPolling();
    target = null;
    current = { ...card, startPos: 0 };
    prepareSpotifyLink();
    setView('spotify');
    tryAutoOpen();
    return;
  }
  if (!sp.isConfigured() || !sp.isLoggedIn()) {
    localStorage.setItem('jojade.pendingCard', JSON.stringify(raw));
    refreshMain();
    showAlert('Verbinde zuerst Spotify. Danach geht es mit dieser Karte weiter.');
    return;
  }
  if (current && view === 'playing') pausePlayback();
  const card = await resolveCard(raw);
  if (!card.sp) {
    showAlert(`Karte Nr. ${card.k} steht nicht in songs.csv und enthält keinen Spotify-Link.`);
    return;
  }
  current = { ...card, startPos: settings.startMode === 'card' ? card.s : 0 };
  playedMs = 0; playingSince = 0; limitOff = false; timeUp = false; lastState = null;
  hasPlayed = false; activeTrackId = null;
  el.time.textContent = '';
  if (settings.autoplay) startPlayback();
  else { target = null; setView('ready'); }
}

// ---------------------------------------------------------------- Anzeige

const VIEWS = {
  idle: { status: 'Scanne die erste Karte', label: 'Jojade', aria: 'Karte scannen' },
  loading: { status: 'Song wird geladen …', label: '· · ·', aria: 'Song wird geladen' },
  ready: { status: 'Tippe auf die Platte zum Abspielen', label: 'Bereit', aria: 'Abspielen' },
  tap: { status: 'Tippe auf die Platte zum Abspielen', label: 'Tippen', aria: 'Abspielen' },
  playing: { status: 'Läuft – welches Jahr?', label: '♪', aria: 'Pause' },
  paused: { status: 'Pause – tippe auf die Platte', label: 'Pause', aria: 'Weiter abspielen' },
  timeup: { status: 'Zeit um! Tippe zum Weiterhören', label: 'Stopp', aria: 'Weiter abspielen' },
  ended: { status: 'Song zu Ende', label: 'Ende', aria: 'Nochmal abspielen' },
  error: { status: 'Das hat nicht geklappt', label: '!', aria: 'Nochmal versuchen' },
  spotify: { status: 'Tippe – der Song startet in Spotify', label: 'Spotify', aria: 'In Spotify abspielen' },
  external: { status: 'Läuft in Spotify – Handy umdrehen!', label: '♪', aria: 'Nochmal in Spotify öffnen' },
};
const STATE_CLASS = { ready: 'tap', spotify: 'tap', external: 'playing' };

function setView(v) {
  view = v;
  const cfg = VIEWS[v];
  el.turntable.dataset.state = STATE_CLASS[v] || v;
  let status = cfg.status;
  if (v === 'idle' && directMode() && !sp.isConfigured()) status = 'Spotify ist noch nicht eingerichtet';
  else if (v === 'idle' && directMode() && !sp.isLoggedIn()) status = 'Verbinde dein Spotify-Konto';
  else if (v === 'playing' && target && target.type === 'remote') status = `Läuft auf „${target.name}“`;
  el.status.textContent = status;
  el.labelText.textContent = (v === 'playing' || v === 'external') && current && current.k ? 'Nr. ' + current.k : cfg.label;
  el.vinyl.setAttribute('aria-label', cfg.aria);
  const appView = v === 'spotify' || v === 'external';
  el.spOpen.hidden = !appView;
  el.spOpen.classList.toggle('secondary', v === 'external');
  el.spOpenText.textContent = v === 'external' ? 'Nochmal in Spotify öffnen' : 'In Spotify abspielen';
  el.btnRestart.hidden = appView;
  const info = current && current.info;
  if (appView) el.controls.hidden = !(info && (info.titel || info.interpret || info.jahr));
  else el.controls.hidden = !current || ['idle', 'loading', 'tap', 'ready', 'error'].includes(v);
  if (v === 'playing') { startTick(); requestWakeLock(); }
  else if (v !== 'loading') clearInterval(tickTimer);
  refreshMain();
}

/** Hauptknopf unten: Einrichten → Verbinden → Scannen */
function refreshMain() {
  if (directMode() && !sp.isConfigured()) el.btnScanText.textContent = 'Spotify einrichten';
  else if (directMode() && !sp.isLoggedIn()) el.btnScanText.textContent = 'Mit Spotify verbinden';
  else el.btnScanText.textContent = current ? 'Nächste Karte' : 'Karte scannen';
}

function mainAction() {
  sp.activateSdkElement();
  if (directMode() && !sp.isConfigured()) { openSheet('settings', { setup: true }); return; }
  if (directMode() && !sp.isLoggedIn()) { sp.login().catch((e) => showAlert(e.message)); return; }
  startScan();
}

let revealArmed = false;
let revealTimer = 0;
function onRevealClick() {
  const label = el.btnReveal.querySelector('span');
  if (!revealArmed) {
    revealArmed = true;
    el.btnReveal.classList.add('armed');
    label.textContent = 'Sicher? Nochmal tippen';
    revealTimer = setTimeout(resetRevealButton, 3500);
    return;
  }
  resetRevealButton();
  showReveal();
}
function resetRevealButton() {
  clearTimeout(revealTimer);
  revealArmed = false;
  el.btnReveal.classList.remove('armed');
  el.btnReveal.querySelector('span').textContent = 'Lösung';
}

async function showReveal() {
  if (!current) return;
  const info = current.info;
  let artist = (info && info.interpret) || '';
  let title = (info && info.titel) || '';
  let year = (info && info.jahr) || '';
  let note = '';
  if (!artist || !title || !year) {
    try {
      const tr = await sp.getTrack(current.sp);
      title = title || tr.name;
      artist = artist || tr.artists.map((a) => a.name).join(', ');
      if (!year) { year = sp.yearOf(tr); note = 'Jahr laut Spotify-Album – das Original kann älter sein.'; }
    } catch { note = 'Songdaten konnten nicht geladen werden.'; }
  }
  $('#revealArtist').textContent = artist;
  $('#revealYear').textContent = year || '????';
  $('#revealTitle').textContent = title;
  $('#revealNote').textContent = note;
  el.reveal.hidden = false;
}
function hideReveal() { el.reveal.hidden = true; resetRevealButton(); }

function showAlert(text, { retry = false, devices = false, link = null } = {}) {
  el.alertText.textContent = text;
  el.alertRetry.hidden = !retry;
  el.alertDevices.hidden = !devices || !sp.isLoggedIn();
  if (link) {
    el.alertLink.href = spotifyTrackUrl(link);
    el.alertLink.hidden = false;
  } else el.alertLink.hidden = true;
  el.alert.hidden = false;
}
function hideAlert() { el.alert.hidden = true; }

let toastTimer = 0;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2800);
}

// ---------------------------------------------------------------- Bildschirm anlassen

let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* nicht unterstützt */ }
}
function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (view === 'playing') requestWakeLock();
    if (current && target) startPolling();
  }
});

// ---------------------------------------------------------------- Scanner

const scanner = new Scanner(el.camera, { onCode: handleCode });
let lastBad = { text: '', at: 0 };
let torchOn = false;

const CARD_ERRORS = {
  original: 'Das ist eine Karte aus dem gekauften Spiel. Diese App spielt nur eigene Karten.',
  youtube: 'Das ist ein YouTube-Link. Diese App spielt Spotify-Links.',
  shortlink: 'Kurzlinks (spotify.link) gehen nicht. Nimm den vollen Link „open.spotify.com/track/…“.',
  playlist: 'Das ist eine Playlist. Jede Karte braucht einen einzelnen Song.',
  unknown: 'Das ist kein Song-Code.',
};

function setScanHint(text, warn = false) {
  el.scanHint.textContent = text;
  el.scanHint.classList.toggle('warn', warn);
}

function cameraErrorText(e) {
  switch (e && e.name) {
    case 'NotAllowedError': return 'Kamera nicht erlaubt. Erlaube sie in den Browser-Einstellungen oder nutze „Foto wählen“.';
    case 'NotFoundError': return 'Keine Kamera gefunden. Nutze „Foto wählen“.';
    case 'NotReadableError': return 'Die Kamera wird gerade von einer anderen App benutzt.';
    case 'InsecureContext': return e.message;
    default: return 'Kamera konnte nicht starten. Nutze „Foto wählen“.';
  }
}

async function startScan() {
  if (!el.scanner.hidden) return;
  if (directMode() && sp.isLoggedIn() && (settings.device === 'browser' || !settings.device)) startSdk().catch(() => {});
  if (current && view === 'playing') pausePlayback();
  el.scanner.hidden = false;
  history.pushState({ scanner: true }, '');
  setScanHint('Kamera wird gestartet …');
  try {
    await scanner.start();
    if (el.scanner.hidden) { scanner.stop(); return; }
    el.btnTorch.hidden = !scanner.torchSupported;
    setScanHint('QR-Code der Karte in den Rahmen halten');
  } catch (e) {
    setScanHint(cameraErrorText(e), true);
  }
}

function closeScan(fromPopState = false) {
  if (el.scanner.hidden) return;
  scanner.stop();
  torchOn = false;
  el.btnTorch.classList.remove('on');
  el.scanner.hidden = true;
  el.manualInput.value = '';
  if (!fromPopState && history.state && history.state.scanner) history.back();
}

function handleCode(text) {
  const card = parseCard(text);
  if (card.error) {
    const now = Date.now();
    if (text !== lastBad.text || now - lastBad.at > 3000) {
      setScanHint(CARD_ERRORS[card.error], true);
      navigator.vibrate?.(30);
    }
    lastBad = { text, at: now };
    return false;
  }
  navigator.vibrate?.(60);
  closeScan();
  loadCard(card);
  return true;
}

el.btnScan.addEventListener('click', mainAction);
el.btnCloseScan.addEventListener('click', () => closeScan());
window.addEventListener('popstate', () => closeScan(true));
el.btnTorch.addEventListener('click', async () => {
  torchOn = !torchOn;
  el.btnTorch.classList.toggle('on', torchOn);
  await scanner.setTorch(torchOn);
});
el.photoInput.addEventListener('change', async () => {
  const file = el.photoInput.files && el.photoInput.files[0];
  el.photoInput.value = '';
  if (!file) return;
  setScanHint('Foto wird gelesen …');
  try {
    const text = await decodeImageFile(file);
    if (!text) setScanHint('Auf dem Foto wurde kein QR-Code gefunden.', true);
    else handleCode(text);
  } catch {
    setScanHint('Das Foto konnte nicht gelesen werden.', true);
  }
});
el.manualForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sp.activateSdkElement();
  const v = el.manualInput.value.trim();
  if (v) handleCode(v);
});

// ---------------------------------------------------------------- Bedienung

el.vinyl.addEventListener('click', onVinylClick);
el.btnRestart.addEventListener('click', restart);
el.btnReveal.addEventListener('click', onRevealClick);
el.alertRetry.addEventListener('click', () => { sp.activateSdkElement(); hideAlert(); startPlayback(); });
el.alertDevices.addEventListener('click', () => openSheet('settings', { devices: true }));

// Karte direkt per Link geöffnet (QR-Code mit der normalen Kamera-App gescannt)
function cardFromLocation() {
  if (!location.hash || location.hash.length < 3) return;
  const card = parseCard(location.href);
  history.replaceState(null, '', location.pathname + location.search);
  if (!card.error) loadCard(card);
}
window.addEventListener('hashchange', cardFromLocation);

// ---------------------------------------------------------------- Sheets

const sheets = {
  rules: $('#sheet-rules'),
  settings: $('#sheet-settings'),
  players: $('#sheet-players'),
};
function openSheet(name, opts = {}) {
  const d = sheets[name];
  if (name === 'settings') renderSpotifySection(opts);
  if (name === 'players') renderPlayers();
  if (!d.open) d.showModal();
}
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openSheet(b.dataset.open)));
Object.values(sheets).forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
});

function syncSettingsForm() {
  const f = sheets.settings;
  f.querySelector(`input[name=playMode][value="${directMode() ? 'direct' : 'app'}"]`).checked = true;
  $('#spBox').hidden = !directMode();
  $('#directOpts').hidden = !directMode();
  f.querySelector(`input[name=startMode][value="${settings.startMode}"]`).checked = true;
  const stop = f.querySelector(`input[name=stopAfter][value="${settings.stopAfter}"]`);
  if (stop) stop.checked = true;
  f.querySelector('input[name=autoplay]').checked = !!settings.autoplay;
}
sheets.settings.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'playMode') {
    if (directMode() && current && view === 'playing') pausePlayback();
    settings.playMode = t.value;
    saveSettings();
    renderSpotifySection();
    if (!current) setView('idle');
    else if (directMode()) { target = null; setView('ready'); }
    else { stopPolling(); target = null; prepareSpotifyLink(); setView('spotify'); }
    if (directMode() && sp.isLoggedIn()) { loadProfile(); if (settings.device === 'browser' || !settings.device) startSdk().catch(() => {}); }
    return;
  }
  if (t.name === 'startMode') settings.startMode = t.value;
  else if (t.name === 'stopAfter') settings.stopAfter = parseInt(t.value, 10) || 0;
  else if (t.name === 'autoplay') settings.autoplay = t.checked;
  else if (t.name === 'device') {
    settings.device = t.value === 'browser' ? 'browser' : { id: t.value, name: t.dataset.name };
    if (current) toast('Gilt ab dem nächsten Song.');
  } else return;
  saveSettings();
});

// ---------------------------------------------------------------- Spotify-Bereich in den Einstellungen

let profile = null;
let deviceCache = [];
const spEl = {
  status: $('#spStatus'),
  connect: $('#spConnect'),
  deviceField: $('#deviceField'),
  deviceList: $('#deviceList'),
  btnDevices: $('#btnDevices'),
  setup: $('#setupBox'),
  redirect: $('#redirectUri'),
  copyRedirect: $('#copyRedirect'),
  clientId: $('#clientIdInput'),
  saveClientId: $('#saveClientId'),
};

const DEVICE_TYPES = { Smartphone: 'Handy', Computer: 'Computer', Speaker: 'Lautsprecher', TV: 'Fernseher', Tablet: 'Tablet', CastAudio: 'Cast-Lautsprecher', CastVideo: 'Chromecast', AVR: 'Receiver', STB: 'TV-Box', GameConsole: 'Spielkonsole', Automobile: 'Auto' };

async function loadProfile() {
  try {
    profile = await sp.api('/me');
  } catch (e) {
    profile = null;
    if (e.status === 403) showAlert(sp.explainError(e));
    else if (e.status === 401 && !sp.isLoggedIn()) { refreshMain(); setView(view); }
  }
  return profile;
}

function renderSpotifySection(opts = {}) {
  syncSettingsForm();
  spEl.redirect.textContent = sp.redirectUri();
  spEl.clientId.value = sp.getClientId();
  if (!sp.isConfigured()) {
    spEl.status.textContent = 'Noch nicht eingerichtet';
    spEl.connect.textContent = 'Einrichten';
    spEl.deviceField.hidden = true;
    spEl.setup.open = true;
  } else if (!sp.isLoggedIn()) {
    spEl.status.textContent = 'Nicht verbunden';
    spEl.connect.textContent = 'Verbinden';
    spEl.deviceField.hidden = true;
    spEl.setup.open = !!opts.setup;
  } else {
    spEl.status.textContent = profile && profile.display_name ? `Verbunden als ${profile.display_name}` : 'Verbunden';
    spEl.connect.textContent = 'Abmelden';
    spEl.deviceField.hidden = false;
    spEl.setup.open = false;
    renderDevices();
    refreshDevices();
  }
  if (opts.devices && !spEl.deviceField.hidden) setTimeout(() => spEl.deviceField.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
}

function renderDevices() {
  const pref = settings.device;
  const prefId = pref && pref !== 'browser' ? pref.id : 'browser';
  const rows = [{ id: 'browser', name: 'Dieses Handy (Browser)', sub: sp.sdkProblem || 'Spotify spielt direkt in dieser App' }];
  for (const d of deviceCache) {
    if (d.id === sdkDeviceId) continue;
    rows.push({ id: d.id, name: d.name, sub: (DEVICE_TYPES[d.type] || d.type) + (d.is_active ? ' · gerade aktiv' : '') });
  }
  if (prefId !== 'browser' && !rows.some((r) => r.id === prefId)) {
    rows.push({ id: prefId, name: pref.name, sub: 'gerade nicht erreichbar' });
  }
  spEl.deviceList.innerHTML = '';
  for (const r of rows) {
    const label = document.createElement('label');
    label.className = 'device';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'device';
    input.value = r.id;
    input.dataset.name = r.name;
    input.checked = r.id === prefId;
    const span = document.createElement('span');
    span.innerHTML = '<b></b><br><small></small>';
    span.querySelector('b').textContent = r.name;
    span.querySelector('small').textContent = r.sub;
    label.append(input, span);
    spEl.deviceList.append(label);
  }
}

async function refreshDevices() {
  spEl.btnDevices.disabled = true;
  spEl.btnDevices.textContent = 'Suche …';
  try {
    if (!profile) await loadProfile();
    if (profile) spEl.status.textContent = `Verbunden als ${profile.display_name || profile.id}`;
    deviceCache = await getDevices();
  } catch (e) {
    toast(sp.explainError(e));
  }
  spEl.btnDevices.disabled = false;
  spEl.btnDevices.textContent = 'Geräte suchen';
  renderDevices();
}

spEl.btnDevices.addEventListener('click', refreshDevices);
spEl.connect.addEventListener('click', () => {
  if (!sp.isConfigured()) { spEl.setup.open = true; spEl.clientId.focus(); return; }
  if (!sp.isLoggedIn()) { sp.login().catch((e) => toast(e.message)); return; }
  if (confirm('Von Spotify abmelden?')) {
    sp.logout();
    if (sp.sdkPlayer) sp.sdkPlayer.disconnect();
    profile = null;
    location.reload();
  }
});
spEl.copyRedirect.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(sp.redirectUri()); toast('Adresse kopiert'); }
  catch { toast('Bitte von Hand markieren und kopieren'); }
});
spEl.saveClientId.addEventListener('click', () => {
  const v = spEl.clientId.value.trim();
  if (v && !/^[0-9a-f]{32}$/i.test(v)) { toast('Die Client ID hat 32 Zeichen (0–9, a–f).'); return; }
  sp.setClientId(v);
  toast(v ? 'Gespeichert. Jetzt mit Spotify verbinden.' : 'Client ID entfernt.');
  renderSpotifySection();
  setView(view);
});

// ---------------------------------------------------------------- Spieler & Tokens

const GAME_KEY = 'jojade.game';
const MODES = {
  original: { tokens: 2 },
  profi: { tokens: 5 },
  experte: { tokens: 3 },
  team: { tokens: 5 },
};
const MAX_TOKENS = 5;
const WIN_CARDS = 10;
let game = { mode: 'original', players: [{ name: 'Spieler 1', tokens: 2, cards: 1 }, { name: 'Spieler 2', tokens: 2, cards: 1 }] };
try { const g = JSON.parse(localStorage.getItem(GAME_KEY) || 'null'); if (g && Array.isArray(g.players)) game = g; } catch { /* egal */ }
const saveGame = () => localStorage.setItem(GAME_KEY, JSON.stringify(game));

const playersEl = $('#players');
const modeSelect = $('#modeSelect');

function renderPlayers() {
  modeSelect.value = game.mode;
  playersEl.innerHTML = '';
  game.players.forEach((p, i) => {
    const li = document.createElement('li');
    li.className = 'player' + (p.cards >= WIN_CARDS ? ' winner' : '');
    li.dataset.i = i;
    const dots = Array.from({ length: MAX_TOKENS }, (_, j) => `<span class="tok${j < p.tokens ? ' full' : ''}"></span>`).join('');
    li.innerHTML = `
      <input class="pname" aria-label="Name" maxlength="24">
      <button class="remove" data-act="del" aria-label="Entfernen">✕</button>
      <div class="counter"><span class="clabel">Tokens</span><button data-act="tok-" aria-label="Token weg">−</button><span class="val">${dots}</span><button data-act="tok+" aria-label="Token dazu">+</button></div>
      <div class="counter"><span class="clabel">Karten</span><button data-act="card-" aria-label="Karte weg">−</button><span class="val">${p.cards} / ${WIN_CARDS}${p.cards >= WIN_CARDS ? ' 🏆' : ''}</span><button data-act="card+" aria-label="Karte dazu">+</button></div>`;
    li.querySelector('.pname').value = p.name;
    playersEl.append(li);
  });
}

playersEl.addEventListener('input', (e) => {
  if (!e.target.classList.contains('pname')) return;
  const i = +e.target.closest('.player').dataset.i;
  game.players[i].name = e.target.value;
  saveGame();
});
playersEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const i = +btn.closest('.player').dataset.i;
  const p = game.players[i];
  switch (btn.dataset.act) {
    case 'tok-': p.tokens = Math.max(0, p.tokens - 1); break;
    case 'tok+': p.tokens = Math.min(MAX_TOKENS, p.tokens + 1); break;
    case 'card-': p.cards = Math.max(0, p.cards - 1); break;
    case 'card+':
      p.cards += 1;
      if (p.cards === WIN_CARDS) toast(`🏆 ${p.name || 'Jemand'} hat gewonnen!`);
      break;
    case 'del':
      if (game.players.length <= 1) return;
      game.players.splice(i, 1);
      break;
  }
  saveGame();
  renderPlayers();
});
$('#btnAddPlayer').addEventListener('click', () => {
  if (game.mode === 'team') { toast('Im Team-Modus gibt es nur ein Team.'); return; }
  game.players.push({ name: `Spieler ${game.players.length + 1}`, tokens: MODES[game.mode].tokens, cards: 1 });
  saveGame();
  renderPlayers();
  playersEl.lastElementChild?.querySelector('.pname')?.select();
});
function newGame() {
  const t = MODES[game.mode].tokens;
  if (game.mode === 'team') game.players = [{ name: 'Team', tokens: t, cards: 1 }];
  else {
    if (game.players.length === 1 && game.players[0].name === 'Team') game.players = [{ name: 'Spieler 1' }, { name: 'Spieler 2' }];
    game.players = game.players.map((p) => ({ name: p.name, tokens: t, cards: 1 }));
  }
  saveGame();
  renderPlayers();
}
$('#btnNewGame').addEventListener('click', () => {
  if (confirm('Neues Spiel starten? Tokens und Karten werden zurückgesetzt.')) newGame();
});
modeSelect.addEventListener('change', () => {
  game.mode = modeSelect.value;
  newGame();
  toast('Neues Spiel – Tokens wurden gesetzt.');
});

// ---------------------------------------------------------------- Start

(async function boot() {
  setView('idle');
  const r = await sp.handleRedirect().catch((e) => ({ error: e.message }));
  if (r && r.error) showAlert(r.error);
  if (r && r.ok && r.returnTo) { location.replace(r.returnTo); return; }
  refreshMain();
  setView('idle');
  if (directMode() && sp.isLoggedIn()) {
    loadProfile();
    if (settings.device === 'browser' || !settings.device) startSdk().catch(() => {});
    const pending = localStorage.getItem('jojade.pendingCard');
    if (pending) {
      localStorage.removeItem('jojade.pendingCard');
      try { loadCard(JSON.parse(pending)); } catch { /* egal */ }
    }
  }
  cardFromLocation();
})();
