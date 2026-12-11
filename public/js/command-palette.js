import { api } from './api.js';
import { esc, icon, toast } from './ui.js';
import { sourceName, state } from './state.js';
import { player } from './player.js';
import { openNowPlaying, toggleQueue } from './player-ui.js';
import { playTracks } from './views-shared.js';
import { startTrackRadio } from './track-radio.js';
import { openShortcutHelp } from './shortcuts.js';

let host = null;
let input = null;
let resultsEl = null;
let items = [];
let activeIndex = 0;
let query = '';
let remoteTracks = [];
let remoteLoading = false;
let remoteToken = 0;
let remoteTimer = 0;
let remoteController = null;
let lastFocused = null;

const GROUP_ORDER = ['Команды', 'Плейлисты', 'Треки', 'Недавнее', 'В сервисах'];

function go(hash) {
  if (location.hash === hash) return;
  location.hash = hash;
}

function playable(tracks) {
  return (tracks || []).filter((track) => track && track.id && api.streamUrl(track));
}

function uniqueTracks(tracks) {
  const seen = new Set();
  const out = [];
  for (const track of tracks || []) {
    if (!track || !track.id || !track.title) continue;
    const key = String(track.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(track);
  }
  return out;
}

function allLocalTracks() {
  const history = (state.library.history || []).map((entry) => entry && (entry.track || entry));
  const playlistTracks = (state.library.playlists || []).flatMap((playlist) => playlist.tracks || []);
  return uniqueTracks([
    ...(state.library.likes || []),
    ...(state.library.uploads || []),
    ...history,
    ...playlistTracks
  ]);
}

function recentTracks(limit = 5) {
  return uniqueTracks(
    (state.library.history || []).map((entry) => entry && (entry.track || entry))
  ).slice(0, limit);
}

function score(text, q) {
  const haystack = String(text || '').toLowerCase();
  const needle = q.toLowerCase();
  const index = haystack.indexOf(needle);
  if (index < 0) return -1;
  if (index === 0) return 140 - haystack.length * 0.05;
  if (index <= 4) return 100 - index;
  return Math.max(20, 80 - index);
}

function trackScore(track, q) {
  const title = String(track.title || '').toLowerCase();
  const artist = String(track.artist || '').toLowerCase();
  const album = String(track.album || '').toLowerCase();
  return Math.max(
    score(title, q) + 12,
    score(artist, q),
    score(album, q) - 15,
    score(`${track.title || ''} ${track.artist || ''}`, q)
  );
}

function trackItem(track, index, list, group = 'Треки', contextTitle = 'Командная палитра') {
  const play = () => playTracks(list, index, { title: contextTitle, type: 'palette' });
  return {
    key: `track:${track.id}`,
    group,
    title: track.title || 'Без названия',
    subtitle: [track.artist, track.album].filter(Boolean).join(' · '),
    icon: 'music',
    cover: api.cover(track, 250),
    run: play
  };
}

function commandItems() {
  const current = player.current;
  const list = [
    {
      key: 'nav:home',
      group: 'Команды',
      title: 'Главная',
      subtitle: 'Обзор, подборки и новинки',
      icon: 'home',
      keywords: 'home главная старт',
      run: () => go('#/home')
    },
    {
      key: 'nav:wave',
      group: 'Команды',
      title: 'Моя волна',
      subtitle: 'Бесконечный персональный поток',
      icon: 'wave',
      keywords: 'wave волна радио поток',
      run: () => go('#/wave')
    },
    {
      key: 'nav:smart',
      group: 'Команды',
      title: 'Умные подборки',
      subtitle: 'Рекомендации по вкусу и истории',
      icon: 'sparkles',
      keywords: 'smart умные подборки рекомендации',
      run: () => go('#/smart')
    },
    {
      key: 'nav:search',
      group: 'Команды',
      title: 'Поиск музыки',
      subtitle: 'Deezer, Apple Music, SoundCloud, Bandcamp и другие',
      icon: 'search',
      keywords: 'search поиск музыка трек',
      run: () => go('#/search')
    },
    {
      key: 'nav:library',
      group: 'Команды',
      title: 'Библиотека',
      subtitle: 'Плейлисты, треки, загрузки и история',
      icon: 'library',
      keywords: 'library библиотека плейлисты',
      run: () => go('#/library')
    },
    {
      key: 'nav:liked',
      group: 'Команды',
      title: 'Любимые треки',
      subtitle: 'Всё, что вы отметили сердечком',
      icon: 'heart',
      keywords: 'liked любимые лайки',
      run: () => go('#/liked')
    },
    {
      key: 'nav:recent',
      group: 'Команды',
      title: 'Недавно прослушанное',
      subtitle: 'История по дням',
      icon: 'clock',
      keywords: 'recent недавно история',
      run: () => go('#/recent')
    },
    {
      key: 'nav:top',
      group: 'Команды',
      title: 'Топ и статистика',
      subtitle: 'Любимые треки, исполнители и активность',
      icon: 'stats',
      keywords: 'top топ статистика',
      run: () => go('#/top')
    },
    {
      key: 'nav:profile',
      group: 'Команды',
      title: 'Профиль',
      subtitle: 'Имя, описание и верификация',
      icon: 'user',
      keywords: 'profile профиль аккаунт',
      run: () => go('#/profile')
    },
    {
      key: 'nav:settings',
      group: 'Команды',
      title: 'Настройки',
      subtitle: 'Внешний вид, звук и интеграции',
      icon: 'settings',
      keywords: 'settings настройки',
      run: () => go('#/settings')
    },
    {
      key: 'nav:chat',
      group: 'Команды',
      title: 'Сообщения',
      subtitle: 'Личные чаты Nothing',
      icon: 'chat',
      keywords: 'chat сообщения чат',
      run: () => go('#/chat')
    },
    {
      key: 'nav:feed',
      group: 'Команды',
      title: 'Площадка',
      subtitle: 'Треки сообщества',
      icon: 'globe',
      keywords: 'feed площадка сообщество',
      run: () => go('#/feed')
    },
    {
      key: 'action:queue',
      group: 'Команды',
      title: 'Очередь воспроизведения',
      subtitle: player.queue.length ? `${player.queue.length} треков в очереди` : 'Очередь пуста',
      icon: 'queue',
      shortcut: 'Q',
      keywords: 'queue очередь',
      run: () => toggleQueue()
    },
    {
      key: 'action:play',
      group: 'Команды',
      title: current && player.playing ? 'Пауза' : 'Играть',
      subtitle: current ? current.title : 'Сначала выберите трек',
      icon: current && player.playing ? 'pause' : 'play',
      shortcut: 'Space',
      keywords: 'play pause играть пауза',
      run: () => player.toggle(),
      disabled: !current
    },
    {
      key: 'action:next',
      group: 'Команды',
      title: 'Следующий трек',
      subtitle: current ? `После «${current.title}»` : 'Очередь пуста',
      icon: 'next',
      shortcut: 'Ctrl →',
      keywords: 'next следующий',
      run: () => player.next(),
      disabled: !player.queue.length
    },
    {
      key: 'action:prev',
      group: 'Команды',
      title: 'Предыдущий трек',
      subtitle: 'Вернуться назад по очереди',
      icon: 'prev',
      shortcut: 'Ctrl ←',
      keywords: 'prev предыдущий назад',
      run: () => player.prev(),
      disabled: !player.queue.length
    },
    {
      key: 'action:shuffle',
      group: 'Команды',
      title: player.shuffle ? 'Выключить перемешивание' : 'Перемешать очередь',
      subtitle: player.shuffle ? 'Сейчас включено' : 'Случайный порядок треков',
      icon: 'shuffle',
      shortcut: 'H',
      keywords: 'shuffle перемешать случайно',
      run: () => player.toggleShuffle()
    },
    {
      key: 'action:repeat',
      group: 'Команды',
      title: 'Переключить повтор',
      subtitle: player.repeat === 'one' ? 'Сейчас: повтор трека' : player.repeat === 'all' ? 'Сейчас: повтор очереди' : 'Сейчас: повтор выключен',
      icon: 'repeat',
      shortcut: 'R',
      keywords: 'repeat повтор',
      run: () => player.cycleRepeat()
    },
    {
      key: 'action:nowplaying',
      group: 'Команды',
      title: 'Полноэкранный плеер',
      subtitle: current ? current.title : 'Открыть сейчас играет',
      icon: 'expand',
      shortcut: 'N',
      keywords: 'now playing полноэкранный плеер',
      run: () => openNowPlaying(),
      disabled: !current
    },
    {
      key: 'action:like',
      group: 'Команды',
      title: state.liked.has(current && current.id) ? 'Убрать из любимых' : 'Добавить в любимые',
      subtitle: current ? current.title : 'Нет активного трека',
      icon: 'heart',
      shortcut: 'L',
      keywords: 'like лайк любимые',
      run: () => import('./state.js').then(({ toggleLike }) => toggleLike(current)),
      disabled: !current
    },
    {
      key: 'action:radio',
      group: 'Команды',
      title: 'Радио по треку',
      subtitle: current ? `Похожие на «${current.title}»` : 'Нет активного трека',
      icon: 'wave',
      keywords: 'radio радио похожие',
      run: () => startTrackRadio(current),
      disabled: !current
    },
    {
      key: 'action:sleep',
      group: 'Команды',
      title: player.sleepActive ? `Таймер сна: ${player.sleepLabel}` : 'Таймер сна на 30 минут',
      subtitle: player.sleepActive ? 'Нажмите, чтобы выключить' : 'Остановить музыку позже',
      icon: 'moon',
      keywords: 'sleep таймер сон',
      run: () => {
        if (player.sleepActive) player.clearSleepTimer();
        else player.setSleepTimer(30);
        toast(player.sleepActive ? 'Таймер сна включён' : 'Таймер сна выключен', 'info');
      }
    },
    {
      key: 'action:playlist',
      group: 'Команды',
      title: 'Создать плейлист',
      subtitle: 'Новый список для любимой музыки',
      icon: 'plus',
      keywords: 'new playlist создать плейлист',
      run: () => import('./views-library.js').then(({ createPlaylistModal }) => createPlaylistModal())
    },
    {
      key: 'action:upload',
      group: 'Команды',
      title: 'Загрузить трек',
      subtitle: 'Аудиофайл до 1 ГБ',
      icon: 'upload',
      keywords: 'upload загрузить файл',
      run: () => import('./upload.js').then(({ openFilePicker }) => openFilePicker())
    },
    {
      key: 'action:shortcuts',
      group: 'Команды',
      title: 'Горячие клавиши',
      subtitle: 'Все сочетания Nothing',
      icon: 'key',
      shortcut: '?',
      keywords: 'help shortcuts помощь клавиши',
      run: () => openShortcutHelp()
    },
    {
      key: 'action:notifications',
      group: 'Команды',
      title: 'Уведомления',
      subtitle: 'Заявки в друзья и новые сообщения',
      icon: 'bell',
      keywords: 'notifications уведомления сообщения заявки',
      run: () => import('./notifications.js').then(({ openNotifications }) => openNotifications())
    },
    {
      key: 'action:theme',
      group: 'Команды',
      title: 'Следующая тема',
      subtitle: 'Переключить оформление',
      icon: 'palette',
      keywords: 'theme тема оформление цвет',
      run: () =>
        import('./state.js').then(({ applySettings, state, themeList }) => {
          const ids = Object.keys(themeList());
          const next = ids[(ids.indexOf(state.settings.theme) + 1) % ids.length];
          applySettings({ ...state.settings, theme: next });
          toast(`Тема: ${next}`, 'info');
        })
    },
    {
      key: 'action:ab',
      group: 'Команды',
      title: player.loopA == null ? 'Отметить точку A' : 'Отметить точку B',
      subtitle: 'Повтор фрагмента A–B',
      icon: 'repeat',
      keywords: 'loop повтор фрагмент ab',
      run: () => player.setLoopPoint(player.loopA == null ? 'a' : 'b'),
      disabled: !current
    },
    ...(player.loopA != null
      ? [{
          key: 'action:ab-clear',
          group: 'Команды',
          title: 'Выключить повтор A–B',
          subtitle: 'Вернуться к обычному воспроизведению',
          icon: 'x',
          keywords: 'loop повтор фрагмент ab выключить',
          run: () => player.clearLoop()
        }]
      : [])
  ];
  return list;
}

function playlistItems(q) {
  return (state.library.playlists || [])
    .filter((playlist) => !q || score(`${playlist.name} ${playlist.description || ''}`, q) >= 0)
    .slice(0, q ? 5 : 4)
    .map((playlist) => ({
      key: `playlist:${playlist.id}`,
      group: 'Плейлисты',
      title: playlist.name,
      subtitle: `${(playlist.tracks || []).length} треков${playlist.description ? ` · ${playlist.description}` : ''}`,
      icon: 'folder',
      cover: playlist.cover ? api.cover({ cover: playlist.cover }, 250) : '',
      run: () => go(`#/playlist/${playlist.id}`)
    }));
}

function localTrackItems(q) {
  const tracks = allLocalTracks();
  const matched = q
    ? tracks
        .map((track) => ({ track, value: trackScore(track, q) }))
        .filter((entry) => entry.value >= 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 8)
        .map((entry) => entry.track)
    : recentTracks(5);
  return matched.map((track, index) =>
    trackItem(track, index, matched, q ? 'Треки' : 'Недавнее', q ? 'Командная палитра' : 'Недавно прослушанное')
  );
}

function remoteItems() {
  return remoteTracks.map((track, index) => ({
    key: `remote:${track.id || `${track.title}:${track.artist}`}`,
    group: 'В сервисах',
    title: track.title,
    subtitle: [track.artist, sourceName(track)].filter(Boolean).join(' · '),
    icon: 'music',
    cover: api.cover(track, 250),
    run: () => playTracks(remoteTracks, index, { title: `Поиск: ${query}`, type: 'search' })
  }));
}

function searchActionItems(q) {
  if (!q) return [];
  return [
    {
      key: `search:${q}`,
      group: 'Команды',
      title: `Найти «${q}» во всех сервисах`,
      subtitle: 'Открыть полный поиск Nothing',
      icon: 'search',
      run: () => go(`#/search?q=${encodeURIComponent(q)}`)
    }
  ];
}

function buildItems() {
  const q = query.trim();
  const needle = q.toLowerCase();
  const commands = commandItems()
    .filter((item) => {
      if (!q) return true;
      return score(`${item.title} ${item.subtitle || ''} ${item.keywords || ''}`, needle) >= 0;
    })
    .slice(0, q ? 7 : 30);
  const groups = new Map();
  const add = (item) => {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  };

  [...commands, ...searchActionItems(q)].forEach(add);
  playlistItems(q).forEach(add);
  localTrackItems(q).forEach(add);
  if (remoteItems().length) remoteItems().forEach(add);

  return GROUP_ORDER.flatMap((group) => groups.get(group) || []);
}

function markText(text, q) {
  const value = String(text == null ? '' : text);
  const needle = q.trim();
  if (!needle) return esc(value);
  const index = value.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return esc(value);
  return `${esc(value.slice(0, index))}<mark>${esc(value.slice(index, index + needle.length))}</mark>${esc(value.slice(index + needle.length))}`;
}

function render() {
  if (!resultsEl) return;
  const q = query.trim();
  const nextItems = buildItems();
  const previousKey = items[activeIndex] && items[activeIndex].key;
  items = nextItems;
  if (previousKey) {
    const found = items.findIndex((item) => item.key === previousKey);
    activeIndex = found >= 0 ? found : Math.min(activeIndex, Math.max(0, items.length - 1));
  } else {
    activeIndex = 0;
  }

  const groups = new Map();
  items.forEach((item) => {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  });

  let index = 0;
  const html = GROUP_ORDER.filter((group) => groups.has(group))
    .map((group) => {
      const rows = groups
        .get(group)
        .map((item) => {
          const current = index;
          index += 1;
          const art = item.cover
            ? `<img class="palette__art" src="${esc(item.cover)}" alt="" loading="lazy" decoding="async">`
            : `<span class="palette__icon">${icon(item.icon || 'music')}</span>`;
          return `<button class="palette__item ${item.disabled ? 'is-disabled' : ''}" id="palette-item-${current}" data-palette-index="${current}" role="option" aria-selected="false" ${item.disabled ? 'aria-disabled="true"' : ''}>
            ${art}
            <span class="palette__text">
              <span class="palette__title">${markText(item.title, q)}</span>
              ${item.subtitle ? `<span class="palette__sub">${markText(item.subtitle, q)}</span>` : ''}
            </span>
            ${item.shortcut ? `<span class="palette__shortcut">${esc(item.shortcut)}</span>` : ''}
            <span class="palette__enter">${icon('arrowRight')}</span>
          </button>`;
        })
        .join('');
      return `<div class="palette__group"><div class="palette__label">${esc(group)}</div>${rows}</div>`;
    })
    .join('');

  resultsEl.innerHTML = `${html}${remoteLoading ? `<div class="palette__loading"><span class="spinner"></span> Ищу в сервисах…</div>` : ''}${
    !items.length && !remoteLoading
      ? `<div class="palette__empty">${icon('search')}<b>Ничего не найдено</b><span>Попробуйте другое название, исполнителя или команду</span></div>`
      : ''
  }`;
  paintActive();
}

function paintActive() {
  if (!resultsEl) return;
  const rows = [...resultsEl.querySelectorAll('[data-palette-index]')];
  rows.forEach((row, index) => {
    const active = index === activeIndex;
    row.classList.toggle('is-active', active);
    row.setAttribute('aria-selected', String(active));
  });
  const active = rows[activeIndex];
  if (active) {
    active.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', active.id);
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

function move(delta) {
  if (!items.length) return;
  let next = activeIndex;
  for (let step = 0; step < items.length; step += 1) {
    next = (next + delta + items.length) % items.length;
    if (!items[next].disabled) break;
  }
  activeIndex = next;
  paintActive();
}

function runIndex(index) {
  const item = items[index];
  if (!item || item.disabled) return;
  closeCommandPalette();
  setTimeout(() => {
    try {
      const result = item.run();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // Команда не должна ломать палитру из-за внешнего сервиса.
    }
  }, 0);
}

function scheduleRemoteSearch() {
  clearTimeout(remoteTimer);
  remoteController?.abort?.();
  remoteController = null;
  const q = query.trim();
  if (q.length < 2) {
    remoteTracks = [];
    remoteLoading = false;
    remoteToken += 1;
    render();
    return;
  }
  remoteTimer = setTimeout(async () => {
    const token = ++remoteToken;
    const controller = new AbortController();
    remoteController = controller;
    remoteLoading = true;
    render();
    try {
      const data = await api.search(q, ['deezer', 'itunes'], controller.signal);
      if (token !== remoteToken) return;
      const seen = new Set();
      remoteTracks = playable(data.tracks || [])
        .filter((track) => {
          const key = `${String(track.title || '').toLowerCase()}|${String(track.artist || '').toLowerCase()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 5);
    } catch (err) {
      if (err.name !== 'AbortError') remoteTracks = [];
    } finally {
      if (token === remoteToken) {
        remoteLoading = false;
        render();
      }
    }
  }, 450);
}

export function initCommandPalette() {
  if (host) return;
  host = document.createElement('div');
  host.className = 'palette-backdrop';
  host.id = 'commandPalette';
  host.hidden = true;
  host.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Командная палитра">
    <div class="palette__search">
      ${icon('search')}
      <input id="paletteInput" type="text" aria-label="Поиск и команды" placeholder="Трек, исполнитель, плейлист или команда…" autocomplete="off" spellcheck="false" aria-controls="paletteResults" aria-autocomplete="list" aria-activedescendant="">
      <kbd>Esc</kbd>
    </div>
    <div class="palette__body" id="paletteResults" role="listbox" aria-label="Результаты"></div>
    <div class="palette__foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> выбрать <kbd>Enter</kbd> открыть</span>
      <span class="palette__brand">${icon('sparkles')} Nothing Command</span>
    </div>
  </div>`;
  document.body.append(host);
  input = host.querySelector('#paletteInput');
  resultsEl = host.querySelector('#paletteResults');

  input.addEventListener('input', () => {
    query = input.value;
    activeIndex = 0;
    remoteTracks = [];
    render();
    scheduleRemoteSearch();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      move(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      move(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      runIndex(activeIndex);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeCommandPalette();
    }
  });

  resultsEl.addEventListener('click', (event) => {
    const row = event.target.closest('[data-palette-index]');
    if (!row) return;
    runIndex(Number(row.dataset.paletteIndex));
  });

  resultsEl.addEventListener('pointermove', (event) => {
    const row = event.target.closest('[data-palette-index]');
    if (!row) return;
    const index = Number(row.dataset.paletteIndex);
    if (index === activeIndex) return;
    activeIndex = index;
    paintActive();
  });

  host.addEventListener('mousedown', (event) => {
    if (event.target === host) closeCommandPalette();
  });
}

export function openCommandPalette(initial = '') {
  initCommandPalette();
  query = String(initial || '');
  activeIndex = 0;
  remoteTracks = [];
  remoteLoading = false;
  remoteToken += 1;
  if (host.hidden) {
    lastFocused = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  }
  host.hidden = false;
  document.body.classList.add('palette-open');
  input.value = query;
  render();
  if (query.trim()) scheduleRemoteSearch();
  setTimeout(() => {
    input.focus();
    input.select();
  }, 20);
}

export function closeCommandPalette() {
  if (!host || host.hidden) return;
  if (host.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
  host.hidden = true;
  document.body.classList.remove('palette-open');
  clearTimeout(remoteTimer);
  remoteController?.abort?.();
  remoteController = null;
  remoteToken += 1;
  remoteLoading = false;
  if (lastFocused && lastFocused.isConnected && lastFocused.focus) {
    try {
      lastFocused.focus({ preventScroll: true });
    } catch {
      // Элемент мог исчезнуть при перерисовке страницы.
    }
  }
  lastFocused = null;
}

export function toggleCommandPalette() {
  if (host && !host.hidden) closeCommandPalette();
  else openCommandPalette();
}
