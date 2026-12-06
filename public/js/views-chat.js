import { api } from './api.js';
import { avatarMarkup, confirmDialog, esc, icon, openModal, toast, verifiedMarkup } from './ui.js';
import { state } from './state.js';

let activeRoot = null;
let friendsTimer = 0;
let messagesTimer = 0;
let selectedUserId = '';
let activeTab = 'friends';
let renderedSignature = '';
let renderedPeer = '';
let loadingFriends = false;
let loadingMessages = false;
let searchTimer = 0;
let lastSearch = '';

function clearTimers() {
  clearInterval(friendsTimer);
  clearInterval(messagesTimer);
  clearTimeout(searchTimer);
  friendsTimer = 0;
  messagesTimer = 0;
  searchTimer = 0;
}

function clock(timestamp) {
  const date = new Date(Number(timestamp) || Date.now());
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function avatar(user, size = '') {
  return `<span class="chat-avatar ${size}">${avatarMarkup(user || {})}</span>`;
}

function dispatchUnread(totalUnread, friends) {
  window.dispatchEvent(
    new CustomEvent('volna:chat-unread', {
      detail: { totalUnread: Number(totalUnread) || 0, users: friends || [] }
    })
  );
}

async function fetchFriends() {
  const data = await api.socialFriends();
  dispatchUnread(data.totalUnread, data.friends);
  return data.friends || [];
}

function friendsHtml(users, selectedId) {
  if (!users.length) {
    return `<div class="chat-empty-people">${icon('user')}<p>Друзей пока нет</p><span>Найдите человека по нику и отправьте заявку.</span></div>`;
  }
  return users
    .map((user) => {
      const active = user.id === selectedId;
      const preview = user.lastMessage
        ? `${user.lastMessage.fromMe ? 'Вы: ' : ''}${user.lastMessage.text}`
        : 'Начните разговор';
      return `<div class="chat-person ${active ? 'is-active' : ''}" data-chat-person="${esc(user.id)}" role="button" tabindex="0">
        <button class="chat-person__avatar" data-profile="${esc(user.id)}" title="Открыть профиль">${avatar(user)}${user.online ? '<i class="chat-online"></i>' : ''}</button>
        <span class="chat-person__body">
          <span class="chat-person__top"><b>${esc(user.name || user.login)}</b>${verifiedMarkup(user)}<small>${user.lastMessage ? clock(user.lastMessage.createdAt) : ''}</small></span>
          <span class="chat-person__preview">${esc(preview)}</span>
        </span>
        ${user.unread ? `<span class="chat-unread">${user.unread}</span>` : ''}
      </div>`;
    })
    .join('');
}

function relationLabel(relation) {
  return {
    friend: 'Друг',
    pending_out: 'Заявка отправлена',
    pending_in: 'Входящая заявка',
    me: 'Это вы',
    none: ''
  }[relation] || '';
}

function searchResultsHtml(users) {
  if (!users || !users.length) return '';
  return users
    .map((user) => {
      const relation = user.relation || 'none';
      const label = relationLabel(relation);
      let action = '';
      if (relation === 'none') {
        action = `<button class="btn btn--sm btn--accent" data-add-friend="${esc(user.id)}">${icon('plus')} Добавить</button>`;
      } else if (relation === 'pending_in') {
        action = `<button class="btn btn--sm" data-accept-request="${esc(user.id)}">${icon('check')} Принять</button>`;
      } else if (relation === 'friend') {
        action = `<button class="btn btn--sm btn--ghost" data-open-chat="${esc(user.id)}">${icon('chat')} Написать</button>`;
      }
      return `<div class="chat-search-item">
        <button class="chat-person__avatar" data-profile="${esc(user.id)}">${avatar(user)}${user.online ? '<i class="chat-online"></i>' : ''}</button>
        <span class="chat-person__body">
          <span class="chat-person__top"><b>${esc(user.name || user.login)}</b>${verifiedMarkup(user)}${label ? `<small>${esc(label)}</small>` : ''}</span>
          <span class="chat-person__preview">@${esc(user.login || '')}</span>
        </span>
        ${action}
      </div>`;
    })
    .join('');
}

function requestsHtml(data) {
  const incoming = (data && data.incoming) || [];
  const outgoing = (data && data.outgoing) || [];
  if (!incoming.length && !outgoing.length) {
    return `<div class="chat-empty-people">${icon('user')}<p>Заявок нет</p><span>Здесь появятся входящие и отправленные заявки.</span></div>`;
  }
  const item = (request, incomingFlag) => {
    const user = incomingFlag ? request.from : request.to;
    return `<div class="chat-search-item">
      <button class="chat-person__avatar" data-profile="${esc(user.id)}">${avatar(user)}</button>
      <span class="chat-person__body">
        <span class="chat-person__top"><b>${esc(user.name || user.login)}</b>${verifiedMarkup(user)}<small>${incomingFlag ? 'входящая' : 'исходящая'}</small></span>
        <span class="chat-person__preview">${esc(request.message || `@${user.login || ''}`)}</span>
      </span>
      ${incomingFlag
        ? `<div class="chat-request-actions">
             <button class="btn btn--sm btn--accent" data-respond-request="${esc(request.id)}" data-accept="1">${icon('check')} Принять</button>
             <button class="btn btn--sm btn--ghost" data-respond-request="${esc(request.id)}" data-accept="0">Отклонить</button>
           </div>`
        : `<button class="btn btn--sm btn--ghost" data-cancel-request="${esc(user.id)}">Отменить</button>`}
    </div>`;
  };
  return `${incoming.length ? `<div class="chat-requests__group"><div class="chat-requests__title">Входящие</div>${incoming.map((r) => item(r, true)).join('')}</div>` : ''}
    ${outgoing.length ? `<div class="chat-requests__group"><div class="chat-requests__title">Отправленные</div>${outgoing.map((r) => item(r, false)).join('')}</div>` : ''}`;
}

function messagesHtml(messages, peer) {
  if (!messages.length) {
    return `<div class="chat-empty">${icon('chat')}<h3>${esc(peer ? peer.name || peer.login : 'Диалог')}</h3><p>Напишите первое сообщение — история сохранится на сервере.</p></div>`;
  }
  return messages
    .map((message, index) => {
      const mine = message.from === (state.user && state.user.id);
      const previous = messages[index - 1];
      const showDay =
        !previous ||
        new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
      const day = showDay
        ? `<div class="chat-day">${new Date(message.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</div>`
        : '';
      return `${day}<div class="chat-bubble-row ${mine ? 'is-mine' : ''}">
        ${mine ? '' : avatar(peer, 'chat-avatar--sm')}
        <div class="chat-bubble">
          <div class="chat-bubble__text">${esc(message.text)}</div>
          <div class="chat-bubble__time">${clock(message.createdAt)}${mine ? ' · ✓' : ''}</div>
        </div>
      </div>`;
    })
    .join('');
}

function chatWindowHtml(peer) {
  if (!peer) {
    return `<div class="chat-window__placeholder">${icon('chat')}<h3>Выберите друга</h3><p>Личные сообщения доступны только после того, как вы станете друзьями.</p></div>`;
  }
  return `<header class="chat-window__head">
      <button class="chat-head-avatar" data-profile="${esc(peer.id)}">${avatar(peer, 'chat-avatar--sm')}</button>
      <div><div class="chat-window__title" data-chat-title>${esc(peer.name || peer.login)}</div><div class="chat-window__status">${peer.online ? 'в сети' : 'не в сети'}</div></div>
      <button class="btn btn--sm btn--ghost chat-profile-btn" data-profile="${esc(peer.id)}">Профиль</button>
    </header>
    <div class="chat-messages" data-chat-messages></div>
    <form class="chat-compose" data-chat-form>
      <textarea class="input" data-chat-input rows="2" maxlength="2000" placeholder="Напишите сообщение…"></textarea>
      <button class="btn btn--accent" type="submit" data-chat-send>${icon('arrowRight')}</button>
    </form>`;
}

function scrollToBottom(root) {
  const body = root.querySelector('[data-chat-messages]');
  if (body) body.scrollTop = body.scrollHeight;
}

async function loadMessages(root, peerId, { scroll = false } = {}) {
  if (!peerId || loadingMessages) return;
  loadingMessages = true;
  try {
    const data = await api.socialMessages(peerId);
    const host = root.querySelector('[data-chat-messages]');
    if (!host) return;
    const signature = `${peerId}:${data.messages.map((m) => `${m.id}:${m.readAt || 0}`).join('|')}`;
    const changed = signature !== renderedSignature || renderedPeer !== peerId;
    if (changed) {
      const nearBottom = host.scrollHeight - host.scrollTop - host.clientHeight < 140;
      host.innerHTML = messagesHtml(data.messages, data.peer);
      renderedSignature = signature;
      renderedPeer = peerId;
      if (scroll || nearBottom) scrollToBottom(root);
    }
    const title = root.querySelector('[data-chat-title]');
    if (title && data.peer) title.textContent = data.peer.name || data.peer.login;
  } catch (err) {
    if (root.querySelector('[data-chat-messages]')) toast(err.message || 'Не удалось загрузить сообщения', 'error');
  } finally {
    loadingMessages = false;
  }
}

async function refreshFriends(root) {
  if (loadingFriends) return [];
  loadingFriends = true;
  try {
    const friends = await fetchFriends();
    if (!document.body.contains(root)) return friends;
    const host = root.querySelector('[data-chat-people]');
    if (host && activeTab === 'friends') host.innerHTML = friendsHtml(friends, selectedUserId);
    if (selectedUserId && !friends.some((user) => user.id === selectedUserId)) {
      selectedUserId = friends.length ? friends[0].id : '';
      renderedSignature = '';
      const window = root.querySelector('[data-chat-window]');
      if (window) window.innerHTML = chatWindowHtml(friends.find((u) => u.id === selectedUserId) || null);
      if (selectedUserId) await loadMessages(root, selectedUserId, { scroll: true });
    }
    return friends;
  } catch (err) {
    if (document.body.contains(root)) toast(err.message || 'Не удалось обновить друзей', 'error');
    return [];
  } finally {
    loadingFriends = false;
  }
}

async function refreshRequests(root) {
  if (activeTab !== 'requests') return;
  try {
    const data = await api.socialFriendRequests();
    const host = root.querySelector('[data-chat-people]');
    if (host) host.innerHTML = requestsHtml(data);
  } catch (err) {
    toast(err.message || 'Не удалось загрузить заявки', 'error');
  }
}

async function selectFriend(root, userId) {
  if (!userId || userId === selectedUserId) return;
  selectedUserId = userId;
  renderedSignature = '';
  history.replaceState(null, '', `#/chat?with=${encodeURIComponent(userId)}`);
  root.querySelectorAll('[data-chat-person]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.chatPerson === userId);
  });
  const friends = await fetchFriends().catch(() => []);
  const peer = friends.find((user) => user.id === userId);
  const window = root.querySelector('[data-chat-window]');
  if (window) window.innerHTML = chatWindowHtml(peer);
  const input = root.querySelector('[data-chat-input]');
  if (input) input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      root.querySelector('[data-chat-form]').requestSubmit();
    }
  });
  await loadMessages(root, userId, { scroll: true });
  await refreshFriends(root);
  const nextInput = root.querySelector('[data-chat-input]');
  if (nextInput) nextInput.focus();
}

