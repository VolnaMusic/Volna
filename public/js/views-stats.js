import { api } from './api.js';
import { esc, fmtNumber, icon, plural, toast, confirmDialog } from './ui.js';
import { listenStats } from './stats.js';
import { playTracks } from './views-shared.js';

const RANGES = [
  { id: 7, label: 'Неделя' },
  { id: 30, label: 'Месяц' },
  { id: 90, label: '3 месяца' }
];

const ROWS = 10;

function minutesLabel(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.round(total / 60);
  if (minutes < 60) return { value: String(minutes), unit: 'мин' };
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return { value: rest ? `${hours}ч ${String(rest).padStart(2, '0')}` : String(hours), unit: rest ? '' : 'ч' };
}

function bucketSeries(series, columns) {
  const list = Array.isArray(series) ? series : [];
  if (!list.length) return [];
  if (list.length <= columns) {
    return list.map((item) => ({ ...item, merged: 1 }));
  }
  const size = Math.ceil(list.length / columns);
  const buckets = [];
  for (let i = 0; i < list.length; i += size) {
    const slice = list.slice(i, i + size);
    buckets.push({
      day: slice[0].day,
      label: slice[0].label,
      weekday: slice[0].weekday,
      seconds: slice.reduce((sum, item) => sum + (item.seconds || 0), 0),
      plays: slice.reduce((sum, item) => sum + (item.plays || 0), 0),
      merged: slice.length
    });
  }
  return buckets;
}

function chartMarkup(series) {
  const buckets = bucketSeries(series, 30);
  if (!buckets.length) return '<p class="muted">Пока нет данных.</p>';
  const max = Math.max(1, ...buckets.map((item) => item.seconds));
  const columns = buckets
    .map((item) => {
      const level = Math.max(item.seconds > 0 ? 1 : 0, Math.round((item.seconds / max) * ROWS));
      const dots = Array.from({ length: ROWS }, (_, index) => {
        const row = ROWS - index;
        const active = row <= level;
        return `<span class="stat-dot${active ? ' is-on' : ''}"></span>`;
      }).join('');
      const title = `${item.label} · ${Math.round(item.seconds / 60)} мин · ${item.plays} ${plural(item.plays, 'прослушивание', 'прослушивания', 'прослушиваний')}`;
      return `<div class="stat-col" title="${esc(title)}">${dots}</div>`;
    })
    .join('');
  return `<div class="stat-chart">${columns}</div>
    <div class="stat-chart__axis">
      <span>${esc(buckets[0].label)}</span>
      <span>${esc(buckets[Math.floor(buckets.length / 2)].label)}</span>
      <span>${esc(buckets[buckets.length - 1].label)}</span>
    </div>`;
}

function trackRow(track, index) {
  const cover = api.cover(track, 160);
  const minutes = Math.round((track.seconds || 0) / 60);
  return `<button class="stat-track" data-stat-track="${index}">
    <span class="stat-track__num">${String(index + 1).padStart(2, '0')}</span>
    <span class="stat-track__art">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : `<span class="stat-track__note">${icon('music')}</span>`}</span>
    <span class="stat-track__meta">
      <span class="stat-track__title">${esc(track.title || 'Без названия')}</span>
      <span class="stat-track__artist">${esc(track.artist || 'Неизвестный исполнитель')}</span>
    </span>
    <span class="stat-track__value">${minutes ? `${minutes} мин` : `${track.plays || 0}×`}</span>
  </button>`;
}

function artistRow(artist, index, maxSeconds) {
  const minutes = Math.round((artist.seconds || 0) / 60);
  const width = Math.max(4, Math.round(((artist.seconds || 0) / Math.max(1, maxSeconds)) * 100));
  return `<div class="stat-artist">
    <span class="stat-artist__rank">${String(index + 1).padStart(2, '0')}</span>
    <span class="stat-artist__name">${esc(artist.name)}</span>
    <span class="stat-artist__bar"><span style="width:${width}%"></span></span>
    <span class="stat-artist__value">${minutes ? `${minutes} мин` : `${artist.plays || 0}×`}</span>
  </div>`;
}

