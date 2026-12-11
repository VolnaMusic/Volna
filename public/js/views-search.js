import { api } from './api.js';
import { copyText, debounce, esc, icon, skeletonRows, toast } from './ui.js';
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

const HISTORY_KEY = 'nothing.searchHistory';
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

function removeHistory(value) {
  const next = loadHistory().filter((item) => item !== value);
  try {
    if (next.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    else localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
  return next;
}

function loadSources() {
  try {
    const stored = JSON.parse(localStorage.getItem('nothing.sources') || 'null');
    if (Array.isArray(stored) && stored.length) return stored;
  } catch {
    // ignore
  }
  return ['deezer', 'itunes', 'bandcamp', 'soundcloud', 'audiomack', 'mixcloud'];
}

function saveSources() {
  localStorage.setItem('nothing.sources', JSON.stringify(sources));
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
      <div class="search-suggestions" id="searchSuggestions" hidden></div>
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

  const suggestions = root.querySelector('#searchSuggestions');
  const paintSuggestions = () => {
    if (!suggestions) return;
    const value = input.value.trim().toLowerCase();
    const items = loadHistory()
      .filter((item) => !value || item.toLowerCase().includes(value))
      .slice(0, 6);
    if (!items.length) {
      suggestions.hidden = true;
      suggestions.innerHTML = '';
      return;
    }
    suggestions.innerHTML = items
      .map(
        (item) => `<button class="search-suggestions__item" data-suggestion="${esc(item)}">${icon('clock')}<span>${esc(item)}</span>${icon('arrowRight')}</button>`
      )
      .join('');
    suggestions.hidden = false;
    suggestions.querySelectorAll('[data-suggestion]').forEach((button) => {
      button.addEventListener('mousedown', (event) => {
        event.preventDefault();
        input.value = button.dataset.suggestion;
        runSearch(input.value.trim(), true);
        suggestions.hidden = true;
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
              (value) => `<span class="search-history__item"><button class="chip search-history__chip" data-history="${esc(value)}">${icon('clock')}${esc(value)}</button><button class="search-history__remove" data-history-remove="${esc(value)}" aria-label="Удалить запрос «${esc(value)}»">${icon('x')}</button></span>`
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
    body.querySelectorAll('[data-history-remove]').forEach((button) => {
      button.addEventListener('click', () => {
        removeHistory(button.dataset.historyRemove);
        setGenres();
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

  let lastTracks = [];
  let lastErrors = [];
  const resultView = { source: 'all', sort: 'relevance', explicit: 'all' };

  const filteredTracks = () => {
    let list = lastTracks.map((track, index) => ({ track, index }));
    if (resultView.source !== 'all') list = list.filter(({ track }) => track.source === resultView.source);
    if (resultView.explicit === 'clean') list = list.filter(({ track }) => !track.explicit);
    if (resultView.explicit === 'explicit') list = list.filter(({ track }) => Boolean(track.explicit));
    if (resultView.sort === 'title') list = [...list].sort((a, b) => String(a.track.title).localeCompare(String(b.track.title), 'ru'));
    if (resultView.sort === 'artist') list = [...list].sort((a, b) => String(a.track.artist).localeCompare(String(b.track.artist), 'ru'));
    if (resultView.sort === 'duration') list = [...list].sort((a, b) => (Number(a.track.duration) || 0) - (Number(b.track.duration) || 0));
    return list.map(({ track }) => track);
  };

  const paintResults = (data) => {
    lastTracks = data.tracks || [];
    lastErrors = (data.errors || []).filter((e) => e.message);
    resultView.source = 'all';
    resultView.sort = 'relevance';
    resultView.explicit = 'all';
    if (!lastTracks.length) {
      body.innerHTML = `<div class="empty">${icon('search')}<h3>Ничего не нашлось</h3><p>Попробуйте другое написание или подключите дополнительные сервисы. Mixcloud доступен только для поиска — без воспроизведения.</p></div>`;
      return;
    }
    renderResults();
  };

  const bindResultFilters = () => {
    body.querySelectorAll('[data-result-source]').forEach((button) => {
      button.addEventListener('click', () => {
        resultView.source = button.dataset.resultSource;
        renderResults();
      });
    });
    const sort = body.querySelector('[data-result-sort]');
    if (sort) {
      sort.addEventListener('change', () => {
        resultView.sort = sort.value;
        renderResults();
      });
    }
    const explicit = body.querySelector('[data-result-explicit]');
    if (explicit) {
      explicit.addEventListener('change', () => {
        resultView.explicit = explicit.value;
        renderResults();
      });
    }
    const copy = body.querySelector('[data-search-copy]');
    if (copy) {
      copy.addEventListener('click', () => {
        copyText(`${location.origin}${location.pathname}#/search?q=${encodeURIComponent(currentQuery)}`);
      });
    }
  };

  const bindResultsKeyboard = () => {
    const rows = [...body.querySelectorAll('.track[data-row]')];
    rows.forEach((row, index) => {
      row.tabIndex = 0;
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          row.click();
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          (rows[index + 1] || rows[0]).focus();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (index === 0) input.focus();
          else rows[index - 1].focus();
        } else if (event.key === 'Escape') {
          input.focus();
        }
      });
    });
  };

  const renderResults = () => {
    if (!lastTracks.length) return;
    const best = lastTracks[0];
    const cover = api.cover(best, 500);
    const counts = new Map();
    lastTracks.forEach((track) => counts.set(track.source, (counts.get(track.source) || 0) + 1));
    const visible = filteredTracks();
    const sortOption = (value, label) => `<option value="${value}" ${resultView.sort === value ? 'selected' : ''}>${label}</option>`;
    const explicitOption = (value, label) => `<option value="${value}" ${resultView.explicit === value ? 'selected' : ''}>${label}</option>`;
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
        <div><div class="section-title">Треки</div><div class="section-sub">${visible.length}${visible.length !== lastTracks.length ? ` из ${lastTracks.length}` : ''} результатов · ${esc(currentQuery)}</div></div>
        <button class="btn btn--sm btn--ghost" data-search-copy>${icon('copy')} Ссылка на поиск</button>
      </div>
      <div class="search-filters">
        <div class="chips">
          <button class="chip ${resultView.source === 'all' ? 'is-active' : ''}" data-result-source="all">Все <b>${lastTracks.length}</b></button>
          ${[...counts.entries()]
            .map(
              ([source, count]) => `<button class="chip ${resultView.source === source ? 'is-active' : ''}" data-result-source="${esc(source)}">${esc(sourceShort({ source }))} <b>${count}</b></button>`
            )
            .join('')}
        </div>
        <div class="search-filters__row">
          <select data-result-sort aria-label="Сортировка результатов">
            ${sortOption('relevance', 'По релевантности')}
            ${sortOption('title', 'По названию')}
            ${sortOption('artist', 'По исполнителю')}
            ${sortOption('duration', 'По длительности')}
          </select>
          <select data-result-explicit aria-label="Фильтр по возрастному рейтингу">
            ${explicitOption('all', 'Все треки')}
            ${explicitOption('clean', 'Без 18+')}
            ${explicitOption('explicit', 'Только 18+')}
          </select>
        </div>
      </div>
      ${visible.length
        ? `<div class="tracklist-head"><span>#</span><span>Трек</span><span>Альбом</span><span>Сервис</span><span>Время</span><span></span></div>
           <div class="tracklist">${visible.map((t, i) => trackRow(t, i)).join('')}</div>`
        : `<div class="empty">${icon('search')}<h3>Под фильтры ничего не подошло</h3><p>Сбросьте фильтр или выберите другой источник.</p><button class="btn" data-reset-filters>Сбросить</button></div>`}
      ${lastErrors.length
        ? `<div class="note" style="margin-top:14px">Не ответили: ${lastErrors
            .map((e) => `<b>${esc(e.source)}</b>: ${esc(e.message || 'нет ответа')}`)
            .join('; ')}. ${lastErrors.some((e) => ['spotify', 'youtube', 'vk', 'deezer'].includes(e.source)) ? 'Подключите аккаунт в настройках интеграций.' : 'Попробуйте повторить поиск позже.'} ${lastErrors.some((e) => e.source === 'mixcloud') ? 'Mixcloud доступен только для поиска: воспроизведение может быть недоступно в вашем регионе.' : ''}</div>`
        : ''}
    </div>`;

    body.querySelector('[data-best-play]').addEventListener('click', () => playTracks(lastTracks, 0, { title: `Поиск: ${currentQuery}`, type: 'search' }));
    body.querySelector('[data-best-like]').addEventListener('click', async () => {
      const liked = await toggleLike(best);
      const btn = body.querySelector('[data-best-like]');
      btn.innerHTML = `${icon('heart')} ${liked ? 'В любимых' : 'В любимые'}`;
      btn.classList.toggle('is-liked', liked);
    });
    body.querySelector('[data-best-add]').addEventListener('click', () => openAddToPlaylist(best));
    const reset = body.querySelector('[data-reset-filters]');
    if (reset) {
      reset.addEventListener('click', () => {
        resultView.source = 'all';
        resultView.sort = 'relevance';
        resultView.explicit = 'all';
        renderResults();
      });
    }
    bindResultFilters();
    if (visible.length) {
      bindTracks(body, visible, { title: `Поиск: ${currentQuery}`, type: 'search' });
      bindResultsKeyboard();
    }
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
  input.addEventListener('focus', paintSuggestions);
  input.addEventListener('input', paintSuggestions);
  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (suggestions) suggestions.hidden = true;
    }, 120);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && suggestions && !suggestions.hidden) {
      suggestions.hidden = true;
      return;
    }
    if (event.key === 'ArrowDown') {
      const first = body.querySelector('.track[data-row]');
      if (first) {
        event.preventDefault();
        suggestions.hidden = true;
        first.focus();
        return;
      }
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (suggestions) suggestions.hidden = true;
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