async function runSearch(root, query) {
  const host = root.querySelector('[data-chat-search-results]');
  if (!host) return;
  const q = String(query || '').trim();
  lastSearch = q;
  if (!q) {
    host.innerHTML = '<div class="chat-search-hint">Введите ник пользователя — поиск идёт только по нику.</div>';
    return;
  }
  host.innerHTML = '<div class="chat-search-hint">Ищем…</div>';
  try {
    const data = await api.socialUserSearch(q);
    if (lastSearch !== q || activeTab !== 'search') return;
    host.innerHTML = data.users && data.users.length
      ? searchResultsHtml(data.users)
      : '<div class="chat-search-hint">Никого не нашли. Проверьте ник.</div>';
  } catch (err) {
    host.innerHTML = `<div class="chat-search-hint">${esc(err.message || 'Поиск недоступен')}</div>`;
  }
}

async function openProfile(userId, root) {
  try {
    const { profile } = await api.socialProfile(userId);
    const relation = profile.relation || 'none';
    const stats = profile.stats || {};
    let action = '';
    if (relation === 'friend') {
      action = `<button class="btn btn--sm btn--ghost" data-profile-chat="${esc(profile.id)}">${icon('chat')} Написать</button>
        <button class="btn btn--sm btn--ghost" data-profile-remove="${esc(profile.id)}">Удалить из друзей</button>`;
    } else if (relation === 'none') {
      action = `<button class="btn btn--sm btn--accent" data-profile-add="${esc(profile.id)}">${icon('plus')} Добавить в друзья</button>`;
    } else if (relation === 'pending_in') {
      action = `<button class="btn btn--sm btn--accent" data-profile-accept="${esc(profile.id)}">${icon('check')} Принять заявку</button>`;
    } else if (relation === 'pending_out') {
      action = '<span class="badge badge--soft">Заявка отправлена</span>';
    }
    const modal = openModal({
      title: `${esc(profile.name || profile.login)} ${verifiedMarkup(profile)} <small>@${esc(profile.login || '')}</small>`,
      sub: profile.online ? 'В сети' : 'Не в сети',
      className: 'profile-modal',
      body: `<div class="profile-modal__head">
          <span class="avatar">${avatarMarkup(profile)}</span>
          <div class="profile-modal__status">${esc(profile.status || 'Без статуса')}</div>
        </div>
        <div class="profile-modal__stats">
          <div><b>${stats.plays || 0}</b><span>прослушиваний</span></div>
          <div><b>${stats.minutes || 0}</b><span>минут</span></div>
          <div><b>${stats.likes || 0}</b><span>лайков</span></div>
          <div><b>${stats.friends || 0}</b><span>друзей</span></div>
          <div><b>${stats.shared || 0}</b><span>публикаций</span></div>
        </div>
        ${(stats.topArtists || []).length ? `<div class="note">Любимые исполнители: ${stats.topArtists.map((a) => esc(a.name)).join(', ')}</div>` : ''}
        <div class="modal__actions">${action}<button class="btn btn--sm btn--ghost" data-close>Закрыть</button></div>`,
      onMount(modalRoot, close) {
        modalRoot.querySelector('[data-profile-add]')?.addEventListener('click', async (event) => {
          const id = event.currentTarget.dataset.profileAdd;
          try {
            await api.socialFriendRequest(id);
            toast('Заявка отправлена', 'success');
            close();
            await refreshFriends(root);
            if (activeTab === 'search') await runSearch(root, lastSearch);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        modalRoot.querySelector('[data-profile-accept]')?.addEventListener('click', async (event) => {
          const id = event.currentTarget.dataset.profileAccept;
          try {
            const data = await api.socialFriendRequests();
            const request = (data.incoming || []).find((item) => item.from.id === id);
            if (!request) throw new Error('Заявка не найдена');
            await api.socialFriendRespond(request.id, true);
            toast('Заявка принята — вы друзья', 'success');
            close();
            await refreshFriends(root);
            if (activeTab === 'requests') await refreshRequests(root);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        modalRoot.querySelector('[data-profile-chat]')?.addEventListener('click', (event) => {
          close();
          activeTab = 'friends';
          setTab(root, 'friends');
          selectFriend(root, event.currentTarget.dataset.profileChat);
        });
        modalRoot.querySelector('[data-profile-remove]')?.addEventListener('click', async (event) => {
          const ok = await confirmDialog({ title: 'Удалить друга?', text: 'Переписка останется, но вы больше не сможете писать друг другу.', confirm: 'Удалить' });
          if (!ok) return;
          try {
            await api.socialRemoveFriend(event.currentTarget.dataset.profileRemove);
            close();
            toast('Друг удалён', 'success');
            await refreshFriends(root);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }
    });
    void modal;
  } catch (err) {
    toast(err.message || 'Не удалось открыть профиль', 'error');
  }
}

function setTab(root, tab) {
  activeTab = tab;
  root.querySelectorAll('[data-chat-tab]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.chatTab === tab);
  });
  const label = root.querySelector('[data-chat-list-title]');
  if (label) label.textContent = tab === 'friends' ? 'Друзья' : tab === 'search' ? 'Поиск людей' : 'Заявки';
  const host = root.querySelector('[data-chat-people]');
  if (host) {
    if (tab === 'search') {
      host.innerHTML = `<div class="chat-search">
        <div class="input-row"><input class="input" data-chat-search placeholder="Ник пользователя" value="${esc(lastSearch)}"><button class="btn btn--sm" data-chat-search-go>${icon('search')}</button></div>
        <div class="chat-search-hint">Поиск только по нику (логину). Имя и e-mail не ищутся.</div>
        <div data-chat-search-results>${lastSearch ? '' : '<div class="chat-search-hint">Введите ник, чтобы найти пользователя.</div>'}</div>
      </div>`;
      const input = host.querySelector('[data-chat-search]');
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') runSearch(root, input.value);
      });
      host.querySelector('[data-chat-search-go]').addEventListener('click', () => runSearch(root, input.value));
      input.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => runSearch(root, input.value), 350);
      });
      if (lastSearch) runSearch(root, lastSearch);
    } else if (tab === 'requests') {
      host.innerHTML = '<div class="skeleton" style="height:160px"></div>';
      refreshRequests(root);
    } else {
      host.innerHTML = '<div class="skeleton" style="height:160px"></div>';
      refreshFriends(root);
    }
  }
}

function bindRoot(root) {
  root.addEventListener('click', async (event) => {
    const tabButton = event.target.closest('[data-chat-tab]');
    if (tabButton) {
      setTab(root, tabButton.dataset.chatTab);
      return;
    }
    const profileButton = event.target.closest('[data-profile]');
    if (profileButton) {
      event.stopPropagation();
      openProfile(profileButton.dataset.profile, root);
      return;
    }
    const person = event.target.closest('[data-chat-person]');
    if (person) {
      await selectFriend(root, person.dataset.chatPerson);
      return;
    }
    const add = event.target.closest('[data-add-friend]');
    if (add) {
      try {
        await api.socialFriendRequest(add.dataset.addFriend);
        toast('Заявка отправлена', 'success');
        await runSearch(root, lastSearch);
        await refreshRequests(root);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const openChat = event.target.closest('[data-open-chat]');
    if (openChat) {
      activeTab = 'friends';
      setTab(root, 'friends');
      await selectFriend(root, openChat.dataset.openChat);
      return;
    }
    const accept = event.target.closest('[data-accept-request]');
    if (accept) {
      try {
        const data = await api.socialFriendRequests();
        const request = (data.incoming || []).find((item) => item.from.id === accept.dataset.acceptRequest);
        if (!request) throw new Error('Заявка не найдена');
        await api.socialFriendRespond(request.id, true);
        toast('Заявка принята — вы друзья', 'success');
        await refreshFriends(root);
        await refreshRequests(root);
        if (lastSearch) await runSearch(root, lastSearch);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const respond = event.target.closest('[data-respond-request]');
    if (respond) {
      try {
        await api.socialFriendRespond(respond.dataset.respondRequest, respond.dataset.accept === '1');
        toast(respond.dataset.accept === '1' ? 'Заявка принята' : 'Заявка отклонена', 'success');
        await refreshFriends(root);
        await refreshRequests(root);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const cancel = event.target.closest('[data-cancel-request]');
    if (cancel) {
      try {
        await api.socialRemoveFriend(cancel.dataset.cancelRequest);
        toast('Заявка отменена', 'success');
        await refreshRequests(root);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const remove = event.target.closest('[data-remove-friend]');
    if (remove) {
      const ok = await confirmDialog({ title: 'Удалить друга?', text: 'Вы больше не сможете писать друг другу.', confirm: 'Удалить' });
      if (!ok) return;
      try {
        await api.socialRemoveFriend(remove.dataset.removeFriend);
        toast('Друг удалён', 'success');
        await refreshFriends(root);
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  root.addEventListener('keydown', (event) => {
    const person = event.target.closest('[data-chat-person]');
    if (person && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectFriend(root, person.dataset.chatPerson);
    }
  });

  root.addEventListener('submit', async (event) => {
    const form = event.target.closest('[data-chat-form]');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('[data-chat-input]');
    const text = input.value.trim();
    if (!text || !selectedUserId) return;
    const button = form.querySelector('[data-chat-send]');
    button.disabled = true;
    try {
      await api.socialSendMessage(selectedUserId, text);
      input.value = '';
      renderedSignature = '';
      await loadMessages(root, selectedUserId, { scroll: true });
      await refreshFriends(root);
    } catch (err) {
      toast(err.message || 'Не удалось отправить сообщение', 'error');
    }
    button.disabled = false;
    input.focus();
  });

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-chat-refresh]')) {
      const button = event.target.closest('[data-chat-refresh]');
      button.disabled = true;
      Promise.all([refreshFriends(root), activeTab === 'requests' ? refreshRequests(root) : Promise.resolve(), selectedUserId ? loadMessages(root, selectedUserId) : Promise.resolve()])
        .finally(() => { button.disabled = false; });
    }
  });
}

function startPolling(root) {
  clearTimers();
  friendsTimer = setInterval(async () => {
    if (!document.body.contains(root)) return clearTimers();
    await refreshFriends(root);
    if (activeTab === 'requests') await refreshRequests(root);
  }, 5000);
  messagesTimer = setInterval(async () => {
    if (!document.body.contains(root)) return clearTimers();
    if (selectedUserId) await loadMessages(root, selectedUserId);
  }, 2500);
}

export async function renderChat(root, params = {}) {
  clearTimers();
  activeRoot = root;
  renderedSignature = '';
  renderedPeer = '';
  void activeRoot;

  let friends = [];
  try {
    friends = await fetchFriends();
  } catch (err) {
    root.innerHTML = `<div class="empty" style="margin-top:50px">${icon('chat')}<h3>Сообщения недоступны</h3><p>${esc(err.message || '')}</p></div>`;
    return;
  }
  const requested = params.with || selectedUserId || (friends[0] && friends[0].id) || '';
  selectedUserId = friends.some((user) => user.id === requested) ? requested : friends.length ? friends[0].id : '';
  const peer = friends.find((user) => user.id === selectedUserId);
  activeTab = 'friends';

  root.innerHTML = `<div class="page-enter chat-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">Сообщения</h1>
        <div class="page-sub">Друзья, заявки и личные сообщения на этом сервере</div>
      </div>
      <button class="btn btn--ghost" data-chat-refresh>${icon('refresh')} Обновить</button>
    </div>
    <div class="chat-layout">
      <aside class="chat-people">
        <div class="chat-tabs">
          <button data-chat-tab="friends" class="is-active">${icon('user')} Друзья</button>
          <button data-chat-tab="search">${icon('search')} Люди</button>
          <button data-chat-tab="requests">${icon('plus')} Заявки</button>
        </div>
        <div class="chat-people__head"><span data-chat-list-title>Друзья</span><span>${friends.length}</span></div>
        <div class="chat-people__list" data-chat-people>${friendsHtml(friends, selectedUserId)}</div>
      </aside>
      <section class="chat-window" data-chat-window>${chatWindowHtml(peer)}</section>
    </div>
  </div>`;

  bindRoot(root);
  if (selectedUserId) await loadMessages(root, selectedUserId, { scroll: true });
  startPolling(root);
}
