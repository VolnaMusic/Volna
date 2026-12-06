'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { publicUser, publicStats } = require('./auth');
const { readEncrypted, writeEncrypted } = require('./crypto-store');
const moderation = require('./moderation');
const { isOwner } = require('./owner');

const MAX_MESSAGES = 8000;
const MAX_SHARED = 3000;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_REQUESTS = 1000;

function emptyData() {
  return { version: 2, messages: [], sharedTracks: [], friendRequests: [], friendships: [] };
}

function loadSocial(file, key) {
  const data = emptyData();
  try {
    const parsed = readEncrypted(file, key);
    data.messages = Array.isArray(parsed.messages) ? parsed.messages.slice(-MAX_MESSAGES) : [];
    data.sharedTracks = Array.isArray(parsed.sharedTracks) ? parsed.sharedTracks.slice(0, MAX_SHARED) : [];
    data.friendRequests = Array.isArray(parsed.friendRequests) ? parsed.friendRequests.slice(-MAX_REQUESTS) : [];
    data.friendships = Array.isArray(parsed.friendships) ? parsed.friendships.slice(0, MAX_REQUESTS) : [];
    if (parsed.moderation) data.moderation = parsed.moderation;
  } catch {
    // новая или повреждённая база — начинаем с пустой
  }
  return data;
}

function createSocialStore(dataDir, key) {
  const file = path.join(dataDir, 'social.json');
  const data = loadSocial(file, key);
  moderation.dataOf({ data });
  let timer = 0;
  const write = () => {
    writeEncrypted(file, data, key);
  };
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(write, 120);
  };
  const flush = () => {
    clearTimeout(timer);
    write();
  };
  return { data, file, save, flush };
}

function cleanText(value, max = 200) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim()
    .slice(0, max);
}

function safeAudio(audio) {
  const value = String(audio || '');
  return /^\/uploads\/[a-zA-Z0-9._-]+$/.test(value) ? value : '';
}

function mapShared(item, viewerId, store) {
  if (!item || !item.track) return null;
  const owner = store.findUserById(item.ownerId);
  const likedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
  return {
    ...item.track,
    id: `shared:${item.id}`,
    sharedId: item.id,
    source: 'shared',
    sourceName: 'Площадка',
    playable: true,
    owner: owner ? publicUser(owner) : { id: item.ownerId, login: 'unknown', name: 'Участник' },
    ownerName: owner ? owner.name || owner.login : 'Участник',
    createdAt: item.createdAt,
    likes: likedBy.length,
    liked: likedBy.includes(viewerId),
    comments: Array.isArray(item.comments) ? item.comments.length : 0,
    mine: item.ownerId === viewerId
  };
}

function onlineUserIds(store) {
  const ids = new Set();
  const now = Date.now();
  for (const session of Object.values(store.data.sessions || {})) {
    if (session && session.exp > now && session.userId) ids.add(session.userId);
  }
  return ids;
}

function pairKey(a, b) {
  return [a, b].sort().join('::');
}

