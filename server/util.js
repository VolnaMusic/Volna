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

async function fetchStream(url, options = {}) {
  const net = electronNet();
  const headers = {
    'user-agent': 'Nothing/1.1 (+local music app)',
    ...(options.headers || {})
  };
  const timeout = Number(options.timeout) || 0;
  const baseOpts = { ...options, headers };
  // electron.net.fetch may not support AbortSignal reliably; avoid passing it there.
  const netOpts = { ...baseOpts };
  const controller = timeout > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
  const nodeOpts = { ...baseOpts, signal: controller ? controller.signal : options.signal };
  try {
    if (net && typeof net.fetch === 'function') {
      try {
        const req = net.fetch(url, netOpts);
        if (timeout > 0) {
          return await Promise.race([
            req,
            new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error(`Timeout for ${url}`), { status: 0 })), timeout))
          ]);
        }
        return await req;
      } catch (err) {
        // fallback to node fetch if electron.net fails
      }
    }
    return await fetch(url, nodeOpts);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchJson(url, options = {}) {
  const timeout = options.timeout || 9000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetchStream(url, {
      ...options,
      signal: controller.signal,
      headers: {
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

function electronNet() {
  try {
    const electron = require('electron');
    if (electron && electron.net && typeof electron.net.fetch === 'function') return electron.net;
  } catch (err) {
    // Вне Electron используем обычный fetch
  }
  return null;
}

async function fetchExternal(url, options = {}) {
  const net = electronNet();
  const headers = {
    'user-agent': 'Nothing/1.1 (+local music app)',
    accept: 'application/json',
    ...(options.headers || {})
  };
  const doFetch = async () => {
    const res = await (net
      ? net.fetch(url, { method: options.method || 'GET', headers, redirect: 'follow' })
      : fetch(url, { method: options.method || 'GET', headers, redirect: 'follow' }));
    if (!res.ok) {
      const error = new Error(`HTTP ${res.status} for ${url}`);
      error.status = res.status;
      throw error;
    }
    const text = await res.text();
    return { ok: true, status: res.status, text, headers: res.headers };
  };
  const timeoutMs = Number(options.timeout) || 12000;
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`Timeout for ${url}`);
      error.status = 0;
      reject(error);
    }, timeoutMs);
  });
  try {
    const response = await Promise.race([doFetch(), timeoutPromise]);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchExternalJson(url, options = {}) {
  const response = await fetchExternal(url, options);
  try {
    return JSON.parse(response.text);
  } catch (err) {
    const error = new Error(`Invalid JSON for ${url}`);
    throw error;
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
  fetchExternal,
  fetchExternalJson,
  fetchJson,
  fetchStream,
  hashPassword,
  id,
  randomToken,
  sign,
  uid,
  verifyPassword
};
