// Spotify-Anbindung ohne eigenen Server: Login per Authorization Code + PKCE,
// Web API für Wiedergabe und Songdaten, Web Playback SDK für Musik direkt im Browser.
import { SPOTIFY_CLIENT_ID } from './config.js?v=10';
import { loadScript, sleep } from './common.js?v=10';

const LS_TOKEN = 'jojade.spotify.token';
const LS_CLIENT = 'jojade.spotify.clientId';
const LS_PKCE = 'jojade.spotify.pkce';
const LS_FRESH = 'jojade.spotify.fresh'; // nach „Verbindung löschen“: nächste Anmeldung komplett neu
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';

export const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

export class SpotifyError extends Error {
  constructor(message, { status = 0, reason = '' } = {}) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

/** Die Redirect-URI ist immer der App-Ordner, z. B. https://dsgamerpro.github.io/Hitster-Jojade/ */
export function redirectUri() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}

export function getClientId() {
  return (localStorage.getItem(LS_CLIENT) || SPOTIFY_CLIENT_ID || '').trim();
}
export function clientIdFromConfig() {
  return !!SPOTIFY_CLIENT_ID;
}
export function setClientId(id) {
  const v = String(id || '').trim();
  if (v) localStorage.setItem(LS_CLIENT, v);
  else localStorage.removeItem(LS_CLIENT);
}
export function isConfigured() {
  return /^[0-9a-f]{32}$/i.test(getClientId());
}

function loadToken() {
  try { return JSON.parse(localStorage.getItem(LS_TOKEN) || 'null'); } catch { return null; }
}
function saveToken(t) { localStorage.setItem(LS_TOKEN, JSON.stringify(t)); }

export function isLoggedIn() {
  const t = loadToken();
  return !!(t && t.refresh_token && t.client_id === getClientId());
}

export function logout() {
  localStorage.removeItem(LS_TOKEN);
}

/**
 * Verbindung zum Spotify-Konto komplett löschen (z. B. falsches Konto verbunden).
 * Die nächste Anmeldung meldet Spotify im Browser erst ab und zeigt dann die
 * Anmeldung mit Kontoauswahl, damit niemand automatisch wieder im alten Konto landet.
 */
export function forgetConnection() {
  localStorage.removeItem(LS_TOKEN);
  localStorage.removeItem(LS_PKCE);
  localStorage.setItem(LS_FRESH, '1');
  trackCache.clear();
}

export function needsFreshLogin() {
  return localStorage.getItem(LS_FRESH) === '1';
}

function randomString(len) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function sha256Base64Url(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Zur Spotify-Anmeldung weiterleiten. Nach dem Login landet man wieder in der App. */
export async function login(returnTo = '') {
  if (!isConfigured()) throw new SpotifyError('Spotify ist noch nicht eingerichtet.');
  const verifier = randomString(64);
  const state = randomString(16);
  localStorage.setItem(LS_PKCE, JSON.stringify({ verifier, state, returnTo, at: Date.now() }));
  const params = new URLSearchParams({
    client_id: getClientId(),
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await sha256Base64Url(verifier),
    scope: SCOPES,
    state,
  });
  const authorizeUrl = 'https://accounts.spotify.com/authorize?' + params.toString();
  if (!needsFreshLogin()) { location.assign(authorizeUrl); return; }
  // Komplett neu: Spotify zeigt die Kontoauswahl, vorher wird Spotify in diesem Browser abgemeldet.
  params.set('show_dialog', 'true');
  const freshUrl = 'https://accounts.spotify.com/authorize?' + params.toString();
  location.assign('https://accounts.spotify.com/logout?continue=' + encodeURIComponent(freshUrl));
}

/**
 * Nach der Rückkehr von Spotify den Code gegen Tokens tauschen.
 * Gibt null zurück, wenn die Seite nicht von Spotify aufgerufen wurde.
 */
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(LS_PKCE) || 'null'); } catch { /* egal */ }
  localStorage.removeItem(LS_PKCE);
  history.replaceState(null, '', location.pathname + location.hash);

  if (q.get('error')) {
    return { error: q.get('error') === 'access_denied' ? 'Anmeldung abgebrochen.' : 'Spotify-Fehler: ' + q.get('error') };
  }
  if (!saved || saved.state !== q.get('state')) return { error: 'Anmeldung abgelaufen. Bitte nochmal verbinden.' };

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: q.get('code'),
      redirect_uri: redirectUri(),
      client_id: getClientId(),
      code_verifier: saved.verifier,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: 'Anmeldung fehlgeschlagen: ' + (data.error_description || data.error || res.status) };
  saveToken({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + data.expires_in * 1000,
    granted_at: Date.now(),
    client_id: getClientId(),
  });
  localStorage.removeItem(LS_FRESH);
  return { ok: true, returnTo: saved.returnTo || '' };
}

