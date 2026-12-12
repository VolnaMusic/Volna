import { api } from './api.js';
import {
  art,
  copyText,
  esc,
  fmtTime,
  fmtLongTime,
  icon,
  openMenu,
  plural,
  toast
} from './ui.js';
import {
  isLiked,
  openAddToPlaylist,
  sourceShort,
  sourceName,
  state,
  toggleLike,
  updateBackdrop
} from './state.js';
import { player } from './player.js';
import { startTrackRadio } from './track-radio.js';

export function playTracks(tracks, index, context = {}) {
  const track = tracks[index];
  if (!track) return;
  if (!api.streamUrl(track)) {
    toast(`Этот источник не отдаёт аудио в Nothing — откройте трек в ${sourceName(track)}`, 'error');
    return;
  }
  const started = player.setQueue(tracks, index, context);
  if (started) {
    state.coverUrl = api.cover(track);
    updateBackdrop();
  }
}

export function card(track, index = 0) {
  if (!track) return '';
  return `<article class="card" data-card-index="${index}" data-track-id="${esc(track.id)}">
    <div class="card__art">
      ${art(track, 'card__cover')}
      <span class="card__badge">${esc(sourceShort(track))}</span>
      <button class="card__menu" data-card-menu title="Ещё">${icon('more')}</button>
      <button class="card__play" data-card-play aria-label="Играть">${icon('play')}</button>
    </div>
    <div class="card__title" title="${esc(track.title)}">${esc(track.title)}</div>
    <div class="card__sub" title="${esc(track.artist)}">${esc(track.artist)}</div>
  </article>`;
}

export function bindCards(scope, tracks, context = {}) {
  scope.querySelectorAll('.card[data-card-index]').forEach((el) => {
    const index = Number(el.dataset.cardIndex);
    const track = tracks[index];
    if (!track) return;
    el.addEventListener('click', (event) => {
      if (event.target.closest('[data-card-menu]')) return;
      playTracks(tracks, index, context);
    });
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openTrackMenu(track, event.clientX, event.clientY, context);
    });
    const menu = el.querySelector('[data-card-menu]');
    if (menu) {
      menu.addEventListener('click', (event) => {
        event.stopPropagation();
        openTrackMenu(track, event.clientX, event.clientY);
      });
    }
  });
}

export function trackRow(track, index, options = {}) {
  if (!track) return '';
  const liked = isLiked(track);
  const current = player.current && player.current.id === track.id;
  const number = options.number != null ? options.number : index + 1;
  const duration = track.duration ? fmtTime(track.duration) : '';
  const album = options.showAlbum === false ? '' : `<div class="track__album" title="${esc(track.album || '')}">${esc(track.album || '')}</div>`;
  const select = options.selectable
    ? `<input class="track__select" type="checkbox" data-select aria-label="Выбрать «${esc(track.title)}»">`
    : '';
  return `<div class="track ${current ? 'is-current' : ''}" data-row="${index}" data-track-id="${esc(track.id)}" data-index="${esc(number)}">
    <div class="track__num">
      ${select}
      <span class="track__num-inner">${current ? '<span class="track__eq"><i></i><i></i><i></i></span>' : esc(number)}</span>
      <button class="track__play" data-act="play" aria-label="Играть">${icon('play')}</button>
    </div>
    <div class="track__main">
      ${art(track, 'track__cover')}
      <div class="track__meta">
        <div class="track__title" title="${esc(track.title)}">${esc(track.title)}${track.explicit ? ' <span class="badge badge--soft">18+</span>' : ''}</div>
        <div class="track__artist" title="${esc(track.artist)}">${esc(track.artist)}</div>
      </div>
    </div>
    ${album}
    <div class="track__source" title="${esc(sourceName(track))}">${esc(sourceShort(track))}</div>
    <div class="track__duration">${esc(duration)}</div>
    <div class="track__actions">
      <button class="icon-btn ${liked ? 'is-liked is-active' : ''}" data-act="like" data-like="${esc(track.id)}" title="${liked ? 'Убрать из любимых' : 'В любимые'}" aria-pressed="${liked}">${icon('heart')}</button>
      <button class="icon-btn" data-act="add" title="В плейлист">${icon('plus')}</button>
      <button class="icon-btn" data-act="menu" title="Ещё">${icon('more')}</button>
    </div>
  </div>`;
}

export function bindTracks(scope, tracks, context = {}) {
  scope.querySelectorAll('.track[data-row]').forEach((row) => {
    const index = Number(row.dataset.row);
    const track = tracks[index];
    if (!track) return;
    row.addEventListener('click', (event) => {
      if (event.target.closest('button, input')) return;
      playTracks(tracks, index, context);
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openTrackMenu(track, event.clientX, event.clientY, context);
    });
    row.addEventListener('dragstart', (event) => {
      if (!event.dataTransfer) return;
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('application/x-nothing-track', JSON.stringify(track));
      event.dataTransfer.setData('text/plain', `${track.artist} — ${track.title}`);
    });
    row.addEventListener('auxclick', (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      player.addToQueue(track);
    });
    row.querySelectorAll('[data-act]').forEach((button) => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation();
        const act = button.dataset.act;
        if (act === 'play') playTracks(tracks, index, context);
        if (act === 'like') {
          const liked = await toggleLike(track);
          if (liked) toast('Добавлено в любимые', 'success');
        }
        if (act === 'add') openAddToPlaylist(track);
        if (act === 'menu') openTrackMenu(track, event.clientX, event.clientY, context);
      });
    });
  });
}

