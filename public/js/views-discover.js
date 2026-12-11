import { api } from './api.js';
import { esc, fmtLongTime, icon, plural, toast } from './ui.js';
import {
  bindTracks,
  emptyState,
  mosaic,
  playTracks,
  trackRow
} from './views-shared.js';
import { refreshLibrary, state } from './state.js';

function dayLabel(timestamp) {
  const at = Number(timestamp) || 0;
  if (!at) return 'Ранее';
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(date, today)) return 'Сегодня';
  if (same(date, yesterday)) return 'Вчера';
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' })
  });
}

function dateKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function activitySeries(history, days = 14) {
  const counts = new Map();
  for (const item of history || []) {
    const at = Number(item && item.at);
    if (!at) continue;
    const key = dateKey(new Date(at));
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const series = [];
  const today = new Date();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    series.push({
      key: dateKey(date),
      count: counts.get(dateKey(date)) || 0,
      label: String(date.getDate()),
      full: date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short' }),
      isToday: offset === 0
    });
  }
  return series;
}

function activityMarkup(history) {
  const series = activitySeries(history);
  const total = series.reduce((sum, day) => sum + day.count, 0);
  if (!total) return '';
  const peak = Math.max(...series.map((day) => day.count), 1);
  return `<section class="shelf activity">
    <div class="shelf__head">
      <div><div class="section-title">Активность</div><div class="section-sub">Прослушивания за последние 14 дней</div></div>
      <div class="activity__total"><b>${total}</b> за две недели</div>
    </div>
    <div class="activity__chart" role="img" aria-label="График прослушиваний за последние 14 дней, всего ${total}">
      ${series
        .map(
          (day) => `<div class="activity__col ${day.isToday ? 'is-today' : ''}" title="${esc(day.full)}: ${day.count}">
            <span class="activity__track"><span class="activity__fill" style="height:${day.count ? Math.max(8, Math.round((day.count / peak) * 100)) : 0}%"></span></span>
            <span class="activity__day">${esc(day.label)}</span>
          </div>`
        )
        .join('')}
    </div>
  </section>`;
}

