import {
  appBaseUrl, buildCardUrl, extractSpotifyId, extractSpotifyPlaylistId, spotifyTrackUrl,
  parseSongsCsv, songsToCsv, loadScript, escapeHtml, QRGEN_URL,
} from './common.js?v=9';
import * as sp from './spotify.js?v=9';

const $ = (s) => document.querySelector(s);
const SONGS_KEY = 'jojade.songs';
const PRINT_KEY = 'jojade.print';

let songs = [];
try { songs = JSON.parse(localStorage.getItem(SONGS_KEY) || '[]'); } catch { songs = []; }
const saveSongs = () => localStorage.setItem(SONGS_KEY, JSON.stringify(songs));

const printOpts = { size: 65, front: 'red', mirror: true, cut: true, base: appBaseUrl() };
try { Object.assign(printOpts, JSON.parse(localStorage.getItem(PRINT_KEY) || '{}')); } catch { /* egal */ }
// Werte aus älteren Versionen umstellen
if (!['red', 'white'].includes(printOpts.front)) printOpts.front = printOpts.front === 'light' ? 'white' : 'red';
delete printOpts.qr;
const savePrint = () => localStorage.setItem(PRINT_KEY, JSON.stringify(printOpts));

const rowsEl = $('#songRows');

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
}

function nextNr() {
  return songs.reduce((m, s) => Math.max(m, parseInt(s.nr, 10) || 0), 0) + 1;
}

function newSong(data = {}) {
  return {
    nr: String(nextNr()),
    jahr: data.jahr || '',
    titel: data.titel || '',
    interpret: data.interpret || '',
    spotify: data.spotify || '',
    start: data.start || '',
    status: data.status || null,
    yearCheck: !!data.yearCheck,
  };
}

// ---------------------------------------------------------------- Spotify-Daten → Karte

function cleanTitle(name) {
  return String(name || '')
    .replace(/\s+-\s+[^-]*\b(remaster(ed)?|version|edit|mono|stereo|single|mix|re-?recorded)\b.*$/i, '')
    .replace(/\s*[([][^)\]]*\b(remaster(ed)?|mono|stereo|deluxe|anniversary)\b[^)\]]*[)\]]/gi, '')
    .trim();
}

function joinArtists(artists) {
  const names = (artists || []).map((a) => a.name);
  if (names.length <= 2) return names.join(' & ');
  return names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1];
}

const SUSPICIOUS_ALBUM = /remaster|best of|greatest|hits|collection|essential|anniversary|deluxe|gold|anthology|the very best|edition|compilation|jahre|years/i;

function yearNeedsCheck(track) {
  const album = track.album || {};
  return album.album_type === 'compilation' || SUSPICIOUS_ALBUM.test(album.name || '') || /remaster/i.test(track.name || '');
}

function fillFromTrack(song, track, { overwrite = false } = {}) {
  if (overwrite || !song.titel) song.titel = cleanTitle(track.name);
  if (overwrite || !song.interpret) song.interpret = joinArtists(track.artists);
  if (overwrite || !song.jahr) {
    song.jahr = sp.yearOf(track);
    song.yearCheck = yearNeedsCheck(track);
  }
  if (track.is_playable === false) song.status = { s: 'bad', msg: 'In deinem Land nicht abspielbar' };
  else song.status = { s: 'ok', msg: song.yearCheck ? 'OK · Jahr prüfen' : 'OK' };
}

// Ohne Spotify-Anmeldung: Die öffentliche oEmbed-Schnittstelle liefert nur den Songtitel.
async function fetchOembed(id) {
  const res = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent(spotifyTrackUrl(id)));
  if (!res.ok) { const e = new Error('oembed'); e.status = res.status; throw e; }
  return res.json();
}

function fillFromOembed(song, data, { overwrite = false } = {}) {
  if ((overwrite || !song.titel) && data.title) song.titel = cleanTitle(data.title);
  const missing = [!song.interpret && 'Interpret', !/^\d{4}$/.test(song.jahr) && 'Jahr'].filter(Boolean);
  song.status = { s: 'ok', msg: missing.length ? `OK · ${missing.join(' & ')} fehlt` : 'OK' };
}

// ---------------------------------------------------------------- Tabelle

