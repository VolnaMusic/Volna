import { api } from './api.js';
import { esc, greetingWord, icon, plural, skeletonRows, toast } from './ui.js';
import {
  bindPlaylistCards,
  bindShelf,
  bindTracks,
  card,
  emptyState,
  listMeta,
  playlistCard,
  shelf,
  startWavePlayer,
  trackRow,
  uniqueTracks,
  waveHero
} from './views-shared.js';
import { loadProviders, state, updateBackdrop } from './state.js';
import { player } from './player.js';
import { createGlyphViz } from './visualizer.js';

const WAVE_MODES = [
  { id: 'normal', label: 'Обычная', icon: 'wave', queries: ['phonk mix', 'slowed reverb', 'indie electronic', 'russian rap'] },
  { id: 'energy', label: 'Энергия', icon: 'bolt', queries: ['phonk', 'hard bass', 'trap beat', 'bass boosted'] },
  { id: 'calm', label: 'Спокойная', icon: 'moon', queries: ['lofi chill', 'ambient piano', 'chill vocal', 'acoustic'] },
  { id: 'night', label: 'Ночь', icon: 'moon', queries: ['night drive', 'dark ambient', 'slowed reverb', 'synthwave'] },
  { id: 'discovery', label: 'Открытия', icon: 'sparkles', queries: ['bedroom pop', 'underground hip hop', 'experimental electronic', 'indie rock'] },
  { id: 'rain', label: 'Дождь', icon: 'wave', queries: ['лоу-фай дождь', 'rainy lofi hip hop', 'дождь ambient piano', 'меланхолия lofi'] },
  { id: 'road', label: 'В дорогу', icon: 'arrowRight', queries: ['в дорогу музыка', 'night drive', 'русский рок в дорогу', 'drift phonk'] },
  { id: 'focus', label: 'Фокус', icon: 'sparkles', queries: ['музыка для фокуса', 'deep focus ambient', 'lofi chill', 'concentration classical'] },
  { id: 'workout', label: 'Тренировка', icon: 'bolt', queries: ['музыка для тренировки', 'workout phonk', 'hard bass', 'gym motivation'] }
];

let heroViz = null;

function mountHeroViz(root) {
  const canvas = root.querySelector('[data-hero-viz]');
  if (!canvas) return;
  if (heroViz) heroViz.destroy();
  heroViz = createGlyphViz(canvas, { cols: 56, rows: 6 });
  if (heroViz) heroViz.start();
}

function homeShelvesHtml() {
  const recent = uniqueTracks(state.library.history, 10);
  const playlists = state.library.playlists;
  const parts = [];

  if (recent.length) {
    parts.push(`<section class="shelf">
      <div class="shelf__head">
        <div><div class="section-title">Недавнее</div><div class="section-sub">Вы слушали это раньше</div></div>
      </div>
      <div class="shelf__row" data-shelf="recent">${recent.map((t, i) => card(t, i)).join('')}</div>
    </section>`);
  }

  parts.push(`<section class="shelf">
    <div class="shelf__head">
      <div><div class="section-title">Мои плейлисты</div><div class="section-sub">${playlists.length} ${plural(playlists.length, 'плейлист', 'плейлиста', 'плейлистов')}</div></div>
      <a class="section-link" href="#/library?tab=playlists">Все ${icon('arrowRight')}</a>
    </div>
    <div class="playlist-grid" data-home-playlists>
      <article class="playlist-card" data-create-home>
        <div class="playlist-card__art" style="display:grid;place-items:center;background:rgba(255,255,255,.04);border:1px dashed rgba(255,255,255,.16)">
          ${icon('plus')}
        </div>
        <div class="playlist-card__title">Создать плейлист</div>
        <div class="playlist-card__sub">Соберите свой набор</div>
      </article>
      ${playlists.slice(0, 7).map(playlistCard).join('')}
    </div>
  </section>`);

  const sections = (state.home && state.home.sections) || [];
  for (const section of sections) {
    if (!section.tracks || !section.tracks.length) continue;
    parts.push(shelf(section.title, section.subtitle, section.tracks));
  }

  return parts.join('');
}

