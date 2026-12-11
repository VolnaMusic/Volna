import { api } from './api.js';
import {
  confirmDialog,
  esc,
  fmtLongTime,
  fmtNumber,
  icon,
  openModal,
  plural,
  toast
} from './ui.js';
import {
  bindPlaylistCards,
  bindTracks,
  emptyState,
  listMeta,
  mosaic,
  openTrackMenu,
  playTracks,
  playlistCard,
  playlistCovers,
  timeAgo,
  totalDuration,
  trackRow,
  uniqueTracks
} from './views-shared.js';
import { applyLibrary, findPlaylist, refreshLibrary, sourceName, state } from './state.js';
import { openFilePicker } from './upload.js';
import { player } from './player.js';

function head(title, sub, actions = '') {
  return `<div class="page-head">
    <div>
      <h1 class="page-title">${esc(title)}</h1>
      ${sub ? `<div class="page-sub">${esc(sub)}</div>` : ''}
    </div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

/* ------------------- Playlist import / export ------------------- */

const PLAYLISTS_EXPORT_VERSION = 1;

function cleanImportText(value, max = 200) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeImportedTrack(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanImportText(raw.title, 180);
  if (!title) return null;
  const artist = cleanImportText(raw.artist, 160);
  const source = cleanImportText(raw.source, 30);
  return {
    id: cleanImportText(raw.id, 200) || `import:${title}:${artist}:${source}`.slice(0, 200),
    source,
    sourceName: cleanImportText(raw.sourceName, 40),
    title,
    artist: artist || 'Неизвестный исполнитель',
    album: cleanImportText(raw.album, 160),
    cover: cleanImportText(raw.cover, 600),
    duration: Math.max(0, Math.min(24 * 3600, Number(raw.duration) || 0)),
    audio: cleanImportText(raw.audio, 1200),
    page: cleanImportText(raw.page, 800),
    playable: raw.playable !== false
  };
}

function exportPlaylists(list) {
  const playlists = Array.isArray(list) ? list : state.library.playlists || [];
  const payload = {
    app: 'Nothing',
    type: 'playlists',
    version: PLAYLISTS_EXPORT_VERSION,
    label: 'Плейлисты Nothing',
    description: 'Плейлисты и треки библиотеки Nothing',
    exportedAt: new Date().toISOString(),
    count: playlists.length,
    playlists: playlists.map((playlist) => ({
      id: cleanImportText(playlist.id, 200),
      name: cleanImportText(playlist.name, 80) || 'Без названия',
      description: cleanImportText(playlist.description, 300),
      cover: cleanImportText(playlist.cover, 600),
      createdAt: playlist.createdAt || null,
      updatedAt: playlist.updatedAt || null,
      tracks: (playlist.tracks || [])
        .map(normalizeImportedTrack)
        .filter(Boolean)
    }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `nothing-playlists-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Экспортировано плейлистов: ${playlists.length}`, 'success');
}

const playlistsView = { filter: '', sort: 'recent' };
const historyView = { filter: '' };

function exportPlaylistsCsv(list) {
  const playlists = Array.isArray(list) ? list : state.library.playlists || [];
  const quote = (value) => `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
  const rows = [['playlist', 'title', 'artist', 'album', 'source', 'duration', 'audio', 'page']];
  for (const playlist of playlists) {
    for (const track of playlist.tracks || []) {
      rows.push([
        playlist.name,
        track.title,
        track.artist,
        track.album,
        track.source,
        Math.round(Number(track.duration) || 0),
        track.audio,
        track.page
      ]);
    }
  }
  downloadText(
    `\uFEFF${rows.map((row) => row.map(quote).join(',')).join('\r\n')}`,
    'text/csv;charset=utf-8',
    `nothing-playlists-${new Date().toISOString().slice(0, 10)}.csv`
  );
  toast(`Экспортировано в CSV: ${rows.length - 1} треков`, 'success');
}

function downloadText(content, type, filename) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportPlaylistsM3u(list) {
  const playlists = Array.isArray(list) ? list : state.library.playlists || [];
  const lines = ['#EXTM3U', '#PLAYLIST:Nothing'];
  for (const playlist of playlists) {
    lines.push(`#PLAYLIST:${cleanImportText(playlist.name, 80) || 'Без названия'}`);
    for (const raw of playlist.tracks || []) {
      const track = normalizeImportedTrack(raw);
      if (!track || !track.title) continue;
      lines.push(`#EXTINF:${Math.max(0, Math.round(track.duration || 0))},${cleanImportText(track.artist, 120) || 'Неизвестный исполнитель'} - ${track.title}`);
      const audio = String(track.audio || '');
      lines.push(/^https?:\/\//i.test(audio) ? audio : `# ${track.title}`);
    }
  }
  downloadText(lines.join('\r\n'), 'audio/x-mpegurl;charset=utf-8', `nothing-playlists-${new Date().toISOString().slice(0, 10)}.m3u8`);
  toast(`Экспортировано плейлистов в M3U8: ${playlists.length}`, 'success');
}

function parseM3u(text, fileName) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const tracks = [];
  let pending = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#EXTINF:/i.test(line)) {
      const value = line.slice(8).split(',').slice(1).join(',').trim();
      const dash = value.indexOf(' - ');
      pending = dash > 0
        ? { artist: value.slice(0, dash).trim(), title: value.slice(dash + 3).trim() }
        : { artist: '', title: value };
      continue;
    }
    if (line.startsWith('#')) continue;
    const audio = /^https?:\/\//i.test(line) ? line : '';
    const title = pending && pending.title ? pending.title : 'Без названия';
    const artist = pending && pending.artist ? pending.artist : 'Неизвестный исполнитель';
    tracks.push({
      id: `m3u:${audio || `${artist}:${title}`}`.slice(0, 200),
      title,
      artist,
      album: '',
      cover: '',
      duration: 0,
      audio,
      page: audio,
      source: audio ? 'custom' : '',
      playable: Boolean(audio)
    });
    pending = null;
  }
  return {
    name: cleanImportText(String(fileName || '').replace(/\.(m3u8?|json)$/i, ''), 80) || 'Импортированный M3U',
    tracks
  };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function parseCsvPlaylists(text) {
  const rows = parseCsv(String(text || '').replace(/^\uFEFF/, ''));
  if (rows.length < 2) return [];
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const column = (name) => header.indexOf(name);
  const idx = {
    playlist: column('playlist'),
    title: column('title'),
    artist: column('artist'),
    album: column('album'),
    source: column('source'),
    duration: column('duration'),
    audio: column('audio'),
    page: column('page')
  };
  if (idx.title < 0) return [];
  const groups = new Map();
  for (const row of rows.slice(1)) {
    const title = cleanImportText(row[idx.title], 180);
    if (!title) continue;
    const name = cleanImportText(idx.playlist >= 0 ? row[idx.playlist] : '', 80) || 'Импортированный CSV';
    const artist = cleanImportText(idx.artist >= 0 ? row[idx.artist] : '', 160);
    const track = {
      id: `csv:${title}:${artist}`.slice(0, 200),
      title,
      artist,
      album: cleanImportText(idx.album >= 0 ? row[idx.album] : '', 160),
      source: cleanImportText(idx.source >= 0 ? row[idx.source] : '', 30),
      duration: Math.max(0, Number(idx.duration >= 0 ? row[idx.duration] : 0) || 0),
      audio: cleanImportText(idx.audio >= 0 ? row[idx.audio] : '', 1200),
      page: cleanImportText(idx.page >= 0 ? row[idx.page] : '', 800),
      cover: '',
      playable: true
    };
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(track);
  }
  return [...groups.entries()].map(([name, tracks]) => ({ name, description: 'Импортировано из CSV', tracks }));
}

