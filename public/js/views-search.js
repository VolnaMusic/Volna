import { api } from './api.js';
import { debounce, esc, icon, skeletonRows, toast } from './ui.js';
import { bindTracks, playTracks, trackRow } from './views-shared.js';
import { isLiked, loadProviders, openAddToPlaylist, sourceShort, state, toggleLike } from './state.js';

const GENRES = [
  { name: 'Фонк', q: 'phonk', c: '#3b0d1e' },
  { name: 'Slowed', q: 'slowed reverb', c: '#2c1238' },
  { name: 'Инди', q: 'indie', c: '#132f2b' },
  { name: 'Русский рэп', q: 'russian rap', c: '#33200d' },
  { name: 'Электроника', q: 'electronic', c: '#0c2440' },
  { name: 'Лоу-фай', q: 'lofi chill', c: '#2b2238' },
  { name: 'Ночь', q: 'night drive', c: '#181a3d' },
  { name: 'Хип-хоп', q: 'hip hop', c: '#3a1810' },
  { name: 'Рок', q: 'rock', c: '#2f1313' },
  { name: 'Поп', q: 'pop hits', c: '#3a1030' },
  { name: 'Спокойное', q: 'ambient piano', c: '#0f2c33' },
  { name: 'Энергия', q: 'bass boosted', c: '#39131f' }
];

let sources = loadSources();
let controller = null;

const HISTORY_KEY = 'volna.searchHistory';
const HISTORY_LIMIT = 8;

function loadHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter((item) => typeof item === 'string' && item.trim()).slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

function rememberQuery(query) {
  const value = String(query || '').trim();
  if (!value) return loadHistory();
  const next = [value, ...loadHistory().filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, HISTORY_LIMIT);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private windows — history is optional.
  }
  return next;
}

function clearHistory() {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}

function loadSources() {
  try {
    const stored = JSON.parse(localStorage.getItem('volna.sources') || 'null');
    if (Array.isArray(stored) && stored.length) return stored;
  } catch {
    // ignore
  }
  return ['deezer', 'itunes', 'bandcamp', 'soundcloud', 'audiomack', 'mixcloud'];
}

function saveSources() {
  localStorage.setItem('volna.sources', JSON.stringify(sources));
}