let refreshing = null;
async function refreshToken(t) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: getClientId() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'invalid_grant' || res.status === 400) logout();
    throw new SpotifyError('Spotify-Anmeldung abgelaufen. Bitte neu verbinden.', { status: 401, reason: 'LOGIN_EXPIRED' });
  }
  const next = {
    ...t,
    access_token: data.access_token,
    refresh_token: data.refresh_token || t.refresh_token,
    expires_at: Date.now() + data.expires_in * 1000,
  };
  saveToken(next);
  return next.access_token;
}

export async function getAccessToken({ force = false } = {}) {
  const t = loadToken();
  if (!t || !isLoggedIn()) throw new SpotifyError('Nicht mit Spotify verbunden.', { status: 401, reason: 'NOT_LOGGED_IN' });
  if (!force && t.expires_at - 60_000 > Date.now()) return t.access_token;
  if (!refreshing) refreshing = refreshToken(t).finally(() => { refreshing = null; });
  return refreshing;
}

/** Spotify Web API aufrufen. Gibt JSON oder null (bei leerer Antwort) zurück. */
export async function api(path, { method = 'GET', query, body } = {}, _retry = 0) {
  const token = await getAccessToken({ force: _retry === 1 });
  const url = 'https://api.spotify.com/v1' + path + (query ? '?' + new URLSearchParams(query).toString() : '');
  const res = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && _retry === 0) return api(path, { method, query, body }, 1);
  if (res.status === 429 && _retry < 2) {
    const wait = Math.min(10, parseInt(res.headers.get('Retry-After') || '2', 10) || 2);
    await sleep(wait * 1000);
    return api(path, { method, query, body }, 2);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data && data.error && (data.error.message || data.error)) || res.statusText || 'Fehler';
    throw new SpotifyError(String(msg), { status: res.status, reason: (data && data.error && data.error.reason) || '' });
  }
  return data;
}

/** Verständliche deutsche Fehlermeldung für die Oberfläche. */
export function explainError(e) {
  const status = e && e.status;
  const reason = (e && e.reason) || '';
  const msg = String((e && e.message) || '');
  if (reason === 'PREMIUM_REQUIRED' || /premium/i.test(msg)) return 'Zum Abspielen braucht das Spotify-Konto Premium.';
  if (reason === 'NO_ACTIVE_DEVICE' || status === 404) return 'Kein Spotify-Gerät gefunden. Öffne Spotify auf dem Gerät und versuch es nochmal.';
  if (status === 403 && /registered|developer dashboard|not.*allow/i.test(msg)) {
    return 'Dieses Spotify-Konto ist für die App nicht freigeschaltet. Trag es im Spotify-Developer-Dashboard unter „User Management“ ein.';
  }
  if (status === 403) return 'Spotify hat die Aktion abgelehnt (403). Ist das Konto im Developer-Dashboard freigeschaltet und hat Premium?';
  if (status === 401) return msg || 'Bitte neu mit Spotify verbinden.';
  if (status === 429) return 'Spotify bremst gerade (zu viele Anfragen). Kurz warten.';
  if (!status) return 'Keine Verbindung zu Spotify. Bist du online?';
  return 'Spotify-Fehler: ' + msg;
}

