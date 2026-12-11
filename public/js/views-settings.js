import { api } from './api.js';
import { player } from './player.js';
import { confirmDialog, esc, icon, openModal, toast } from './ui.js';
import { applySettings, emit, fontList, state, themeList } from './state.js';
import { mods, installModFile, exportModFile, fetchModCatalog, installCatalogMod } from './mods.js';

const THEMES = themeList();
const FONTS = fontList();

const SOURCE_NAMES = {
  deezer: 'Deezer',
  itunes: 'Apple Music',
  youtube: 'YouTube Music',
  yandex: 'Яндекс Музыка',
  vk: 'VK Музыка',
  bandcamp: 'Bandcamp',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
  audiomack: 'Audiomack',
  mixcloud: 'Mixcloud'
};

const DEFAULT_SOURCES = ['deezer', 'itunes', 'bandcamp', 'soundcloud', 'audiomack', 'mixcloud'];

const OAUTH_SOURCES = {
  deezer: 'Deezer',
  spotify: 'Spotify',
  yandex: 'Яндекс Музыка',
  vk: 'VK Музыка',
  youtube: 'YouTube Music'
};

const TOKEN_FIELDS = [
  ['youtubeApiKey', 'YouTube API ключ', 'AIza…'],
  ['yandexToken', 'Яндекс токен', 'Yandex token'],
  ['vkToken', 'VK токен', 'VK token'],
  ['spotifyClientId', 'Spotify Client ID', 'Client ID'],
  ['spotifyClientSecret', 'Spotify Client Secret', 'Client Secret']
];

const THEME_LABELS = {
  nothing: 'Nothing OS',
  crimson: 'Малиновый', violet: 'Фиолетовый', emerald: 'Изумруд', amber: 'Янтарь',
  ocean: 'Океан', mono: 'Монохром', sunset: 'Закат', neon: 'Неон', rose: 'Розовый',
  ice: 'Лёд', cocoa: 'Какао', aurora: 'Аврора', cyber: 'Кибер', ultraviolet: 'Ультрафиолет',
  konata: 'Коната', miyuki: 'Миюки', tsukasa: 'Цукаса', kagami: 'Кагами'
};

const FONT_LABELS = { nothing: 'Nothing (Doto)', system: 'Системный', mono: 'Моно', grotesk: 'Гротеск' };
const EQ_PRESETS = { flat: 'Без эффекта', bass: 'Басы', vocal: 'Вокал', night: 'Ночной' };
const NUMERIC_SETTINGS = new Set(['blur', 'panelOpacity', 'reverbAmount', 'karaokeFontSize', 'fontScale', 'seekStep', 'volumeStep']);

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

function loadSources() {
  try {
    const stored = JSON.parse(localStorage.getItem('nothing.sources') || 'null');
    if (Array.isArray(stored) && stored.length) return stored.filter((id) => SOURCE_NAMES[id]);
  } catch {
    // повреждённое значение игнорируем
  }
  return [...DEFAULT_SOURCES];
}

function saveSources(next) {
  localStorage.setItem('nothing.sources', JSON.stringify(next));
  emit('sources', next);
}

// applySettings() заменяет state.settings на «дефолты + переданный объект»,
// поэтому всегда передаём полный набор настроек, а не только patch.
function commitSettings(patch = {}) {
  const next = { ...state.settings, ...patch };
  applySettings(next); // CSS-переменные, api.useProxy и localStorage — внутри state.js
  player.setBassBoost(Boolean(next.bassBoost));
  player.syncAudioSettings(next);
  emit('settings', next);
  if (state.user) api.updateSettings(next).catch(() => {});
  return next;
}

function readSettingValue(el) {
  if (el.type === 'checkbox') return el.checked;
  if (NUMERIC_SETTINGS.has(el.dataset.setting)) {
    const value = Number(el.value);
    return Number.isFinite(value) ? value : 0;
  }
  return el.value;
}

function backgroundMode(s) {
  if (s.coverBackground !== false) return 'art';
  if (s.backgroundVideoUrl) return 'video';
  if (s.backgroundUrl) return 'custom';
  if (s.gradientFrom || s.gradientTo) return 'gradient';
  return 'default';
}

