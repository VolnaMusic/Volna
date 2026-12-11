import { api } from './api.js';
import { avatarMarkup, confirmDialog, copyText, esc, icon, openModal, promptDialog, toast, verifiedMarkup } from './ui.js';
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
let replyTarget = null;
let renderedMessages = [];
let messageSearch = '';

const PINNED_KEY = 'nothing.chatPinned';
const MUTED_KEY = 'nothing.chatMuted';

function loadIdSet(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set(Array.isArray(value) ? value.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveIdSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify([...set]));
  } catch {
    // ignore
  }
}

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
    new CustomEvent('nothing:chat-unread', {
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
    return `<div class="chat-empty-people">${icon('user')}<p>Р”СЂСѓР·РµР№ РїРѕРєР° РЅРµС‚</p><span>РќР°Р№РґРёС‚Рµ С‡РµР»РѕРІРµРєР° РїРѕ РЅРёРєСѓ Рё РѕС‚РїСЂР°РІСЊС‚Рµ Р·Р°СЏРІРєСѓ.</span></div>`;
  }
  const pinned = loadIdSet(PINNED_KEY);
  const muted = loadIdSet(MUTED_KEY);
  const sorted = [...users].sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)));
  return sorted
    .map((user) => {
      const active = user.id === selectedId;
      const preview = user.lastMessage
        ? `${user.lastMessage.fromMe ? 'Р’С‹: ' : ''}${user.lastMessage.text}`
        : 'РќР°С‡РЅРёС‚Рµ СЂР°Р·РіРѕРІРѕСЂ';
      return `<div class="chat-person ${active ? 'is-active' : ''}" data-chat-person="${esc(user.id)}" role="button" tabindex="0">
        <button class="chat-person__avatar" data-profile="${esc(user.id)}" title="РћС‚РєСЂС‹С‚СЊ РїСЂРѕС„РёР»СЊ">${avatar(user)}${user.online ? '<i class="chat-online"></i>' : ''}</button>
        <span class="chat-person__body">
          <span class="chat-person__top"><b>${esc(user.name || user.login)}</b>${verifiedMarkup(user)}${pinned.has(user.id) ? `<span class="chat-mark" title="Р—Р°РєСЂРµРїР»С‘РЅ">${icon('pin')}</span>` : ''}${muted.has(user.id) ? `<span class="chat-mark" title="РЈРІРµРґРѕРјР»РµРЅРёСЏ РІС‹РєР»СЋС‡РµРЅС‹">${icon('mute')}</span>` : ''}<small>${user.lastMessage ? clock(user.lastMessage.createdAt) : ''}</small></span>
          <span class="chat-person__preview">${esc(preview)}</span>
        </span>
        ${user.unread && !muted.has(user.id) ? `<span class="chat-unread">${user.unread}</span>` : ''}
      </div>`;
    })
    .join('');
}

