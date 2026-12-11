import { api } from './api.js';
import { esc, icon, toast } from './ui.js';
import { state } from './state.js';

let host = null;
let pollTimer = 0;
let open = false;
const data = { requests: [], users: [], unread: 0 };

function ensureHost() {
  if (host) return host;
  host = document.createElement('div');
  host.className = 'notif-pop';
  host.id = 'notifPop';
  host.hidden = true;
  host.innerHTML = `<div class="notif-pop__head">
      <b>${icon('bell')} Уведомления</b>
      <button class="icon-btn" data-notif-close title="Закрыть" aria-label="Закрыть уведомления">${icon('x')}</button>
    </div>
    <div class="notif-pop__body" data-notif-body></div>`;
  document.body.append(host);
  host.querySelector('[data-notif-close]').addEventListener('click', () => toggle(false));
  // Делегирование: кнопка колокольчика пересоздаётся вместе с сайдбаром.
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-notifications]')) {
      event.preventDefault();
      toggle();
      return;
    }
    if (!open) return;
    if (host.contains(event.target)) return;
    toggle(false);
  });
  host.addEventListener('click', async (event) => {
    const accept = event.target.closest('[data-notif-accept]');
    if (accept) {
      try {
        await api.socialFriendRespond(accept.dataset.notifAccept, true);
        toast('Заявка принята', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
      await refresh();
      return;
    }
    const decline = event.target.closest('[data-notif-decline]');
    if (decline) {
      try {
        await api.socialFriendRespond(decline.dataset.notifDecline, false);
        toast('Заявка отклонена', 'info');
      } catch (err) {
        toast(err.message, 'error');
      }
      await refresh();
      return;
    }
    const chat = event.target.closest('[data-notif-chat]');
    if (chat) {
      toggle(false);
      location.hash = `#/chat?with=${encodeURIComponent(chat.dataset.notifChat)}`;
      return;
    }
    const go = event.target.closest('[data-go]');
    if (go) {
      toggle(false);
      location.hash = go.dataset.go;
    }
  });
  return host;
}

function rowsHtml() {
  const rows = [];
  const user = state.user || {};
  if (user.verificationStatus === 'pending') {
    rows.push(`<div class="notif-row">${icon('clock')}<span><b>Заявка рассматривается</b><small>Верификация профиля ждёт решения модератора</small></span></div>`);
  } else if (user.moderationVerified) {
    rows.push(`<div class="notif-row notif-row--ok">${icon('verified')}<span><b>Профиль верифицирован</b><small>Модерация одобрила ваш профиль</small></span></div>`);
  } else if (user.verificationStatus === 'rejected') {
    rows.push(`<button class="notif-row" data-go="#/profile">${icon('info')}<span><b>Заявка отклонена</b><small>Откройте профиль, чтобы исправить данные</small></span></button>`);
  }
  for (const request of data.requests) {
    const from = request.from || {};
    rows.push(`<div class="notif-row">
      <span class="notif-avatar">${esc(String(from.name || from.login || '?').slice(0, 1).toUpperCase())}</span>
      <span><b>${esc(from.name || from.login || 'Участник')}</b><small>хочет добавить вас в друзья</small></span>
      <span class="notif-actions">
        <button class="btn btn--sm btn--accent" data-notif-accept="${esc(request.id)}">Принять</button>
        <button class="btn btn--sm btn--ghost" data-notif-decline="${esc(request.id)}">Отклонить</button>
      </span>
    </div>`);
  }
  for (const friend of data.users.filter((item) => Number(item.unread) > 0)) {
    rows.push(`<button class="notif-row" data-notif-chat="${esc(friend.id)}">
      <span class="notif-avatar">${esc(String(friend.name || friend.login || '?').slice(0, 1).toUpperCase())}</span>
      <span><b>${esc(friend.name || friend.login)}</b><small>${Number(friend.unread)} новых сообщений</small></span>
      ${icon('arrowRight')}
    </button>`);
  }
  return rows.length
    ? rows.join('')
    : `<div class="notif-empty">${icon('bell')}<p>Пока всё тихо</p><span>Заявки в друзья и новые сообщения появятся здесь.</span></div>`;
}

function paint() {
  const el = ensureHost();
  const body = el.querySelector('[data-notif-body]');
  if (body) body.innerHTML = rowsHtml();
  const count = data.requests.length + data.users.reduce((sum, user) => sum + (Number(user.unread) || 0), 0);
  document.querySelectorAll('[data-notif-dot]').forEach((dot) => {
    dot.hidden = count === 0;
    dot.textContent = count > 9 ? '9+' : String(count);
  });
}

function toggle(force) {
  const next = force == null ? !open : Boolean(force);
  open = next;
  const el = ensureHost();
  el.hidden = !next;
  document.querySelectorAll('[data-notifications]').forEach((button) => {
    button.classList.toggle('is-on', next);
    button.setAttribute('aria-expanded', String(next));
  });
  if (next) {
    paint();
    refresh();
  }
}

export async function refresh() {
  try {
    const [friends, requests] = await Promise.all([api.socialConversations(), api.socialFriendRequests()]);
    data.users = friends.users || [];
    data.unread = Number(friends.totalUnread) || 0;
    data.requests = requests.incoming || [];
    paint();
  } catch {
    // сервер может быть временно недоступен
  }
}

export function openNotifications() {
  toggle(true);
}

export function initNotifications() {
  ensureHost();
  refresh();
  clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (!document.hidden) refresh();
  }, 20000);
  window.addEventListener('nothing:chat-unread', (event) => {
    const detail = event.detail || {};
    data.unread = Number(detail.totalUnread) || 0;
    const unreadByUser = new Map((detail.users || []).map((user) => [user.id, Number(user.unread) || 0]));
    data.users.forEach((user) => {
      if (unreadByUser.has(user.id)) user.unread = unreadByUser.get(user.id);
    });
    paint();
  });
}
