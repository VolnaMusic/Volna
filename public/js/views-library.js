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
    app: 'Volna',
    type: 'playlists',
    version: PLAYLISTS_EXPORT_VERSION,
    label: 'Плейлисты Volna',
    description: 'Плейлисты и треки библиотеки Volna',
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
  link.download = `volna-playlists-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Экспортировано плейлистов: ${playlists.length}`, 'success');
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
  const lines = ['#EXTM3U', '#PLAYLIST:Volna'];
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
  downloadText(lines.join('\r\n'), 'audio/x-mpegurl;charset=utf-8', `volna-playlists-${new Date().toISOString().slice(0, 10)}.m3u8`);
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
    if (name.endsWith('.m3u') || name.endsWith('.m3u8') || /^#EXTM3U/i.test(text)) {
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
    toast('Файл создан в более новой версии Volna', 'error');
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
    <input type="file" id="playlistImportInput" accept=".json,.m3u,.m3u8,application/json,audio/x-mpegurl,application/vnd.apple.mpegurl" hidden>
    <div class="note" style="margin-bottom:14px">Импорт поддерживает JSON, M3U и M3U8 — файл можно просто перетащить на страницу библиотеки.</div>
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
  const playlistFile = (file) => /\.(json|m3u|m3u8)$/i.test(String(file && file.name || ''));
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
      <div class="playlist-grid" data-playlist-grid>
        <article class="playlist-card" data-new-playlist>
          <div class="playlist-card__art" style="display:grid;place-items:center;background:rgba(255,255,255,.035);border:1px dashed rgba(255,255,255,.15)">
            ${icon('plus')}
          </div>
          <div class="playlist-card__title">Новый плейлист</div>
          <div class="playlist-card__sub">Соберите свой набор</div>
        </article>
        ${lib.playlists.map(playlistCard).join('')}
      </div>
      ${!lib.playlists.length ? '<p class="note" style="margin-top:16px">Плейлистов пока нет. Создайте первый — или добавьте трек в плейлист из поиска.</p>' : ''}`;
    body.querySelector('[data-new-playlist]').addEventListener('click', () =>
      createPlaylistModal((playlist) => {
        location.hash = `#/playlist/${playlist.id}`;
      })
    );
    bindPlaylistCards(body, (id) => { location.hash = `#/playlist/${id}`; });
    body.querySelectorAll('[data-playlist-id]').forEach((el) => {
      el.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        const playlist = findPlaylist(el.dataset.playlistId);
        if (!playlist) return;
        openMenuForPlaylist(playlist, event.clientX, event.clientY);
      });
    });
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
    const items = (lib.history || []).filter((item) => {
      const track = item && item.track ? item.track : item;
      const id = String((track && track.id) || (item && item.trackId) || '');
      const key = `${id}:${Math.floor((Number(item && item.at) || 0) / 60000)}`;
      if (!id || seenHistory.has(key)) return false;
      seenHistory.add(key);
      return true;
    }).slice(0, 60);
    if (!items.length) {
      body.innerHTML = emptyState({
        iconName: 'clock',
        title: 'История пуста',
        text: 'Включите любой трек — он появится здесь.',
        actionLabel: 'На волну',
        actionAttr: 'data-go="#/wave"'
      });
      return;
    }
    const tracks = uniqueTracks(items, 60);
    body.innerHTML = `<div class="playlist-actions">
        <button class="fab" data-history-play aria-label="Слушать">${icon('play')}</button>
        <span class="dim" style="font-size:12px">${tracks.length} ${plural(tracks.length, 'уникальный трек', 'уникальных трека', 'уникальных треков')}</span>
      </div>
      <div class="tracklist">${items
        .map(
          (item, i) => `<div style="display:flex;flex-direction:column">
            ${trackRow(item.track, i, { number: i + 1, showAlbum: false })}
            <div class="note" style="margin:-4px 0 4px 92px">${esc(timeAgo(item.at))}</div>
          </div>`
        )
        .join('')}</div>`;
    const historyTracks = items.map((item) => item.track);
    bindTracks(body, historyTracks, { title: 'История', type: 'history' });
    body.querySelector('[data-history-play]').addEventListener('click', () => {
      const first = historyTracks[0];
      if (first) playTracks(uniqueTracks(historyTracks, 60), 0, { title: 'История', type: 'history' });
    });
  }
}

function openMenuForPlaylist(playlist, x, y) {
  const items = [
    { key: 'open', label: 'Открыть', icon: 'folder', action: () => { location.hash = `#/playlist/${playlist.id}`; } },
    { key: 'play', label: 'Слушать', icon: 'play', action: () => playTracks(playlist.tracks, 0, { title: playlist.name, type: 'playlist', id: playlist.id }) },
    { key: 'export', label: 'Экспорт в JSON', icon: 'download', action: () => exportPlaylists([playlist]) },
    { key: 'export-m3u', label: 'Экспорт в M3U8', icon: 'download', action: () => exportPlaylistsM3u([playlist]) },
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
          text: `«${playlist.name}» будет удалён безвозвратно.`,
          confirm: 'Удалить'
        });
        if (!ok) return;
        try {
          await api.deletePlaylist(playlist.id);
          await refreshLibrary(true);
          toast('Плейлист удалён', 'success');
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
      <button class="icon-btn" data-playlist-edit title="Редактировать">${icon('edit')}</button>
      <button class="icon-btn" data-playlist-menu title="Ещё">${icon('more')}</button>
    </div>
    ${
      playlist.tracks.length
        ? `<div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
           <div class="tracklist" data-playlist-list>${playlist.tracks.map((t, i) => trackRow(t, i)).join('')}</div>`
        : emptyState({
            iconName: 'plus',
            title: 'Плейлист пуст',
            text: 'Найдите треки в поиске и добавьте их сюда через меню трека.',
            actionLabel: 'Найти музыку',
            actionAttr: 'data-go="#/search"'
          })
    }
  </div>`;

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

  if (playlist.tracks.length) {
    bindTracks(root, playlist.tracks, ctx);
    root.querySelector('[data-playlist-play]').addEventListener('click', () =>
      playTracks(playlist.tracks, 0, ctx)
    );
    root.querySelector('[data-playlist-shuffle]').addEventListener('click', () =>
      playTracks([...playlist.tracks].sort(() => Math.random() - 0.5), 0, ctx)
    );
  } else {
    root.querySelector('[data-playlist-play]').addEventListener('click', () => {
      toast('Добавьте треки в плейлист', 'info');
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

export function renderLiked(root) {
  const likes = state.library.likes;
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
        <div class="playlist-hero__stats"><span>${uploads.length} ${plural(uploads.length, 'файл', 'файла', 'файлов')}</span></div>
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