async function resolveM3uTracks(tracks) {
  const resolved = new Array(tracks.length);
  const limit = Math.min(60, tracks.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, limit) }, async () => {
      while (cursor < limit) {
        const index = cursor;
        cursor += 1;
        const track = tracks[index];
        if (track.audio) {
          resolved[index] = track;
          continue;
        }
        try {
          const found = await api.search(`${track.artist} ${track.title}`.trim(), ['deezer', 'itunes']);
          const match = (found.tracks || []).find((item) => item && api.streamUrl(item));
          resolved[index] = match || track;
        } catch {
          resolved[index] = track;
        }
      }
    })
  );
  for (let i = limit; i < tracks.length; i += 1) resolved[i] = tracks[i];
  return resolved.filter(Boolean);
}

async function importPlaylists(file, onDone) {
  let data;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('Файл слишком большой');
    const text = await file.text();
    const name = String(file.name || '').toLowerCase();
    if (name.endsWith('.csv') || /^\uFEFF?playlist,title/i.test(text)) {
      const groups = parseCsvPlaylists(text);
      if (!groups.length) {
        toast('В CSV-файле не найдено треков', 'error');
        return;
      }
      data = { playlists: groups };
    } else if (name.endsWith('.m3u') || name.endsWith('.m3u8') || /^#EXTM3U/i.test(text)) {
      const parsed = parseM3u(text, file.name);
      if (!parsed.tracks.length) {
        toast('В M3U-файле не найдено треков', 'error');
        return;
      }
      data = {
        playlists: [{ name: parsed.name, description: 'Импортировано из M3U', tracks: await resolveM3uTracks(parsed.tracks) }]
      };
    } else {
      data = JSON.parse(text);
    }
  } catch (err) {
    toast(`Не удалось прочитать файл: ${err.message || 'битый файл'}`, 'error');
    return;
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.playlists)) {
    toast('Некорректный файл: нужен список плейлистов', 'error');
    return;
  }
  const version = Number(data.version || 1);
  if (!Number.isFinite(version) || version > PLAYLISTS_EXPORT_VERSION) {
    toast('Файл создан в более новой версии Nothing', 'error');
    return;
  }

  const knownIds = new Set((state.library.playlists || []).map((p) => p.id).filter(Boolean).map(String));
  let created = 0;
  let addedTracks = 0;
  let skipped = 0;
  let failed = 0;

  for (const raw of data.playlists) {
    if (!raw || typeof raw !== 'object') continue;
    const sourceId = cleanImportText(raw.id, 200);
    if (sourceId && knownIds.has(sourceId)) {
      skipped += 1;
      continue;
    }
    const name = cleanImportText(raw.name, 80) || 'Импортированный плейлист';
    const description = cleanImportText(raw.description, 300);
    const seen = new Set();
    const tracks = (Array.isArray(raw.tracks) ? raw.tracks : [])
      .map(normalizeImportedTrack)
      .filter((track) => {
        if (!track || seen.has(track.id)) return false;
        seen.add(track.id);
        return true;
      });
    try {
      const result = await api.createPlaylist(name, description);
      const id = result && result.playlist && result.playlist.id;
      if (!id) throw new Error('Сервер не вернул плейлист');
      created += 1;
      knownIds.add(sourceId || String(id));
      for (const track of tracks) {
        try {
          await api.addTrackToPlaylist(id, track);
          addedTracks += 1;
        } catch {
          // отдельный трек мог быть недоступен — остальные импортируем
        }
      }
    } catch {
      failed += 1;
    }
  }

  await refreshLibrary(true);
  if (onDone) onDone();
  const summary = `Плейлистов: ${created}, треков: ${addedTracks}`;
  if (created) {
    toast(`Импорт завершён. ${summary}${skipped ? `, пропущено: ${skipped}` : ''}`, 'success');
  } else if (skipped && !failed) {
    toast(`Эти плейлисты уже есть в библиотеке (пропущено: ${skipped})`, 'info');
  } else {
    toast('Не удалось импортировать плейлисты', 'error');
  }
}

/* ------------------------- Statistics ------------------------- */

function historyEntries(history) {
  return (history || [])
    .map((item) => {
      const track = item && item.track ? item.track : item;
      return {
        artist: cleanImportText(item && item.artist || track && track.artist, 160) || 'Неизвестный исполнитель',
        source: cleanImportText(item && item.source || track && track.source, 30),
        at: Number(item && item.at) || 0
      };
    })
    .filter((entry) => entry.at > 0);
}

