'use strict';

const fs = require('fs');
const path = require('path');
const { randomToken } = require('./util');
const { readEncrypted, writeEncrypted } = require('./crypto-store');

function emptyData() {
  return {
    version: 1,
    secret: randomToken(32),
    users: [],
    sessions: {},
    userData: {},
    createdAt: Date.now()
  };
}

class Store {
  constructor(file, key) {
    this.file = file;
    this.key = key;
    this.data = emptyData();
    this._timer = null;
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = readEncrypted(this.file, this.key);
        this.data = { ...emptyData(), ...raw };
        if (!this.data.secret) this.data.secret = randomToken(32);
        if (!Array.isArray(this.data.users)) this.data.users = [];
        if (!this.data.sessions || typeof this.data.sessions !== 'object') this.data.sessions = {};
        if (!this.data.userData || typeof this.data.userData !== 'object') this.data.userData = {};
      }
    } catch (err) {
      console.error('[store] Не удалось прочитать базу:', err.message);
    }
  }

  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.flush();
    }, 150);
  }

  flush() {
    try {
      writeEncrypted(this.file, this.data, this.key);
    } catch (err) {
      console.error('[store] Не удалось сохранить базу:', err.message);
    }
  }

  findUserByLogin(login) {
    const needle = String(login || '').trim().toLowerCase();
    return this.data.users.find(
      (u) => u.login.toLowerCase() === needle || (u.email && u.email.toLowerCase() === needle)
    );
  }

  findUserById(userId) {
    return this.data.users.find((u) => u.id === userId);
  }

  userData(userId) {
    if (!this.data.userData[userId]) {
      this.data.userData[userId] = {
        likes: {},
        playlists: [],
        history: [],
        uploads: [],
        settings: {},
        integrations: {},
        stats: { plays: 0, seconds: 0 }
      };
    }
    const ud = this.data.userData[userId];
    ud.likes = ud.likes || {};
    ud.playlists = ud.playlists || [];
    ud.history = ud.history || [];
    ud.uploads = ud.uploads || [];
    ud.settings = ud.settings || {};
    ud.integrations = ud.integrations || {};
    ud.stats = ud.stats || { plays: 0, seconds: 0 };
    return ud;
  }
}

module.exports = { Store };