function statusHtml(song) {
  const id = extractSpotifyId(song.spotify);
  if (!id) return '<span class="st st-bad">Kein Spotify-Song-Link</span>';
  const st = song.status;
  if (!st) return '<span class="st st-none">nicht geprüft</span>';
  const cls = { ok: 'st-ok', bad: 'st-bad', wait: 'st-wait' }[st.s] || 'st-none';
  const icon = { ok: '✓ ', bad: '✗ ', wait: '… ' }[st.s] || '';
  return `<span class="st ${cls}">${icon}${escapeHtml(st.msg)}</span>`;
}

function rowHtml(song, i) {
  const yearWarn = !/^\d{4}$/.test(song.jahr) || song.yearCheck;
  return `<tr data-i="${i}">
    <td class="c-nr">${escapeHtml(song.nr)}</td>
    <td><input class="in year${yearWarn ? ' warn' : ''}" data-f="jahr" inputmode="numeric" maxlength="4" value="${escapeHtml(song.jahr)}" aria-label="Jahr" title="${song.yearCheck ? 'Jahr vom Album – bitte prüfen' : ''}"></td>
    <td><input class="in" data-f="titel" value="${escapeHtml(song.titel)}" aria-label="Titel"></td>
    <td><input class="in" data-f="interpret" value="${escapeHtml(song.interpret)}" aria-label="Interpret"></td>
    <td><input class="in link" data-f="spotify" value="${escapeHtml(song.spotify)}" aria-label="Spotify-Link" placeholder="https://open.spotify.com/track/…"></td>
    <td><input class="in start" data-f="start" value="${escapeHtml(song.start)}" aria-label="Startzeit" placeholder="0"></td>
    <td class="c-status">${statusHtml(song)}</td>
    <td class="c-act">
      <button class="act" data-act="open" title="In Spotify anhören" aria-label="In Spotify anhören">▶</button>
      <button class="act" data-act="check" title="Prüfen und ausfüllen" aria-label="Prüfen">↻</button>
      <button class="act" data-act="qr" title="QR-Code als Bild speichern" aria-label="QR-Code speichern">QR</button>
      <button class="act" data-act="del" title="Löschen" aria-label="Löschen">✕</button>
    </td>
  </tr>`;
}

function renderTable() {
  rowsEl.innerHTML = songs.map(rowHtml).join('');
  $('#emptyHint').hidden = songs.length > 0;
  $('#songCount').textContent = songs.length ? `(${songs.length})` : '';
  renderPreview();
}

function updateRow(i) {
  const tr = rowsEl.querySelector(`tr[data-i="${i}"]`);
  if (!tr) return;
  const song = songs[i];
  tr.querySelector('.c-status').innerHTML = statusHtml(song);
  for (const f of ['jahr', 'titel', 'interpret']) {
    const input = tr.querySelector(`[data-f="${f}"]`);
    if (document.activeElement !== input) input.value = song[f];
  }
  const y = tr.querySelector('[data-f="jahr"]');
  y.classList.toggle('warn', !/^\d{4}$/.test(song.jahr) || song.yearCheck);
  y.title = song.yearCheck ? 'Jahr vom Album – bitte prüfen' : '';
}

rowsEl.addEventListener('input', (e) => {
  const input = e.target.closest('[data-f]');
  if (!input) return;
  const i = +input.closest('tr').dataset.i;
  const song = songs[i];
  const f = input.dataset.f;
  song[f] = input.value.trim();
  if (f === 'jahr') { song.yearCheck = false; input.classList.toggle('warn', !/^\d{4}$/.test(song.jahr)); input.title = ''; }
  if (f === 'spotify') { song.status = null; input.closest('tr').querySelector('.c-status').innerHTML = statusHtml(song); }
  saveSongs();
  schedulePreview();
});
rowsEl.addEventListener('change', (e) => {
  const input = e.target.closest('[data-f="spotify"]');
  if (!input) return;
  const i = +input.closest('tr').dataset.i;
  const id = extractSpotifyId(input.value);
  if (id) { songs[i].spotify = spotifyTrackUrl(id); input.value = songs[i].spotify; saveSongs(); }
  if (id) checkSongs([i]);
});
rowsEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const i = +btn.closest('tr').dataset.i;
  const song = songs[i];
  const id = extractSpotifyId(song.spotify);
  switch (btn.dataset.act) {
    case 'open':
      if (id) window.open(spotifyTrackUrl(id), '_blank', 'noopener');
      else toast('Erst einen Spotify-Link eintragen.');
      break;
    case 'check':
      if (!id) { toast('Erst einen Spotify-Link eintragen.'); return; }
      checkSongs([i], { overwrite: confirm(sp.isLoggedIn()
        ? 'Titel, Interpret und Jahr mit den Spotify-Daten überschreiben?\n\nOK = überschreiben, Abbrechen = nur leere Felder füllen'
        : 'Titel mit dem Spotify-Titel überschreiben?\n\nOK = überschreiben, Abbrechen = nur leeres Feld füllen') });
      break;
    case 'qr':
      downloadQr(song);
      break;
    case 'del':
      songs.splice(i, 1);
      saveSongs();
      renderTable();
      break;
  }
});

