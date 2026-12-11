'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { publicStats, publicUser } = require('./auth');

const ALLOWED_INTEGRATIONS = new Set([
  'youtubeApiKey',
  'yandexToken',
  'vkToken',
  'spotifyClientId',
  'spotifyClientSecret'
]);

const AUDIO_EXT = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac'
};

function cleanText(value, max = 200) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function cleanTrack(input) {
  if (!input || typeof input !== 'object') return null;
  const title = cleanText(input.title, 180);
  if (!title) return null;
  const track = {
    id: cleanText(input.id, 200) || `custom:${crypto.randomUUID()}`,
    source: cleanText(input.source, 30) || 'custom',
    sourceName: cleanText(input.sourceName, 40),
    title,
    artist: cleanText(input.artist, 160) || 'Неизвестный исполнитель',
    album: cleanText(input.album, 160),
    cover: cleanText(input.cover, 600),
    duration: Math.max(0, Math.min(24 * 3600, Number(input.duration) || 0)),
    audio: cleanText(input.audio, 1200),
    page: cleanText(input.page, 800),
    playable: input.playable !== false
  };
  return track;
}

function publicPlaylist(pl) {
  return {
    id: pl.id,
    name: pl.name,
    description: pl.description || '',
    cover: pl.cover || ((pl.tracks || [])[0] && (pl.tracks[0].cover || '')) || '',
    tracks: pl.tracks || [],
    createdAt: pl.createdAt,
    updatedAt: pl.updatedAt
  };
}