function bindHome(root) {
  const recent = uniqueTracks(state.library.history, 10);
  const recentShelf = root.querySelector('[data-shelf="recent"]');
  if (recentShelf) bindShelf(root.querySelector('[data-shelf="recent"]').closest('.shelf'), recent, { title: 'Недавнее', type: 'recent' });
  root.querySelectorAll('.shelf').forEach((section) => {
    const title = section.querySelector('.section-title');
    if (!title) return;
    const data = (state.home && state.home.sections || []).find((s) => s.title === title.textContent);
    if (data) bindShelf(section, data.tracks, { title: data.title, type: 'shelf' });
  });
  const create = root.querySelector('[data-create-home]');
  if (create) {
    create.addEventListener('click', async () => {
      const name = prompt('Название плейлиста');
      if (!name || !name.trim()) return;
      try {
        const res = await api.createPlaylist(name.trim());
        const lib = await api.library();
        const { applyLibrary } = await import('./state.js');
        applyLibrary(lib);
        location.hash = `#/playlist/${res.playlist.id}`;
        toast('Плейлист создан', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
  bindPlaylistCards(root, (id) => { location.hash = `#/playlist/${id}`; });
}

export async function renderHome(root) {
  const user = state.user || {};
  const first = (user.name || user.login || '').split(/\s+/)[0];
  root.innerHTML = `<div class="page-enter">
    <section class="greeting">
      <h1 class="greeting__hello">${esc(greetingWord())}${first ? `, ${esc(first)}` : ''},<em>это для вас</em></h1>
      <div class="greeting__sub">Музыка из ваших сервисов — в одном месте</div>
      <div class="greeting__actions">
        ${player.current ? `<button class="btn btn--ghost" data-home-resume>${icon('play')} Продолжить · ${esc(player.current.title)}</button>` : ''}
        <button class="btn btn--accent" data-home-play>${icon('play')} Слушать</button>
        <a class="btn btn--ghost" href="#/wave">${icon('wave')} Моя волна</a>
        <a class="btn btn--ghost" href="#/smart">${icon('sparkles')} Умные подборки</a>
        <a class="btn btn--ghost" href="#/search">${icon('search')} Найти музыку</a>
      </div>
    </section>
    <div id="homeWaveHero">${waveHero([], {
      eyebrow: 'персональный поток',
      title: 'Моя волна',
      description: 'Бесконечный поток, который подстраивается под ваш вкус. Ставьте лайки — волна станет точнее.'
    })}</div>
    <div id="homeShelves">
      <div class="shelf"><div class="section-title" style="margin-bottom:14px">Загрузка подборок</div>${skeletonRows(5)}</div>
    </div>
  </div>`;

  const hero = root.querySelector('#homeWaveHero');
  hero.querySelector('[data-wave-action="play"]').addEventListener('click', () => startWavePlayer('normal', false));
  hero.querySelector('[data-wave-action="refresh"]').addEventListener('click', () => startWavePlayer('normal', true));
  mountHeroViz(hero);
  root.querySelector('[data-home-play]').addEventListener('click', () => startWavePlayer('normal', false));
  const resumeButton = root.querySelector('[data-home-resume]');
  if (resumeButton) resumeButton.addEventListener('click', () => player.play());

  const holder = root.querySelector('#homeShelves');
  let painted = false;
  const paint = () => {
    painted = true;
    holder.innerHTML = homeShelvesHtml();
    bindHome(holder);
    const heroSlot = root.querySelector('#homeWaveHero');
    const featured = (state.home && state.home.featured) || [];
    heroSlot.innerHTML = waveHero(featured, {
      eyebrow: 'персональный поток',
      title: 'Моя волна',
      description: 'Бесконечный поток, который подстраивается под ваш вкус. Ставьте лайки — волна станет точнее.'
    });
    heroSlot.querySelector('[data-wave-action="play"]').addEventListener('click', () => startWavePlayer('normal', false));
    heroSlot.querySelector('[data-wave-action="refresh"]').addEventListener('click', () => startWavePlayer('normal', true));
    mountHeroViz(heroSlot);
  };

  const fresh = state.home && Date.now() - (state.homeAt || 0) < 5 * 60 * 1000;
  if (fresh) {
    paint();
    return;
  }
  try {
    const data = await api.home();
    state.home = data;
    state.homeAt = Date.now();
    if (state.library.playlists.length) loadProviders();
    paint();
  } catch (err) {
    if (!painted) {
      holder.innerHTML = emptyState({
        iconName: 'wifi',
        title: 'Подборки не загрузились',
        text: err.message || 'Проверьте подключение к интернету и попробуйте снова.',
        actionLabel: 'Повторить',
        actionAttr: 'data-retry'
      });
      holder.querySelector('[data-retry]').addEventListener('click', () => {
        state.home = null;
        renderHome(root);
      });
    }
    paint();
  }
}

export async function renderWave(root) {
  const savedMode = localStorage.getItem('nothing.waveMode') || 'normal';
  root.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div>
        <h1 class="page-title">Моя волна</h1>
        <div class="page-sub">Персональный поток из ваших сервисов</div>
      </div>
      <div class="page-actions">
        <button class="btn btn--ghost" data-wave-refresh>${icon('refresh')} Обновить</button>
      </div>
    </div>
    <div class="chips" id="waveModes" style="margin-bottom:18px">
      ${WAVE_MODES.map(
        (m) => `<button class="chip ${m.id === savedMode ? 'is-active' : ''}" data-mode="${m.id}">${icon(m.icon)} ${m.label}</button>`
      ).join('')}
    </div>
    <div id="waveBody">
      <div class="skeleton" style="height:200px;border-radius:26px;margin-bottom:24px"></div>
      ${skeletonRows(8)}
    </div>
  </div>`;

  let mode = savedMode;
  let tracks = [];

  const body = root.querySelector('#waveBody');

  const paint = () => {
    body.innerHTML = `<div class="page-enter">
      ${waveHero(tracks, {
        compact: true,
        eyebrow: (WAVE_MODES.find((m) => m.id === mode) || WAVE_MODES[0]).label,
        title: 'Моя волна',
        description: 'Волна обновляется по мере прослушивания. Лайк — самый быстрый способ её настроить.'
      })}
      <div class="playlist-actions" style="margin-top:22px">
        <button class="fab" data-wave-play-all aria-label="Слушать волну">${icon('play')}</button>
        <button class="fab fab--ghost" data-wave-shuffle aria-label="Перемешать">${icon('shuffle')}</button>
        <div class="dim" style="font-size:12px">${esc(listMeta(tracks))}</div>
      </div>
      <div class="tracklist" data-wave-list>
        ${tracks.map((t, i) => trackRow(t, i)).join('')}
      </div>
    </div>`;
    bindTracks(body, tracks, { title: 'Моя волна', type: 'wave', mode });
    mountHeroViz(body);
    body.querySelector('[data-wave-play-all]').addEventListener('click', async () => {
      const data = await startWavePlayer(mode, false);
      if (!data) return;
      tracks = data.tracks;
      paint();
    });
    body.querySelector('[data-wave-shuffle]').addEventListener('click', async () => {
      const data = await startWavePlayer(mode, true);
      if (!data) return;
      const shuffled = [...data.tracks].sort(() => Math.random() - 0.5);
      tracks = shuffled;
      paint();
    });
  };

  const load = async (fresh = false) => {
    body.innerHTML = `<div class="skeleton" style="height:200px;border-radius:26px;margin-bottom:24px"></div>${skeletonRows(8)}`;
    try {
      const data = await api.wave(mode, fresh);
      tracks = data.tracks || [];
      if (!tracks.length) {
        body.innerHTML = emptyState({
          iconName: 'wave',
          title: 'Волна пока молчит',
          text: 'Попробуйте обновить или добавить треки в любимые — волна соберётся из ваших вкусов.',
          actionLabel: 'Обновить',
          actionAttr: 'data-retry'
        });
        body.querySelector('[data-retry]').addEventListener('click', () => load(true));
        return;
      }
      paint();
      const firstCover = api.cover(tracks[0]);
      if (firstCover) {
        state.coverUrl = firstCover;
        updateBackdrop();
      }
    } catch (err) {
      body.innerHTML = emptyState({
        iconName: 'wifi',
        title: 'Волна не отвечает',
        text: err.message || 'Проверьте подключение и повторите попытку.',
        actionLabel: 'Повторить',
        actionAttr: 'data-retry'
      });
      body.querySelector('[data-retry]').addEventListener('click', () => load(true));
    }
  };

  root.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      localStorage.setItem('nothing.waveMode', mode);
      root.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('is-active', b === button));
      load(false);
    });
  });
  root.querySelector('[data-wave-refresh]').addEventListener('click', () => load(true));

  await load(false);
}

export { WAVE_MODES };
