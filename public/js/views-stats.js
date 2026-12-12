import { api } from './api.js';
import { esc, fmtNumber, icon, plural, toast, confirmDialog } from './ui.js';
import { listenStats } from './stats.js';
import { playTracks } from './views-shared.js';
import { createGlyphViz } from './visualizer.js';

const RANGES = [
  { id: 7, label: 'Неделя' },
  { id: 30, label: 'Месяц' },
  { id: 90, label: '3 месяца' }
];

const ROWS = 10;
let statsViz = null;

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
  return `<button class="stat-track${index === 0 ? ' is-top' : ''}" data-stat-track="${index}">
    <span class="stat-track__num">${String(index + 1).padStart(2, '0')}</span>
    <span class="stat-track__art">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : `<span class="stat-track__note">${icon('music')}</span>`}</span>
    <span class="stat-track__meta">
      <span class="stat-track__title">${esc(track.title || 'Без названия')}</span>
      <span class="stat-track__artist">${esc(track.artist || 'Неизвестный исполнитель')}</span>
    </span>
    <span class="stat-track__value">${minutes ? `${minutes} мин` : `${track.plays || 0}×`}</span>
  </button>`;
}

function periodLabel(range) {
  return range === 30 ? 'за месяц' : range === 90 ? 'за 3 месяца' : 'за неделю';
}

