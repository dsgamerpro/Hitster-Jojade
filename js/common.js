// Gemeinsame Helfer für App und Karten-Generator.

// Adresse, unter der die App auf GitHub Pages läuft. Wird in die QR-Codes geschrieben.
export const APP_URL_DEFAULT = 'https://dsgamerpro.github.io/Hitster-Jojade/';

export const JSQR_URL = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
export const QRGEN_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';

/** Basis-URL der App: auf GitHub Pages die aktuelle Adresse, lokal die feste Pages-Adresse. */
export function appBaseUrl() {
  const { origin, pathname, hostname } = location;
  if (hostname.endsWith('github.io')) return origin + pathname.replace(/[^/]*$/, '');
  return APP_URL_DEFAULT;
}

// ---------- Spotify-Links ----------

const SP_ID = /^[A-Za-z0-9]{22}$/;

function spotifyIdOfType(input, type) {
  if (!input) return null;
  const s = String(input).trim();
  const uri = s.match(new RegExp(`^spotify:${type}:([A-Za-z0-9]{22})$`));
  if (uri) return uri[1];
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!/(^|\.)spotify\.com$/.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  const i = parts.indexOf(type);
  if (i >= 0 && SP_ID.test(parts[i + 1] || '')) return parts[i + 1];
  return null;
}

/** Spotify-Track-ID aus Link, URI oder ID holen. */
export function extractSpotifyId(input) {
  const s = String(input || '').trim();
  if (SP_ID.test(s)) return s;
  return spotifyIdOfType(s, 'track');
}

export function extractSpotifyPlaylistId(input) {
  return spotifyIdOfType(input, 'playlist');
}

export function spotifyTrackUrl(id) {
  return `https://open.spotify.com/track/${id}`;
}

/** "1:23", "83", "83s", "1m23s" -> Sekunden (Zahl >= 0). */
export function parseTime(v) {
  if (v === null || v === undefined) return 0;
  const s = String(v).trim().toLowerCase();
  if (!s) return 0;
  if (/^\d+(\.\d+)?s?$/.test(s)) return Math.max(0, Math.floor(parseFloat(s)));
  if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(s)) {
    return s.split(':').reduce((acc, part) => acc * 60 + parseInt(part, 10), 0);
  }
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return 0;
}

/**
 * Inhalt eines QR-Codes deuten.
 * Ergebnis: { k, sp, s } für eine Song-Karte oder { error: 'original'|'youtube'|'shortlink'|'playlist'|'unknown' }.
 */
export function parseCard(text) {
  const raw = String(text || '').trim();
  if (!raw) return { error: 'unknown' };

  if (SP_ID.test(raw)) return { k: null, sp: raw, s: 0 };
  if (/^\d{1,5}$/.test(raw)) return { k: String(parseInt(raw, 10)), sp: null, s: 0 };
  if (/^spotify:track:/.test(raw)) {
    const id = extractSpotifyId(raw);
    return id ? { k: null, sp: id, s: 0 } : { error: 'unknown' };
  }

  let u;
  try { u = new URL(raw); } catch { return { error: 'unknown' }; }

  // Eigenes Format: ...#k=12&sp=TRACKID&s=30 (oder dieselben Parameter als ?query)
  const params = new URLSearchParams(u.hash.replace(/^#/, ''));
  for (const [key, val] of u.searchParams) if (!params.has(key)) params.set(key, val);
  const spParam = params.get('sp');
  const kParam = params.get('k');
  const spOk = spParam && SP_ID.test(spParam);
  const kOk = kParam && /^\d{1,5}$/.test(kParam);
  if (spOk || (kOk && !/spotify\.com$/.test(u.hostname))) {
    return { k: kOk ? String(parseInt(kParam, 10)) : null, sp: spOk ? spParam : null, s: parseTime(params.get('s')) };
  }

  const sp = extractSpotifyId(raw);
  if (sp) return { k: null, sp, s: parseTime(u.searchParams.get('t')) };

  if (/spotify\.link$|spoti\.fi$/.test(u.hostname)) return { error: 'shortlink' };
  if (extractSpotifyPlaylistId(raw)) return { error: 'playlist' };
  if (/hitster/i.test(u.hostname)) return { error: 'original' };
  if (/youtube\.com$|youtu\.be$/.test(u.hostname)) return { error: 'youtube' };
  return { error: 'unknown' };
}

/** QR-Inhalt für eine eigene Karte bauen. */
export function buildCardUrl(base, { nr, sp, start }) {
  const p = new URLSearchParams();
  if (nr !== undefined && nr !== null && nr !== '') p.set('k', String(nr));
  p.set('sp', sp);
  const s = parseTime(start);
  if (s > 0) p.set('s', String(s));
  return base + '#' + p.toString();
}

// ---------- CSV ----------

const HEADER_ALIASES = {
  nr: ['nr', 'nummer', 'no', 'k', 'karte', 'id'],
  jahr: ['jahr', 'year', 'erscheinungsjahr'],
  titel: ['titel', 'title', 'song', 'lied'],
  interpret: ['interpret', 'artist', 'künstler', 'kuenstler', 'band'],
  spotify: ['spotify', 'link', 'url', 'uri', 'track'],
  start: ['start', 'startzeit', 's', 'beginn'],
};

function splitCsvLine(line, delim) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** CSV (Trenner ; , oder Tab) mit Kopfzeile in Song-Objekte umwandeln. */
export function parseSongsCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (!lines.length) return [];
  const head = lines[0];
  const delim = [';', '\t', ','].reduce((best, d) => (head.split(d).length > head.split(best).length ? d : best), ';');
  const cols = splitCsvLine(head, delim).map((h) => h.toLowerCase());
  const idx = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) idx[key] = cols.findIndex((c) => aliases.includes(c));
  const hasHeader = Object.values(idx).some((i) => i >= 0);
  if (!hasHeader) Object.assign(idx, { nr: 0, jahr: 1, titel: 2, interpret: 3, spotify: 4, start: 5 });
  const rows = hasHeader ? lines.slice(1) : lines;
  return rows.map((line) => {
    const f = splitCsvLine(line, delim);
    const get = (k) => (idx[k] >= 0 ? f[idx[k]] ?? '' : '');
    return {
      nr: get('nr'),
      jahr: get('jahr'),
      titel: get('titel'),
      interpret: get('interpret'),
      spotify: get('spotify'),
      start: get('start'),
    };
  });
}

export function songsToCsv(songs) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = ['nr;jahr;titel;interpret;spotify;start'];
  for (const s of songs) lines.push([s.nr, s.jahr, s.titel, s.interpret, s.spotify, s.start].map(esc).join(';'));
  return '﻿' + lines.join('\n') + '\n';
}

// ---------- Kleinkram ----------

export function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing && existing.dataset.loaded) return resolve();
    const s = existing || document.createElement('script');
    s.addEventListener('load', () => { s.dataset.loaded = '1'; resolve(); }, { once: true });
    s.addEventListener('error', () => reject(new Error('Konnte ' + src + ' nicht laden')), { once: true });
    if (!existing) { s.src = src; s.async = true; document.head.append(s); }
  });
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