function createSocialRouter({ store, socialStore, dataDir }) {
  const router = express.Router();
  const data = socialStore.data;

  const isFriend = (a, b) =>
    data.friendships.some((f) => f && pairKey(f.a, f.b) === pairKey(a, b));

  const pendingBetween = (a, b) =>
    data.friendRequests.find(
      (r) => r.status === 'pending' && ((r.from === a && r.to === b) || (r.from === b && r.to === a))
    ) || null;

  const withProfile = (userId, online) => {
    const user = store.findUserById(userId);
    if (!user) return null;
    return { ...publicUser(user), online: online.has(userId) };
  };

  const conversationInfo = (me, otherId) => {
    const conversation = data.messages.filter(
      (m) => (m.from === me && m.to === otherId) || (m.from === otherId && m.to === me)
    );
    const last = conversation[conversation.length - 1] || null;
    return {
      unread: conversation.filter((m) => m.to === me && !m.readAt).length,
      lastMessage: last
        ? { text: last.text, fromMe: last.from === me, createdAt: last.createdAt }
        : null
    };
  };

  const friendList = (me) => {
    const online = onlineUserIds(store);
    return data.friendships
      .filter((f) => f && (f.a === me || f.b === me))
      .map((f) => withProfile(f.a === me ? f.b : f.a, online))
      .filter(Boolean)
      .map((user) => ({ ...user, ...conversationInfo(me, user.id) }))
      .sort((a, b) => {
        const aTime = a.lastMessage ? a.lastMessage.createdAt : 0;
        const bTime = b.lastMessage ? b.lastMessage.createdAt : 0;
        if (aTime !== bTime) return bTime - aTime;
        return String(a.name || a.login).localeCompare(String(b.name || b.login), 'ru');
      });
  };

  // Совместимость со старыми клиентами: теперь это список только друзей.
  router.get('/conversations', (req, res) => {
    const users = friendList(req.user.id);
    res.json({ users, totalUnread: users.reduce((sum, user) => sum + user.unread, 0) });
  });

  router.get('/friends', (req, res) => {
    const users = friendList(req.user.id);
    res.json({ friends: users, totalUnread: users.reduce((sum, user) => sum + user.unread, 0) });
  });

  // Поиск только по нику (login). Имя, e-mail и приватные данные не ищутся.
  router.get('/users/search', (req, res) => {
    const q = cleanText(req.query.q, 40).toLowerCase();
    if (!q) return res.json({ users: [] });
    const me = req.user.id;
    const online = onlineUserIds(store);
    const users = store.data.users
      .filter((user) => user.id !== me)
      .filter((user) => !user.banned || isOwner(req.user))
      .filter((user) => String(user.login || '').toLowerCase().includes(q))
      .slice(0, 30)
      .map((user) => {
        const profile = withProfile(user.id, online);
        let relation = 'none';
        if (isFriend(me, user.id)) relation = 'friend';
        else {
          const request = pendingBetween(me, user.id);
          if (request) relation = request.from === me ? 'pending_out' : 'pending_in';
        }
        return { ...profile, relation };
      });
    res.json({ users });
  });

  router.get('/users/:id', (req, res) => {
    const user = store.findUserById(req.params.id);
    if (!user || (user.banned && !isOwner(req.user))) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }
    const me = req.user.id;
    const online = onlineUserIds(store);
    let relation = 'none';
    if (user.id === me) relation = 'me';
    else if (isFriend(me, user.id)) relation = 'friend';
    else {
      const request = pendingBetween(me, user.id);
      if (request) relation = request.from === me ? 'pending_out' : 'pending_in';
    }
    const stats = publicStats(store.userData(user.id));
    const sharedCount = data.sharedTracks.filter((item) => item.ownerId === user.id).length;
    const friendCount = data.friendships.filter((f) => f.a === user.id || f.b === user.id).length;
    res.json({
      profile: {
        ...publicUser(user),
        status: cleanText(user.status || '', 160),
        online: online.has(user.id),
        relation,
        stats: {
          plays: stats.plays,
          minutes: Math.round((stats.seconds || 0) / 60),
          likes: stats.liked,
          playlists: stats.playlists,
          uploads: stats.uploads,
          shared: sharedCount,
          friends: friendCount,
          topArtists: stats.topArtists
        },
        joinedAt: user.createdAt
      }
    });
  });

  router.get('/friends/requests', (req, res) => {
    const me = req.user.id;
    const online = onlineUserIds(store);
    const map = (request) => {
      const from = withProfile(request.from, online);
      const to = withProfile(request.to, online);
      if (!from || !to) return null;
      return {
        id: request.id,
        createdAt: request.createdAt,
        message: cleanText(request.message || '', 160),
        from,
        to,
        incoming: request.to === me
      };
    };
    const pending = data.friendRequests.filter((r) => r.status === 'pending');
    res.json({
      incoming: pending.filter((r) => r.to === me).map(map).filter(Boolean),
      outgoing: pending.filter((r) => r.from === me).map(map).filter(Boolean)
    });
  });

  router.post('/friends/request', (req, res) => {
    const to = String((req.body && req.body.to) || '');
    const message = cleanText(req.body && req.body.message, 160);
    const me = req.user.id;
    if (to === me) return res.status(400).json({ error: 'Нельзя добавить самого себя' });
    const target = store.findUserById(to);
    if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
    if (isFriend(me, to)) return res.status(409).json({ error: 'Вы уже друзья' });
    const existing = pendingBetween(me, to);
    if (existing) {
      if (existing.to === me) {
        return res.json({ request: existing, accepted: true, note: 'заявка уже пришла вам' });
      }
      return res.json({ request: existing, accepted: false });
    }
    const request = {
      id: crypto.randomUUID(),
      from: me,
      to,
      message,
      createdAt: Date.now(),
      status: 'pending'
    };
    data.friendRequests.push(request);
    if (data.friendRequests.length > MAX_REQUESTS) {
      data.friendRequests.splice(0, data.friendRequests.length - MAX_REQUESTS);
    }
    socialStore.save();
    res.status(201).json({ request });
  });

  router.post('/friends/respond', (req, res) => {
    const id = String((req.body && req.body.id) || '');
    const accept = Boolean(req.body && req.body.accept);
    const request = data.friendRequests.find((r) => r.id === id);
    if (!request || request.status !== 'pending') {
      return res.status(404).json({ error: 'Заявка не найдена' });
    }
    if (request.to !== req.user.id) {
      return res.status(403).json({ error: 'Отвечать может только получатель заявки' });
    }
    request.status = accept ? 'accepted' : 'declined';
    request.respondedAt = Date.now();
    if (accept && !isFriend(request.from, request.to)) {
      data.friendships.push({
        id: crypto.randomUUID(),
        a: request.from,
        b: request.to,
        createdAt: Date.now()
      });
    }
    socialStore.save();
    res.json({ ok: true, accepted: accept });
  });

  router.delete('/friends/:id', (req, res) => {
    const otherId = req.params.id;
    const index = data.friendships.findIndex((f) => pairKey(f.a, f.b) === pairKey(req.user.id, otherId));
    if (index < 0) return res.status(404).json({ error: 'Дружеские отношения не найдены' });
    data.friendships.splice(index, 1);
    for (const request of data.friendRequests) {
      if (
        request.status === 'pending' &&
        ((request.from === req.user.id && request.to === otherId) ||
          (request.from === otherId && request.to === req.user.id))
      ) {
        request.status = 'declined';
      }
    }
    socialStore.save();
    res.json({ ok: true });
  });

  const assertFriend = (req, res, peerId) => {
    if (!store.findUserById(peerId)) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return false;
    }
    if (!isFriend(req.user.id, peerId)) {
      res.status(403).json({ error: 'Общаются только друзья' });
      return false;
    }
    return true;
  };

  router.get('/messages', (req, res) => {
    const peer = String(req.query.with || '');
    if (!assertFriend(req, res, peer)) return;
    const me = req.user.id;
    const after = Number(req.query.after) || 0;
    let changed = false;
    const messages = data.messages
      .filter((m) => (m.from === me && m.to === peer) || (m.from === peer && m.to === me))
      .filter((m) => m.createdAt > after)
      .slice(-200);
    for (const message of messages) {
      if (message.to === me && !message.readAt) {
        message.readAt = Date.now();
        changed = true;
      }
    }
    if (changed) socialStore.save();
    res.json({ messages, peer: publicUser(store.findUserById(peer)) });
  });

  router.post('/messages', (req, res) => {
    const to = String((req.body && req.body.to) || '');
    const text = cleanText(req.body && req.body.text, MAX_MESSAGE_LENGTH);
    if (!text) return res.status(400).json({ error: 'Введите сообщение' });
    if (to === req.user.id) return res.status(400).json({ error: 'Нельзя написать самому себе' });
    if (!assertFriend(req, res, to)) return;
    const replyToId = cleanText(req.body && req.body.replyTo, 80);
    let replyTo = null;
    if (replyToId) {
      const original = data.messages.find(
        (m) => m.id === replyToId && ((m.from === req.user.id && m.to === to) || (m.from === to && m.to === req.user.id))
      );
      if (original) replyTo = { id: original.id, text: cleanText(original.text, 120), from: original.from };
    }
    const message = {
      id: crypto.randomUUID(),
      from: req.user.id,
      to,
      text,
      replyTo,
      createdAt: Date.now(),
      readAt: 0
    };
    data.messages.push(message);
    if (data.messages.length > MAX_MESSAGES) {
      data.messages.splice(0, data.messages.length - MAX_MESSAGES);
    }
    socialStore.save();
    res.status(201).json({ message });
  });

  router.patch('/messages/:id', (req, res) => {
    const message = data.messages.find((m) => m.id === req.params.id);
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    if (message.from !== req.user.id) {
      return res.status(403).json({ error: 'Редактировать можно только свои сообщения' });
    }
    const text = cleanText(req.body && req.body.text, MAX_MESSAGE_LENGTH);
    if (!text) return res.status(400).json({ error: 'Введите сообщение' });
    message.text = text;
    message.editedAt = Date.now();
    socialStore.save();
    res.json({ message });
  });

  router.delete('/messages/:id', (req, res) => {
    const index = data.messages.findIndex((m) => m.id === req.params.id);
    if (index < 0) return res.status(404).json({ error: 'Сообщение не найдено' });
    if (data.messages[index].from !== req.user.id) {
      return res.status(403).json({ error: 'Удалять можно только свои сообщения' });
    }
    data.messages.splice(index, 1);
    socialStore.save();
    res.json({ ok: true });
  });

  // Комментарии к публикациям на площадке.
  router.get('/tracks/:id/comments', (req, res) => {
    const item = data.sharedTracks.find((entry) => entry.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Трек не найден' });
    const comments = (item.comments || []).map((comment) => {
      const author = store.findUserById(comment.userId);
      return {
        ...comment,
        author: author ? publicUser(author) : { id: comment.userId, login: 'unknown', name: 'Участник' },
        mine: comment.userId === req.user.id
      };
    });
    res.json({ comments });
  });

  router.post('/tracks/:id/comments', (req, res) => {
    const item = data.sharedTracks.find((entry) => entry.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Трек не найден' });
    const text = cleanText(req.body && req.body.text, 500);
    if (!text) return res.status(400).json({ error: 'Введите комментарий' });
    if (!Array.isArray(item.comments)) item.comments = [];
    if (item.comments.length >= 500) item.comments.splice(0, item.comments.length - 500);
    const comment = { id: crypto.randomUUID(), userId: req.user.id, text, createdAt: Date.now() };
    item.comments.push(comment);
    socialStore.save();
    const author = store.findUserById(req.user.id);
    res.status(201).json({ comment: { ...comment, author: publicUser(author), mine: true } });
  });

  router.delete('/tracks/:id/comments/:commentId', (req, res) => {
    const item = data.sharedTracks.find((entry) => entry.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Трек не найден' });
    const comments = item.comments || [];
    const index = comments.findIndex((comment) => comment.id === req.params.commentId);
    if (index < 0) return res.status(404).json({ error: 'Комментарий не найден' });
    if (comments[index].userId !== req.user.id && !isOwner(req.user)) {
      return res.status(403).json({ error: 'Нет прав на удаление' });
    }
    comments.splice(index, 1);
    socialStore.save();
    res.json({ ok: true });
  });

  // Площадка общая для всех пользователей одного сервера.
  router.get('/tracks', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const m = moderation.dataOf(socialStore);
    const featuredId = m.featuredSharedId;
    const tracks = data.sharedTracks
      .slice()
      .sort((a, b) => {
        if (featuredId) {
          const aFeatured = a.id === featuredId ? 1 : 0;
          const bFeatured = b.id === featuredId ? 1 : 0;
          if (aFeatured !== bFeatured) return bFeatured - aFeatured;
        }
        return Number(b.createdAt || 0) - Number(a.createdAt || 0);
      })
      .map((item) => {
        const track = mapShared(item, req.user.id, store);
        if (!track) return null;
        track.featured = item.id === featuredId;
        track.banned = moderation.moderationFlag(m, track);
        return track;
      })
      .filter(Boolean)
      .filter((track) => !track.banned || isOwner(req.user));
    res.json({ tracks: tracks.slice(0, limit) });
  });

  router.post('/tracks', (req, res) => {
    const uploadId = String(req.body && req.body.uploadId || '');
    const ud = store.userData(req.user.id);
    const upload = (ud.uploads || []).find((track) => track.id === uploadId);
    if (!upload) return res.status(404).json({ error: 'Загрузка не найдена' });
    const audio = safeAudio(upload.audio);
    if (!audio || !fs.existsSync(path.join(dataDir, audio.slice(1)))) {
      return res.status(410).json({ error: 'Файл больше не доступен' });
    }
    const existing = data.sharedTracks.find((item) => item.ownerId === req.user.id && item.uploadId === uploadId);
    if (existing) return res.json({ track: mapShared(existing, req.user.id, store) });
    const item = {
      id: crypto.randomUUID(),
      ownerId: req.user.id,
      uploadId,
      createdAt: Date.now(),
      likedBy: [],
      track: {
        id: `shared:${uploadId}`,
        source: 'shared',
        sourceName: 'Площадка',
        title: cleanText(upload.title, 180) || 'Без названия',
        artist: cleanText(upload.artist, 160) || 'Неизвестный исполнитель',
        album: cleanText(upload.album, 160),
        cover: cleanText(upload.cover, 600),
        duration: Number(upload.duration) || 0,
        audio,
        page: '',
        playable: true
      }
    };
    data.sharedTracks.unshift(item);
    if (data.sharedTracks.length > MAX_SHARED) data.sharedTracks.length = MAX_SHARED;
    socialStore.save();
    res.status(201).json({ track: mapShared(item, req.user.id, store) });
  });

  router.post('/tracks/:id/like', (req, res) => {
    const item = data.sharedTracks.find((entry) => entry.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Трек не найден' });
    const likedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
    const index = likedBy.indexOf(req.user.id);
    let liked;
    if (index >= 0) {
      likedBy.splice(index, 1);
      liked = false;
    } else {
      likedBy.push(req.user.id);
      liked = true;
    }
    item.likedBy = likedBy;
    socialStore.save();
    res.json({ liked, likes: likedBy.length });
  });

  router.delete('/tracks/:id', (req, res) => {
    const index = data.sharedTracks.findIndex((entry) => entry.id === req.params.id);
    if (index < 0) return res.status(404).json({ error: 'Трек не найден' });
    if (data.sharedTracks[index].ownerId !== req.user.id && !isOwner(req.user)) {
      return res.status(403).json({ error: 'Удалять можно только свои публикации' });
    }
    data.sharedTracks.splice(index, 1);
    socialStore.save();
    res.json({ ok: true });
  });

  return router;
}

module.exports = { createSocialRouter, createSocialStore };