function topCounts(values, limit = 5) {
  const counts = new Map();
  values.forEach((value) => {
    if (!value) return;
    counts.set(value, (counts.get(value) || 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

function timeOfDay(at) {
  const hour = new Date(at).getHours();
  if (hour >= 5 && hour < 12) return 'Утро';
  if (hour >= 12 && hour < 18) return 'День';
  if (hour >= 18 && hour < 24) return 'Вечер';
  return 'Ночь';
}

function barRows(items, total) {
  if (!items.length || !total) return '<p class="note">Пока нет данных</p>';
  return items
    .map(([label, count]) => {
      const width = Math.max(2, Math.round((count / total) * 100));
      return `<div class="stat-bar">
        <span class="stat-bar__label" title="${esc(label)}">${esc(label)}</span>
        <span class="stat-bar__track"><span class="stat-bar__fill" style="width:${width}%"></span></span>
        <span class="stat-bar__value">${count}</span>
      </div>`;
    })
    .join('');
}

function statsMarkup(history, detailed = false) {
  const entries = historyEntries(history);
  const total = entries.length;
  const limit = detailed ? 8 : 3;
  const artists = topCounts(entries.map((entry) => entry.artist), limit);
  const sources = topCounts(entries.map((entry) => entry.source ? sourceName({ source: entry.source }) : 'Неизвестно'), limit);
  const byTime = topCounts(entries.map((entry) => timeOfDay(entry.at)), 4);
  const timeOrder = ['Утро', 'День', 'Вечер', 'Ночь'];
  const timeRows = timeOrder.map((label) => {
    const found = byTime.find(([name]) => name === label);
    return [label, found ? found[1] : 0];
  });
  return `<div class="stats-panel">
    <div class="stats-panel__head">
      <div><div class="stats-panel__title">Статистика</div><div class="stats-panel__sub">По вашей локальной истории прослушиваний</div></div>
      <div class="stats-panel__total"><b>${fmtNumber(total)}</b><span>прослушиваний</span></div>
    </div>
    ${total ? `<div class="stats-panel__grid">
      <div class="stats-panel__block"><div class="stats-panel__label">Любимые исполнители</div>${barRows(artists, total)}</div>
      <div class="stats-panel__block"><div class="stats-panel__label">Сервисы</div>${barRows(sources, total)}</div>
      <div class="stats-panel__block"><div class="stats-panel__label">Время суток</div>${barRows(timeRows, total)}</div>
    </div>` : '<p class="note">История пуста — включите трек, и статистика появится здесь.</p>'}
  </div>`;
}

function openStatsModal() {
  openModal({
    title: 'Статистика прослушивания',
    sub: 'Подсчитано по истории на этом устройстве',
    body: `${statsMarkup(state.library.history, true)}
      <div class="modal__actions"><button class="btn btn--ghost" data-close>Закрыть</button></div>`
  });
}

export function createPlaylistModal(onCreated) {
  const { close } = openModal({
    title: 'Новый плейлист',
    sub: 'Дайте ему имя — треки добавите позже',
    body: `<div class="field"><label>Название</label><input class="input" data-name placeholder="Например, Ночная дорога" maxlength="60"></div>
      <div class="field"><label>Описание (необязательно)</label><input class="input" data-desc placeholder="Настроение, повод, атмосфера" maxlength="120"></div>
      <div class="modal__actions">
        <button class="btn btn--ghost" data-close>Отмена</button>
        <button class="btn btn--accent" data-create>Создать</button>
      </div>`,
    onMount(root, closeFn) {
      const name = root.querySelector('[data-name]');
      const desc = root.querySelector('[data-desc]');
      const create = async () => {
        const value = name.value.trim();
        if (!value) {
          name.focus();
          return;
        }
        try {
          const res = await api.createPlaylist(value, desc.value.trim());
          closeFn();
          await refreshLibrary(true);
          toast('Плейлист создан', 'success');
          if (onCreated) onCreated(res.playlist);
        } catch (err) {
          toast(err.message, 'error');
        }
      };
      root.querySelector('[data-create]').onclick = create;
      name.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') create();
      });
    }
  });
  void close;
}

export async function renderLibrary(root, params = {}) {
  const tab = ['playlists', 'tracks', 'uploads', 'history'].includes(params.tab) ? params.tab : 'playlists';
  const lib = state.library;
  const likesCount = lib.likes.length;
  const statLiked = `${fmtNumber(likesCount)}`;
  root.innerHTML = `<div class="page-enter">
    ${head('Библиотека', 'Ваши треки, загрузки и плейлисты', `
      <button class="btn" data-stats>${icon('layers')} Статистика</button>
      <button class="btn" data-export>${icon('download')} Экспорт JSON</button>
      <button class="btn" data-export-m3u>${icon('download')} Экспорт M3U8</button>
      <button class="btn" data-import>${icon('upload')} Импорт</button>
      <button class="btn" data-upload>${icon('upload')} Загрузить</button>`)}
    <input type="file" id="playlistImportInput" accept=".json,.m3u,.m3u8,.csv,application/json,audio/x-mpegurl,application/vnd.apple.mpegurl,text/csv" hidden>
    <div class="note" style="margin-bottom:14px">Импорт поддерживает JSON, M3U, M3U8 и CSV — файл можно просто перетащить на страницу библиотеки.</div>
    <div class="stat-row">
      <div class="stat-card"><div class="stat-card__value">${statLiked}</div><div class="stat-card__label">в любимых</div></div>
      <div class="stat-card"><div class="stat-card__value">${lib.playlists.length}</div><div class="stat-card__label">плейлистов</div></div>
      <div class="stat-card"><div class="stat-card__value">${lib.uploads.length}</div><div class="stat-card__label">загрузок</div></div>
      <div class="stat-card"><div class="stat-card__value">${fmtNumber((lib.stats && lib.stats.plays) || 0)}</div><div class="stat-card__label">прослушиваний</div></div>
    </div>
    ${statsMarkup(lib.history)}
    <div class="tabs">
      ${[
        ['playlists', 'Плейлисты'],
        ['tracks', 'Любимые треки'],
        ['uploads', 'Загрузки'],
        ['history', 'История']
      ]
        .map(([id, label]) => `<a class="tab ${tab === id ? 'is-active' : ''}" href="#/library?tab=${id}">${label}</a>`)
        .join('')}
    </div>
    <div id="libraryBody"></div>
  </div>`;

  root.querySelector('[data-upload]').addEventListener('click', () => openFilePicker());
  root.querySelector('[data-stats]').addEventListener('click', openStatsModal);
  root.querySelector('[data-export]').addEventListener('click', exportPlaylists);
  root.querySelector('[data-export-m3u]').addEventListener('click', exportPlaylistsM3u);
  const importInput = root.querySelector('#playlistImportInput');
  root.querySelector('[data-import]').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!file) return;
    await importPlaylists(file, () => renderLibrary(root, { tab }));
  });
  const playlistFile = (file) => /\.(json|m3u|m3u8|csv)$/i.test(String(file && file.name || ''));
  const hideUploadOverlay = () => {
    const overlay = document.getElementById('dropOverlay');
    if (overlay) overlay.classList.remove('is-visible');
  };
  root.addEventListener('dragover', (event) => {
    const files = event.dataTransfer && event.dataTransfer.files;
    if (!files || ![...files].some(playlistFile)) return;
    event.preventDefault();
    event.stopPropagation();
    hideUploadOverlay();
  });
  root.addEventListener('drop', async (event) => {
    const files = event.dataTransfer && event.dataTransfer.files;
    const playlistFiles = files ? [...files].filter(playlistFile) : [];
    if (!playlistFiles.length) return;
    event.preventDefault();
    event.stopPropagation();
    hideUploadOverlay();
    for (const file of playlistFiles) await importPlaylists(file, null);
    await renderLibrary(root, { tab });
  });
  const body = root.querySelector('#libraryBody');

  if (tab === 'playlists') {
    body.innerHTML = `
      <div class="library-tools">
        <label class="queue-filter">${icon('search')}<input data-playlist-filter placeholder="Найти плейлист" aria-label="Поиск плейлистов" value="${esc(playlistsView.filter)}"></label>
        <select class="queue-sort" data-playlist-sort aria-label="Сортировка плейлистов">
          <option value="recent">Недавние</option>
          <option value="name">По названию</option>
          <option value="tracks">По числу треков</option>
        </select>
        <button class="btn btn--sm btn--ghost" data-merge-playlists>${icon('layers')} Объединить</button>
        <button class="btn btn--sm btn--ghost" data-export-csv>${icon('download')} CSV</button>
      </div>
      <div class="playlist-grid" data-playlist-grid></div>`;
    const grid = body.querySelector('[data-playlist-grid]');
    const paintGrid = () => {
      let list = [...lib.playlists];
      const needle = playlistsView.filter.trim().toLowerCase();
      if (needle) list = list.filter((playlist) => String(playlist.name).toLowerCase().includes(needle));
      if (playlistsView.sort === 'name') list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
      else if (playlistsView.sort === 'tracks') list.sort((a, b) => (b.tracks ? b.tracks.length : 0) - (a.tracks ? a.tracks.length : 0));
      else list.sort((a, b) => (Number(b.updatedAt) || Number(b.createdAt) || 0) - (Number(a.updatedAt) || Number(a.createdAt) || 0));
      grid.innerHTML = `<article class="playlist-card" data-new-playlist>
          <div class="playlist-card__art" style="display:grid;place-items:center;background:rgba(255,255,255,.035);border:1px dashed rgba(255,255,255,.15)">
            ${icon('plus')}
          </div>
          <div class="playlist-card__title">Новый плейлист</div>
          <div class="playlist-card__sub">Соберите свой набор</div>
        </article>
        ${list.map(playlistCard).join('')}
        ${!list.length ? `<p class="note" style="grid-column:1/-1">${lib.playlists.length ? 'Плейлистов с таким названием нет.' : 'Плейлистов пока нет. Создайте первый — или добавьте трек в плейлист из поиска.'}</p>` : ''}`;
      grid.querySelector('[data-new-playlist]').addEventListener('click', () =>
        createPlaylistModal((playlist) => {
          location.hash = `#/playlist/${playlist.id}`;
        })
      );
      bindPlaylistCards(grid, (id) => { location.hash = `#/playlist/${id}`; });
      grid.querySelectorAll('[data-playlist-id]').forEach((el) => {
        el.addEventListener('contextmenu', (event) => {
          event.preventDefault();
          const playlist = findPlaylist(el.dataset.playlistId);
          if (!playlist) return;
          openMenuForPlaylist(playlist, event.clientX, event.clientY);
        });
      });
    };
    paintGrid();
    const filter = body.querySelector('[data-playlist-filter]');
    filter.addEventListener('input', () => {
      playlistsView.filter = filter.value;
      paintGrid();
    });
    const sort = body.querySelector('[data-playlist-sort]');
    sort.value = playlistsView.sort;
    sort.addEventListener('change', () => {
      playlistsView.sort = sort.value;
      paintGrid();
    });
    body.querySelector('[data-merge-playlists]').addEventListener('click', openMergePlaylists);
    body.querySelector('[data-export-csv]').addEventListener('click', () => exportPlaylistsCsv());
    return;
  }

  if (tab === 'tracks') {
    if (!lib.likes.length) {
      body.innerHTML = emptyState({
        iconName: 'heart',
        title: 'Любимых треков пока нет',
        text: 'Нажмите на сердечко в плеере или списке треков — всё соберётся здесь.',
        actionLabel: 'Найти музыку',
        actionAttr: 'data-go="#/search"'
      });
      return;
    }
    body.innerHTML = `<div class="playlist-actions">
        <button class="fab" data-liked-play aria-label="Слушать">${icon('play')}</button>
        <button class="fab fab--ghost" data-liked-shuffle aria-label="Перемешать">${icon('shuffle')}</button>
        <span class="dim" style="font-size:12px">${esc(listMeta(lib.likes))}</span>
      </div>
      <div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
      <div class="tracklist">${lib.likes.map((t, i) => trackRow(t, i)).join('')}</div>`;
    bindTracks(body, lib.likes, { title: 'Любимые треки', type: 'liked' });
    body.querySelector('[data-liked-play]').addEventListener('click', () =>
      playTracks(lib.likes, 0, { title: 'Любимые треки', type: 'liked' })
    );
    body.querySelector('[data-liked-shuffle]').addEventListener('click', () => {
      const shuffled = [...lib.likes].sort(() => Math.random() - 0.5);
      playTracks(shuffled, 0, { title: 'Любимые треки', type: 'liked' });
    });
    return;
  }

  if (tab === 'uploads') {
    body.innerHTML = `<div class="playlist-actions">
        <button class="btn btn--accent" data-upload-2>${icon('upload')} Загрузить файлы</button>
        <span class="dim" style="font-size:12px">mp3 · flac · wav · m4a · ogg, до 1 ГБ</span>
      </div>
      <div id="uploadDrop" style="border:1px dashed rgba(255,255,255,.14);border-radius:18px;padding:26px;text-align:center;color:var(--dim);font-size:12.5px;margin-bottom:20px;transition:all .2s">
        Перетащите аудиофайлы сюда — они появятся в библиотеке и будут играть без интернета
      </div>
      ${
        lib.uploads.length
          ? `<div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
             <div class="tracklist">${lib.uploads.map((t, i) => trackRow(t, i)).join('')}</div>`
          : emptyState({
              iconName: 'upload',
              title: 'Загрузок пока нет',
              text: 'Добавьте свои файлы — плеер возьмёт их в общую очередь.',
              actionLabel: 'Выбрать файлы',
              actionAttr: 'data-upload-3'
            })
      }`;
    const reload = () => renderLibrary(root, { tab: 'uploads' });
    body.querySelector('[data-upload-2]').addEventListener('click', () => openFilePicker(reload));
    const emptyButton = body.querySelector('[data-upload-3]');
    if (emptyButton) emptyButton.addEventListener('click', () => openFilePicker(reload));
    bindTracks(body, lib.uploads, {
      title: 'Загрузки',
      type: 'uploads',
      onDeleteUpload: async (track) => {
        const ok = await confirmDialog({
          title: 'Удалить загрузку?',
          text: `«${track.title}» будет удалён с диска.`,
          confirm: 'Удалить'
        });
        if (!ok) return;
        try {
          await api.deleteUpload(track.id);
          await refreshLibrary(true);
          toast('Файл удалён', 'success');
          reload();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
    const drop = body.querySelector('#uploadDrop');
    ['dragenter', 'dragover'].forEach((name) =>
      drop.addEventListener(name, (event) => {
        event.preventDefault();
        drop.style.borderColor = 'rgba(var(--accent-rgb), .6)';
        drop.style.background = 'rgba(var(--accent-rgb), .06)';
      })
    );
    ['dragleave', 'drop'].forEach((name) =>
      drop.addEventListener(name, (event) => {
        event.preventDefault();
        drop.style.borderColor = '';
        drop.style.background = '';
      })
    );
    drop.addEventListener('drop', async (event) => {
      const files = event.dataTransfer && event.dataTransfer.files;
      if (!files || !files.length) return;
      const { uploadFiles } = await import('./upload.js');
      await uploadFiles(files, { onUploaded: reload });
    });
    return;
  }

  if (tab === 'history') {
    const seenHistory = new Set();
    const allItems = (lib.history || []).filter((item) => {
      const track = item && item.track ? item.track : item;
      const id = String((track && track.id) || (item && item.trackId) || '');
      const key = `${id}:${Math.floor((Number(item && item.at) || 0) / 60000)}`;
      if (!id || seenHistory.has(key)) return false;
      seenHistory.add(key);
      return true;
    }).slice(0, 60);
    if (!allItems.length) {
      body.innerHTML = emptyState({
        iconName: 'clock',
        title: 'История пуста',
        text: 'Включите любой трек — он появится здесь.',
        actionLabel: 'На волну',
        actionAttr: 'data-go="#/wave"'
      });
      return;
    }
    const needle = historyView.filter.trim().toLowerCase();
    const items = allItems.filter((item) => {
      const track = item.track || item;
      return !needle || `${track.title} ${track.artist}`.toLowerCase().includes(needle);
    });
    const tracks = uniqueTracks(items, 60);
    body.innerHTML = `<div class="library-tools">
        <label class="queue-filter">${icon('search')}<input data-history-filter placeholder="Найти в истории" aria-label="Поиск в истории" value="${esc(historyView.filter)}"></label>
        <button class="btn btn--sm btn--ghost" data-history-clear>${icon('trash')} Очистить историю</button>
      </div>
      <div class="playlist-actions">
        <button class="fab" data-history-play aria-label="Слушать">${icon('play')}</button>
        <span class="dim" style="font-size:12px">${tracks.length} ${plural(tracks.length, 'уникальный трек', 'уникальных трека', 'уникальных треков')}</span>
      </div>
      ${items.length
        ? `<div class="tracklist">${items
            .map((item, i) => {
              const track = item.track || item;
              return `<div class="history-item" data-history-item="${esc(`${track.title} ${track.artist}`.toLowerCase())}" style="display:flex;flex-direction:column">
                ${trackRow(track, i, { number: i + 1, showAlbum: false })}
                <div class="note" style="margin:-4px 0 4px 92px">${esc(timeAgo(item.at))}</div>
              </div>`;
            })
            .join('')}</div>`
        : `<p class="note">Ничего не найдено по запросу «${esc(historyView.filter)}».</p>`}`;
    const historyTracks = items.map((item) => item.track || item);
    if (items.length) bindTracks(body, historyTracks, { title: 'История', type: 'history' });
    const playButton = body.querySelector('[data-history-play]');
    if (playButton) {
      playButton.addEventListener('click', () => {
        if (historyTracks.length) playTracks(uniqueTracks(historyTracks, 60), 0, { title: 'История', type: 'history' });
      });
    }
    const historyFilter = body.querySelector('[data-history-filter]');
    historyFilter.addEventListener('input', () => {
      historyView.filter = historyFilter.value;
      const value = historyFilter.value.trim().toLowerCase();
      body.querySelectorAll('[data-history-item]').forEach((el) => {
        el.hidden = Boolean(value) && !el.dataset.historyItem.includes(value);
      });
    });
    body.querySelector('[data-history-clear]').addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Очистить историю?',
        text: 'История прослушиваний и статистика по ней будут удалены. Плейлисты и любимые треки останутся.',
        confirm: 'Очистить'
      });
      if (!ok) return;
      try {
        await api.clearHistory();
        await refreshLibrary(true);
        toast('История очищена', 'success');
        renderLibrary(root, { tab: 'history' });
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
}

function openMergePlaylists() {
  const playlists = state.library.playlists || [];
  if (playlists.length < 2) {
    toast('Нужно минимум два плейлиста', 'info');
    return;
  }
  openModal({
    title: 'Объединить плейлисты',
    sub: 'Выберите плейлисты — повторяющиеся треки попадут в новый один раз',
    body: `<div class="field"><label>Название нового плейлиста</label><input class="input" data-merge-name placeholder="Например, Всё лучшее" maxlength="60"></div>
      <div class="merge-list">${playlists
        .map(
          (playlist) => `<label class="merge-item"><input type="checkbox" value="${esc(playlist.id)}"> <span>${esc(playlist.name)}</span><small>${playlist.tracks.length} треков</small></label>`
        )
        .join('')}</div>
      <div class="modal__actions">
        <button class="btn btn--ghost" data-close>Отмена</button>
        <button class="btn btn--accent" data-merge>Объединить</button>
      </div>`,
    onMount(root, close) {
      root.querySelector('[data-merge]').addEventListener('click', async (event) => {
        const ids = [...root.querySelectorAll('.merge-item input:checked')].map((input) => input.value);
        if (ids.length < 2) {
          toast('Выберите минимум два плейлиста', 'info');
          return;
        }
        const button = event.currentTarget;
        button.disabled = true;
        const name = root.querySelector('[data-merge-name]').value.trim() || 'Общий плейлист';
        try {
          const result = await api.mergePlaylists(ids, name);
          await refreshLibrary(true);
          close();
          toast(`Объединено плейлистов: ${result.mergedFrom}`, 'success');
          location.hash = `#/playlist/${result.playlist.id}`;
        } catch (err) {
          toast(err.message, 'error');
          button.disabled = false;
        }
      });
    }
  });
}

function openMenuForPlaylist(playlist, x, y) {
  const items = [
    { key: 'open', label: 'Открыть', icon: 'folder', action: () => { location.hash = `#/playlist/${playlist.id}`; } },
    { key: 'play', label: 'Слушать', icon: 'play', action: () => playTracks(playlist.tracks, 0, { title: playlist.name, type: 'playlist', id: playlist.id }) },
    {
      key: 'queue',
      label: 'Добавить в очередь',
      icon: 'queue',
      action: () => {
        if (player.enqueue(playlist.tracks)) toast(`В очередь: ${playlist.tracks.length}`, 'success');
      }
    },
    {
      key: 'duplicate',
      label: 'Дублировать',
      icon: 'copy',
      action: async () => {
        try {
          const result = await api.duplicatePlaylist(playlist.id);
          await refreshLibrary(true);
          toast('Плейлист дублирован', 'success');
          location.hash = `#/playlist/${result.playlist.id}`;
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    },
    { key: 'merge', label: 'Объединить плейлисты…', icon: 'layers', action: () => openMergePlaylists() },
    {
      key: 'cover',
      label: 'Обложка из первого трека',
      icon: 'palette',
      action: async () => {
        const cover = ((playlist.tracks || [])[0] || {}).cover;
        if (!cover) {
          toast('В плейлисте нет треков с обложкой', 'info');
          return;
        }
        try {
          await api.updatePlaylist(playlist.id, { cover });
          await refreshLibrary(true);
          toast('Обложка обновлена', 'success');
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    },
    {
      key: 'clear',
      label: 'Очистить плейлист',
      icon: 'trash',
      danger: true,
      action: async () => {
        if (!playlist.tracks.length) {
          toast('Плейлист уже пуст', 'info');
          return;
        }
        const ok = await confirmDialog({
          title: 'Очистить плейлист?',
          text: `Из «${playlist.name}» будут удалены все треки (${playlist.tracks.length}). Сами треки останутся в библиотеке.`,
          confirm: 'Очистить'
        });
        if (!ok) return;
        try {
          await api.removeTracksFromPlaylist(playlist.id, playlist.tracks.map((track) => track.id));
          await refreshLibrary(true);
          toast('Плейлист очищен', 'success');
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    },
    { key: 'export', label: 'Экспорт в JSON', icon: 'download', action: () => exportPlaylists([playlist]) },
    { key: 'export-m3u', label: 'Экспорт в M3U8', icon: 'download', action: () => exportPlaylistsM3u([playlist]) },
    { key: 'export-csv', label: 'Экспорт в CSV', icon: 'download', action: () => exportPlaylistsCsv([playlist]) },
    {
      key: 'rename',
      label: 'Переименовать',
      icon: 'edit',
      action: async () => {
        const name = prompt('Новое название', playlist.name);
        if (!name || !name.trim()) return;
        try {
          await api.updatePlaylist(playlist.id, { name: name.trim() });
          await refreshLibrary(true);
          toast('Название обновлено', 'success');
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    },
    '-',
    {
      key: 'delete',
      label: 'Удалить плейлист',
      icon: 'trash',
      danger: true,
      action: async () => {
        const ok = await confirmDialog({
          title: 'Удалить плейлист?',
          text: `«${playlist.name}» будет удалён. В течение нескольких секунд его можно вернуть.`,
          confirm: 'Удалить'
        });
        if (!ok) return;
        const snapshot = { name: playlist.name, description: playlist.description, tracks: playlist.tracks };
        try {
          await api.deletePlaylist(playlist.id);
          await refreshLibrary(true);
          toast('Плейлист удалён', 'info', 9000, {
            label: 'Вернуть',
            onClick: async () => {
              try {
                const result = await api.importPlaylist(snapshot);
                await refreshLibrary(true);
                toast('Плейлист восстановлен', 'success');
                location.hash = `#/playlist/${result.playlist.id}`;
              } catch (err) {
                toast(err.message, 'error');
              }
            }
          });
          location.hash = '#/library?tab=playlists';
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    }
  ];
  import('./ui.js').then(({ openMenu }) => openMenu(items, x, y));
}

export async function renderPlaylist(root, params = {}) {
  const playlist = findPlaylist(params.id);
  if (!playlist) {
    root.innerHTML = `<div class="page-enter" style="padding-top:40px">
      ${emptyState({
        iconName: 'folder',
        title: 'Плейлист не найден',
        text: 'Возможно, он был удалён или ещё не загрузился.',
        actionLabel: 'В библиотеку',
        actionAttr: 'data-go="#/library"'
      })}
    </div>`;
    return;
  }
  const covers = playlistCovers(playlist);
  const total = totalDuration(playlist.tracks);
  const view = { filter: '', sort: 'order', selectMode: false, selected: new Set() };
  const visible = () => {
    let list = playlist.tracks.map((track, index) => ({ track, index }));
    const needle = view.filter.trim().toLowerCase();
    if (needle) {
      list = list.filter(({ track }) => `${track.title} ${track.artist} ${track.album || ''}`.toLowerCase().includes(needle));
    }
    if (view.sort === 'title') list = [...list].sort((a, b) => String(a.track.title).localeCompare(String(b.track.title), 'ru'));
    if (view.sort === 'artist') list = [...list].sort((a, b) => String(a.track.artist).localeCompare(String(b.track.artist), 'ru'));
    if (view.sort === 'duration') list = [...list].sort((a, b) => (Number(a.track.duration) || 0) - (Number(b.track.duration) || 0));
    return list;
  };
  root.innerHTML = `<div class="page-enter">
    <div class="playlist-hero">
      <div class="playlist-hero__art">${mosaic(covers)}</div>
      <div class="playlist-hero__meta">
        <div class="playlist-hero__kicker">Плейлист</div>
        <h1 class="playlist-hero__name">${esc(playlist.name)}</h1>
        <div class="playlist-hero__desc">${esc(playlist.description || 'Ваш личный плейлист')}</div>
        <div class="playlist-hero__stats">
          <span><b>${esc(state.user ? state.user.name : 'Вы')}</b></span>
          <span>${playlist.tracks.length} ${plural(playlist.tracks.length, 'трек', 'трека', 'треков')}</span>
          ${total ? `<span>${fmtLongTime(total)}</span>` : ''}
        </div>
      </div>
    </div>
    <div class="playlist-actions">
      <button class="fab" data-playlist-play aria-label="Слушать">${icon('play')}</button>
      <button class="fab fab--ghost" data-playlist-shuffle aria-label="Перемешать">${icon('shuffle')}</button>
      <button class="icon-btn" data-playlist-next title="Слушать следующим">${icon('queue')}</button>
      <button class="icon-btn" data-playlist-queue title="Добавить в очередь">${icon('plus')}</button>
      <button class="icon-btn" data-playlist-edit title="Редактировать">${icon('edit')}</button>
      <button class="icon-btn" data-playlist-menu title="Ещё">${icon('more')}</button>
    </div>
    ${playlist.tracks.length
      ? `<div class="library-tools">
          <label class="queue-filter">${icon('search')}<input data-track-filter placeholder="Найти трек" aria-label="Поиск в плейлисте" value="${esc(view.filter)}"></label>
          <select class="queue-sort" data-track-sort aria-label="Сортировка треков">
            <option value="order">По порядку</option>
            <option value="title">Название</option>
            <option value="artist">Исполнитель</option>
            <option value="duration">Длительность</option>
          </select>
          <button class="btn btn--sm btn--ghost" data-select-mode>${icon('check')} <span>Выбрать</span></button>
        </div>
        <div class="bulk-bar" data-bulk-bar hidden>
          <span data-bulk-count>Выбрано: 0</span>
          <div class="row">
            <button class="btn btn--sm" data-bulk-queue>${icon('plus')} В очередь</button>
            <button class="btn btn--sm btn--accent" data-bulk-remove>${icon('trash')} Удалить</button>
            <button class="btn btn--sm btn--ghost" data-bulk-cancel>Отмена</button>
          </div>
        </div>`
      : ''}
    <div data-playlist-tracks></div>
  </div>`;

  const holder = root.querySelector('[data-playlist-tracks]');
  const bulkBar = root.querySelector('[data-bulk-bar]');
  const updateBulk = () => {
    if (!bulkBar) return;
    bulkBar.hidden = !view.selectMode;
    const count = bulkBar.querySelector('[data-bulk-count]');
    if (count) count.textContent = `Выбрано: ${view.selected.size}`;
    bulkBar.querySelectorAll('button').forEach((button) => {
      if (button.dataset.bulkCancel) return;
      button.disabled = view.selected.size === 0;
    });
  };

  const removeTrack = async (track) => {
    try {
      await api.removeTrackFromPlaylist(playlist.id, track.id);
      await refreshLibrary(true);
      toast('Трек убран из плейлиста', 'success');
      renderPlaylist(root, params);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const ctx = {
    title: playlist.name,
    type: 'playlist',
    id: playlist.id,
    onRemove: playlist.tracks.length ? removeTrack : undefined
  };

  const paintTracks = () => {
    const list = visible();
    const tracks = list.map(({ track }) => track);
    if (!playlist.tracks.length) {
      holder.innerHTML = emptyState({
        iconName: 'plus',
        title: 'Плейлист пуст',
        text: 'Найдите треки в поиске и добавьте их сюда через меню трека.',
        actionLabel: 'Найти музыку',
        actionAttr: 'data-go="#/search"'
      });
      return;
    }
    if (!tracks.length) {
      holder.innerHTML = emptyState({ iconName: 'search', title: 'Ничего не найдено', text: 'Сбросьте фильтр или выберите другой порядок.' });
      return;
    }
    holder.innerHTML = `<div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
      <div class="tracklist">${tracks.map((track, index) => trackRow(track, index, { selectable: view.selectMode })).join('')}</div>`;
    bindTracks(holder, tracks, ctx);
    if (view.sort === 'order' && !view.filter.trim()) {
      holder.querySelectorAll('.track[data-row]').forEach((row) => {
        row.addEventListener('dragover', (event) => {
          const types = event.dataTransfer ? [...event.dataTransfer.types] : [];
          if (!types.includes('application/x-nothing-track')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          row.classList.add('drag-over');
        });
        row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
        row.addEventListener('drop', async (event) => {
          const raw = event.dataTransfer && event.dataTransfer.getData('application/x-nothing-track');
          if (!raw) return;
          event.preventDefault();
          event.stopPropagation();
          row.classList.remove('drag-over');
          const to = Number(row.dataset.row);
          let dragged;
          try {
            dragged = JSON.parse(raw);
          } catch {
            return;
          }
          const from = playlist.tracks.findIndex((track) => track.id === dragged.id);
          if (from < 0 || from === to) return;
          try {
            await api.reorderPlaylist(playlist.id, from, to);
            await refreshLibrary(true);
            toast('Порядок треков обновлён', 'success');
            renderPlaylist(root, params);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    }
    if (view.selectMode) {
      holder.querySelectorAll('[data-select]').forEach((box, index) => {
        const track = tracks[index];
        box.checked = view.selected.has(track.id);
        box.addEventListener('click', (event) => event.stopPropagation());
        box.addEventListener('change', () => {
          if (box.checked) view.selected.add(track.id);
          else view.selected.delete(track.id);
          updateBulk();
        });
      });
    }
  };
  paintTracks();

  root.querySelector('[data-playlist-play]').addEventListener('click', () => {
    const tracks = visible().map(({ track }) => track);
    if (tracks.length) playTracks(tracks, 0, ctx);
    else toast('Добавьте треки в плейлист', 'info');
  });
  root.querySelector('[data-playlist-shuffle]').addEventListener('click', () => {
    const tracks = visible().map(({ track }) => track);
    if (!tracks.length) return toast('Добавьте треки в плейлист', 'info');
    playTracks([...tracks].sort(() => Math.random() - 0.5), 0, ctx);
  });
  root.querySelector('[data-playlist-next]').addEventListener('click', () => {
    const first = visible()[0];
    if (first) player.addNext(first.track);
  });
  root.querySelector('[data-playlist-queue]').addEventListener('click', () => {
    const tracks = visible().map(({ track }) => track);
    if (player.enqueue(tracks)) toast(`В очередь: ${tracks.length}`, 'success');
  });

  const filter = root.querySelector('[data-track-filter]');
  if (filter) {
    filter.addEventListener('input', () => {
      view.filter = filter.value;
      paintTracks();
    });
  }
  const sort = root.querySelector('[data-track-sort]');
  if (sort) {
    sort.addEventListener('change', () => {
      view.sort = sort.value;
      paintTracks();
    });
  }
  const selectMode = root.querySelector('[data-select-mode]');
  if (selectMode) {
    selectMode.addEventListener('click', () => {
      view.selectMode = !view.selectMode;
      if (!view.selectMode) view.selected.clear();
      selectMode.classList.toggle('is-on', view.selectMode);
      const label = selectMode.querySelector('span');
      if (label) label.textContent = view.selectMode ? 'Отменить выбор' : 'Выбрать';
      paintTracks();
      updateBulk();
    });
  }
  if (bulkBar) {
    updateBulk();
    bulkBar.querySelector('[data-bulk-queue]').addEventListener('click', () => {
      const tracks = playlist.tracks.filter((track) => view.selected.has(track.id));
      if (player.enqueue(tracks)) toast(`В очередь: ${tracks.length}`, 'success');
      view.selected.clear();
      paintTracks();
      updateBulk();
    });
    bulkBar.querySelector('[data-bulk-remove]').addEventListener('click', async () => {
      const ids = [...view.selected];
      if (!ids.length) return;
      const ok = await confirmDialog({
        title: 'Удалить треки из плейлиста?',
        text: `Будет удалено: ${ids.length}. Треки из вашей библиотеки не пропадут.`,
        confirm: 'Удалить'
      });
      if (!ok) return;
      try {
        await api.removeTracksFromPlaylist(playlist.id, ids);
        await refreshLibrary(true);
        toast(`Удалено: ${ids.length}`, 'success');
        renderPlaylist(root, params);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    bulkBar.querySelector('[data-bulk-cancel]').addEventListener('click', () => {
      view.selectMode = false;
      view.selected.clear();
      renderPlaylist(root, params);
    });
  }

  root.querySelector('[data-playlist-edit]').addEventListener('click', () => {
    openModal({
      title: 'Редактировать плейлист',
      body: `<div class="field"><label>Название</label><input class="input" data-name value="${esc(playlist.name)}" maxlength="60"></div>
        <div class="field"><label>Описание</label><input class="input" data-desc value="${esc(playlist.description || '')}" maxlength="120"></div>
        <div class="modal__actions"><button class="btn btn--ghost" data-close>Отмена</button><button class="btn btn--accent" data-save>Сохранить</button></div>`,
      onMount(modal, close) {
        modal.querySelector('[data-save]').onclick = async () => {
          try {
            await api.updatePlaylist(playlist.id, {
              name: modal.querySelector('[data-name]').value.trim() || playlist.name,
              description: modal.querySelector('[data-desc]').value.trim()
            });
            await refreshLibrary(true);
            close();
            toast('Плейлист обновлён', 'success');
            renderPlaylist(root, params);
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      }
    });
  });

  root.querySelector('[data-playlist-menu]').addEventListener('click', (event) => {
    event.stopPropagation();
    openMenuForPlaylist(playlist, event.clientX, event.clientY);
  });
}

const likedView = { sort: 'added' };

export function renderLiked(root) {
  let likes = state.library.likes;
  if (likedView.sort === 'title') likes = [...likes].sort((a, b) => String(a.title).localeCompare(String(b.title), 'ru'));
  else if (likedView.sort === 'artist') likes = [...likes].sort((a, b) => String(a.artist).localeCompare(String(b.artist), 'ru'));
  else if (likedView.sort === 'duration') likes = [...likes].sort((a, b) => (Number(a.duration) || 0) - (Number(b.duration) || 0));
  const covers = [...new Set(likes.map((t) => api.cover(t, 250)).filter(Boolean))];
  root.innerHTML = `<div class="page-enter">
    <div class="playlist-hero">
      <div class="playlist-hero__art">${mosaic(covers)}</div>
      <div class="playlist-hero__meta">
        <div class="playlist-hero__kicker">Коллекция</div>
        <h1 class="playlist-hero__name">Любимые треки</h1>
        <div class="playlist-hero__desc">Всё, что вы отметили сердечком</div>
        <div class="playlist-hero__stats"><span>${likes.length} ${plural(likes.length, 'трек', 'трека', 'треков')}</span></div>
      </div>
    </div>
    ${
      likes.length
        ? `<div class="playlist-actions">
            <button class="fab" data-liked-play>${icon('play')}</button>
            <button class="fab fab--ghost" data-liked-shuffle>${icon('shuffle')}</button>
          </div>
          <div class="library-tools">
            <label class="queue-filter">${icon('search')}<input data-likes-filter placeholder="Найти в любимых" aria-label="Поиск в любимых"></label>
            <select class="queue-sort" data-likes-sort aria-label="Сортировка любимых">
              <option value="added" ${likedView.sort === 'added' ? 'selected' : ''}>Недавно добавленные</option>
              <option value="title" ${likedView.sort === 'title' ? 'selected' : ''}>Название</option>
              <option value="artist" ${likedView.sort === 'artist' ? 'selected' : ''}>Исполнитель</option>
              <option value="duration" ${likedView.sort === 'duration' ? 'selected' : ''}>Длительность</option>
            </select>
            <button class="btn btn--sm btn--ghost" data-likes-export>${icon('download')} CSV</button>
          </div>
          <div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
          <div class="tracklist">${likes.map((t, i) => trackRow(t, i)).join('')}</div>`
        : emptyState({
            iconName: 'heart',
            title: 'Пока пусто',
            text: 'Ставьте лайки — и любимые треки соберутся здесь.',
            actionLabel: 'Найти музыку',
            actionAttr: 'data-go="#/search"'
          })
    }
  </div>`;
  if (!likes.length) return;
  bindTracks(root, likes, { title: 'Любимые треки', type: 'liked' });
  root.querySelector('[data-liked-play]').addEventListener('click', () =>
    playTracks(likes, 0, { title: 'Любимые треки', type: 'liked' })
  );
  root.querySelector('[data-liked-shuffle]').addEventListener('click', () =>
    playTracks([...likes].sort(() => Math.random() - 0.5), 0, { title: 'Любимые треки', type: 'liked' })
  );
  const sort = root.querySelector('[data-likes-sort]');
  sort.addEventListener('change', () => {
    likedView.sort = sort.value;
    renderLiked(root);
  });
  const exportButton = root.querySelector('[data-likes-export]');
  if (exportButton) {
    exportButton.addEventListener('click', () => exportPlaylistsCsv([{ name: 'Любимые треки', tracks: likes }]));
  }
  const filter = root.querySelector('[data-likes-filter]');
  filter.addEventListener('input', () => {
    const needle = filter.value.trim().toLowerCase();
    root.querySelectorAll('.track[data-row]').forEach((row) => {
      row.hidden = Boolean(needle) && !row.textContent.toLowerCase().includes(needle);
    });
  });
}

export function renderUploads(root) {
  const uploads = state.library.uploads;
  root.innerHTML = `<div class="page-enter">
    <div class="playlist-hero">
      <div class="playlist-hero__art">${mosaic([...new Set(uploads.map((t) => api.cover(t, 250)).filter(Boolean))])}</div>
      <div class="playlist-hero__meta">
        <div class="playlist-hero__kicker">Локальная музыка</div>
        <h1 class="playlist-hero__name">Загрузки</h1>
        <div class="playlist-hero__desc">Файлы, которые играют прямо с вашего компьютера</div>
        <div class="playlist-hero__stats"><span>${uploads.length} ${plural(uploads.length, 'файл', 'файла', 'файлов')}</span>${totalDuration(uploads) ? `<span>${fmtLongTime(totalDuration(uploads))}</span>` : ''}</div>
      </div>
    </div>
    <div class="playlist-actions">
      <button class="btn btn--accent" data-upload-here>${icon('upload')} Загрузить файлы</button>
      ${uploads.length ? `<button class="fab" data-uploads-play aria-label="Слушать">${icon('play')}</button>` : ''}
    </div>
    ${
      uploads.length
        ? `<div class="tracklist">${uploads.map((t, i) => trackRow(t, i)).join('')}</div>`
        : emptyState({
            iconName: 'upload',
            title: 'Добавьте свою музыку',
            text: 'Перетащите файлы в окно приложения или нажмите кнопку. Они сохранятся локально.',
            actionLabel: 'Выбрать файлы',
            actionAttr: 'data-upload-empty'
          })
    }
  </div>`;
  const reload = () => renderUploads(root);
  root.querySelector('[data-upload-here]').addEventListener('click', () => openFilePicker(reload));
  const empty = root.querySelector('[data-upload-empty]');
  if (empty) empty.addEventListener('click', () => openFilePicker(reload));
  if (uploads.length) {
    bindTracks(root, uploads, {
      title: 'Загрузки',
      type: 'uploads',
      onDeleteUpload: async (track) => {
        const ok = await confirmDialog({ title: 'Удалить файл?', text: `«${track.title}» будет удалён с диска.`, confirm: 'Удалить' });
        if (!ok) return;
        try {
          await api.deleteUpload(track.id);
          await refreshLibrary(true);
          reload();
          toast('Файл удалён', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
    root.querySelector('[data-uploads-play]').addEventListener('click', () =>
      playTracks(uploads, 0, { title: 'Загрузки', type: 'uploads' })
    );
  }
  void applyLibrary;
  void player;
  void openTrackMenu;
}