function relationLabel(relation) {
  return {
    friend: 'Р”СЂСѓРі',
    pending_out: 'Р—Р°СЏРІРєР° РѕС‚РїСЂР°РІР»РµРЅР°',
    pending_in: 'Р’С…РѕРґСЏС‰Р°СЏ Р·Р°СЏРІРєР°',
    me: 'Р­С‚Рѕ РІС‹',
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
        action = `<button class="btn btn--sm btn--accent" data-add-friend="${esc(user.id)}">${icon('plus')} Р”РѕР±Р°РІРёС‚СЊ</button>`;
      } else if (relation === 'pending_in') {
        action = `<button class="btn btn--sm" data-accept-request="${esc(user.id)}">${icon('check')} РџСЂРёРЅСЏС‚СЊ</button>`;
      } else if (relation === 'friend') {
        action = `<button class="btn btn--sm btn--ghost" data-open-chat="${esc(user.id)}">${icon('chat')} РќР°РїРёСЃР°С‚СЊ</button>`;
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
    return `<div class="chat-empty-people">${icon('user')}<p>Р—Р°СЏРІРѕРє РЅРµС‚</p><span>Р—РґРµСЃСЊ РїРѕСЏРІСЏС‚СЃСЏ РІС…РѕРґСЏС‰РёРµ Рё РѕС‚РїСЂР°РІР»РµРЅРЅС‹Рµ Р·Р°СЏРІРєРё.</span></div>`;
  }
  const item = (request, incomingFlag) => {
    const user = incomingFlag ? request.from : request.to;
    return `<div class="chat-search-item">
      <button class="chat-person__avatar" data-profile="${esc(user.id)}">${avatar(user)}</button>
      <span class="chat-person__body">
        <span class="chat-person__top"><b>${esc(user.name || user.login)}</b>${verifiedMarkup(user)}<small>${incomingFlag ? 'РІС…РѕРґСЏС‰Р°СЏ' : 'РёСЃС…РѕРґСЏС‰Р°СЏ'}</small></span>
        <span class="chat-person__preview">${esc(request.message || `@${user.login || ''}`)}</span>
      </span>
      ${incomingFlag
        ? `<div class="chat-request-actions">
             <button class="btn btn--sm btn--accent" data-respond-request="${esc(request.id)}" data-accept="1">${icon('check')} РџСЂРёРЅСЏС‚СЊ</button>
             <button class="btn btn--sm btn--ghost" data-respond-request="${esc(request.id)}" data-accept="0">РћС‚РєР»РѕРЅРёС‚СЊ</button>
           </div>`
        : `<button class="btn btn--sm btn--ghost" data-cancel-request="${esc(user.id)}">РћС‚РјРµРЅРёС‚СЊ</button>`}
    </div>`;
  };
  return `${incoming.length ? `<div class="chat-requests__group"><div class="chat-requests__title">Р’С…РѕРґСЏС‰РёРµ</div>${incoming.map((r) => item(r, true)).join('')}</div>` : ''}
    ${outgoing.length ? `<div class="chat-requests__group"><div class="chat-requests__title">РћС‚РїСЂР°РІР»РµРЅРЅС‹Рµ</div>${outgoing.map((r) => item(r, false)).join('')}</div>` : ''}`;
}

function messagesHtml(messages, peer) {
  if (!messages.length) {
    return `<div class="chat-empty">${icon('chat')}<h3>${esc(peer ? peer.name || peer.login : 'Р”РёР°Р»РѕРі')}</h3><p>РќР°РїРёС€РёС‚Рµ РїРµСЂРІРѕРµ СЃРѕРѕР±С‰РµРЅРёРµ вЂ” РёСЃС‚РѕСЂРёСЏ СЃРѕС…СЂР°РЅРёС‚СЃСЏ РЅР° СЃРµСЂРІРµСЂРµ.</p></div>`;
  }
  const me = state.user && state.user.id;
  return messages
    .map((message, index) => {
      const mine = message.from === me;
      const previous = messages[index - 1];
      const showDay =
        !previous ||
        new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
      const day = showDay
        ? `<div class="chat-day">${new Date(message.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</div>`
        : '';
      const reply = message.replyTo
        ? `<button class="chat-bubble__reply" data-reply-jump="${esc(message.replyTo.id)}">
            <b>${esc(message.replyTo.from === me ? 'Р’С‹' : (peer && (peer.name || peer.login)) || 'РЎРѕР±РµСЃРµРґРЅРёРє')}</b>
            <span>${esc(message.replyTo.text)}</span>
          </button>`
        : '';
      const edited = message.editedAt ? ' В· РёР·РјРµРЅРµРЅРѕ' : '';
      const receipt = mine ? ` В· ${message.readAt ? 'вњ“вњ“' : 'вњ“'}` : '';
      return `${day}<div class="chat-bubble-row ${mine ? 'is-mine' : ''}" data-message-id="${esc(message.id)}">
        ${mine ? '' : avatar(peer, 'chat-avatar--sm')}
        <div class="chat-bubble">
          ${reply}
          <div class="chat-bubble__text">${esc(message.text)}</div>
          <div class="chat-bubble__time">${clock(message.createdAt)}${edited}${receipt}</div>
          <div class="chat-bubble__actions">
            <button data-reply="${esc(message.id)}" title="РћС‚РІРµС‚РёС‚СЊ" aria-label="РћС‚РІРµС‚РёС‚СЊ">${icon('reply')}</button>
            <button data-copy-message="${esc(message.id)}" title="РљРѕРїРёСЂРѕРІР°С‚СЊ" aria-label="РљРѕРїРёСЂРѕРІР°С‚СЊ">${icon('copy')}</button>
            ${mine
              ? `<button data-edit-message="${esc(message.id)}" title="РР·РјРµРЅРёС‚СЊ" aria-label="РР·РјРµРЅРёС‚СЊ">${icon('edit')}</button>
                 <button data-delete-message="${esc(message.id)}" title="РЈРґР°Р»РёС‚СЊ" aria-label="РЈРґР°Р»РёС‚СЊ">${icon('trash')}</button>`
              : ''}
          </div>
        </div>
      </div>`;
    })
    .join('');
}