// ---------------------------------------------------------------- Web Playback SDK

let sdkPromise = null;
export let sdkPlayer = null;
export let sdkProblem = '';

/**
 * Startet den Spotify-Player im Browser. Liefert die Geräte-ID, sobald er bereit ist.
 * onState bekommt jede Zustandsänderung, onAutoplayFailed meldet blockierten Ton.
 */
export function initSdk({ name = 'Jecke Hits', onState, onAutoplayFailed } = {}) {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const fail = (msg) => { sdkProblem = msg; reject(new SpotifyError(msg)); };
    const timer = setTimeout(() => fail('Der Spotify-Player im Browser startet nicht.'), 20000);
    window.onSpotifyWebPlaybackSDKReady = () => {
      const player = new window.Spotify.Player({
        name,
        volume: 1,
        getOAuthToken: (cb) => { getAccessToken().then(cb, () => {}); },
      });
      sdkPlayer = player;
      player.addListener('ready', ({ device_id }) => { clearTimeout(timer); sdkProblem = ''; resolve(device_id); });
      player.addListener('not_ready', () => { sdkProblem = 'Spotify-Player im Browser ist offline.'; });
      player.addListener('initialization_error', ({ message }) => { clearTimeout(timer); fail('Dieser Browser kann Spotify nicht direkt abspielen. (' + message + ')'); });
      player.addListener('authentication_error', () => { clearTimeout(timer); fail('Spotify-Anmeldung abgelaufen. Bitte neu verbinden.'); });
      player.addListener('account_error', () => { clearTimeout(timer); fail('Zum Abspielen im Browser braucht das Spotify-Konto Premium.'); });
      player.addListener('playback_error', ({ message }) => { console.warn('Spotify playback_error', message); });
      player.addListener('autoplay_failed', () => { onAutoplayFailed && onAutoplayFailed(); });
      player.addListener('player_state_changed', (st) => { onState && onState(st); });
      player.connect().then((ok) => { if (!ok) { clearTimeout(timer); fail('Spotify-Player konnte sich nicht verbinden.'); } });
    };
    loadScript(SDK_URL).catch(() => { clearTimeout(timer); fail('Spotify-Player konnte nicht geladen werden.'); });
  });
  sdkPromise.catch(() => { /* Fehler wird beim Abspielen gemeldet */ });
  return sdkPromise;
}

/** Muss direkt in einem Tipp/Klick aufgerufen werden, damit Handys Ton erlauben. */
export function activateSdkElement() {
  try { sdkPlayer && sdkPlayer.activateElement && sdkPlayer.activateElement(); } catch { /* egal */ }
}

// ---------------------------------------------------------------- Songdaten

const trackCache = new Map();
export function getTrack(id) {
  if (!trackCache.has(id)) {
    const p = api('/tracks/' + id, { query: { market: 'from_token' } });
    p.catch(() => trackCache.delete(id));
    trackCache.set(id, p);
  }
  return trackCache.get(id);
}

/** Alle Songs einer (eigenen) Playlist holen. */
export async function getPlaylistTracks(playlistId) {
  const out = [];
  const path = `/playlists/${playlistId}/items`;
  let offset = 0;
  for (let page = 0; page < 40; page++) {
    const data = await api(path, { query: { limit: '50', offset: String(offset) } });
    if (data && !data.items && data.name) {
      throw new SpotifyError('Diese Playlist gehört dir nicht. Spotify gibt nur eigene Playlists oder solche, an denen du mitarbeitest, heraus.', { status: 403 });
    }
    const items = (data && data.items) || [];
    for (const it of items) {
      const tr = it.item || it.track;
      if (tr && tr.type === 'track' && tr.id) out.push(tr);
    }
    if (!data || !data.next || !items.length) break;
    offset += items.length;
  }
  return out;
}

export function yearOf(track) {
  const d = track && track.album && track.album.release_date;
  return d ? d.slice(0, 4) : '';
}
