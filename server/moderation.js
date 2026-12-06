'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { publicUser } = require('./auth');
const { isOwner, requireOwner } = require('./owner');

const MAX_AUDIT = 80;
const MAX_BANS = 1000;

function emptyModeration() {
  return {
    revision: 0,
    bannedTracks: [],
    bannedArtists: [],
    bannedUsers: [],
    announcement: '',
    featuredSharedId: '',
    audit: []
  };
}

function dataOf(socialStore) {
  const data = socialStore.data;
  if (!data.moderation || typeof data.moderation !== 'object') data.moderation = emptyModeration();
  const mod = data.moderation;
  const base = emptyModeration();
  for (const key of Object.keys(base)) {
    if (mod[key] === undefined) mod[key] = base[key];
  }
  for (const key of ['bannedTracks', 'bannedArtists', 'bannedUsers', 'audit']) {
    if (!Array.isArray(mod[key])) mod[key] = [];
  }
  return mod;
}

function normalize(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

function trackKey(track) {
  return `${normalize(track && track.title)}::${normalize(track && track.artist)}`;
}

function cleanText(value, max = 200) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function isBannedTrack(mod, track) {
  if (!track) return false;
  const id = String(track.id || '');
  const key = trackKey(track);
  return mod.bannedTracks.some((item) => {
    if (!item) return false;
    if (item.trackId && id && item.trackId === id) return true;
    return key !== '::' && trackKey(item) === key;
  });
}

function isBannedArtist(mod, artist) {
  const name = normalize(artist);
  if (!name) return false;
  return mod.bannedArtists.some((item) => item && normalize(item.normalized || item.name) === name);
}

function moderationFlag(mod, track) {
  return isBannedTrack(mod, track) || isBannedArtist(mod, track && track.artist);
}

function visibleTracks(tracks, mod, viewer) {
  const owner = isOwner(viewer);
  const out = [];
  for (const track of tracks || []) {
    const banned = moderationFlag(mod, track);
    if (banned && !owner) continue;
    out.push(banned ? { ...track, banned: true } : track);
  }
  return out;
}

function visibleSections(sections, mod, viewer) {
  return (sections || []).map((section) => ({ ...section, tracks: visibleTracks(section.tracks, mod, viewer) }));
}

function publicConfig(socialStore) {
  const mod = dataOf(socialStore);
  return { announcement: mod.announcement || '', featuredSharedId: mod.featuredSharedId || '' };
}

function logAction(mod, socialStore, action, detail, actor) {
  mod.revision = (Number(mod.revision) || 0) + 1;
  mod.audit.unshift({
    id: crypto.randomUUID(),
    action: cleanText(action, 60),
    detail: cleanText(detail, 240),
    actorId: actor && actor.id,
    actorLogin: actor && actor.login,
    createdAt: Date.now()
  });
  if (mod.audit.length > MAX_AUDIT) mod.audit.length = MAX_AUDIT;
  socialStore.save();
}

function mapSharedBrief(item, store, mod) {
  if (!item || !item.track) return null;
  const owner = store.findUserById(item.ownerId);
  return {
    id: `shared:${item.id}`,
    sharedId: item.id,
    title: item.track.title || 'Без названия',
    artist: item.track.artist || 'Неизвестный исполнитель',
    cover: item.track.cover || '',
    createdAt: item.createdAt,
    owner: owner ? publicUser(owner) : { id: item.ownerId, login: 'unknown', name: 'Участник' },
    ownerName: owner ? owner.name || owner.login : 'Участник',
    banned: moderationFlag(mod, item.track),
    featured: mod.featuredSharedId === item.id
  };
}

function createModerationRouter({ store, socialStore, dataDir }) {
  const router = express.Router();
  const data = socialStore.data;

  const mod = () => dataOf(socialStore);
  const save = () => socialStore.save();

  router.use(requireOwner);

  router.get('/overview', (req, res) => {
    const m = mod();
    let uploadCount = 0;
    const uploads = [];
    for (const user of store.data.users) {
      const ud = store.userData(user.id);
      uploadCount += (ud.uploads || []).length;
      for (const track of ud.uploads || []) {
        uploads.push({
          userId: user.id,
          login: user.login,
          trackId: track.id,
          title: track.title || 'Без названия',
          artist: track.artist || 'Неизвестный исполнитель'
        });
      }
    }
    res.json({
      stats: {
        users: store.data.users.length,
        messages: (data.messages || []).length,
        shared: (data.sharedTracks || []).length,
        uploads: uploadCount,
        bannedUsers: m.bannedUsers.length,
        bannedTracks: m.bannedTracks.length,
        bannedArtists: m.bannedArtists.length,
        verificationRequests: store.data.users.filter((user) => user.verificationStatus === 'pending').length,
        revision: m.revision || 0
      },
      announcement: m.announcement || '',
      featuredSharedId: m.featuredSharedId || '',
      bannedTracks: m.bannedTracks.slice().reverse(),
      bannedArtists: m.bannedArtists.slice().reverse(),
      bannedUsers: m.bannedUsers.slice().reverse(),
      users: store.data.users.map((user) => ({
        ...publicUser(user),
        banned: m.bannedUsers.some((entry) => entry.userId === user.id)
      })).sort((a, b) => String(a.login).localeCompare(String(b.login), 'ru')),
      sharedTracks: (data.sharedTracks || []).slice().reverse().map((item) => mapSharedBrief(item, store, m)).filter(Boolean),
      uploads: uploads.slice(-100).reverse(),
      audit: m.audit.slice(0, 40)
    });
  });

  router.post('/tracks/ban', (req, res) => {
    const m = mod();
    const track = {
      id: cleanText(req.body && req.body.id, 200),
      title: cleanText(req.body && req.body.title, 180),
      artist: cleanText(req.body && req.body.artist, 160),
      note: cleanText(req.body && req.body.note, 160)
    };
    if (!track.title && !track.id) return res.status(400).json({ error: 'Укажите название трека' });
    const exists = m.bannedTracks.some((item) =>
      (track.id && item.trackId === track.id) || (trackKey(item) === trackKey(track) && track.title)
    );
    if (exists) return res.status(409).json({ error: 'Этот трек уже в списке запрета' });
    const entry = {
      id: crypto.randomUUID(),
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      note: track.note,
      createdAt: Date.now()
    };
    m.bannedTracks.push(entry);
    if (m.bannedTracks.length > MAX_BANS) m.bannedTracks.shift();
    logAction(m, socialStore, 'ban:track', `${entry.title}${entry.artist ? ' — ' + entry.artist : ''}`, req.user);
    res.status(201).json({ entry });
  });

  router.delete('/tracks/:id', (req, res) => {
    const m = mod();
    const before = m.bannedTracks.length;
    m.bannedTracks = m.bannedTracks.filter((item) => item.id !== req.params.id);
    if (m.bannedTracks.length === before) return res.status(404).json({ error: 'Запрет не найден' });
    logAction(m, socialStore, 'unban:track', req.params.id, req.user);
    res.json({ ok: true });
  });

  router.post('/artists/ban', (req, res) => {
    const m = mod();
    const name = cleanText(req.body && req.body.name, 160);
    if (!name) return res.status(400).json({ error: 'Введите имя исполнителя' });
    const normalized = normalize(name);
    if (m.bannedArtists.some((item) => normalize(item.normalized || item.name) === normalized)) {
      return res.status(409).json({ error: 'Этот исполнитель уже запрещён' });
    }
    const entry = { id: crypto.randomUUID(), name, normalized, createdAt: Date.now() };
    m.bannedArtists.push(entry);
    if (m.bannedArtists.length > MAX_BANS) m.bannedArtists.shift();
    logAction(m, socialStore, 'ban:artist', name, req.user);
    res.status(201).json({ entry });
  });

  router.delete('/artists/:id', (req, res) => {
    const m = mod();
    const before = m.bannedArtists.length;
    m.bannedArtists = m.bannedArtists.filter((item) => item.id !== req.params.id);
    if (m.bannedArtists.length === before) return res.status(404).json({ error: 'Запрет не найден' });
    logAction(m, socialStore, 'unban:artist', req.params.id, req.user);
    res.json({ ok: true });
  });

  router.post('/users/ban', (req, res) => {
    const m = mod();
    const raw = String((req.body && (req.body.userId || req.body.nickname)) || '').trim();
    const target = store.findUserById(raw) || store.findUserByLogin(raw);
    if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
    if (isOwner(target)) return res.status(400).json({ error: 'Владельца нельзя заблокировать' });
    if (m.bannedUsers.some((entry) => entry.userId === target.id)) {
      return res.status(409).json({ error: 'Пользователь уже заблокирован' });
    }
    const entry = { id: crypto.randomUUID(), userId: target.id, login: target.login, createdAt: Date.now() };
    m.bannedUsers.push(entry);
    // Блокировка должна действовать сразу: входа по паролю, OAuth и уже выданные сессии.
    target.banned = true;
    store.save();
    logAction(m, socialStore, 'ban:user', `@${target.login}`, req.user);
    res.status(201).json({ entry });
  });

  router.delete('/users/:id', (req, res) => {
    const m = mod();
    const before = m.bannedUsers.length;
    m.bannedUsers = m.bannedUsers.filter((entry) => entry.userId !== req.params.id);
    if (m.bannedUsers.length === before) return res.status(404).json({ error: 'Блокировка не найдена' });
    const target = store.findUserById(req.params.id);
    if (target && !isOwner(target)) {
      target.banned = false;
      store.save();
    }
    logAction(m, socialStore, 'unban:user', req.params.id, req.user);
    res.json({ ok: true });
  });

  router.post('/users/:id/verify', (req, res) => {
    const target = store.findUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
    const verified = req.body && req.body.verified === undefined ? true : Boolean(req.body.verified);
    if (isOwner(target) && !verified) return res.status(400).json({ error: 'У владельца нельзя убрать верификацию' });
    target.verified = verified;
    target.ownerVerified = verified;
    target.verificationReviewedAt = Date.now();
    store.save();
    const m = mod();
    logAction(m, socialStore, verified ? 'verify:owner' : 'unverify:owner', `@${target.login}`, req.user);
    res.json({ user: publicUser(target) });
  });

  router.get('/verifications', (req, res) => {
    const priority = { pending: 0, approved: 1, rejected: 2, none: 3, owner: 4 };
    const requests = store.data.users
      .filter((user) => user.verificationStatus && user.verificationStatus !== 'none')
      .sort((a, b) => {
        const delta = (priority[a.verificationStatus] ?? 9) - (priority[b.verificationStatus] ?? 9);
        if (delta) return delta;
        return Number(b.verificationRequestedAt || 0) - Number(a.verificationRequestedAt || 0);
      })
      .map((user) => ({
        ...publicUser(user),
        requestedAt: user.verificationRequestedAt || 0,
        reviewedAt: user.verificationReviewedAt || 0,
        note: user.verificationNote || '',
        moderationNote: user.moderationNote || '',
        type: user.verificationRequestType || 'verification'
      }));
    res.json({ requests });
  });

  router.post('/verifications/:id/:decision', (req, res) => {
    const target = store.findUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
    const decision = String(req.params.decision || '');
    if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Неизвестное решение' });
    if (!target.verificationStatus || ['none', 'owner'].includes(target.verificationStatus)) {
      return res.status(400).json({ error: 'Активной заявки у пользователя нет' });
    }
    const approve = decision === 'approve';
    const note = cleanText(req.body && req.body.note, 240);
    target.moderationVerified = approve;
    target.verificationStatus = approve ? 'approved' : 'rejected';
    target.verificationReviewedAt = Date.now();
    target.moderationNote = note;
    if (approve) {
      target.verificationNote = '';
      target.verificationRequestedAt = 0;
    }
    store.save();
    const m = mod();
    logAction(
      m,
      socialStore,
      approve ? 'verify:moderation' : 'reject:moderation',
      `@${target.login}${note ? ` — ${note}` : ''}`,
      req.user
    );
    res.json({ user: publicUser(target) });
  });

  router.put('/announcement', (req, res) => {
    const m = mod();
    m.announcement = cleanText(req.body && req.body.text, 500);
    logAction(m, socialStore, 'announcement', m.announcement || 'баннер убран', req.user);
    res.json({ announcement: m.announcement });
  });

  router.put('/feature', (req, res) => {
    const m = mod();
    const sharedId = cleanText(req.body && req.body.sharedId, 100);
    if (sharedId && !(data.sharedTracks || []).some((item) => item.id === sharedId)) {
      return res.status(404).json({ error: 'Публикация не найдена' });
    }
    m.featuredSharedId = sharedId;
    logAction(m, socialStore, 'feature', sharedId || 'закреп снят', req.user);
    res.json({ featuredSharedId: m.featuredSharedId });
  });

  router.delete('/uploads/:userId/:trackId', (req, res) => {
    const user = store.findUserById(req.params.userId);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    const ud = store.userData(user.id);
    const track = (ud.uploads || []).find((item) => item.id === req.params.trackId);
    if (!track) return res.status(404).json({ error: 'Загрузка не найдена' });
    ud.uploads = ud.uploads.filter((item) => item.id !== track.id);
    if (track.audio && track.audio.startsWith('/uploads/')) {
      const filePath = path.join(dataDir, 'uploads', path.basename(track.audio));
      fs.promises.unlink(filePath).catch(() => {});
    }
    store.save();
    for (const item of data.sharedTracks || []) {
      if (item.uploadId === track.id) item.removed = true;
    }
    const m = mod();
    data.sharedTracks = (data.sharedTracks || []).filter((item) => !item.removed);
    logAction(m, socialStore, 'delete:upload', `${track.title || 'Трек'} @${user.login}`, req.user);
    res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createModerationRouter,
  dataOf,
  emptyModeration,
  isBannedArtist,
  isBannedTrack,
  moderationFlag,
  normalize,
  publicConfig,
  visibleSections,
  visibleTracks
};
