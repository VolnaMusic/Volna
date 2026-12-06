'use strict';

const crypto = require('crypto');

const cache = new Map();
const MAX_CACHE_ITEMS = 600;

function now() {
  return Date.now();
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < now()) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value, ttlMs) {
  if (cache.size >= MAX_CACHE_ITEMS) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(key, { value, expires: now() + ttlMs });
}

async function cached(key, ttlMs, producer) {
  const hit = cacheGet(key);
  if (hit !== null) return hit;
  const value = await producer();
  cacheSet(key, value, ttlMs);
  return value;
}

async function fetchJson(url, options = {}) {
  const timeout = options.timeout || 9000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'user-agent': 'Volna/1.0 (+local music app)',
        accept: 'application/json',
        ...(options.headers || {})
      }
    });
    if (!res.ok) {
      const error = new Error(`HTTP ${res.status} for ${url}`);
      error.status = res.status;
      throw error;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function id(prefix = '') {
  return prefix + crypto.randomBytes(9).toString('hex');
}

function uid() {
  return crypto.randomUUID();
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sign(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, stored) {
  if (!stored || !stored.salt || !stored.hash) return false;
  try {
    const hash = crypto.scryptSync(password, stored.salt, 64);
    const expected = Buffer.from(stored.hash, 'hex');
    return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
  } catch {
    return false;
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  cached,
  cacheGet,
  cacheSet,
  clamp,
  escapeHtml,
  fetchJson,
  hashPassword,
  id,
  randomToken,
  sign,
  uid,
  verifyPassword
};
