import { esc, icon, openModal } from './ui.js';

const GROUPS = [
  {
    title: 'Плеер',
    items: [
      { keys: ['Space'], label: 'Играть / пауза' },
      { keys: ['←', '→'], label: 'Перемотка на 5 секунд' },
      { keys: ['Shift', '←', '→'], label: 'Перемотка на 30 секунд' },
      { keys: ['↑', '↓'], label: 'Громкость' },
      { keys: ['M'], label: 'Выключить / включить звук' },
      { keys: ['L'], label: 'Добавить трек в любимые' },
      { keys: ['S'], label: 'Скорость: замедленно / обычно / быстро' },
      { keys: ['H'], label: 'Перемешать очередь' },
      { keys: ['R'], label: 'Повтор: выкл / очередь / трек' },
      { keys: ['N'], label: 'Полноэкранный плеер' },
      { keys: ['Q'], label: 'Очередь' },
      { keys: ['['], label: 'Точка A повтора фрагмента' },
      { keys: [']'], label: 'Точка B повтора фрагмента' },
      { keys: ['\\'], label: 'Сбросить повтор A–B' },
      { keys: ['0–9'], label: 'Перейти к 0–90% трека' },
      { keys: ['Esc'], label: 'Закрыть полноэкранный режим и панели' }
    ]
  },
  {
    title: 'Навигация',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Командная палитра: поиск и переходы' },
      { keys: ['/'], label: 'Быстрый поиск и команды' },
      { keys: ['Ctrl', '→'], label: 'Следующий трек' },
      { keys: ['Ctrl', '←'], label: 'Предыдущий трек' },
      { keys: ['T'], label: 'Следующая тема' },
      { keys: ['?'], label: 'Эта подсказка' }
    ]
  },
  {
    title: 'Интерфейс',
    items: [
      { keys: ['Tab'], label: 'Переход между элементами' },
      { keys: ['Enter'], label: 'Выбрать элемент или выполнить команду' },
      { keys: ['Esc'], label: 'Закрыть окно или меню' }
    ]
  }
];

export function openShortcutHelp() {
  const body = `<div class="shortcuts-grid">
    ${GROUPS.map(
      (group) => `<section class="shortcuts-group">
        <div class="shortcuts-group__title">${esc(group.title)}</div>
        ${group.items
          .map(
            (item) => `<div class="shortcut-row">
              <span class="shortcut-row__label">${esc(item.label)}</span>
              <span class="shortcut-row__keys">${item.keys.map((key) => `<kbd>${esc(key)}</kbd>`).join('<i>+</i>')}</span>
            </div>`
          )
          .join('')}
      </section>`
    ).join('')}
  </div>
  <div class="modal__actions">
    <button class="btn" data-close>Понятно</button>
  </div>`;
  openModal({
    title: `${icon('key')} Горячие клавиши`,
    sub: 'Nothing управляется с клавиатуры — не обязательно тянуться к мышке',
    className: 'shortcuts-modal',
    body
  });
}