function chatWindowHtml(peer) {
  if (!peer) {
    return `<div class="chat-window__placeholder">${icon('chat')}<h3>Р’С‹Р±РµСЂРёС‚Рµ РґСЂСѓРіР°</h3><p>Р›РёС‡РЅС‹Рµ СЃРѕРѕР±С‰РµРЅРёСЏ РґРѕСЃС‚СѓРїРЅС‹ С‚РѕР»СЊРєРѕ РїРѕСЃР»Рµ С‚РѕРіРѕ, РєР°Рє РІС‹ СЃС‚Р°РЅРµС‚Рµ РґСЂСѓР·СЊСЏРјРё.</p></div>`;
  }
  const pinned = loadIdSet(PINNED_KEY).has(peer.id);
  const muted = loadIdSet(MUTED_KEY).has(peer.id);
  return `<header class="chat-window__head">
      <button class="chat-head-avatar" data-profile="${esc(peer.id)}">${avatar(peer, 'chat-avatar--sm')}</button>
      <div><div class="chat-window__title" data-chat-title>${esc(peer.name || peer.login)}</div><div class="chat-window__status">${peer.online ? 'РІ СЃРµС‚Рё' : 'РЅРµ РІ СЃРµС‚Рё'}</div></div>
      <button class="icon-btn ${pinned ? 'is-on' : ''}" data-chat-pin title="Р—Р°РєСЂРµРїРёС‚СЊ РґРёР°Р»РѕРі" aria-pressed="${pinned}">${icon('pin')}</button>
      <button class="icon-btn ${muted ? 'is-on' : ''}" data-chat-mute title="Р’С‹РєР»СЋС‡РёС‚СЊ СѓРІРµРґРѕРјР»РµРЅРёСЏ" aria-pressed="${muted}">${icon('mute')}</button>
      <button class="icon-btn" data-chat-search-toggle title="РџРѕРёСЃРє РІ РїРµСЂРµРїРёСЃРєРµ">${icon('search')}</button>
      <button class="btn btn--sm btn--ghost chat-profile-btn" data-profile="${esc(peer.id)}">РџСЂРѕС„РёР»СЊ</button>
    </header>
    <div class="chat-message-search" data-chat-message-search hidden>
      <input class="input" placeholder="РќР°Р№С‚Рё СЃРѕРѕР±С‰РµРЅРёРµ" data-chat-msg-search aria-label="РџРѕРёСЃРє РїРѕ СЃРѕРѕР±С‰РµРЅРёСЏРј">
      <button class="icon-btn" data-chat-msg-clear title="РЎР±СЂРѕСЃРёС‚СЊ">${icon('x')}</button>
    </div>
    <div class="chat-messages" data-chat-messages></div>
    <button class="chat-jump" data-chat-jump hidden title="Рљ РїРѕСЃР»РµРґРЅРµРјСѓ СЃРѕРѕР±С‰РµРЅРёСЋ">${icon('arrowDown')}</button>
    <form class="chat-compose" data-chat-form>
      <div class="chat-reply-bar" data-reply-bar hidden></div>
      <div class="chat-compose__row">
        <textarea class="input" data-chat-input rows="2" maxlength="2000" placeholder="РќР°РїРёС€РёС‚Рµ СЃРѕРѕР±С‰РµРЅРёРµвЂ¦"></textarea>
        <button class="btn btn--accent" type="submit" data-chat-send>${icon('arrowRight')}</button>
      </div>
      <div class="chat-compose__foot">
        <div class="chat-emojis">${['рџЂ', 'рџ‚', 'вќ¤пёЏ', 'рџ”Ґ', 'рџЋµ', 'рџ‘Ќ'].map((emoji) => `<button type="button" data-emoji="${emoji}" aria-label="Р’СЃС‚Р°РІРёС‚СЊ ${emoji}">${emoji}</button>`).join('')}</div>
        <span class="chat-counter" data-chat-counter>0 / 2000</span>
      </div>
    </form>`;
}