function createLibraryRouter({ store, dataDir }) {
  const router = express.Router();
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  router.get('/library', (req, res) => {
    const ud = store.userData(req.user.id);
    res.json({
      likes: Object.values(ud.likes).reverse(),
      playlists: ud.playlists.map(publicPlaylist),
      uploads: ud.uploads,
      history: ud.history.slice(0, 100),
      stats: publicStats(ud),
      settings: ud.settings
    });
  });

  router.get('/stats', (req, res) => {
    res.json(publicStats(store.userData(req.user.id)));
  });

  router.post('/likes', (req, res) => {
    const ud = store.userData(req.user.id);
    const track = cleanTrack(req.body && req.body.track);
    if (!track) return res.status(400).json({ error: 'Некорректный трек' });
    if (ud.likes[track.id]) {
      delete ud.likes[track.id];
      store.save();
      return res.json({ liked: false });
    }
    ud.likes[track.id] = { ...track, likedAt: Date.now() };
    store.save();
    res.json({ liked: true, track });
  });

  router.post('/history', (req, res) => {
    const ud = store.userData(req.user.id);
    const track = cleanTrack(req.body && req.body.track);
    if (!track) return res.status(400).json({ error: 'Некорректный трек' });
    const seconds = Math.max(0, Math.min(3600, Number(req.body && req.body.seconds) || 0));
    ud.history = [{ track, at: Date.now(), seconds }, ...(ud.history || [])].slice(0, 500);
    ud.stats.plays = (ud.stats.plays || 0) + 1;
    ud.stats.seconds = (ud.stats.seconds || 0) + Math.round(seconds);
    store.save();
    res.json({ ok: true });
  });

  router.get('/playlists', (req, res) => {
    const ud = store.userData(req.user.id);
    res.json({ playlists: ud.playlists.map(publicPlaylist) });
  });

  router.post('/playlists', (req, res) => {
    const ud = store.userData(req.user.id);
    const name = cleanText(req.body && req.body.name, 80);
    if (!name) return res.status(400).json({ error: 'Введите название плейлиста' });
    const playlist = {
      id: crypto.randomUUID(),
      name,
      description: cleanText(req.body && req.body.description, 300),
      cover: '',
      tracks: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    ud.playlists.unshift(playlist);
    store.save();
    res.json({ playlist: publicPlaylist(playlist) });
  });

  router.post('/playlists/import', (req, res) => {
    const ud = store.userData(req.user.id);
    const name = cleanText(req.body && req.body.name, 80) || 'Импортированный плейлист';
    const description = cleanText(req.body && req.body.description, 300);
    const seen = new Set();
    const tracks = (Array.isArray(req.body && req.body.tracks) ? req.body.tracks : [])
      .map(cleanTrack)
      .filter((track) => {
        if (!track || seen.has(track.id)) return false;
        seen.add(track.id);
        return true;
      })
      .slice(0, 1000);
    const playlist = {
      id: crypto.randomUUID(),
      name,
      description,
      cover: '',
      tracks,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    ud.playlists.unshift(playlist);
    store.save();
    res.json({ playlist: publicPlaylist(playlist) });
  });

  router.post('/playlists/:id/duplicate', (req, res) => {
    const ud = store.userData(req.user.id);
    const source = ud.playlists.find((p) => p.id === req.params.id);
    if (!source) return res.status(404).json({ error: 'Плейлист не найден' });
    const copy = {
      id: crypto.randomUUID(),
      name: `${source.name} (копия)`.slice(0, 80),
      description: source.description || '',
      cover: source.cover || '',
      tracks: source.tracks.map((track) => ({ ...track })),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    const at = ud.playlists.findIndex((p) => p.id === source.id);
    ud.playlists.splice(at + 1, 0, copy);
    store.save();
    res.json({ playlist: publicPlaylist(copy) });
  });

  router.post('/playlists/merge', (req, res) => {
    const ud = store.userData(req.user.id);
    const ids = Array.isArray(req.body && req.body.ids) ? [...new Set(req.body.ids.map(String))] : [];
    const sources = ids.map((id) => ud.playlists.find((p) => p.id === id)).filter(Boolean);
    if (sources.length < 2) return res.status(400).json({ error: 'Выберите минимум два плейлиста' });
    const name = cleanText(req.body && req.body.name, 80) || `Общий плейлист`;
    const seen = new Set();
    const tracks = [];
    for (const playlist of sources) {
      for (const track of playlist.tracks || []) {
        const key = track && track.id;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        tracks.push({ ...track });
      }
    }
    const merged = {
      id: crypto.randomUUID(),
      name,
      description: `Объединено из ${sources.length} плейлистов Nothing`,
      cover: '',
      tracks,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    ud.playlists.unshift(merged);
    store.save();
    res.json({ playlist: publicPlaylist(merged), mergedFrom: sources.length });
  });

  router.patch('/playlists/:id', (req, res) => {
    const ud = store.userData(req.user.id);
    const playlist = ud.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Плейлист не найден' });
    if (typeof req.body.name === 'string') {
      const name = cleanText(req.body.name, 80);
      if (name) playlist.name = name;
    }
    if (typeof req.body.description === 'string') {
      playlist.description = cleanText(req.body.description, 300);
    }
    if (typeof req.body.cover === 'string') playlist.cover = cleanText(req.body.cover, 600);
    playlist.updatedAt = Date.now();
    store.save();
    res.json({ playlist: publicPlaylist(playlist) });
  });

  router.delete('/playlists/:id', (req, res) => {
    const ud = store.userData(req.user.id);
    const before = ud.playlists.length;
    ud.playlists = ud.playlists.filter((p) => p.id !== req.params.id);
    store.save();
    res.json({ ok: ud.playlists.length !== before });
  });

  router.post('/playlists/:id/tracks', (req, res) => {
    const ud = store.userData(req.user.id);
    const playlist = ud.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Плейлист не найден' });
    const track = cleanTrack(req.body && req.body.track);
    if (!track) return res.status(400).json({ error: 'Некорректный трек' });
    const exists = playlist.tracks.findIndex((t) => t.id === track.id);
    if (exists >= 0) playlist.tracks.splice(exists, 1);
    const atStart = ud.settings && ud.settings.playlistPosition === 'start';
    if (atStart) playlist.tracks.unshift(track);
    else playlist.tracks.push(track);
    playlist.updatedAt = Date.now();
    store.save();
    res.json({ playlist: publicPlaylist(playlist), moved: exists >= 0 });
  });

  router.delete('/playlists/:id/tracks/:trackId', (req, res) => {
    const ud = store.userData(req.user.id);
    const playlist = ud.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Плейлист не найден' });
    playlist.tracks = playlist.tracks.filter((t) => t.id !== req.params.trackId);
    playlist.updatedAt = Date.now();
    store.save();
    res.json({ playlist: publicPlaylist(playlist) });
  });

  router.post('/playlists/:id/tracks/remove', (req, res) => {
    const ud = store.userData(req.user.id);
    const playlist = ud.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Плейлист не найден' });
    const ids = new Set((Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map(String));
    if (!ids.size) return res.status(400).json({ error: 'Не выбраны треки' });
    const before = playlist.tracks.length;
    playlist.tracks = playlist.tracks.filter((track) => !ids.has(String(track.id)));
    playlist.updatedAt = Date.now();
    store.save();
    res.json({ playlist: publicPlaylist(playlist), removed: before - playlist.tracks.length });
  });

  router.delete('/history', (req, res) => {
    const ud = store.userData(req.user.id);
    const before = (ud.history || []).length;
    ud.history = [];
    store.save();
    res.json({ ok: true, removed: before });
  });

  router.get('/account/export', (req, res) => {
    const ud = store.userData(req.user.id);
    const payload = {
      app: 'Nothing',
      type: 'account-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      user: {
        login: req.user.login,
        username: req.user.username || '',
        name: req.user.name || '',
        bio: req.user.bio || '',
        status: req.user.status || '',
        gender: req.user.gender || '',
        birthDate: req.user.birthDate || '',
        avatar: req.user.avatar || ''
      },
      likes: Object.values(ud.likes || {}),
      playlists: ud.playlists.map(publicPlaylist),
      uploads: (ud.uploads || []).map((track) => ({ ...track })),
      history: (ud.history || []).slice(0, 100),
      settings: ud.settings || {},
      stats: ud.stats || {}
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nothing-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  router.post('/playlists/:id/reorder', (req, res) => {
    const ud = store.userData(req.user.id);
    const playlist = ud.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Плейлист не найден' });
    const from = Number(req.body && req.body.from);
    const to = Number(req.body && req.body.to);
    if (!Number.isInteger(from) || !Number.isInteger(to)) return res.status(400).json({ error: 'Некорректные индексы' });
    if (from < 0 || from >= playlist.tracks.length || to < 0 || to >= playlist.tracks.length) {
      return res.status(400).json({ error: 'Индекс вне диапазона' });
    }
    const [moved] = playlist.tracks.splice(from, 1);
    playlist.tracks.splice(to, 0, moved);
    playlist.updatedAt = Date.now();
    store.save();
    res.json({ playlist: publicPlaylist(playlist) });
  });

  router.patch('/settings', (req, res) => {
    const ud = store.userData(req.user.id);
    const patch = req.body && req.body.settings;
    if (!patch || typeof patch !== 'object') return res.status(400).json({ error: 'Нет настроек' });
    const allowed = [
      'theme',
      'font',
      'background',
      'backgroundUrl',
      'blur',
      'panelOpacity',
      'playlistPosition',
      'reducedMotion',
      'bassBoost',
      'eqPreset',
      'reverb',
      'karaoke',
      'volume',
      'ratePreset',
      'proxyStreams',
      'bandcampUseProxy',
      'bandcampProxyUrl',
      'yandexUseProxy',
      'yandexProxyUrl',
      'autoProxy',
      'vkBridgeUrl',
      'amoled',
      'gradientFrom',
      'gradientTo',
      'backgroundVideoUrl',
      'funMode',
      'language'
    ];
    for (const key of allowed) {
      if (key in patch) ud.settings[key] = patch[key];
    }
    store.save();
    res.json({ settings: ud.settings });
  });

  router.get('/integrations', (req, res) => {
    const ud = store.userData(req.user.id);
    const out = {};
    for (const key of ALLOWED_INTEGRATIONS) {
      const value = ud.integrations[key] || '';
      out[key] = value ? { set: true, hint: `${String(value).slice(0, 4)}••••${String(value).slice(-3)}` } : { set: false, hint: '' };
    }
    res.json({ integrations: out });
  });

  router.put('/integrations', (req, res) => {
    const ud = store.userData(req.user.id);
    const updates = req.body && req.body.integrations;
    if (!updates || typeof updates !== 'object') return res.status(400).json({ error: 'Нет данных' });
    for (const [key, value] of Object.entries(updates)) {
      if (!ALLOWED_INTEGRATIONS.has(key)) continue;
      if (value === null || value === '') delete ud.integrations[key];
      else if (typeof value === 'string') ud.integrations[key] = value.trim().slice(0, 400);
    }
    store.save();
    res.json({ ok: true });
  });

  router.patch('/account', (req, res) => {
    const user = req.user;
    const patch = req.body || {};
    if (typeof patch.name === 'string') {
      const name = cleanText(patch.name, 60);
      if (name) user.name = name;
    }
    if (typeof patch.status === 'string') user.status = cleanText(patch.status, 160);
    if (typeof patch.bio === 'string') user.bio = cleanText(patch.bio, 600);
    if (typeof patch.avatar === 'string') user.avatar = cleanText(patch.avatar, 600);
    if (typeof patch.birthDate === 'string') {
      const birthDate = patch.birthDate.trim();
      if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
        return res.status(400).json({ error: 'Дата рождения должна быть в формате ГГГГ-ММ-ДД' });
      }
      user.birthDate = birthDate;
    }
    if (typeof patch.gender === 'string') {
      const gender = patch.gender.trim();
      if (gender && !['male', 'female', 'other'].includes(gender)) {
        return res.status(400).json({ error: 'Неизвестный гендер' });
      }
      user.gender = gender;
    }
    if (typeof patch.username === 'string' || typeof patch.nickname === 'string') {
      const raw = String(patch.username || patch.nickname || '').trim().toLowerCase();
      if (raw && !/^[a-z0-9_.-]{3,24}$/.test(raw)) {
        return res.status(400).json({ error: 'Юзернейм: 3–24 символа, латиница, цифры, _ . -' });
      }
      if (raw && store.data.users.some((other) => other.id !== user.id && String(other.username || other.login).toLowerCase() === raw)) {
        return res.status(409).json({ error: 'Этот юзернейм уже занят' });
      }
      user.username = raw || user.username || user.login;
    }
    store.save();
    res.json({ user: publicUser(user) });
  });

  router.post('/account/verification/request', (req, res) => {
    const user = req.user;
    if (user.verificationStatus === 'pending') {
      return res.status(409).json({ error: 'Заявка уже отправлена и ждёт модерации' });
    }
    if (!user.bio || !user.birthDate || !user.gender) {
      return res.status(400).json({ error: 'Заполните описание, дату рождения и гендер перед отправкой' });
    }
    const type = req.body && req.body.type === 'moderation' ? 'moderation' : 'verification';
    user.verificationStatus = 'pending';
    user.verificationRequestType = type;
    user.verificationRequestedAt = Date.now();
    user.verificationNote = cleanText(req.body && req.body.note, 240);
    user.moderationNote = '';
    user.moderationVerified = false;
    store.save();
    res.json({ user: publicUser(user) });
  });

  router.post('/account/verification/cancel', (req, res) => {
    const user = req.user;
    if (user.verificationStatus !== 'pending') return res.status(400).json({ error: 'Активных заявок нет' });
    user.verificationStatus = 'none';
    user.verificationRequestedAt = 0;
    user.verificationNote = '';
    store.save();
    res.json({ user: publicUser(user) });
  });

  router.post('/account/password', (req, res) => {
    const { verifyPassword, hashPassword } = require('./util');
    const current = String((req.body && req.body.current) || '');
    const next = String((req.body && req.body.next) || '');
    if ((req.user.provider === 'google' || req.user.provider === 'github') && !req.user.pass) {
      return res.status(400).json({ error: 'Этот аккаунт использует вход через OAuth и не имеет локального пароля' });
    }
    if (!verifyPassword(current, req.user.pass)) return res.status(403).json({ error: 'Текущий пароль неверен' });
    if (next.length < 6) return res.status(400).json({ error: 'Новый пароль слишком короткий' });
    req.user.pass = hashPassword(next);
    store.save();
    res.json({ ok: true });
  });

  router.delete('/account', (req, res) => {
    if (req.user.role === 'owner') {
      return res.status(400).json({ error: 'Аккаунт владельца нельзя удалить' });
    }
    store.data.users = store.data.users.filter((u) => u.id !== req.user.id);
    delete store.data.userData[req.user.id];
    for (const [token, session] of Object.entries(store.data.sessions)) {
      if (session.userId === req.user.id) delete store.data.sessions[token];
    }
    store.save();
    res.json({ ok: true });
  });

  router.post('/tracks/upload', (req, res) => {
    const ud = store.userData(req.user.id);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Пустой файл' });
    }
    const type = String(req.headers['x-file-type'] || 'audio/mpeg').split(';')[0];
    const ext = AUDIO_EXT[type] || 'mp3';
    const fileName = `${crypto.randomUUID()}.${ext}`;
    const filePath = path.join(uploadsDir, fileName);
    fs.writeFileSync(filePath, req.body);
    const title = cleanText(decodeURIComponent(String(req.headers['x-title'] || 'Трек')), 180);
    const artist = cleanText(decodeURIComponent(String(req.headers['x-artist'] || 'Мой загруз')), 160);
    const album = cleanText(decodeURIComponent(String(req.headers['x-album'] || '')), 160);
    const duration = Math.min(24 * 3600, Number(req.headers['x-duration']) || 0);
    let cover = '';
    try {
      cover = decodeURIComponent(String(req.headers['x-cover'] || '')).slice(0, 600);
      if (!/^https?:\/\//.test(cover)) cover = '';
    } catch {
      cover = '';
    }
    const track = {
      id: `local:${crypto.randomUUID()}`,
      source: 'local',
      sourceName: 'Загрузки',
      title,
      artist,
      album,
      cover,
      duration,
      audio: `/uploads/${fileName}`,
      page: '',
      playable: true,
      size: req.body.length,
      addedAt: Date.now()
    };
    ud.uploads.unshift(track);
    store.save();
    res.json({ track });
  });

  router.delete('/tracks/:id', (req, res) => {
    const ud = store.userData(req.user.id);
    const track = ud.uploads.find((t) => t.id === req.params.id);
    if (!track) return res.status(404).json({ error: 'Трек не найден' });
    ud.uploads = ud.uploads.filter((t) => t.id !== track.id);
    if (track.audio && track.audio.startsWith('/uploads/')) {
      const filePath = path.join(uploadsDir, path.basename(track.audio));
      fs.promises.unlink(filePath).catch(() => {});
    }
    store.save();
    res.json({ ok: true });
  });

  return router;
}

module.exports = { createLibraryRouter, uploadsDirFor: (dataDir) => path.join(dataDir, 'uploads') };