function pageHead(title, subtitle, actions = '') {
  return `<div class="page-head">
    <div><h1 class="page-title">${esc(title)}</h1><div class="page-sub">${esc(subtitle)}</div></div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

function trackList(tracks, context, emptyTitle, emptyText) {
  if (!tracks.length) {
    return emptyState({ iconName: 'clock', title: emptyTitle, text: emptyText, actionLabel: 'Найти музыку', actionAttr: 'data-go="#/search"' });
  }
  return `<div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
    <div class="tracklist">${tracks.map((track, index) => trackRow(track, index)).join('')}</div>`;
}

export function renderRecent(root) {
  const groups = new Map();
  const seen = new Set();
  for (const item of state.library.history || []) {
    const track = item && (item.track || item);
    if (!track || !track.id || seen.has(track.id)) continue;
    seen.add(track.id);
    const label = dayLabel(item && item.at);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(track);
  }
  const all = [...groups.values()].flat();
  root.innerHTML = `<div class="page-enter">
    ${pageHead('Недавно прослушанное', 'Треки, к которым вы возвращались', all.length ? `
      <button class="btn" data-recent-play>${icon('play')} Слушать всё</button>
      <button class="btn btn--ghost" data-recent-wave>${icon('shuffle')} Перемешать</button>` : '')}
    ${
      all.length
        ? `<div class="playlist-hero playlist-hero--compact">
            <div class="playlist-hero__art">${mosaic([...new Set(all.map((track) => api.cover(track, 250)).filter(Boolean))].slice(0, 6))}</div>
            <div class="playlist-hero__meta">
              <div class="playlist-hero__kicker">История</div>
              <h1 class="playlist-hero__name">${all.length} ${plural(all.length, 'трек', 'трека', 'треков')}</h1>
              <div class="playlist-hero__stats"><span>Обновляется автоматически</span></div>
            </div>
          </div>
          ${[...groups.entries()].map(([label, tracks]) => `<section class="recent-group">
            <div class="section-title">${esc(label)}</div>
            <div class="section-sub">${tracks.length} ${plural(tracks.length, 'трек', 'трека', 'треков')}</div>
            ${trackList(tracks, { title: `Недавно: ${label}`, type: 'recent' }, '', '')}
          </section>`).join('')}`
        : emptyState({
            iconName: 'clock',
            title: 'История пуста',
            text: 'Включите несколько треков — и они появятся здесь.',
            actionLabel: 'Найти музыку',
            actionAttr: 'data-go="#/search"'
          })
    }
  </div>`;
  if (!all.length) return;
  bindTracks(root, all, { title: 'Недавно прослушанное', type: 'recent' });
  root.querySelector('[data-recent-play]').addEventListener('click', () =>
    playTracks(all, 0, { title: 'Недавно прослушанное', type: 'recent' })
  );
  root.querySelector('[data-recent-wave]').addEventListener('click', () =>
    playTracks([...all].sort(() => Math.random() - 0.5), 0, { title: 'Недавно прослушанное', type: 'recent' })
  );
}

export function renderTop(root) {
  const history = state.library.history || [];
  const stats = state.library.stats || {};
  const trackCounts = new Map();
  const artistCounts = new Map();
  for (const item of history) {
    const track = item && (item.track || item);
    if (!track || !track.title) continue;
    const key = String(track.id || `${track.artist}|${track.title}`);
    const prev = trackCounts.get(key);
    trackCounts.set(key, { track, plays: (prev ? prev.plays : 0) + 1 });
    const artist = String(track.artist || 'Неизвестный исполнитель');
    artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
  }
  const topTracks = [...trackCounts.values()].sort((a, b) => b.plays - a.plays).slice(0, 25).map((item) => item.track);
  const topArtists = [...artistCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, plays]) => ({ name, plays }));
  const seconds = Number(stats.seconds) || 0;

  root.innerHTML = `<div class="page-enter">
    ${pageHead('Топ прослушиваний', 'Ваши самые часто включаемые треки и исполнители', topTracks.length ? `
      <button class="btn" data-top-play>${icon('play')} Слушать топ</button>
      <button class="btn btn--ghost" data-top-save>${icon('plus')} Плейлист из топа</button>` : '')}
    <div class="stat-row">
      <div class="stat-card"><div class="stat-card__value">${Number(stats.plays) || history.length}</div><div class="stat-card__label">прослушиваний</div></div>
      <div class="stat-card"><div class="stat-card__value">${fmtLongTime(seconds)}</div><div class="stat-card__label">время звучания</div></div>
      <div class="stat-card"><div class="stat-card__value">${artistCounts.size}</div><div class="stat-card__label">исполнителей</div></div>
      <div class="stat-card"><div class="stat-card__value">${state.library.likes.length}</div><div class="stat-card__label">в любимых</div></div>
    </div>
    ${activityMarkup(history)}
    ${
      topTracks.length
        ? `${topArtists.length ? `<section class="shelf">
            <div class="shelf__head"><div><div class="section-title">Любимые исполнители</div><div class="section-sub">По частоте прослушивания</div></div></div>
            <div class="artist-tags">${topArtists.map((a) => `<span class="artist-tag">${esc(a.name)}<b>${a.plays}</b></span>`).join('')}</div>
          </section>` : ''}
          <section class="recent-group">
            <div class="section-title">Топ треков</div>
            <div class="section-sub">25 самых прослушанных треков</div>
            ${trackList(topTracks, { title: 'Топ прослушиваний', type: 'top' }, '', '')}
          </section>`
        : emptyState({
            iconName: 'stats',
            title: 'Статистика пока пуста',
            text: 'Послушайте музыка — и здесь появится ваш личный топ.',
            actionLabel: 'Включить волну',
            actionAttr: 'data-go="#/wave"'
          })
    }
  </div>`;
  if (!topTracks.length) return;
  bindTracks(root, topTracks, { title: 'Топ прослушиваний', type: 'top' });
  root.querySelector('[data-top-play]').addEventListener('click', () =>
    playTracks(topTracks, 0, { title: 'Топ прослушиваний', type: 'top' })
  );
  const save = root.querySelector('[data-top-save]');
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const result = await api.createPlaylist('Мой топ', 'Собрано Nothing по вашим прослушиваниям');
      const id = result && result.playlist && result.playlist.id;
      if (!id) throw new Error('Сервер не вернул плейлист');
      for (const track of topTracks) {
        try { await api.addTrackToPlaylist(id, track); } catch { /* недоступный трек пропускаем */ }
      }
      await refreshLibrary(true);
      toast('Плейлист «Мой топ» создан', 'success');
    } catch (err) {
      toast(err.message || 'Не удалось создать плейлист', 'error');
    } finally {
      save.disabled = false;
    }
  });
}