function setReplyBar(root) {
  const bar = root.querySelector('[data-reply-bar]');
  if (!bar) return;
  if (!replyTarget) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  const message = renderedMessages.find((item) => item.id === replyTarget);
  bar.hidden = false;
  bar.innerHTML = `<span>${icon('reply')} РћС‚РІРµС‚ РЅР°: <b>${esc(message ? String(message.text).slice(0, 80) : 'СЃРѕРѕР±С‰РµРЅРёРµ')}</b></span>
    <button type="button" data-reply-cancel title="РћС‚РјРµРЅРёС‚СЊ РѕС‚РІРµС‚">${icon('x')}</button>`;
}

function scrollToBottom(root) {
  const body = root.querySelector('[data-chat-messages]');
  if (body) body.scrollTop = body.scrollHeight;
}

function applyMessageSearch(root) {
  const needle = messageSearch.trim().toLowerCase();
  root.querySelectorAll('.chat-bubble-row').forEach((row) => {
    row.hidden = Boolean(needle) && !row.textContent.toLowerCase().includes(needle);
  });
}

async function loadMessages(root, peerId, { scroll = false } = {}) {
  if (!peerId || loadingMessages) return;
  loadingMessages = true;
  try {
    const data = await api.socialMessages(peerId);
    const host = root.querySelector('[data-chat-messages]');
    if (!host) return;
    const signature = `${peerId}:${data.messages.map((m) => `${m.id}:${m.readAt || 0}:${m.editedAt || 0}`).join('|')}`;
    const changed = signature !== renderedSignature || renderedPeer !== peerId;
    renderedMessages = data.messages || [];
    if (changed) {
      const nearBottom = host.scrollHeight - host.scrollTop - host.clientHeight < 140;
      host.innerHTML = messagesHtml(data.messages, data.peer);
      renderedSignature = signature;
      renderedPeer = peerId;
      applyMessageSearch(root);
      if (scroll || nearBottom) scrollToBottom(root);
    }
    setReplyBar(root);
    const jump = root.querySelector('[data-chat-jump]');
    if (jump) jump.hidden = host.scrollHeight - host.scrollTop - host.clientHeight < 140;
    const title = root.querySelector('[data-chat-title]');
    if (title && data.peer) title.textContent = data.peer.name || data.peer.login;
  } catch (err) {
    if (root.querySelector('[data-chat-messages]')) toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ Р·Р°РіСЂСѓР·РёС‚СЊ СЃРѕРѕР±С‰РµРЅРёСЏ', 'error');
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
    if (document.body.contains(root)) toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ РѕР±РЅРѕРІРёС‚СЊ РґСЂСѓР·РµР№', 'error');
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
    toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ Р·Р°РіСЂСѓР·РёС‚СЊ Р·Р°СЏРІРєРё', 'error');
  }
}

async function selectFriend(root, userId) {
  if (!userId || userId === selectedUserId) return;
  selectedUserId = userId;
  replyTarget = null;
  messageSearch = '';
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
    host.innerHTML = '<div class="chat-search-hint">Р’РІРµРґРёС‚Рµ РЅРёРє РїРѕР»СЊР·РѕРІР°С‚РµР»СЏ вЂ” РїРѕРёСЃРє РёРґС‘С‚ С‚РѕР»СЊРєРѕ РїРѕ РЅРёРєСѓ.</div>';
    return;
  }
  host.innerHTML = '<div class="chat-search-hint">РС‰РµРјвЂ¦</div>';
  try {
    const data = await api.socialUserSearch(q);
    if (lastSearch !== q || activeTab !== 'search') return;
    host.innerHTML = data.users && data.users.length
      ? searchResultsHtml(data.users)
      : '<div class="chat-search-hint">РќРёРєРѕРіРѕ РЅРµ РЅР°С€Р»Рё. РџСЂРѕРІРµСЂСЊС‚Рµ РЅРёРє.</div>';
  } catch (err) {
    host.innerHTML = `<div class="chat-search-hint">${esc(err.message || 'РџРѕРёСЃРє РЅРµРґРѕСЃС‚СѓРїРµРЅ')}</div>`;
  }
}

