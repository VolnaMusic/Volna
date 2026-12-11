import { api } from './api.js';
import { icon } from './icons.js';

export { icon } from './icons.js';

export function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${String(rest).padStart(2, '0')}`;
}

export function fmtLongTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.round((total % 3600) / 60);
  if (h > 0) return `${h} ч ${m} мин`;
  return `${Math.max(1, m)} мин`;
}

export function fmtNumber(value) {
  const n = Number(value) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace('.0', '')} млн`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.0', '')} тыс.`;
  return String(n);
}

export function plural(n, one, few, many) {
  const value = Math.abs(Number(n) || 0) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

export function hueFor(value) {
  let hash = 0;
  const text = String(value || '');
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) % 360;
  return hash;
}

export function coverFallback(track) {
  const letter = (track && (track.title || track.artist) || 'V').trim().charAt(0).toUpperCase();
  return `<div class="cover-fallback" style="--h:${hueFor(track && (track.id || track.title))}">${esc(letter)}</div>`;
}

export function art(track, className = '', attrs = '', size = 500) {
  const src = api.cover(track, size);
  if (!src) return `<div class="${className} cover-fallback" style="--h:${hueFor(track && (track.id || track.title))}">${esc(
    (track && (track.title || track.artist) || 'V').trim().charAt(0).toUpperCase()
  )}</div>`;
  return `<img class="${className}" src="${esc(src)}" alt="" loading="lazy" decoding="async" ${attrs}>`;
}

export function debounce(fn, delay = 300) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function throttle(fn, wait = 100) {
  let last = 0;
  let timer = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last >= wait) {
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = 0;
        last = Date.now();
        fn(...args);
      }, wait - (now - last));
    }
  };
}

export function toast(message, type = 'info', timeout = 3200, action = null) {
  const host = document.getElementById('toasts');
  if (!host) return;
  while (host.children.length >= 5) host.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'error' ? 'x' : type === 'success' ? 'check' : 'info';
  el.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
  let timer = 0;
  const dismiss = () => {
    clearTimeout(timer);
    if (!el.isConnected) return;
    el.classList.add('is-out');
    setTimeout(() => el.remove(), 260);
  };
  if (action && action.label) {
    const button = document.createElement('button');
    button.className = 'toast__action';
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      try {
        if (typeof action.onClick === 'function') action.onClick();
      } finally {
        dismiss();
      }
    });
    el.append(button);
  }
  host.append(el);
  const wait = action ? Math.max(timeout, 6000) : timeout;
  const startTimer = () => {
    timer = setTimeout(dismiss, wait);
  };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', startTimer);
  el.addEventListener('click', (event) => {
    if (!event.target.closest('.toast__action')) dismiss();
  });
  startTimer();
  return dismiss;
}

let modalSeq = 0;

export function openModal({ title, sub, body, className = '', onMount }) {
  const previousFocus = document.activeElement;
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  const titleId = `modal-title-${++modalSeq}`;
  back.innerHTML = `<div class="modal ${className}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
    <div class="modal__head">
      <div class="modal__title" id="${titleId}">${title || ''}</div>
      ${sub ? `<div class="modal__sub">${sub}</div>` : ''}
      <button class="modal__close" data-modal-close aria-label="Закрыть">${icon('x')}</button>
    </div>
    ${body || ''}
  </div>`;
  document.body.append(back);
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
      try {
        previousFocus.focus({ preventScroll: true });
      } catch {
        // элемент мог исчезнуть при перерисовке страницы
      }
    }
  };
  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...back.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', (event) => {
    if (event.target === back) close();
  });
  back.querySelectorAll('[data-close], [data-modal-close]').forEach((el) => el.addEventListener('click', close));
  if (onMount) onMount(back.querySelector('.modal'), close);
  const focusable = back.querySelector('input, textarea, select, button');
  if (focusable) setTimeout(() => focusable.focus(), 50);
  return { el: back, close };
}

export function confirmDialog({ title, text, confirm = 'Удалить', cancel = 'Отмена', danger = true }) {
  return new Promise((resolve) => {
    const { el, close } = openModal({
      title: esc(title),
      body: `<p class="note" style="margin-bottom:20px">${esc(text)}</p>
        <div class="modal__actions">
          <button class="btn btn--ghost" data-no>${esc(cancel)}</button>
          <button class="btn ${danger ? 'btn--accent' : ''}" data-yes>${esc(confirm)}</button>
        </div>`,
      onMount(root) {
        root.querySelector('[data-no]').onclick = () => { close(); resolve(false); };
        root.querySelector('[data-yes]').onclick = () => { close(); resolve(true); };
      }
    });
    el.addEventListener('mousedown', (e) => { if (e.target === el) resolve(false); });
  });
}