export async function renderSearch(root, params) {
  await loadProviders();
  const initial = params.q || '';
  root.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div>
        <h1 class="page-title">Поиск</h1>
        <div class="page-sub">Deezer, Apple Music, Bandcamp, SoundCloud, Audiomack, Яндекс Музыка — без входа. Mixcloud — только поиск, воспроизведение может быть недоступно в вашем регионе. Spotify, YouTube Music и VK — после подключения аккаунта</div>
      </div>
    </div>
    <div class="search-hero">
      <label class="searchbox">
        ${icon('search')}
        <input id="searchInput" type="search" aria-label="Поиск музыки" placeholder="Трек, исполнитель, альбом…" value="${esc(initial)}" autocomplete="off" spellcheck="false">
        <button class="searchbox__clear" id="searchClear" hidden aria-label="Очистить">${icon('x')}</button>
        <span class="searchbox__kbd">Enter</span>
      </label>
      <div class="chips" id="sourceChips"></div>
    </div>
    <div id="searchBody"></div>
  </div>`;

  const input = root.querySelector('#searchInput');
  const clear = root.querySelector('#searchClear');
  const chips = root.querySelector('#sourceChips');
  const body = root.querySelector('#searchBody');
  let currentQuery = initial;

  const paintChips = () => {
    const providers = state.providers || {};
    const list = Object.entries(providers);
    chips.innerHTML = list
      .map(([id, p]) => {
        const active = sources.includes(id);
        return `<button class="chip ${active ? 'is-active' : ''} ${p.ready ? '' : 'is-locked'}" data-source="${id}" title="${esc(
          p.note || ''
        )}" ${p.ready ? '' : 'data-locked="1"'}>
          <span class="chip__dot" style="background:${esc(p.color || '#888')}"></span>${esc(p.name)}
          ${p.ready ? '' : '<span style="opacity:.5">🔒</span>'}
        </button>`;
      })
      .join('');
    chips.querySelectorAll('[data-source]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.source;
        if (button.dataset.locked) {
          toast('Сервис не подключён — добавьте ключ в настройках', 'info');
          location.hash = '#/settings?tab=integrations';
          return;
        }
        if (sources.includes(id)) {
          if (sources.length === 1) return toast('Оставьте хотя бы один источник');
          sources = sources.filter((s) => s !== id);
        } else {
          sources.push(id);
        }
        saveSources();
        paintChips();
        if (currentQuery) runSearch(currentQuery);
      });
    });
  };

  const setGenres = () => {
    const history = loadHistory();
    body.innerHTML = `${history.length ? `<div class="search-history">
        <div class="search-history__head">
          <div class="section-title">Недавние запросы</div>
          <button class="search-history__clear" data-history-clear>${icon('trash')} Очистить</button>
        </div>
        <div class="chips">
          ${history
            .map(
              (value) => `<button class="chip search-history__chip" data-history="${esc(value)}">${icon('clock')}${esc(value)}</button>`
            )
            .join('')}
        </div>
      </div>` : ''}
      <div class="section-head" style="margin-top:6px"><div class="section-title">Жанры и настроения</div></div>
      <div class="genre-grid">
        ${GENRES.map(
          (g) => `<button class="genre-card" data-genre="${esc(g.q)}" style="background:linear-gradient(140deg, ${g.c}, #0c0c10)">
            <span>${esc(g.name)}</span>${icon('arrowRight')}
          </button>`
        ).join('')}
      </div>`;
    body.querySelectorAll('[data-genre]').forEach((button) => {
      button.addEventListener('click', () => {
        input.value = button.dataset.genre;
        currentQuery = button.dataset.genre;
        runSearch(currentQuery, true);
      });
    });
    body.querySelectorAll('[data-history]').forEach((button) => {
      button.addEventListener('click', () => {
        input.value = button.dataset.history;
        clear.hidden = false;
        currentQuery = button.dataset.history;
        runSearch(currentQuery, true);
      });
    });
    const clearButton = body.querySelector('[data-history-clear]');
    if (clearButton) {
      clearButton.addEventListener('click', () => {
        clearHistory();
        setGenres();
        input.focus();
      });
    }
  };

  const runSearch = async (query, remember = false) => {
    currentQuery = query;
    if (remember && query.trim()) rememberQuery(query);
    history.replaceState(null, '', `#/search?q=${encodeURIComponent(query)}`);
    if (controller) controller.abort();
    const local = new AbortController();
    controller = local;
    if (!query.trim()) {
      setGenres();
      return;
    }
    body.innerHTML = `<div class="search-status">Ищу «${esc(query)}» в ${sources.length} ${sources.length === 1 ? 'сервисе' : 'сервисах'}…</div><div class="tracklist">${skeletonRows(7)}</div>`;
    try {
      const data = await api.search(query, sources, local.signal);
      if (local.signal.aborted) return;
      paintResults(data);
    } catch (err) {
      if (err.name === 'AbortError' || local.signal.aborted) return;
      body.innerHTML = `<div class="empty">${icon('wifi')}<h3>Поиск не отвечает</h3><p>${esc(
        err.message || 'Попробуйте ещё раз'
      )}</p><button class="btn" data-retry>Повторить</button></div>`;
      body.querySelector('[data-retry]').addEventListener('click', () => runSearch(query));
    }
  };

  const paintResults = (data) => {
    const tracks = data.tracks || [];
    if (!tracks.length) {
      body.innerHTML = `<div class="empty">${icon('search')}<h3>Ничего не нашлось</h3><p>Попробуйте другое написание или подключите дополнительные сервисы. Mixcloud доступен только для поиска — без воспроизведения.</p></div>`;
      return;
    }
    const best = tracks[0];
    const cover = api.cover(best, 500);
    const errors = (data.errors || []).filter((e) => e.message);
    body.innerHTML = `<div class="page-enter">
      <div class="result-best">
        <div class="result-best__art">${cover ? `<img src="${esc(cover)}" alt="">` : icon('music')}</div>
        <div>
          <div class="result-best__label">Лучший результат · ${esc(sourceShort(best))}</div>
          <div class="result-best__title">${esc(best.title)}</div>
          <div class="result-best__meta">${esc(best.artist)}${best.album ? ` · ${esc(best.album)}` : ''}</div>
          <div class="result-best__actions">
            <button class="btn btn--accent" data-best-play>${icon('play')} Слушать</button>
            <button class="btn btn--ghost" data-best-like data-like="${esc(best.id)}">${icon('heart')} ${isLiked(best) ? 'В любимых' : 'В любимые'}</button>
            <button class="btn btn--ghost" data-best-add>${icon('plus')} В плейлист</button>
          </div>
        </div>
      </div>
      <div class="section-head" style="margin-top:0">
        <div><div class="section-title">Треки</div><div class="section-sub">${tracks.length} результатов · ${esc(currentQuery)}</div></div>
      </div>
      <div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
      <div class="tracklist">${tracks.map((t, i) => trackRow(t, i)).join('')}</div>
      ${errors.length
        ? `<div class="note" style="margin-top:14px">Не ответили: ${errors
            .map((e) => `<b>${esc(e.source)}</b>: ${esc(e.message || 'нет ответа')}`)
            .join('; ')}. ${errors.some((e) => ['spotify', 'youtube', 'vk', 'deezer'].includes(e.source)) ? 'Подключите аккаунт в настройках интеграций.' : 'Попробуйте повторить поиск позже.'} ${errors.some((e) => e.source === 'mixcloud') ? 'Mixcloud доступен только для поиска: воспроизведение может быть недоступно в вашем регионе.' : ''}</div>`
        : ''}
    </div>`;

    bindTracks(body, tracks, { title: `Поиск: ${currentQuery}`, type: 'search' });
    body.querySelector('[data-best-play]').addEventListener('click', () => playTracks(tracks, 0, { title: `Поиск: ${currentQuery}`, type: 'search' }));
    body.querySelector('[data-best-like]').addEventListener('click', async () => {
      const liked = await toggleLike(best);
      const btn = body.querySelector('[data-best-like]');
      btn.innerHTML = `${icon('heart')} ${liked ? 'В любимых' : 'В любимые'}`;
      btn.classList.toggle('is-liked', liked);
    });
    body.querySelector('[data-best-add]').addEventListener('click', () => openAddToPlaylist(best));
  };

  paintChips();
  const debounced = debounce((value) => runSearch(value), 420);
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    if (!input.value.trim()) {
      if (controller) controller.abort();
      currentQuery = '';
      setGenres();
      return;
    }
    debounced(input.value.trim());
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runSearch(input.value.trim(), true);
    }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    input.focus();
    currentQuery = '';
    if (controller) controller.abort();
    setGenres();
  });

  if (initial) runSearch(initial, true);
  else setGenres();
  clear.hidden = !initial;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