// ---------------------------------------------------------------- Prüfen & ausfüllen

let checking = false;
async function checkSongs(indexes, { overwrite = false } = {}) {
  const loggedIn = sp.isLoggedIn();
  const todo = indexes.filter((i) => extractSpotifyId(songs[i].spotify));
  todo.forEach((i) => { songs[i].status = { s: 'wait', msg: 'wird geprüft' }; updateRow(i); });
  let pos = 0;
  const worker = async () => {
    while (pos < todo.length) {
      const i = todo[pos++];
      const song = songs[i];
      const id = extractSpotifyId(song.spotify);
      try {
        if (loggedIn) fillFromTrack(song, await sp.getTrack(id), { overwrite });
        else fillFromOembed(song, await fetchOembed(id), { overwrite });
      } catch (e) {
        // Ohne Anmeldung kommt „nicht gefunden“ ohne CORS-Header an und sieht aus wie ein Netzwerkfehler.
        const notFound = e.status === 404 || e.status === 400 || (!loggedIn && !e.status && navigator.onLine);
        song.status = { s: 'bad', msg: notFound ? 'Song nicht gefunden – Link prüfen' : loggedIn ? sp.explainError(e) : 'Keine Verbindung zu Spotify' };
        if (loggedIn && (e.status === 401 || e.status === 403)) { pos = todo.length; }
      }
      updateRow(i);
      saveSongs();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  renderPreview();
}

$('#btnCheckAll').addEventListener('click', async () => {
  if (checking) return;
  if (!songs.length) { toast('Noch keine Songs.'); return; }
  checking = true;
  const btn = $('#btnCheckAll');
  btn.disabled = true;
  await checkSongs(songs.map((_, i) => i));
  btn.disabled = false;
  checking = false;
  const bad = songs.filter((s) => s.status && s.status.s === 'bad').length;
  const check = songs.filter((s) => s.yearCheck).length;
  const noYear = songs.filter((s) => !/^\d{4}$/.test(s.jahr) || !s.interpret).length;
  toast(bad ? `${bad} Song(s) mit Problem – rot markiert.`
    : check ? `Fertig. ${check} Jahr(e) bitte prüfen (gelb).`
    : noYear ? `Fertig. Bei ${noYear} Song(s) fehlen noch Interpret oder Jahr.` : 'Alles in Ordnung.');
});

// ---------------------------------------------------------------- Hinzufügen

function parseBulkLine(line) {
  const parts = line.split(/[;\t]/).map((s) => s.trim());
  if (parts.filter(Boolean).length <= 1) {
    const id = extractSpotifyId(line.replace(/[;\t]/g, ''));
    return id ? { spotify: spotifyTrackUrl(id) } : null;
  }
  // Reihenfolge Jahr;Titel;Interpret;Link – Link und Jahr werden am Inhalt erkannt,
  // die übrigen Felder (auch leere) sind Titel und Interpret.
  const song = {};
  const rest = [];
  for (const p of parts) {
    const id = p ? extractSpotifyId(p) : null;
    if (id && !song.spotify) song.spotify = spotifyTrackUrl(id);
    else if (/^(19|20)\d{2}$/.test(p) && !song.jahr) song.jahr = p;
    else rest.push(p);
  }
  if (rest[0]) song.titel = rest[0];
  if (rest[1]) song.interpret = rest[1];
  return song.spotify || song.titel ? song : null;
}

$('#btnBulkAdd').addEventListener('click', async () => {
  const input = $('#bulkInput');
  const lines = input.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) { toast('Füg zuerst Links ein.'); return; }
  const known = new Set(songs.map((s) => extractSpotifyId(s.spotify)).filter(Boolean));
  const added = [];
  let dupes = 0;
  let skipped = 0;
  const btn = $('#btnBulkAdd');
  btn.disabled = true;
  try {
    for (const line of lines) {
      const plId = extractSpotifyPlaylistId(line);
      if (plId) {
        if (!sp.isLoggedIn()) {
          alert('Playlist-Links gehen nur mit Spotify-Verbindung.\n\nOhne Verbindung: Öffne die Playlist in der Spotify-App am Computer, markiere alle Songs (Strg/Cmd + A), kopiere sie (Strg/Cmd + C) und füge sie hier ein.');
          skipped++;
          continue;
        }
        toast('Playlist wird geladen …');
        const tracks = await sp.getPlaylistTracks(plId);
        for (const tr of tracks) {
          if (known.has(tr.id)) { dupes++; continue; }
          known.add(tr.id);
          const song = newSong({ spotify: spotifyTrackUrl(tr.id) });
          fillFromTrack(song, tr);
          songs.push(song);
          added.push(songs.length - 1);
        }
        continue;
      }
      const data = parseBulkLine(line);
      if (!data) { skipped++; continue; }
      const id = extractSpotifyId(data.spotify);
      if (id && known.has(id)) { dupes++; continue; }
      if (id) known.add(id);
      songs.push(newSong(data));
      added.push(songs.length - 1);
    }
  } catch (e) {
    toast(e.message && !e.status ? e.message : sp.explainError(e));
  }
  btn.disabled = false;
  saveSongs();
  renderTable();
  if (added.length) input.value = '';
  const msg = [`${added.length} Song(s) hinzugefügt`];
  if (dupes) msg.push(`${dupes} schon vorhanden`);
  if (skipped) msg.push(`${skipped} Zeile(n) nicht erkannt`);
  toast(msg.join(', ') + '.');
  const unchecked = added.filter((i) => !songs[i].status && extractSpotifyId(songs[i].spotify));
  if (unchecked.length) checkSongs(unchecked);
});

$('#btnAddEmpty').addEventListener('click', () => {
  songs.push(newSong());
  saveSongs();
  renderTable();
  rowsEl.lastElementChild?.querySelector('[data-f="spotify"]')?.focus();
});

// ---------------------------------------------------------------- CSV

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

function importRows(rows, replace) {
  const mapped = rows
    .filter((r) => r.spotify || r.titel)
    .map((r) => ({
      nr: r.nr || '',
      jahr: r.jahr || '',
      titel: r.titel || '',
      interpret: r.interpret || '',
      spotify: extractSpotifyId(r.spotify) ? spotifyTrackUrl(extractSpotifyId(r.spotify)) : r.spotify || '',
      start: r.start || '',
      status: null,
      yearCheck: false,
    }));
  if (replace) songs = [];
  for (const s of mapped) {
    const n = parseInt(s.nr, 10);
    if (!n || songs.some((x) => parseInt(x.nr, 10) === n)) s.nr = String(nextNr());
    songs.push(s);
  }
  saveSongs();
  renderTable();
  return mapped.length;
}

$('#csvInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const rows = parseSongsCsv(await file.text());
  if (!rows.length) { toast('In der Datei wurden keine Songs gefunden.'); return; }
  const replace = !songs.length || confirm(`${rows.length} Songs gefunden.\n\nOK = Liste ersetzen\nAbbrechen = anhängen`);
  toast(`${importRows(rows, replace)} Songs importiert.`);
});

