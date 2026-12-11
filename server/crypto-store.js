'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAGIC = Buffer.from('VOLNAENC1', 'ascii');
const KEY_NAME = '.nothing-key';
const LEGACY_KEY_NAME = '.volna-key';

function keyPathFor(dataDir, name = KEY_NAME) {
  return path.join(dataDir, name);
}

function ensureDataKey(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = keyPathFor(dataDir);
  try {
    const existing = fs.readFileSync(file);
    if (existing.length === 32) return existing;
  } catch {
    // ключ ещё не создан
  }
  // Переносим ключ от прежней сборки Volna, не теряя доступ к её базам.
  const legacyFile = keyPathFor(dataDir, LEGACY_KEY_NAME);
  try {
    const legacy = fs.readFileSync(legacyFile);
    if (legacy.length === 32) {
      try {
        fs.renameSync(legacyFile, file);
      } catch {
        fs.writeFileSync(file, legacy, { mode: 0o600 });
      }
      return legacy;
    }
  } catch {
    // старого ключа нет
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key, { mode: 0o600 });
  return key;
}

function encryptJson(value, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(value), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted]);
}

function decryptJson(buffer, key) {
  const raw = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (raw.subarray(0, MAGIC.length).equals(MAGIC)) {
    const offset = MAGIC.length;
    const iv = raw.subarray(offset, offset + 12);
    const tag = raw.subarray(offset + 12, offset + 28);
    const body = raw.subarray(offset + 28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'));
  }
  // Совместимость с базами, созданными до включения шифрования.
  return JSON.parse(raw.toString('utf8'));
}

function readEncrypted(file, key) {
  return decryptJson(fs.readFileSync(file), key);
}

function writeEncrypted(file, value, key) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, encryptJson(value, key), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = { ensureDataKey, encryptJson, decryptJson, readEncrypted, writeEncrypted, KEY_NAME, LEGACY_KEY_NAME, MAGIC };
