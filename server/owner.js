'use strict';

const crypto = require('crypto');
const { hashPassword } = require('./util');

const OWNER_LOGIN = 'volna';
const DEFAULT_OWNER_PASSWORD = process.env.NOTHING_OWNER_PASSWORD || process.env.VOLNA_OWNER_PASSWORD || 'volnamusic54563';

function isOwner(user) {
  return Boolean(user && user.role === 'owner');
}

function ensureOwner(store) {
  let user = store.data.users.find((u) => String(u.login || '').toLowerCase() === OWNER_LOGIN);
  if (!user) {
    user = {
      id: crypto.randomUUID(),
      login: OWNER_LOGIN,
      name: 'Владелец Nothing',
      email: '',
      provider: 'local',
      pass: hashPassword(DEFAULT_OWNER_PASSWORD),
      role: 'owner',
      verified: true,
      createdAt: Date.now()
    };
    store.data.users.push(user);
    store.userData(user.id);
  } else {
    user.role = 'owner';
    user.verified = true;
    user.banned = false;
    if (!store.data.ownerSeeded) user.pass = hashPassword(DEFAULT_OWNER_PASSWORD);
  }
  store.data.ownerSeeded = true;
  store.save();
  return user;
}

function requireOwner(req, res, next) {
  if (!isOwner(req.user)) return res.status(403).json({ error: 'Только владелец площадки может это делать' });
  next();
}

module.exports = { OWNER_LOGIN, isOwner, ensureOwner, requireOwner };