function backgroundPatch(mode, s) {
  const patch = { coverBackground: false, backgroundUrl: '', backgroundVideoUrl: '' };
  if (mode === 'art') patch.coverBackground = true;
  if (mode === 'custom') patch.backgroundUrl = s.backgroundUrl || '';
  if (mode === 'video') patch.backgroundVideoUrl = s.backgroundVideoUrl || '';
  if (mode === 'gradient') {
    patch.gradientFrom = s.gradientFrom || '#ff2d55';
    patch.gradientTo = s.gradientTo || '#5a3cc8';
  }
  if (mode === 'default') {
    patch.gradientFrom = '';
    patch.gradientTo = '';
  }
  return patch;
}

export function renderSettings(container) {
  const s = state.settings;
  const sources = loadSources();
  const modes = [
    ['default', 'Обычный'],
    ['gradient', 'Градиент'],
    ['art', 'Обложка трека'],
    ['custom', 'Своё изображение'],
    ['video', 'Видео']
  ];

  container.innerHTML = `
    <div class="settings-page">
      <div class="settings-search">
        ${icon('search')}<input data-settings-search placeholder="Найти настройку" aria-label="Поиск по настройкам" autocomplete="off">
      </div>
      <section class="settings-section">
        <h2 class="settings-title">${icon('user')} Профиль</h2>
        <p class="muted">Ник, юзернейм, описание, дата рождения, гендер, фото и отправка на верификацию.</p>
        <div class="settings-actions"><button class="btn btn--sm" data-go="#/profile">Открыть редактор профиля</button></div>
      </section>
      <section class="settings-section">
        <h2 class="settings-title">${icon('palette')} Оформление</h2>
        <p class="muted">По умолчанию — Nothing OS: чёрные поверхности, точечная графика и красный акцент. Темы меняют палитру и настроение, а аниме-темы «Коната», «Миюки», «Цукаса» и «Кагами» добавляют талисман на главной.</p>
        <div class="theme-grid">${Object.keys(THEMES).map((id) => `<button class="theme-card ${s.theme === id ? 'active' : ''}" data-theme="${esc(id)}"><span class="theme-dot" style="--theme-accent:${esc(THEMES[id].accent)};--theme-accent2:${esc(THEMES[id].accent2)}"></span><span>${esc(THEME_LABELS[id] || id)}</span></button>`).join('')}</div>
        <div class="settings-row"><label>Шрифт</label><select data-setting="font">${Object.keys(FONTS).map((id) => `<option value="${esc(id)}" ${s.font === id ? 'selected' : ''}>${esc(FONT_LABELS[id] || id)}</option>`).join('')}</select></div>
        <div class="settings-row"><label>Фон</label><select data-background-mode>${modes.map(([id, label]) => `<option value="${esc(id)}" ${backgroundMode(s) === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></div>
        <div class="settings-row"><label>Обложка трека как фон</label><input type="checkbox" data-setting="coverBackground" ${s.coverBackground !== false ? 'checked' : ''} /></div>
        <div class="settings-row"><label>URL фона</label><input data-setting="backgroundUrl" value="${esc(s.backgroundUrl || '')}" placeholder="https://… или /appearance/…" /></div>
        <div class="settings-row"><label>Цвет градиента 1</label><input type="color" data-setting="gradientFrom" value="${esc(s.gradientFrom || '#ff2d55')}" /></div>
        <div class="settings-row"><label>Цвет градиента 2</label><input type="color" data-setting="gradientTo" value="${esc(s.gradientTo || '#5a3cc8')}" /></div>
        <div class="settings-row"><label>URL видео</label><input data-setting="backgroundVideoUrl" value="${esc(s.backgroundVideoUrl || '')}" placeholder="https://…/фон.mp4" /></div>
        <div class="settings-row"><label>Размытие фона</label><input type="range" data-setting="blur" min="0" max="60" step="1" value="${esc(String(Number(s.blur) || 0))}" /></div>
        <div class="settings-row"><label>Прозрачность панелей</label><input type="range" data-setting="panelOpacity" min="0.2" max="0.95" step="0.01" value="${esc(String(Number(s.panelOpacity) || 0.56))}" /></div>
        <div class="settings-row"><label>Свой цвет акцента</label><input type="color" data-setting="accentColor" value="${esc(s.accentColor || '#ff2d55')}" /></div>
        <div class="settings-row"><label>Плотность интерфейса</label><select data-setting="density"><option value="comfortable" ${s.density !== 'compact' ? 'selected' : ''}>Обычная</option><option value="compact" ${s.density === 'compact' ? 'selected' : ''}>Компактная</option></select></div>
        <div class="settings-row"><label>Масштаб текста</label><input type="range" data-setting="fontScale" min="0.85" max="1.25" step="0.05" value="${esc(String(Number(s.fontScale) || 1))}" /></div>
      </section>

      <section class="settings-section">
        <h2 class="settings-title">${icon('equalizer')} Звук и плеер</h2>
        <div class="settings-row"><label>Эквалайзер</label><select data-setting="eqPreset">${Object.entries(EQ_PRESETS).map(([id, label]) => `<option value="${esc(id)}" ${s.eqPreset === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></div>
        <div class="settings-row"><label>Реверберация</label><input type="checkbox" data-setting="reverb" ${s.reverb ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Караоке по умолчанию</label><input type="checkbox" data-setting="karaoke" ${s.karaoke ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Усиление баса</label><input type="checkbox" data-setting="bassBoost" ${s.bassBoost ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Глубина реверба</label><input type="range" data-setting="reverbAmount" min="0" max="0.6" step="0.01" value="${esc(String(Number(s.reverbAmount) || 0.24))}" /></div>
        <div class="settings-row"><label>Моно-звук</label><input type="checkbox" data-setting="mono" ${s.mono ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Радио после очереди</label><input type="checkbox" data-setting="autoplayRadio" ${s.autoplayRadio ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Кроссфейд между треками</label><select data-setting="crossfade">${[0, 2, 4, 6, 8, 12].map((value) => `<option value="${value}" ${Number(s.crossfade) === value ? 'selected' : ''}>${value ? `${value} сек` : 'Выключен'}</option>`).join('')}</select></div>
        <div class="settings-row"><label>Глиф-визуализатор</label><input type="checkbox" data-setting="visualizer" ${s.visualizer !== false ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Мини-плеер</label><button class="btn btn--sm btn--ghost" data-mini-player>${icon('pip')} Открыть мини-плеер</button></div>
        <div class="settings-row"><label>Размер караоке-текста</label><input type="range" data-setting="karaokeFontSize" min="16" max="40" step="1" value="${esc(String(Number(s.karaokeFontSize) || 22))}" /></div>
        <div class="settings-row"><label>Шаг перемотки</label><select data-setting="seekStep">${[5, 10, 15, 30].map((value) => `<option value="${value}" ${Number(s.seekStep) === value ? 'selected' : ''}>${value} сек</option>`).join('')}</select></div>
        <div class="settings-row"><label>Шаг громкости</label><select data-setting="volumeStep">${[[0.02, '2%'], [0.05, '5%'], [0.1, '10%']].map(([value, label]) => `<option value="${value}" ${Number(s.volumeStep) === value ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
        <div class="settings-row"><label>AMOLED-режим</label><input type="checkbox" data-setting="amoled" ${s.amoled ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Уменьшить анимацию</label><input type="checkbox" data-setting="reducedMotion" ${s.reducedMotion ? 'checked' : ''} /></div>
      </section>

      <section class="settings-section">
        <h2 class="settings-title">${icon('globe')} Источники</h2>
        <p class="muted">Audiomack — полное воспроизведение без входа. Mixcloud — поиск без входа; воспроизведение может быть недоступно в вашем регионе. Локальные аудиофайлы до 1 ГБ.</p>
        <div class="source-chips">${Object.keys(SOURCE_NAMES).map((id) => `<label class="chip"><input type="checkbox" data-source="${esc(id)}" ${sources.includes(id) ? 'checked' : ''}/> ${esc(SOURCE_NAMES[id])}</label>`).join('')}</div>
      </section>

      <section class="settings-section">
        <h2 class="settings-title">${icon('shield')} Сеть и прокси</h2>
        <div class="settings-row"><label>Прокси-потоки</label><input type="checkbox" data-setting="proxyStreams" ${s.proxyStreams !== false ? 'checked' : ''} /></div>
        <div class="settings-row"><label>Автопрокси</label><input type="checkbox" data-setting="autoProxy" ${s.autoProxy !== false ? 'checked' : ''} /></div>
        <div class="settings-row"><label>URL VK-моста</label><input data-setting="vkBridgeUrl" value="${esc(s.vkBridgeUrl || '')}" placeholder="http://host:port" /></div>
        <div class="settings-row"><label>Bandcamp через свой прокси</label><input type="checkbox" data-setting="bandcampUseProxy" ${s.bandcampUseProxy ? 'checked' : ''} /></div>
        <div class="settings-row"><label>URL прокси Bandcamp</label><input data-setting="bandcampProxyUrl" value="${esc(s.bandcampProxyUrl || '')}" placeholder="http://host:port" /></div>
        <div class="settings-row"><label>Яндекс Музыка через свой прокси</label><input type="checkbox" data-setting="yandexUseProxy" ${s.yandexUseProxy ? 'checked' : ''} /></div>
        <div class="settings-row"><label>URL прокси Яндекса</label><input data-setting="yandexProxyUrl" value="${esc(s.yandexProxyUrl || '')}" placeholder="http://host:port" /></div>
      </section>

      <section class="settings-section">
        <h2 class="settings-title">${icon('user')} Вход в источники</h2>
        <p class="muted">OAuth-вход доступен, если сервис настроен на сервере. Для остальных случаев используйте токены и ключи ниже.</p>
        <div class="account-list">Загрузка…</div>
      </section>
      <section class="settings-section">
        <h2 class="settings-title">${icon('shield')} Токены и ключи</h2>
        <p class="muted">Значения хранятся в зашифрованном виде. Оставьте поле пустым, чтобы не менять сохранённое значение.</p>
        <div class="token-grid">Загрузка…</div>
        <div class="settings-actions"><button class="btn btn--sm" data-save-integrations>Сохранить токены</button></div>
      </section>
      <section class="settings-section">
        <h2 class="settings-title">${icon('stats')} Статистика</h2>
        <div class="stats-grid">Загрузка…</div>
      </section>
      <section class="settings-section">
        <h2 class="settings-title">${icon('download')} Данные и резервная копия</h2>
        <p class="muted">Резервная копия содержит плейлисты, любимые треки, историю, загрузки и настройки. Токены сервисов в неё не попадают.</p>
        <div class="settings-actions">
          <button class="btn btn--sm" data-backup-export>${icon('download')} Скачать резервную копию</button>
          <button class="btn btn--sm btn--ghost" data-reset-appearance>Сбросить оформление</button>
        </div>
      </section>
      <section class="settings-section" id="modsSection">
        <h2 class="settings-title">${icon('puzzle')} Моды</h2>
        <p class="muted">Моды Nothing используют формат <code>.vmod</code>. Они меняют оформление (темы, курсор, стили) и включают безопасные функции. JavaScript из модов не выполняется.</p>
        <div class="settings-actions">
          <label class="btn btn--sm" style="cursor:pointer">
            ${icon('plus')} Установить .vmod
            <input type="file" accept=".vmod,application/json" data-mod-install hidden>
          </label>
          <a class="btn btn--sm btn--ghost" href="https://nothingii.github.io/Nothing/#mods" target="_blank" rel="noopener">${icon('external')} Каталог на сайте</a>
        </div>
        <div class="mods-list" data-mods-list></div>
        <div class="settings-subhead">
          <span>${icon('grid')} Каталог модов</span>
          <span class="muted" data-mods-count></span>
        </div>
        <div class="mod-catalog" data-mods-catalog><p class="muted" style="padding:8px 0">Загрузка каталога…</p></div>
      </section>
      <section class="settings-section">
        <h2 class="settings-title">${icon('info')} О приложении</h2>
        <p class="muted">Nothing 1.1.0 · Electron · Windows и Linux</p>
        <div class="settings-actions">
          <button class="btn btn--sm btn--ghost" data-whats-new>${icon('sparkles')} Что нового</button>
          <button class="btn btn--sm btn--ghost" data-open-github>${icon('external')} GitHub</button>
        </div>
      </section>
      <p class="muted version-line">Nothing 1.1.0</p>
    </div>`;

  container.querySelectorAll('[data-theme]').forEach((btn) => btn.addEventListener('click', () => {
    commitSettings({ theme: btn.dataset.theme });
    container.querySelectorAll('[data-theme]').forEach((card) => card.classList.toggle('active', card === btn));
  }));

  container.querySelectorAll('[data-setting]').forEach((el) => el.addEventListener('change', () => {
    commitSettings({ [el.dataset.setting]: readSettingValue(el) });
  }));

  const modeSelect = container.querySelector('[data-background-mode]');
  if (modeSelect) modeSelect.addEventListener('change', () => {
    commitSettings(backgroundPatch(modeSelect.value, state.settings));
  });

  container.querySelectorAll('[data-source]').forEach((el) => el.addEventListener('change', () => {
    const id = el.dataset.source;
    let next = loadSources();
    if (el.checked && !next.includes(id)) next.push(id);
    if (!el.checked) next = next.filter((item) => item !== id);
    if (!next.length) {
      el.checked = true;
      toast('Оставьте хотя бы один источник', 'info');
      return;
    }
    saveSources(next);
  }));

  const settingsSearch = container.querySelector('[data-settings-search]');
  if (settingsSearch) {
    settingsSearch.addEventListener('input', () => {
      const value = settingsSearch.value.trim().toLowerCase();
      container.querySelectorAll('.settings-section').forEach((section) => {
        section.hidden = Boolean(value) && !section.textContent.toLowerCase().includes(value);
      });
    });
  }

  const backup = container.querySelector('[data-backup-export]');
  if (backup) {
    backup.addEventListener('click', async () => {
      backup.disabled = true;
      try {
        const text = await api.exportAccount();
        downloadText(text, 'application/json;charset=utf-8', `nothing-backup-${new Date().toISOString().slice(0, 10)}.json`);
        toast('Резервная копия сохранена', 'success');
      } catch (err) {
        toast(err.message || 'Не удалось создать резервную копию', 'error');
      } finally {
        backup.disabled = false;
      }
    });
  }

  const whatsNew = container.querySelector('[data-whats-new]');
  if (whatsNew) {
    whatsNew.addEventListener('click', async () => {
      whatsNew.disabled = true;
      try {
        const data = await api.updates();
        const latest = (data.notes || [])[0];
        openModal({
          title: latest ? `Что нового · ${esc(latest.title || latest.version)}` : 'Что нового',
          className: 'whats-new',
          body: latest
            ? `${latest.text ? `<p class="note">${esc(latest.text)}</p>` : ''}
               <div class="whats-new__list">${(latest.items || []).map((item) => `<div class="whats-new__item">${esc(item)}</div>`).join('')}</div>
               <div class="modal__actions"><button class="btn" data-close>Понятно</button></div>`
            : `<p class="note">Заметок об обновлениях пока нет.</p><div class="modal__actions"><button class="btn" data-close>Понятно</button></div>`
        });
      } catch (err) {
        toast(err.message || 'Не удалось загрузить заметки', 'error');
      } finally {
        whatsNew.disabled = false;
      }
    });
  }
  const githubButton = container.querySelector('[data-open-github]');
  if (githubButton) githubButton.addEventListener('click', () => openExternalUrl('https://github.com/nothingii/Nothing'));

  const resetAppearance = container.querySelector('[data-reset-appearance]');
  if (resetAppearance) {
    resetAppearance.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Сбросить оформление?',
        text: 'Тема, акцент, плотность и масштаб вернутся к значениям по умолчанию.',
        confirm: 'Сбросить',
        danger: false
      });
      if (!ok) return;
      commitSettings({ theme: 'nothing', font: 'nothing', accentColor: '', density: 'comfortable', fontScale: 1, blur: 0, panelOpacity: 0.72, coverBackground: false, amoled: true });
      toast('Оформление сброшено', 'success');
      renderSettings(container);
    });
  }

  loadAccounts(container.querySelector('.account-list'));
  loadTokens(container.querySelector('.token-grid'));

  const miniButton = container.querySelector('[data-mini-player]');
  if (miniButton) miniButton.addEventListener('click', async () => {
    const { setCompactMode } = await import('./player-ui.js');
    setCompactMode(true);
  });

  const saveButton = container.querySelector('[data-save-integrations]');
  if (saveButton) saveButton.addEventListener('click', async () => {
    const patch = {};
    container.querySelectorAll('[data-token]').forEach((input) => {
      if (input.value.trim()) patch[input.dataset.token] = input.value.trim();
    });
    container.querySelectorAll('[data-clear-token][data-cleared="1"]').forEach((button) => {
      patch[button.dataset.clearToken] = '';
    });
    if (!Object.keys(patch).length) {
      toast('Нечего сохранять', 'info');
      return;
    }
    saveButton.disabled = true;
    try {
      await api.saveIntegrations(patch);
      toast('Токены и ключи сохранены', 'success');
      loadTokens(container.querySelector('.token-grid'));
      loadAccounts(container.querySelector('.account-list'));
    } catch (err) {
      toast(err.message || 'Не удалось сохранить токены', 'error');
    } finally {
      saveButton.disabled = false;
    }
  });

  loadStats(container.querySelector('.stats-grid'));
  bindModsSection(container);
}

function bindModsSection(container) {
  const listHost = container.querySelector('[data-mods-list]');
  const input = container.querySelector('[data-mod-install]');
  const render = () => {
    if (!listHost) return;
    const items = mods.list || [];
    if (!items.length) {
      listHost.innerHTML = '<p class="muted" style="padding:8px 0">Моды не установлены. Скачайте .vmod с сайта Nothing или установите файл.</p>';
      return;
    }
    listHost.innerHTML = items.map((m) => `
      <div class="mod-row" data-mod-row="${esc(m.id)}">
        <div class="mod-row__meta">
          <div class="mod-row__name">${esc(m.name)} <span class="muted">v${esc(m.version || '1.0.0')}</span></div>
          <div class="mod-row__desc">${esc(m.description || '')}</div>
          <div class="mod-row__author muted">${esc(m.author || 'Nothing')}${m.features && m.features['download-track'] ? ' · функция: скачать трек' : ''}${m.theme ? ' · тема' : ''}${m.cursor ? ' · курсор' : ''}</div>
        </div>
        <div class="mod-row__actions">
          <label class="mod-switch"><input type="checkbox" data-mod-toggle="${esc(m.id)}" ${m.enabled ? 'checked' : ''}><span></span></label>
          <button class="btn btn--sm btn--ghost" data-mod-export="${esc(m.id)}" title="Экспорт">${icon('download')}</button>
          <button class="btn btn--sm btn--ghost" data-mod-remove="${esc(m.id)}" title="Удалить">${icon('trash')}</button>
        </div>
      </div>`).join('');
    listHost.querySelectorAll('[data-mod-toggle]').forEach((el) => el.addEventListener('change', () => {
      mods.toggle(el.dataset.modToggle, el.checked);
      render();
    }));
    listHost.querySelectorAll('[data-mod-remove]').forEach((btn) => btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Удалить мод?', text: `Мод «${mods.get(btn.dataset.modRemove)?.name || ''}» будет удалён с этого устройства.`, confirm: 'Удалить', danger: true });
      if (!ok) return;
      mods.remove(btn.dataset.modRemove);
      render();
    }));
    listHost.querySelectorAll('[data-mod-export]').forEach((btn) => btn.addEventListener('click', () => {
      const mod = mods.get(btn.dataset.modExport);
      if (mod) exportModFile(mod);
    }));
  };
  if (input) input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      await installModFile(file);
      render();
      paintCatalog(catalogItems);
    } catch (err) {
      toast(err.message || 'Не удалось установить мод', 'error');
    }
  });

  const catalogHost = container.querySelector('[data-mods-catalog]');
  const countHost = container.querySelector('[data-mods-count]');
  let catalogItems = [];

  const kindOf = (item) => {
    const known = {
      'custom-cursor': 'cursor',
      'download-track': 'feature',
      'big-cover': 'style',
      'dense': 'style',
      'dot-display': 'style'
    };
    const type = String(item.type || known[item.id] || '').toLowerCase();
    if (type === 'cursor' || item.cursor) return { label: 'Курсор', icon: 'cursor' };
    if (type === 'feature' || (item.features && Object.keys(item.features).length)) return { label: 'Функция', icon: 'bolt' };
    if (type === 'style') return { label: 'Стиль', icon: 'grid' };
    return { label: 'Тема', icon: 'palette' };
  };

  const paintCatalog = (items) => {
    catalogItems = Array.isArray(items) ? items : [];
    if (!catalogHost) return;
    if (countHost) countHost.textContent = catalogItems.length ? `${catalogItems.length} в каталоге` : '';
    if (!catalogItems.length) {
      catalogHost.innerHTML = '<p class="muted" style="padding:8px 0">Каталог недоступен — проверьте подключение к сети.</p>';
      return;
    }
    catalogHost.innerHTML = catalogItems.map((item) => {
      const installed = mods.get(item.id);
      const kind = kindOf(item);
      return `<article class="mod-card${installed ? ' is-installed' : ''}" data-catalog-card="${esc(item.id)}">
        <div class="mod-card__top">
          <span class="mod-card__icon">${icon(kind.icon)}</span>
          <div class="mod-card__head">
            <div class="mod-card__name">${esc(item.name || item.id)}</div>
            <div class="mod-card__meta">${esc(item.author || 'Nothing')} · ${kind.label} · v${esc(item.version || '1.0.0')}</div>
          </div>
          ${installed ? `<span class="mod-card__badge">${icon('check')}</span>` : ''}
        </div>
        <p class="mod-card__desc">${esc(item.description || '')}</p>
        <div class="mod-card__foot">
          <button class="btn btn--sm ${installed ? 'btn--ghost' : ''}" data-catalog-install="${esc(item.id)}">${installed ? 'Обновить' : 'Установить'}</button>
          ${installed ? '<span class="mod-card__state">установлен</span>' : ''}
        </div>
      </article>`;
    }).join('');
    catalogHost.querySelectorAll('[data-catalog-install]').forEach((button) => button.addEventListener('click', async () => {
      const item = catalogItems.find((entry) => entry.id === button.dataset.catalogInstall);
      if (!item) return;
      button.disabled = true;
      const previous = button.textContent;
      button.textContent = 'Установка…';
      try {
        const result = await installCatalogMod(item);
        toast(result.updated ? `Мод обновлён: ${result.mod.name}` : `Мод установлен: ${result.mod.name}`, 'success');
        render();
        paintCatalog(catalogItems);
      } catch (err) {
        button.disabled = false;
        button.textContent = previous;
        toast(err.message || 'Не удалось установить мод', 'error');
      }
    }));
  };

  render();
  if (catalogHost) {
    fetchModCatalog()
      .then((items) => paintCatalog(items))
      .catch(() => paintCatalog([]));
  }
}

function openExternalUrl(url) {
  if (window.desktop && typeof window.desktop.openExternal === 'function') {
    Promise.resolve(window.desktop.openExternal(url)).catch(() => window.open(url, '_blank', 'noopener'));
    return;
  }
  window.open(url, '_blank', 'noopener');
}

async function pollIntegration(provider, state) {
  for (let i = 0; i < 80; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const result = await api.integrationPoll(provider, state);
      if (result.status && result.status !== 'pending') return result;
    } catch {
      // временные ошибки опроса игнорируем
    }
  }
  return { status: 'timeout' };
}

async function startIntegration(provider, external, button) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = 'Ожидание…';
  try {
    const result = await api.integrationStart(provider);
    if (result.url) openExternalUrl(result.url);
    if (!result.state) {
      toast('Откройте сайт сервиса и вставьте токен в разделе «Токены и ключи»', 'info');
      return;
    }
    const outcome = await pollIntegration(provider, result.state);
    if (outcome.status === 'done') {
      toast('Аккаунт подключён', 'success');
      loadAccounts(document.querySelector('.account-list'));
    } else if (outcome.status === 'error') {
      toast(outcome.error || 'Не удалось войти', 'error');
    } else {
      toast('Вход не завершён. Попробуйте ещё раз', 'info');
    }
  } catch (err) {
    toast(err.message || 'Не удалось начать вход', 'error');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

async function loadAccounts(host) {
  if (!host) return;
  try {
    const res = await api.integrationStatus();
    const list = res.providers || res.integrations || res || {};
    const rows = Object.entries(OAUTH_SOURCES).map(([id, label]) => {
      const info = list[id] || {};
      const connected = Boolean(info.connected);
      const details = connected
        ? [info.name, info.account].filter(Boolean).join(' · ') || 'Подключено'
        : info.configured ? 'Не подключено' : 'Нет OAuth на сервере';
      const action = connected
        ? `<button class="btn btn--sm btn--ghost" data-account-disconnect="${esc(id)}">Отключить</button>`
        : `<button class="btn btn--sm btn--ghost" data-account-login="${esc(id)}" ${info.configured ? '' : 'data-external="1"'}>${info.configured ? 'Войти' : 'Открыть сайт'}</button>`;
      return `<div class="account-row">
        <span>${esc(label)}<small class="muted">${esc(details)}</small></span>${action}
      </div>`;
    });
    host.innerHTML = rows.join('');
    host.querySelectorAll('[data-account-login]').forEach((button) => {
      button.addEventListener('click', () => startIntegration(button.dataset.accountLogin, button.dataset.external === '1', button));
    });
    host.querySelectorAll('[data-account-disconnect]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api.integrationDisconnect(button.dataset.accountDisconnect);
          toast('Аккаунт отключён', 'success');
          loadAccounts(host);
        } catch (err) {
          toast(err.message || 'Не удалось отключить аккаунт', 'error');
          button.disabled = false;
        }
      });
    });
  } catch {
    host.innerHTML = '<p class="muted">Не удалось загрузить статус входов.</p>';
  }
}

async function loadTokens(host) {
  if (!host) return;
  try {
    const res = await api.integrations();
    const list = res.integrations || {};
    host.innerHTML = TOKEN_FIELDS.map(([key, label, placeholder]) => {
      const saved = list[key] || {};
      const hint = saved.set ? saved.hint : placeholder;
      return `<div class="token-row">
        <label for="token-${esc(key)}">${esc(label)}</label>
        <input id="token-${esc(key)}" type="password" autocomplete="off" spellcheck="false"
          data-token="${esc(key)}" data-original-hint="${esc(hint)}" placeholder="${esc(hint)}">
        <button class="icon-btn token-clear ${saved.set ? '' : 'is-hidden'}" data-clear-token="${esc(key)}" title="Очистить">${icon('x')}</button>
      </div>`;
    }).join('');
    host.querySelectorAll('[data-clear-token]').forEach((button) => {
      button.addEventListener('click', () => {
        const input = host.querySelector(`[data-token="${button.dataset.clearToken}"]`);
        const clearing = button.dataset.cleared !== '1';
        if (clearing) {
          button.dataset.cleared = '1';
          button.classList.add('is-cleared');
          button.title = 'Отменить очистку';
          if (input) {
            input.value = '';
            input.placeholder = 'Будет удалено при сохранении';
          }
        } else {
          delete button.dataset.cleared;
          button.classList.remove('is-cleared');
          button.title = 'Очистить';
          if (input) input.placeholder = input.dataset.originalHint || '';
        }
      });
    });
  } catch {
    host.innerHTML = '<p class="muted">Не удалось загрузить сохранённые токены.</p>';
  }
}

async function loadStats(host) {
  if (!host) return;
  try {
    const res = await api.stats();
    const stats = res.stats || res || state.library.stats || {};
    host.innerHTML = `
      <div class="stat-card"><strong>${Number(stats.plays || 0)}</strong><span>прослушиваний</span></div>
      <div class="stat-card"><strong>${Number(stats.minutes || 0)}</strong><span>минут</span></div>
      <div class="stat-card"><strong>${Number(stats.likes || 0)}</strong><span>лайков</span></div>
      <div class="stat-card"><strong>${esc((stats.topArtists || [])[0]?.name || '—')}</strong><span>топ-исполнитель</span></div>`;
  } catch {
    host.innerHTML = '<p class="muted">Статистика недоступна.</p>';
  }
}

export { THEME_LABELS, EQ_PRESETS };