$('#btnExport').addEventListener('click', () => {
  if (!songs.length) { toast('Noch keine Songs.'); return; }
  download('songs.csv', new Blob([songsToCsv(songs)], { type: 'text/csv;charset=utf-8' }));
});

$('#btnLoadRepo').addEventListener('click', async () => {
  try {
    const res = await fetch('songs.csv', { cache: 'no-cache' });
    if (!res.ok) throw new Error();
    const rows = parseSongsCsv(await res.text());
    if (!rows.length) { toast('songs.csv auf der Seite ist noch leer.'); return; }
    if (songs.length && !confirm(`songs.csv hat ${rows.length} Songs. Deine Liste hier ersetzen?`)) return;
    toast(`${importRows(rows, true)} Songs geladen.`);
  } catch {
    toast('songs.csv konnte nicht geladen werden.');
  }
});

$('#btnClear').addEventListener('click', () => {
  if (!songs.length) return;
  if (!confirm('Wirklich alle Songs aus dieser Liste löschen? Tipp: Vorher „songs.csv speichern“.')) return;
  songs = [];
  saveSongs();
  renderTable();
});

// ---------------------------------------------------------------- QR-Codes und Karten

let qrReady = null;
function ensureQr() {
  if (!qrReady) qrReady = loadScript(QRGEN_URL).catch((e) => { qrReady = null; throw e; });
  return qrReady;
}