export async function renderStats(page) {
  let range = Number(localStorage.getItem('nothing.statsRange')) || 7;
  let summary = listenStats.summary(range);

  const paint = () => {
    const mins = minutesLabel(summary.seconds);
    const all = minutesLabel(summary.allTimeSeconds);
    const hasData = summary.plays > 0 || summary.seconds > 0;
    const topArtists = summary.topArtists || [];
    const maxArtist = Math.max(1, ...topArtists.map((item) => item.seconds || 0));
    const topTracks = summary.topTracks || [];
    page.innerHTML = `<div class="page-enter stats-page">
      <div class="page-head">
        <div>
          <div class="page-kicker">${icon('dots')} Nothing · прослушивание</div>
          <h1 class="page-title">Итоги</h1>
          <div class="page-sub">Ваша музыка в цифрах: время, исполнители и треки. Данные хранятся только на этом устройстве.</div>
        </div>
        <div class="page-actions">
          <div class="segmented stats-range">
            ${RANGES.map((item) => `<button class="segmented__btn${range === item.id ? ' is-active' : ''}" data-stats-range="${item.id}">${item.label}</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="stat-hero">
        <div class="stat-hero__card stat-hero__card--accent">
          <span class="stat-hero__label">${mins.unit === 'ч' || mins.unit === '' ? 'Часов' : 'Минут'}</span>
          <span class="stat-hero__value">${mins.value}<small>${mins.unit}</small></span>
          <span class="stat-hero__hint">${range === 7 ? 'за неделю' : range === 30 ? 'за месяц' : 'за 3 месяца'}</span>
        </div>
        <div class="stat-hero__card">
          <span class="stat-hero__label">Прослушиваний</span>
          <span class="stat-hero__value">${fmtNumber(summary.plays)}</span>
          <span class="stat-hero__hint">${plural(summary.plays, 'включение', 'включения', 'включений')}</span>
        </div>
        <div class="stat-hero__card">
          <span class="stat-hero__label">Исполнителей</span>
          <span class="stat-hero__value">${fmtNumber(summary.artistCount)}</span>
          <span class="stat-hero__hint">${plural(summary.artistCount, 'артист', 'артиста', 'артистов')}</span>
        </div>
        <div class="stat-hero__card">
          <span class="stat-hero__label">Серия</span>
          <span class="stat-hero__value">${fmtNumber(summary.streak)}<small>дн</small></span>
          <span class="stat-hero__hint">подряд со статистикой</span>
        </div>
      </div>

      <section class="stat-block">
        <div class="stat-block__head">
          <h2 class="section-title">Активность</h2>
          <span class="muted">${hasData ? 'каждая точка — минуты прослушивания' : 'включите трек, чтобы увидеть график'}</span>
        </div>
        ${chartMarkup(summary.series)}
      </section>

      ${hasData ? `<div class="stat-columns">
        <section class="stat-block">
          <div class="stat-block__head"><h2 class="section-title">Топ исполнителей</h2></div>
          <div class="stat-artists">
            ${topArtists.length ? topArtists.map((artist, index) => artistRow(artist, index, maxArtist)).join('') : '<p class="muted">Пока пусто.</p>'}
          </div>
        </section>
        <section class="stat-block">
          <div class="stat-block__head"><h2 class="section-title">Топ треков</h2><span class="muted">${plural(topTracks.length, 'трек', 'трека', 'треков')}</span></div>
          <div class="stat-tracks">
            ${topTracks.length ? topTracks.map(trackRow).join('') : '<p class="muted">Пока пусто.</p>'}
          </div>
        </section>
      </div>` : `<div class="stat-empty">
        ${icon('dots')}
        <h3>Статистика начнёт собираться с первого трека</h3>
        <p class="muted">Включите музыку — приложение посчитает время, исполнителей и ваши любимые треки.</p>
        <div class="settings-actions" style="justify-content:center">
          <a class="btn btn--sm" href="#/home">На главную</a>
          <a class="btn btn--sm btn--ghost" href="#/wave">Моя волна</a>
        </div>
      </div>`}

      <div class="stat-footer">
        <div class="muted">Всего за всё время: <strong>${all.value}${all.unit ? ' ' + all.unit : ''}</strong> · ${fmtNumber(summary.allTimePlays)} ${plural(summary.allTimePlays, 'прослушивание', 'прослушивания', 'прослушиваний')}</div>
        <button class="btn btn--sm btn--ghost" data-stats-reset>${icon('trash')} Очистить статистику</button>
      </div>
    </div>`;

    page.querySelectorAll('[data-stats-range]').forEach((button) => {
      button.addEventListener('click', () => {
        range = Number(button.dataset.statsRange) || 7;
        localStorage.setItem('nothing.statsRange', String(range));
        summary = listenStats.summary(range);
        paint();
      });
    });

    page.querySelectorAll('[data-stat-track]').forEach((button) => {
      button.addEventListener('click', async () => {
        const track = topTracks[Number(button.dataset.statTrack)];
        if (!track) return;
        const label = button.querySelector('.stat-track__value');
        const previous = label ? label.textContent : '';
        if (label) label.textContent = '…';
        try {
          const data = await api.search(`${track.title} ${track.artist}`.trim(), null);
          const first = (data && data.tracks && data.tracks[0]) || null;
          if (!first) {
            toast('Не удалось найти этот трек в источниках', 'error');
            return;
          }
          playTracks([first], 0, { title: 'Итоги' });
        } catch (err) {
          toast(err.message || 'Поиск не удался', 'error');
        } finally {
          if (label) label.textContent = previous;
        }
      });
    });

    const reset = page.querySelector('[data-stats-reset]');
    if (reset) reset.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Очистить статистику?',
        text: 'Время прослушивания, исполнители и треки в «Итогах» будут удалены. История и библиотека останутся.',
        confirm: 'Очистить',
        danger: true
      });
      if (!ok) return;
      listenStats.reset();
      summary = listenStats.summary(range);
      paint();
      toast('Статистика очищена', 'success');
    });
  };

  paint();
}
