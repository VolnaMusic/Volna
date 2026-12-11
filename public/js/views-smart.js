import { api } from './api.js';
import { esc, icon, skeletonRows } from './ui.js';
import { bindShelf, emptyState, shelf } from './views-shared.js';
import { WAVE_MODES } from './views-home.js';

export async function renderSmart(root) {
  const saved = localStorage.getItem('nothing.smartMode') || localStorage.getItem('nothing.waveMode') || 'normal';
  let mode = WAVE_MODES.some((item) => item.id === saved) ? saved : 'normal';

  root.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div>
        <h1 class="page-title">Умные подборки</h1>
        <div class="page-sub">Собрано по вашим лайкам, истории и режиму «Моей волны»</div>
      </div>
      <div class="page-actions">
        <button class="btn btn--ghost" data-smart-refresh>${icon('refresh')} Обновить</button>
      </div>
    </div>
    <div class="chips" style="margin-bottom:18px">
      ${WAVE_MODES.map(
        (item) => `<button class="chip ${item.id === mode ? 'is-active' : ''}" data-smart-mode="${item.id}">${icon(item.icon)} ${item.label}</button>`
      ).join('')}
    </div>
    <div id="smartBody">${skeletonRows(6)}</div>
  </div>`;

  const body = root.querySelector('#smartBody');

  const paint = (data) => {
    const sections = data.sections || [];
    if (!sections.length) {
      body.innerHTML = emptyState({
        iconName: 'sparkles',
        title: 'Подборки пока не собрались',
        text: 'Поставьте несколько лайков или прослушайте треки — Nothing подстроит рекомендации под ваш вкус.',
        actionLabel: 'Обновить',
        actionAttr: 'data-smart-empty-retry'
      });
      body.querySelector('[data-smart-empty-retry]').addEventListener('click', () => load(true));
      return;
    }

    const seeds = (data.seeds || []).filter(Boolean);
    const note = seeds.length
      ? `<div class="note" style="margin-bottom:18px">Учтены ваши предпочтения: ${esc(seeds.join(', '))}</div>`
      : '<div class="note" style="margin-bottom:18px">Пока мало данных о вкусе — подборки станут точнее после нескольких лайков.</div>';
    body.innerHTML = note + sections.map((section) => shelf(section.title, section.subtitle, section.tracks)).join('');

    body.querySelectorAll('.shelf').forEach((element, index) => {
      const section = sections[index];
      if (section) bindShelf(element, section.tracks, { title: section.title, type: 'smart', mode: data.mode || mode });
    });
  };

  const load = async (fresh = false) => {
    body.innerHTML = skeletonRows(6);
    try {
      const data = await api.smart(mode, fresh);
      paint(data);
    } catch (err) {
      body.innerHTML = emptyState({
        iconName: 'wifi',
        title: 'Подборки не загрузились',
        text: err.message || 'Проверьте подключение к интернету и попробуйте снова.',
        actionLabel: 'Повторить',
        actionAttr: 'data-smart-retry'
      });
      body.querySelector('[data-smart-retry]').addEventListener('click', () => load(true));
    }
  };

  root.querySelectorAll('[data-smart-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      mode = button.dataset.smartMode;
      localStorage.setItem('nothing.smartMode', mode);
      root.querySelectorAll('[data-smart-mode]').forEach((item) => item.classList.toggle('is-active', item === button));
      load(false);
    });
  });
  root.querySelector('[data-smart-refresh]').addEventListener('click', () => load(true));

  await load(false);
}