function makeQr(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

function qrSvg(text) {
  const qr = makeQr(text);
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  }
  return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="${d}" fill="#000"/></svg>`;
}

function cardUrl(song) {
  const id = extractSpotifyId(song.spotify);
  // Immer der App-Link: Auch die normale Handy-Kamera öffnet damit die App, nicht Spotify.
  return buildCardUrl(printOpts.base, { nr: song.nr, sp: id, start: song.start });
}

async function downloadQr(song) {
  if (!extractSpotifyId(song.spotify)) { toast('Erst einen Spotify-Link eintragen.'); return; }
  try { await ensureQr(); } catch { toast('QR-Bibliothek konnte nicht geladen werden.'); return; }
  const qr = makeQr(cardUrl(song));
  const n = qr.getModuleCount();
  const quiet = 4;
  const scale = Math.max(4, Math.floor(1200 / (n + quiet * 2)));
  const size = (n + quiet * 2) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
  }
  canvas.toBlob((blob) => download(`jecke-hits-karte-${String(song.nr).padStart(3, '0')}.png`, blob), 'image/png');
}

const DECADE_COLORS = {
  1940: '#d8c3a5', 1950: '#7fd3c7', 1960: '#ffd166', 1970: '#ffa45c', 1980: '#ff7aa2',
  1990: '#b99bff', 2000: '#74b9ff', 2010: '#7fe0a0', 2020: '#ff8c7a',
};
function colorFor(year) {
  const y = parseInt(year, 10);
  if (!y) return '#e6e1ef';
  const dec = Math.max(1940, Math.min(2020, Math.floor(y / 10) * 10));
  return DECADE_COLORS[dec];
}

function fitClass(text, a, b) {
  const n = String(text || '').length;
  return n > b ? ' xs' : n > a ? ' sm' : '';
}

function frontCard(song) {
  return `<div class="card front ${printOpts.front}" style="--c:${printOpts.size}mm">
    <div class="f-brand">JECKE HITS<small>JOJADE-KARNEVAL EDITION</small></div>
    <div class="f-qr">${qrSvg(cardUrl(song))}</div>
    <div class="f-nr">Nr. ${escapeHtml(song.nr)}</div>
  </div>`;
}

function backCard(song) {
  return `<div class="card back" style="--c:${printOpts.size}mm;--bg-card:${colorFor(song.jahr)}">
    <div class="b-artist${fitClass(song.interpret, 26, 42)}">${escapeHtml(song.interpret)}</div>
    <div class="b-year">${escapeHtml(song.jahr || '????')}</div>
    <div class="b-title${fitClass(song.titel, 28, 46)}">${escapeHtml(song.titel)}</div>
    <div class="b-nr">${escapeHtml(song.nr)}</div>
  </div>`;
}

const printable = () => songs.filter((s) => extractSpotifyId(s.spotify));

let previewTimer = 0;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 400);
}

async function renderPreview() {
  const box = $('#preview');
  const list = printable().slice(0, 6);
  if (!list.length) { box.innerHTML = '<p class="empty">Hier erscheinen die ersten Karten.</p>'; return; }
  try { await ensureQr(); } catch { box.innerHTML = '<p class="empty">QR-Bibliothek konnte nicht geladen werden. Bist du online?</p>'; return; }
  box.innerHTML = list.map((s) => `<div class="pair">${frontCard(s)}${backCard(s)}</div>`).join('');
}

function buildSheets() {
  const size = printOpts.size;
  const cols = Math.max(1, Math.floor(196 / size));
  const rows = Math.max(1, Math.floor(283 / size));
  const per = cols * rows;
  const list = printable();
  const style = `grid-template-columns:repeat(${cols},${size}mm);grid-auto-rows:${size}mm;--c:${size}mm`;
  const cut = printOpts.cut ? ' cut' : '';
  const empty = `<div class="slot-empty" style="--c:${size}mm"></div>`;
  let html = '';
  for (let p = 0; p < list.length; p += per) {
    const chunk = list.slice(p, p + per);
    const usedRows = Math.ceil(chunk.length / cols);
    let front = '';
    let back = '';
    for (let r = 0; r < usedRows; r++) {
      for (let c = 0; c < cols; c++) {
        const f = chunk[r * cols + c];
        front += f ? frontCard(f) : empty;
        const b = chunk[r * cols + (printOpts.mirror ? cols - 1 - c : c)];
        back += b ? backCard(b) : empty;
      }
    }
    html += `<section class="sheet${cut}" style="${style}">${front}</section>`;
    html += `<section class="sheet${cut}" style="${style}">${back}</section>`;
  }
  return html;
}

$('#btnPrint').addEventListener('click', async () => {
  const list = printable();
  if (!list.length) { toast('Keine Songs mit Spotify-Link.'); return; }
  const noYear = list.filter((s) => !/^\d{4}$/.test(s.jahr)).length;
  if (noYear && !confirm(`${noYear} Karte(n) haben kein gültiges Jahr. Trotzdem drucken?`)) return;
  const unsure = list.filter((s) => s.yearCheck).length;
  if (unsure && !confirm(`${unsure} Jahr(e) stammen von Best-of- oder Remaster-Alben und sind evtl. falsch (gelb markiert). Trotzdem drucken?`)) return;
  try { await ensureQr(); } catch { toast('QR-Bibliothek konnte nicht geladen werden.'); return; }
  $('#printArea').innerHTML = buildSheets();
  setTimeout(() => window.print(), 100);
});

// ---------------------------------------------------------------- Druck-Optionen

function bindOpt(sel, key, parse = (v) => v, prop = 'value') {
  const input = $(sel);
  input[prop] = printOpts[key];
  input.addEventListener('change', () => {
    printOpts[key] = parse(input[prop]);
    savePrint();
    renderPreview();
  });
}
bindOpt('#optSize', 'size', (v) => parseInt(v, 10));
bindOpt('#optFront', 'front');
bindOpt('#optMirror', 'mirror', Boolean, 'checked');
bindOpt('#optCut', 'cut', Boolean, 'checked');
bindOpt('#optBase', 'base', (v) => {
  let s = String(v || '').trim() || appBaseUrl();
  if (!/\/$/.test(s) && !/\.html?$/.test(s)) s += '/';
  $('#optBase').value = s;
  return s;
});

// ---------------------------------------------------------------- Spotify-Verbindung

let spName = '';
function renderSpotifyBar() {
  const on = sp.isLoggedIn();
  $('#spDot').classList.toggle('on', on);
  const btn = $('#btnSpotify');
  btn.hidden = false;
  if (!sp.isConfigured()) {
    $('#spText').textContent = 'Ohne Spotify-Anmeldung wird der Songtitel ausgefüllt. Interpret und Jahr trägst du selbst ein.';
    btn.hidden = true;
  } else if (!on) {
    $('#spText').textContent = sp.needsFreshLogin()
      ? 'Verbindung gelöscht: Beim nächsten Verbinden meldest du dich bei Spotify komplett neu an.'
      : 'Nicht verbunden: Nur der Songtitel wird ausgefüllt. Verbunden kommen auch Interpret und Jahr, und Playlists lassen sich übernehmen.';
    btn.textContent = sp.needsFreshLogin() ? 'Neu anmelden' : 'Mit Spotify verbinden';
    btn.classList.remove('danger');
  } else {
    $('#spText').textContent = 'Mit Spotify verbunden';
    btn.textContent = 'Verbindung löschen';
    btn.classList.add('danger');
    sp.api('/me').then((me) => { spName = me.display_name || me.id; $('#spText').textContent = `Mit Spotify verbunden als ${spName}`; }).catch((e) => {
      $('#spText').textContent = sp.explainError(e);
      if (!sp.isLoggedIn()) renderSpotifyBar();
    });
  }
}
$('#btnSpotify').addEventListener('click', () => {
  if (!sp.isConfigured()) { location.href = './'; return; }
  if (!sp.isLoggedIn()) { sp.login('karten.html').catch((e) => toast(e.message)); return; }
  const ok = confirm(`Spotify-Verbindung${spName ? ` mit „${spName}“` : ''} löschen?\n\n`
    + 'Danach meldest du dich bei Spotify komplett neu an und kannst ein anderes Konto wählen.');
  if (ok) { sp.forgetConnection(); spName = ''; renderSpotifyBar(); renderTable(); toast('Spotify-Verbindung gelöscht.'); }
});

renderSpotifyBar();
renderTable();