export function openTrackMenu(track, x, y, context = {}) {
  if (!track) return;
  const playable = Boolean(api.streamUrl(track));
  const items = [
    { key: 'play', label: 'Слушать', icon: 'play', action: () => playTracks([track], 0, { title: track.title, type: 'track' }) },
    { key: 'next', label: 'Слушать следующим', icon: 'queue', action: () => player.addNext(track) },
    { key: 'queue', label: 'В очередь', icon: 'plus', action: () => player.addToQueue(track) },
    { key: 'radio', label: 'Радио по треку', icon: 'wave', action: () => startTrackRadio(track) },
    '-',
    { key: 'like', label: isLiked(track) ? 'Убрать из любимых' : 'В любимые', icon: 'heart', action: () => toggleLike(track) },
    { key: 'playlist', label: 'Добавить в плейлист', icon: 'folder', action: () => openAddToPlaylist(track) }
  ];
  if (!playable) items[0].label = 'Источник недоступен';
  if (!playable) {
    items.push({
      key: 'elsewhere',
      label: 'Найти в других сервисах',
      icon: 'search',
      action: () => {
        location.hash = `#/search?q=${encodeURIComponent(`${track.artist} ${track.title}`)}`;
      }
    });
  }
  if (track.page) {
    items.push('-', { key: 'open', label: `Открыть в ${sourceName(track)}`, icon: 'external', action: () => api.external(track.page) });
    items.push({ key: 'copy-link', label: 'Скопировать ссылку', icon: 'link', action: () => copyText(track.page) });
  }
  if (player.resumePositionFor(track)) {
    items.push({
      key: 'restart',
      label: 'Начать сначала',
      icon: 'refresh',
      action: () => {
        player.forgetPosition(track);
        player.seekTo(0);
      }
    });
  }
  items.push({
    key: 'copy',
    label: 'Скопировать название',
    icon: 'copy',
    action: () => navigator.clipboard && navigator.clipboard.writeText(`${track.artist} — ${track.title}`)
  });
  if (context && typeof context.onRemove === 'function') {
    items.push('-', { key: 'remove', label: 'Удалить из плейлиста', icon: 'trash', danger: true, action: () => context.onRemove(track) });
  }
  if (context && typeof context.onDeleteUpload === 'function' && track.source === 'local') {
    items.push('-', { key: 'delete', label: 'Удалить загрузку', icon: 'trash', danger: true, action: () => context.onDeleteUpload(track) });
  }
  // mods hook
  try {
    const w = window.__nothingMods || window.__volnaMods;
    if (w && typeof w.trackMenuItems === 'function') {
      const extra = w.trackMenuItems(track, context) || [];
      if (extra.length) items.push('-', ...extra);
    }
  } catch {}
  openMenu(items, x, y);
}

export function waveHero(tracks, options = {}) {
  const covers = (tracks || []).map((t) => api.cover(t, 500)).filter(Boolean).slice(0, 3);
  const stack = covers.length
    ? covers.map((src) => `<img class="stack-cover" src="${esc(src)}" alt="" loading="lazy">`).join('')
    : `<span class="stack-cover" style="background:linear-gradient(135deg,#3a1624,#151019)"></span>
       <span class="stack-cover" style="background:linear-gradient(135deg,#241536,#121018)"></span>
       <span class="stack-cover" style="background:linear-gradient(135deg,#331b16,#141013)"></span>`;
  return `<section class="wave-hero ${options.compact ? 'wave-hero--compact' : ''}">
    <div class="wave-hero__glow"></div>
    <div class="wave-hero__content">
      <div class="wave-hero__eyebrow">${icon('sparkles')} ${esc(options.eyebrow || 'персональный поток')}</div>
      <h2 class="wave-hero__title">${esc(options.title || 'Моя волна')}</h2>
      <p class="wave-hero__desc">${esc(options.description || 'Бесконечный поток, который подстраивается под ваш вкус. Ставьте лайки — волна станет точнее.')}</p>
      <div class="wave-hero__viz">
        <canvas class="glyph-viz glyph-viz--hero" data-hero-viz aria-hidden="true"></canvas>
        <span class="wave-hero__viz-tag">glyph matrix · live</span>
      </div>
      <div class="wave-hero__actions">
        <button class="btn btn--accent" data-wave-action="play">${icon('play')} Слушать</button>
        <button class="btn btn--ghost" data-wave-action="refresh">${icon('refresh')} Обновить</button>
      </div>
    </div>
    <div class="wave-hero__art">${stack}</div>
  </section>`;
}