function artistRow(artist, index, maxSeconds) {
  const minutes = Math.round((artist.seconds || 0) / 60);
  const width = (artist.seconds || 0) / Math.max(1, maxSeconds);
  const dots = Array.from({ length: 12 }, (_, dot) => {
    const threshold = (dot + 1) / 12;
    return `<i class="${width >= threshold - 0.02 ? 'is-on' : ''}"></i>`;
  }).join('');
  return `<div class="stat-artist">
    <span class="stat-artist__rank">${String(index + 1).padStart(2, '0')}</span>
    <span class="stat-artist__name">${esc(artist.name)}</span>
    <span class="stat-artist__bar" aria-hidden="true">${dots}</span>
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
    const buckets = bucketSeries(summary.series, 30);
    const activeDays = buckets.filter((item) => item.seconds > 0).length;
    const avgMinutes = activeDays ? Math.round(buckets.reduce((sum, item) => sum + item.seconds, 0) / 60 / activeDays) : 0;
    const peak = buckets.reduce((best, item) => ((item.seconds || 0) > (best.seconds || 0) ? item : best), buckets[0] || { seconds: 0, label: '—' });
    const peakMinutes = Math.round((peak.seconds || 0) / 60);
    const period = periodLabel(range);
    const figures = {
      plays: fmtNumber(summary.plays),
      artists: fmtNumber(summary.artistCount),
      streak: fmtNumber(summary.streak),
      allTimePlays: fmtNumber(summary.allTimePlays)
    };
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
        <article class="stat-hero__card stat-hero__card--accent stat-hero__card--lead">
          <span class="stat-hero__label"><i class="stat-led"></i>${mins.unit === 'ч' || mins.unit === '' ? 'Часов' : 'Минут'}</span>
          <span class="stat-hero__value">${mins.value}<small>${mins.unit}</small></span>
          <span class="stat-hero__hint">${period} · ${figures.plays} ${plural(summary.plays, 'включение', 'включения', 'включений')}</span>
          <div class="stat-hero__matrix" aria-hidden="true"><canvas class="glyph-viz glyph-viz--stats" data-stats-viz></canvas></div>
          <span class="stat-hero__index">01</span>
        </article>
        <article class="stat-hero__card">
          <span class="stat-hero__label">Прослушиваний</span>
          <span class="stat-hero__value">${figures.plays}</span>
          <span class="stat-hero__hint">${plural(summary.plays, 'включение', 'включения', 'включений')} ${period}</span>
          <span class="stat-hero__index">02</span>
          <span class="stat-hero__meter" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.min(8, Math.max(1, Math.round(summary.plays / 4)) + 1) ? 'is-on' : ''}"></i>`).join('')}</span>
        </article>
        <article class="stat-hero__card">
          <span class="stat-hero__label">Исполнителей</span>
          <span class="stat-hero__value">${figures.artists}</span>
          <span class="stat-hero__hint">${plural(summary.artistCount, 'артист', 'артиста', 'артистов')} в потоке</span>
          <span class="stat-hero__index">03</span>
          <span class="stat-hero__meter" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.min(8, Math.max(1, Math.round(summary.artistCount / 2)) + 1) ? 'is-on' : ''}"></i>`).join('')}</span>
        </article>
        <article class="stat-hero__card">
          <span class="stat-hero__label">Серия</span>
          <span class="stat-hero__value">${figures.streak}<small>дн</small></span>
          <span class="stat-hero__hint">подряд со статистикой</span>
          <span class="stat-hero__index">04</span>
          <span class="stat-hero__meter" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.min(8, Math.max(1, summary.streak || 1)) ? 'is-on' : ''}"></i>`).join('')}</span>
        </article>
      </div>

      <section class="stat-block stat-block--activity">
        <div class="stat-block__head">
          <div>
            <span class="stat-eyebrow"><i></i>02 · активность</span>
            <h2 class="section-title">Ритм прослушивания</h2>
          </div>
          <div class="stat-chips">
            <span class="stat-chip"><strong>${activeDays}</strong> ${plural(activeDays, 'день', 'дня', 'дней')} с музыкой</span>
            <span class="stat-chip"><strong>${avgMinutes}</strong> мин/день</span>
            <span class="stat-chip stat-chip--accent"><strong>${peakMinutes}</strong> мин · пик ${esc(String(peak.label || '—'))}</span>
          </div>
        </div>
        ${chartMarkup(summary.series)}
        <div class="stat-chart__legend"><span class="stat-chart__legend-key"></span>${hasData ? 'каждая точка — минуты прослушивания, красные — пик' : 'включите трек, чтобы увидеть график'}</div>
      </section>

      ${hasData ? `<div class="stat-columns">
        <section class="stat-block">
          <div class="stat-block__head">
            <div><span class="stat-eyebrow"><i></i>03 · артисты</span><h2 class="section-title">Топ исполнителей</h2></div>
            <span class="muted">${plural(topArtists.length, 'артист', 'артиста', 'артистов')}</span>
          </div>
          <div class="stat-artists">
            ${topArtists.length ? topArtists.map((artist, index) => artistRow(artist, index, maxArtist)).join('') : '<p class="muted">Пока пусто.</p>'}
          </div>
        </section>
        <section class="stat-block">
          <div class="stat-block__head">
            <div><span class="stat-eyebrow"><i></i>04 · треки</span><h2 class="section-title">Топ треков</h2></div>
            <span class="muted">${plural(topTracks.length, 'трек', 'трека', 'треков')}</span>
          </div>
          <div class="stat-tracks">
            ${topTracks.length ? topTracks.map(trackRow).join('') : '<p class="muted">Пока пусто.</p>'}
          </div>
        </section>
      </div>` : `<div class="stat-empty">
        <span class="stat-empty__matrix" aria-hidden="true"></span>
        ${icon('dots')}
        <h3>Статистика начнёт собираться с первого трека</h3>
        <p class="muted">Включите музыку — приложение посчитает время, исполнителей и ваши любимые треки.</p>
        <div class="settings-actions" style="justify-content:center">
          <a class="btn btn--sm" href="#/home">На главную</a>
          <a class="btn btn--sm btn--ghost" href="#/wave">Моя волна</a>
        </div>
      </div>`}

      <div class="stat-footer">
        <div class="muted"><span class="stat-led"></span>Всего за всё время: <strong>${all.value}${all.unit ? ' ' + all.unit : ''}</strong> · ${figures.allTimePlays} ${plural(summary.allTimePlays, 'прослушивание', 'прослушивания', 'прослушиваний')}</div>
        <button class="btn btn--sm btn--ghost" data-stats-reset>${icon('trash')} Очистить статистику</button>
      </div>
    </div>`;

    if (statsViz) statsViz.destroy();
    statsViz = null;
    const statsCanvas = page.querySelector('[data-stats-viz]');
    if (statsCanvas) {
      statsViz = createGlyphViz(statsCanvas, { cols: 46, rows: 5, accent: '#ffffff', ink: 'rgba(255,255,255,0.9)' });
      if (statsViz) statsViz.start();
    }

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