async function openProfile(userId, root) {
  try {
    const { profile } = await api.socialProfile(userId);
    const relation = profile.relation || 'none';
    const stats = profile.stats || {};
    let action = '';
    if (relation === 'friend') {
      action = `<button class="btn btn--sm btn--ghost" data-profile-chat="${esc(profile.id)}">${icon('chat')} РќР°РїРёСЃР°С‚СЊ</button>
        <button class="btn btn--sm btn--ghost" data-profile-remove="${esc(profile.id)}">РЈРґР°Р»РёС‚СЊ РёР· РґСЂСѓР·РµР№</button>`;
    } else if (relation === 'none') {
      action = `<button class="btn btn--sm btn--accent" data-profile-add="${esc(profile.id)}">${icon('plus')} Р”РѕР±Р°РІРёС‚СЊ РІ РґСЂСѓР·СЊСЏ</button>`;
    } else if (relation === 'pending_in') {
      action = `<button class="btn btn--sm btn--accent" data-profile-accept="${esc(profile.id)}">${icon('check')} РџСЂРёРЅСЏС‚СЊ Р·Р°СЏРІРєСѓ</button>`;
    } else if (relation === 'pending_out') {
      action = '<span class="badge badge--soft">Р—Р°СЏРІРєР° РѕС‚РїСЂР°РІР»РµРЅР°</span>';
    }
    const modal = openModal({
      title: `${esc(profile.name || profile.login)} ${verifiedMarkup(profile)} <small>@${esc(profile.login || '')}</small>`,
      sub: profile.online ? 'Р’ СЃРµС‚Рё' : 'РќРµ РІ СЃРµС‚Рё',
      className: 'profile-modal',
      body: `<div class="profile-modal__head">
          <span class="avatar">${avatarMarkup(profile)}</span>
          <div class="profile-modal__status">${esc(profile.status || 'Р‘РµР· СЃС‚Р°С‚СѓСЃР°')}</div>
        </div>
        <div class="profile-modal__stats">
          <div><b>${stats.plays || 0}</b><span>РїСЂРѕСЃР»СѓС€РёРІР°РЅРёР№</span></div>
          <div><b>${stats.minutes || 0}</b><span>РјРёРЅСѓС‚</span></div>
          <div><b>${stats.likes || 0}</b><span>Р»Р°Р№РєРѕРІ</span></div>
          <div><b>${stats.friends || 0}</b><span>РґСЂСѓР·РµР№</span></div>
          <div><b>${stats.shared || 0}</b><span>РїСѓР±Р»РёРєР°С†РёР№</span></div>
        </div>
        ${(stats.topArtists || []).length ? `<div class="note">Р›СЋР±РёРјС‹Рµ РёСЃРїРѕР»РЅРёС‚РµР»Рё: ${stats.topArtists.map((a) => esc(a.name)).join(', ')}</div>` : ''}
        ${profile.joinedAt ? `<div class="note">РќР° Nothing СЃ ${esc(new Date(profile.joinedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }))}</div>` : ''}
        <div class="modal__actions">${action}<button class="btn btn--sm btn--ghost" data-close>Р—Р°РєСЂС‹С‚СЊ</button></div>`,
      onMount(modalRoot, close) {
        modalRoot.querySelector('[data-profile-add]')?.addEventListener('click', async (event) => {
          const id = event.currentTarget.dataset.profileAdd;
          try {
            await api.socialFriendRequest(id);
            toast('Р—Р°СЏРІРєР° РѕС‚РїСЂР°РІР»РµРЅР°', 'success');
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
            if (!request) throw new Error('Р—Р°СЏРІРєР° РЅРµ РЅР°Р№РґРµРЅР°');
            await api.socialFriendRespond(request.id, true);
            toast('Р—Р°СЏРІРєР° РїСЂРёРЅСЏС‚Р° вЂ” РІС‹ РґСЂСѓР·СЊСЏ', 'success');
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
          const ok = await confirmDialog({ title: 'РЈРґР°Р»РёС‚СЊ РґСЂСѓРіР°?', text: 'РџРµСЂРµРїРёСЃРєР° РѕСЃС‚Р°РЅРµС‚СЃСЏ, РЅРѕ РІС‹ Р±РѕР»СЊС€Рµ РЅРµ СЃРјРѕР¶РµС‚Рµ РїРёСЃР°С‚СЊ РґСЂСѓРі РґСЂСѓРіСѓ.', confirm: 'РЈРґР°Р»РёС‚СЊ' });
          if (!ok) return;
          try {
            await api.socialRemoveFriend(event.currentTarget.dataset.profileRemove);
            close();
            toast('Р”СЂСѓРі СѓРґР°Р»С‘РЅ', 'success');
            await refreshFriends(root);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }
    });
    void modal;
  } catch (err) {
    toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ РѕС‚РєСЂС‹С‚СЊ РїСЂРѕС„РёР»СЊ', 'error');
  }
}

function setTab(root, tab) {
  activeTab = tab;
  root.querySelectorAll('[data-chat-tab]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.chatTab === tab);
  });
  const label = root.querySelector('[data-chat-list-title]');
  if (label) label.textContent = tab === 'friends' ? 'Р”СЂСѓР·СЊСЏ' : tab === 'search' ? 'РџРѕРёСЃРє Р»СЋРґРµР№' : 'Р—Р°СЏРІРєРё';
  const host = root.querySelector('[data-chat-people]');
  if (host) {
    if (tab === 'search') {
      host.innerHTML = `<div class="chat-search">
        <div class="input-row"><input class="input" data-chat-search placeholder="РќРёРє РїРѕР»СЊР·РѕРІР°С‚РµР»СЏ" value="${esc(lastSearch)}"><button class="btn btn--sm" data-chat-search-go>${icon('search')}</button></div>
        <div class="chat-search-hint">РџРѕРёСЃРє С‚РѕР»СЊРєРѕ РїРѕ РЅРёРєСѓ (Р»РѕРіРёРЅСѓ). РРјСЏ Рё e-mail РЅРµ РёС‰СѓС‚СЃСЏ.</div>
        <div data-chat-search-results>${lastSearch ? '' : '<div class="chat-search-hint">Р’РІРµРґРёС‚Рµ РЅРёРє, С‡С‚РѕР±С‹ РЅР°Р№С‚Рё РїРѕР»СЊР·РѕРІР°С‚РµР»СЏ.</div>'}</div>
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
  // РЎР»СѓС€Р°С‚РµР»Рё РІРµС€Р°РµРј РЅР° РєРѕРЅС‚РµР№РЅРµСЂ СЃС‚СЂР°РЅРёС†С‹: РїСЂРё СЃР»РµРґСѓСЋС‰РµРј СЂРµРЅРґРµСЂРµ РѕРЅ
  // СЃРѕР·РґР°С‘С‚СЃСЏ Р·Р°РЅРѕРІРѕ, РїРѕСЌС‚РѕРјСѓ РѕР±СЂР°Р±РѕС‚С‡РёРєРё РЅРµ РґСѓР±Р»РёСЂСѓСЋС‚СЃСЏ.
  const scope = root.querySelector('.chat-page') || root;
  scope.addEventListener('click', async (event) => {
    const tabButton = event.target.closest('[data-chat-tab]');
    if (tabButton) {
      setTab(root, tabButton.dataset.chatTab);
      return;
    }
    const replyButton = event.target.closest('[data-reply]');
    if (replyButton) {
      replyTarget = replyButton.dataset.reply;
      setReplyBar(root);
      const input = root.querySelector('[data-chat-input]');
      if (input) input.focus();
      return;
    }
    if (event.target.closest('[data-reply-cancel]')) {
      replyTarget = null;
      setReplyBar(root);
      return;
    }
    const copyButton = event.target.closest('[data-copy-message]');
    if (copyButton) {
      const message = renderedMessages.find((item) => item.id === copyButton.dataset.copyMessage);
      if (message) copyText(message.text);
      return;
    }
    const editButton = event.target.closest('[data-edit-message]');
    if (editButton) {
      const message = renderedMessages.find((item) => item.id === editButton.dataset.editMessage);
      if (!message) return;
      const text = await promptDialog({
        title: 'РР·РјРµРЅРёС‚СЊ СЃРѕРѕР±С‰РµРЅРёРµ',
        label: 'РўРµРєСЃС‚',
        value: message.text,
        multiline: true,
        submit: 'РЎРѕС…СЂР°РЅРёС‚СЊ'
      });
      if (!text) return;
      try {
        await api.socialEditMessage(message.id, text);
        renderedSignature = '';
        await loadMessages(root, selectedUserId);
      } catch (err) {
        toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ РёР·РјРµРЅРёС‚СЊ СЃРѕРѕР±С‰РµРЅРёРµ', 'error');
      }
      return;
    }
    const deleteButton = event.target.closest('[data-delete-message]');
    if (deleteButton) {
      const ok = await confirmDialog({
        title: 'РЈРґР°Р»РёС‚СЊ СЃРѕРѕР±С‰РµРЅРёРµ?',
        text: 'РћРЅРѕ РёСЃС‡РµР·РЅРµС‚ Рё Сѓ РІР°СЃ, Рё Сѓ СЃРѕР±РµСЃРµРґРЅРёРєР°.',
        confirm: 'РЈРґР°Р»РёС‚СЊ'
      });
      if (!ok) return;
      try {
        await api.socialDeleteMessage(deleteButton.dataset.deleteMessage);
        renderedSignature = '';
        await loadMessages(root, selectedUserId);
      } catch (err) {
        toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ СѓРґР°Р»РёС‚СЊ СЃРѕРѕР±С‰РµРЅРёРµ', 'error');
      }
      return;
    }
    const replyJump = event.target.closest('[data-reply-jump]');
    if (replyJump) {
      const row = root.querySelector(`[data-message-id="${replyJump.dataset.replyJump}"]`);
      if (row) {
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        row.classList.add('is-flash');
        setTimeout(() => row.classList.remove('is-flash'), 1200);
      }
      return;
    }
    const pinButton = event.target.closest('[data-chat-pin]');
    if (pinButton && selectedUserId) {
      const set = loadIdSet(PINNED_KEY);
      if (set.has(selectedUserId)) set.delete(selectedUserId);
      else set.add(selectedUserId);
      saveIdSet(PINNED_KEY, set);
      pinButton.classList.toggle('is-on', set.has(selectedUserId));
      pinButton.setAttribute('aria-pressed', String(set.has(selectedUserId)));
      await refreshFriends(root);
      return;
    }
    const muteButton = event.target.closest('[data-chat-mute]');
    if (muteButton && selectedUserId) {
      const set = loadIdSet(MUTED_KEY);
      if (set.has(selectedUserId)) set.delete(selectedUserId);
      else set.add(selectedUserId);
      saveIdSet(MUTED_KEY, set);
      muteButton.classList.toggle('is-on', set.has(selectedUserId));
      muteButton.setAttribute('aria-pressed', String(set.has(selectedUserId)));
      await refreshFriends(root);
      return;
    }
    if (event.target.closest('[data-chat-search-toggle]')) {
      const box = root.querySelector('[data-chat-message-search]');
      if (box) {
        box.hidden = !box.hidden;
        if (!box.hidden) box.querySelector('input').focus();
      }
      return;
    }
    if (event.target.closest('[data-chat-msg-clear]')) {
      messageSearch = '';
      const field = root.querySelector('[data-chat-msg-search]');
      if (field) field.value = '';
      applyMessageSearch(root);
      return;
    }
    const emoji = event.target.closest('[data-emoji]');
    if (emoji) {
      const input = root.querySelector('[data-chat-input]');
      if (input) {
        input.value += emoji.dataset.emoji;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
      return;
    }
    if (event.target.closest('[data-chat-jump]')) {
      scrollToBottom(root);
      const jump = root.querySelector('[data-chat-jump]');
      if (jump) jump.hidden = true;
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
        toast('Р—Р°СЏРІРєР° РѕС‚РїСЂР°РІР»РµРЅР°', 'success');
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
        if (!request) throw new Error('Р—Р°СЏРІРєР° РЅРµ РЅР°Р№РґРµРЅР°');
        await api.socialFriendRespond(request.id, true);
        toast('Р—Р°СЏРІРєР° РїСЂРёРЅСЏС‚Р° вЂ” РІС‹ РґСЂСѓР·СЊСЏ', 'success');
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
        toast(respond.dataset.accept === '1' ? 'Р—Р°СЏРІРєР° РїСЂРёРЅСЏС‚Р°' : 'Р—Р°СЏРІРєР° РѕС‚РєР»РѕРЅРµРЅР°', 'success');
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
        toast('Р—Р°СЏРІРєР° РѕС‚РјРµРЅРµРЅР°', 'success');
        await refreshRequests(root);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const remove = event.target.closest('[data-remove-friend]');
    if (remove) {
      const ok = await confirmDialog({ title: 'РЈРґР°Р»РёС‚СЊ РґСЂСѓРіР°?', text: 'Р’С‹ Р±РѕР»СЊС€Рµ РЅРµ СЃРјРѕР¶РµС‚Рµ РїРёСЃР°С‚СЊ РґСЂСѓРі РґСЂСѓРіСѓ.', confirm: 'РЈРґР°Р»РёС‚СЊ' });
      if (!ok) return;
      try {
        await api.socialRemoveFriend(remove.dataset.removeFriend);
        toast('Р”СЂСѓРі СѓРґР°Р»С‘РЅ', 'success');
        await refreshFriends(root);
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  scope.addEventListener('keydown', (event) => {
    const person = event.target.closest('[data-chat-person]');
    if (person && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectFriend(root, person.dataset.chatPerson);
    }
  });

  scope.addEventListener('input', (event) => {
    if (event.target.matches('[data-chat-msg-search]')) {
      messageSearch = event.target.value;
      applyMessageSearch(root);
    }
    if (event.target.matches('[data-chat-input]')) {
      const counter = root.querySelector('[data-chat-counter]');
      if (counter) counter.textContent = `${event.target.value.length} / 2000`;
    }
  });

  scope.addEventListener('scroll', (event) => {
    if (!event.target.matches || !event.target.matches('[data-chat-messages]')) return;
    const jump = root.querySelector('[data-chat-jump]');
    if (!jump) return;
    jump.hidden = event.target.scrollHeight - event.target.scrollTop - event.target.clientHeight < 140;
  }, true);

  scope.addEventListener('submit', async (event) => {
    const form = event.target.closest('[data-chat-form]');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('[data-chat-input]');
    const text = input.value.trim();
    if (!text || !selectedUserId) return;
    const button = form.querySelector('[data-chat-send]');
    button.disabled = true;
    try {
      await api.socialSendMessage(selectedUserId, text, replyTarget || '');
      input.value = '';
      replyTarget = null;
      setReplyBar(root);
      const counter = root.querySelector('[data-chat-counter]');
      if (counter) counter.textContent = '0 / 2000';
      renderedSignature = '';
      await loadMessages(root, selectedUserId, { scroll: true });
      await refreshFriends(root);
    } catch (err) {
      toast(err.message || 'РќРµ СѓРґР°Р»РѕСЃСЊ РѕС‚РїСЂР°РІРёС‚СЊ СЃРѕРѕР±С‰РµРЅРёРµ', 'error');
    }
    button.disabled = false;
    input.focus();
  });

  scope.addEventListener('click', (event) => {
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
  renderedMessages = [];
  replyTarget = null;
  messageSearch = '';
  void activeRoot;

  let friends = [];
  try {
    friends = await fetchFriends();
  } catch (err) {
    root.innerHTML = `<div class="empty" style="margin-top:50px">${icon('chat')}<h3>РЎРѕРѕР±С‰РµРЅРёСЏ РЅРµРґРѕСЃС‚СѓРїРЅС‹</h3><p>${esc(err.message || '')}</p></div>`;
    return;
  }
  const requested = params.with || selectedUserId || (friends[0] && friends[0].id) || '';
  selectedUserId = friends.some((user) => user.id === requested) ? requested : friends.length ? friends[0].id : '';
  const peer = friends.find((user) => user.id === selectedUserId);
  activeTab = 'friends';

  root.innerHTML = `<div class="page-enter chat-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">РЎРѕРѕР±С‰РµРЅРёСЏ</h1>
        <div class="page-sub">Р”СЂСѓР·СЊСЏ, Р·Р°СЏРІРєРё Рё Р»РёС‡РЅС‹Рµ СЃРѕРѕР±С‰РµРЅРёСЏ РЅР° СЌС‚РѕРј СЃРµСЂРІРµСЂРµ</div>
      </div>
      <button class="btn btn--ghost" data-chat-refresh>${icon('refresh')} РћР±РЅРѕРІРёС‚СЊ</button>
    </div>
    <div class="chat-layout">
      <aside class="chat-people">
        <div class="chat-tabs">
          <button data-chat-tab="friends" class="is-active">${icon('user')} Р”СЂСѓР·СЊСЏ</button>
          <button data-chat-tab="search">${icon('search')} Р›СЋРґРё</button>
          <button data-chat-tab="requests">${icon('plus')} Р—Р°СЏРІРєРё</button>
        </div>
        <div class="chat-people__head"><span data-chat-list-title>Р”СЂСѓР·СЊСЏ</span><span>${friends.length}</span></div>
        <div class="chat-people__list" data-chat-people>${friendsHtml(friends, selectedUserId)}</div>
      </aside>
      <section class="chat-window" data-chat-window>${chatWindowHtml(peer)}</section>
    </div>
  </div>`;

  bindRoot(root);
  if (selectedUserId) await loadMessages(root, selectedUserId, { scroll: true });
  startPolling(root);
}