export function mosaic(covers = [], limit = 4) {
  const list = covers.filter(Boolean).slice(0, limit);
  if (!list.length) return `<div class="cover-fallback" style="--h:340">V</div>`;
  if (list.length === 1) return `<img src="${esc(list[0])}" alt="" loading="lazy">`;
  const cells = [...list];
  while (cells.length < 4) cells.push('');
  return `<div class="mosaic">${cells
    .map((src, i) =>
      src
        ? `<img src="${esc(src)}" alt="" loading="lazy">`
        : `<span style="background:linear-gradient(${135 + i * 20}deg,#241722,#101014)"></span>`
    )
    .join('')}</div>`;
}

export function playlistCovers(playlist) {
  const covers = (playlist.tracks || []).map((t) => api.cover(t, 250)).filter(Boolean);
  if (playlist.cover) covers.unshift(api.cover({ cover: playlist.cover }, 250));
  return [...new Set(covers)];
}

export function playlistCard(playlist) {
  const covers = playlistCovers(playlist);
  return `<article class="playlist-card" data-playlist-id="${esc(playlist.id)}">
    <div class="playlist-card__art">
      ${mosaic(covers)}
      <span class="playlist-card__add">${icon('play')}</span>
    </div>
    <div class="playlist-card__title">${esc(playlist.name)}</div>
    <div class="playlist-card__sub">${playlist.tracks.length} ${plural(playlist.tracks.length, 'трек', 'трека', 'треков')}</div>
  </article>`;
}

export function bindPlaylistCards(scope, onOpen, onPlay) {
  scope.querySelectorAll('[data-playlist-id]').forEach((el) => {
    el.addEventListener('click', (event) => {
      event.preventDefault();
      if (onPlay) onPlay(el.dataset.playlistId, event);
      else if (onOpen) onOpen(el.dataset.playlistId);
    });
  });
}

export function emptyState({ iconName = 'music', title, text, actionLabel, actionAttr = '', secondary }) {
  return `<div class="empty">
    ${icon(iconName)}
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${actionLabel ? `<button class="btn" ${actionAttr}>${actionLabel}</button>` : ''}
    ${secondary || ''}
  </div>`;
}

export function uniqueTracks(items, limit = 100) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const track = item && item.track ? item.track : item;
    if (!track || !track.id || seen.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
    if (out.length >= limit) break;
  }
  return out;
}

export function totalDuration(tracks) {
  return (tracks || []).reduce((sum, t) => sum + (Number(t.duration) || 0), 0);
}

export function listMeta(tracks) {
  const total = totalDuration(tracks);
  return `${tracks.length} ${plural(tracks.length, 'трек', 'трека', 'треков')}${total ? ` · ${fmtLongTime(total)}` : ''}`;
}

export function sourceBadge(track) {
  return `<span class="chip" style="pointer-events:none;height:26px;font-size:10.5px">${esc(sourceName(track))}</span>`;
}

export function timeAgo(timestamp) {
  const diff = Date.now() - Number(timestamp || 0);
  const min = Math.round(diff / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} дн назад`;
  return new Date(timestamp).toLocaleDateString('ru-RU');
}

export function shelf(title, subtitle, tracks, options = {}) {
  return `<section class="shelf">
    <div class="shelf__head">
      <div>
        <div class="section-title">${esc(title)}</div>
        ${subtitle ? `<div class="section-sub">${esc(subtitle)}</div>` : ''}
      </div>
      ${options.linkLabel ? `<a class="section-link" href="${options.linkHref || '#'}">${esc(options.linkLabel)} ${icon('arrowRight')}</a>` : ''}
    </div>
    <div class="shelf__row">${tracks.map((t, i) => card(t, i)).join('')}</div>
  </section>`;
}

export async function startWavePlayer(mode = 'normal', fresh = false) {
  toast('Настраиваю волну…', 'info', 1400);
  try {
    const data = await api.wave(mode, fresh);
    if (!data.tracks || !data.tracks.length) {
      toast('Не удалось собрать волну', 'error');
      return null;
    }
    const started = player.setQueue(data.tracks, 0, { title: 'Моя волна', type: 'wave', mode });
    if (started) {
      state.coverUrl = api.cover(data.tracks[0]);
      updateBackdrop();
    }
    return data;
  } catch (err) {
    toast(err.message || 'Волна недоступна', 'error');
    return null;
  }
}

export function bindShelf(scope, tracks, context) {
  scope.querySelectorAll('.shelf__row').forEach((row) => {
    const cards = [...row.querySelectorAll('.card')];
    const indexes = cards.map((c) => Number(c.dataset.cardIndex));
    cards.forEach((el) => {
      el.addEventListener('click', (event) => {
        if (event.target.closest('[data-card-menu]')) return;
        const original = tracks[Number(el.dataset.cardIndex)];
        if (!original) return;
        playTracks(tracks, Number(el.dataset.cardIndex), context);
      });
      const menu = el.querySelector('[data-card-menu]');
      if (menu) {
        menu.addEventListener('click', (event) => {
          event.stopPropagation();
          const original = tracks[Number(el.dataset.cardIndex)];
          if (original) openTrackMenu(original, event.clientX, event.clientY);
        });
      }
    });
    void indexes;
  });
}