export function promptDialog({ title, label, value = '', placeholder = '', submit = 'Сохранить', multiline = false }) {
  return new Promise((resolve) => {
    const field = multiline
      ? `<textarea class="input" data-input placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input class="input" data-input value="${esc(value)}" placeholder="${esc(placeholder)}">`;
    const { el, close } = openModal({
      title: esc(title),
      body: `<div class="field"><label>${esc(label)}</label>${field}</div>
        <div class="modal__actions">
          <button class="btn btn--ghost" data-no>Отмена</button>
          <button class="btn btn--accent" data-yes>${esc(submit)}</button>
        </div>`,
      onMount(root, closeFn) {
        const input = root.querySelector('[data-input]');
        const done = () => { const v = input.value.trim(); closeFn(); resolve(v || null); };
        root.querySelector('[data-no]').onclick = () => { closeFn(); resolve(null); };
        root.querySelector('[data-yes]').onclick = done;
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !multiline) done();
        });
      }
    });
    el.addEventListener('mousedown', (e) => { if (e.target === el) resolve(null); });
    void close;
  });
}

let activeMenu = null;

export function hideMenu() {
  if (activeMenu) {
    // Держим меню в DOM: оно одно на приложение и используется повторно.
    activeMenu.hidden = true;
    activeMenu.innerHTML = '';
    activeMenu = null;
  }
}

export function openMenu(items, x, y) {
  hideMenu();
  const menu = document.getElementById('contextMenu');
  menu.innerHTML = items
    .map((item) => {
      if (item === '-' || item.divider) return '<hr>';
      return `<button data-key="${esc(item.key)}" class="${item.danger ? 'is-danger' : ''}">${item.icon ? icon(item.icon) : ''}<span>${esc(item.label)}</span></button>`;
    })
    .join('');
  menu.hidden = false;
  menu.style.visibility = 'hidden';
  menu.style.left = '0px';
  menu.style.top = '0px';
  const rect = menu.getBoundingClientRect();
  const px = Math.min(x, window.innerWidth - rect.width - 10);
  const py = Math.min(y, window.innerHeight - rect.height - 10);
  menu.style.left = `${Math.max(8, px)}px`;
  menu.style.top = `${Math.max(8, py)}px`;
  menu.style.visibility = '';
  activeMenu = menu;
  menu.querySelectorAll('[data-key]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = items.find((i) => i && i.key === button.dataset.key);
      hideMenu();
      if (item && item.action) item.action();
    });
  });
}

document.addEventListener('mousedown', (event) => {
  const menu = document.getElementById('contextMenu');
  if (menu && !menu.hidden && !menu.contains(event.target)) hideMenu();
});
window.addEventListener('blur', hideMenu);

export function skeletonShelf(count = 6) {
  return `<div class="shelf__row">${Array.from({ length: count })
    .map(() => '<div class="skeleton-card"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>')
    .join('')}</div>`;
}

export function skeletonRows(count = 6) {
  return Array.from({ length: count })
    .map(() => '<div class="skeleton-row"><div class="skeleton"></div><div class="skeleton"></div></div>')
    .join('');
}

export function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('Скопировано', 'success')).catch(() => {});
  }
}

export function greetingWord(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return 'Доброй ночи';
  if (hour < 12) return 'Доброе утро';
  if (hour < 18) return 'Добрый день';
  return 'Добрый вечер';
}

export function initials(name) {
  return String(name || 'V')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export function avatarMarkup(user, className = 'avatar') {
  if (user && user.avatar) {
    return `<img src="${esc(user.avatar)}" alt="" referrerpolicy="no-referrer">`;
  }
  return esc(initials(user && (user.name || user.login)));
}

export function verifiedMarkup(user, label = '') {
  if (!user) return '';
  const badges = [];
  if (user.moderationVerified) {
    badges.push(`<span class="verified-badge verified-badge--mod" title="Верифицирован модерацией">${icon('verified')}</span>`);
  }
  const ownerVerified = Boolean(user.ownerVerified || user.verified || user.role === 'owner');
  if (ownerVerified) {
    const ownerTitle = user.role === 'owner' ? 'Владелец Nothing' : (label || 'Верифицирован владельцем');
    badges.push(`<span class="verified-badge verified-badge--owner" title="${esc(ownerTitle)}">${icon('verified')}</span>`);
  }
  return badges.join('');
}

export function verificationStatusMarkup(user) {
  if (!user) return '';
  const status = user.verificationStatus || (user.moderationVerified ? 'approved' : (user.verified ? 'owner' : 'none'));
  const map = {
    none: ['Не отправлялся', 'vstatus--none'],
    pending: ['На модерации', 'vstatus--pending'],
    approved: ['Верифицирован модерацией', 'vstatus--approved'],
    rejected: ['Отклонено — можно исправить', 'vstatus--rejected'],
    owner: ['Галочка владельца', 'vstatus--owner']
  };
  const [text, className] = map[status] || map.none;
  return `<span class="vstatus ${className}">${esc(text)}</span>`;
}
