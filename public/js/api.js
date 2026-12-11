const TOKEN_KEY = 'nothing.token';

class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// Ask image CDNs for a thumbnail instead of a 1000×1000 original.
// Deezer and Apple serve the same artwork at predictable size paths, so the
// app can keep full-size art for the player and use light files everywhere else.
function sizedCover(url, size) {
  const target = Math.max(120, Math.min(1400, Math.round(Number(size) || 1000)));
  if (target >= 1000) return url;
  try {
    const { hostname } = new URL(url);
    if (hostname.endsWith('dzcdn.net')) {
      return url.replace(/\/\d+x\d+-/, `/${target}x${target}-`);
    }
    if (hostname.endsWith('mzstatic.com')) {
      return url.replace(/\/(\d+)x(\d+)bb\.(jpe?g|png|webp)$/i, `/${target}x${target}bb.$3`);
    }
  } catch {
    // Keep the original URL when it cannot be parsed.
  }
  return url;
}

const api = {
  token: localStorage.getItem(TOKEN_KEY) || '',

  setToken(token) {
    this.token = token || '';
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  },

  async request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (api.token) headers.authorization = `Bearer ${api.token}`;
    let body;
    if (options.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.json);
    } else {
      body = options.body;
    }
    let response;
    try {
      response = await fetch(`/api${path}`, {
        method: options.method || 'GET',
        headers,
        body,
        signal: options.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new ApiError('Нет соединения с локальным сервером', 0, null);
    }
    let data = null;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('nothing:unauthorized'));
    }
    if (!response.ok) {
      throw new ApiError((data && data.error) || `Ошибка ${response.status}`, response.status, data);
    }
    return data;
  },

  // auth
  register(payload) {
    return this.request('/auth/register', { method: 'POST', json: payload });
  },
  login(payload) {
    return this.request('/auth/login', { method: 'POST', json: payload });
  },
  logout() {
    return this.request('/auth/logout', { method: 'POST' }).catch(() => null);
  },
  me() {
    return this.request('/auth/me');
  },
  googleStart() {
    return this.request('/auth/google/start');
  },
  googleStatus(state) {
    return this.request(`/auth/google/status?state=${encodeURIComponent(state)}`);
  },
  githubStart() {
    return this.request('/auth/github/start');
  },
  githubStatus(state) {
    return this.request(`/auth/github/status?state=${encodeURIComponent(state)}`);
  },
  yandexStart() {
    return this.request('/auth/yandex/start');
  },
  yandexStatus(state) {
    return this.request(`/auth/yandex/status?state=${encodeURIComponent(state)}`);
  },

  // music
  config() {
    return this.request('/config');
  },
  providers() {
    return this.request('/providers');
  },
  search(q, sources, signal) {
    const params = new URLSearchParams({ q });
    if (sources && sources.length) params.set('sources', sources.join(','));
    params.set('limit', '24');
    return this.request(`/search?${params.toString()}`, { signal });
  },
  home() {
    return this.request('/home');
  },
  wave(mode = 'normal', fresh = false) {
    return this.request(`/wave?mode=${encodeURIComponent(mode)}${fresh ? '&fresh=1' : ''}`);
  },
  smart(mode = 'normal', fresh = false) {
    return this.request(`/smart?mode=${encodeURIComponent(mode)}${fresh ? '&fresh=1' : ''}`);
  },
  radio(track) {
    const title = typeof track === 'string' ? track : track && track.title;
    const artist = track && typeof track === 'object' ? track.artist : '';
    const params = new URLSearchParams({ title: title || '', artist: artist || '' });
    return this.request(`/radio?${params.toString()}`);
  },
  lyrics(track) {
    const title = typeof track === 'string' ? track : track && track.title;
    const artist = track && typeof track === 'object' ? track.artist : '';
    const params = new URLSearchParams({ title: title || '', artist: artist || '' });
    return this.request(`/lyrics?${params.toString()}`);
  },

  // library
  library() {
    return this.request('/library');
  },
  stats() {
    return this.request('/stats');
  },
  toggleLike(track) {
    return this.request('/likes', { method: 'POST', json: { track } });
  },
  play(track, seconds) {
    return this.request('/history', { method: 'POST', json: { track, seconds } }).catch(() => null);
  },
  updateSettings(settings) {
    return this.request('/settings', { method: 'PATCH', json: { settings } });
  },
  integrations() {
    return this.request('/integrations');
  },
  saveIntegrations(integrations) {
    return this.request('/integrations', { method: 'PUT', json: { integrations } });
  },
  integrationStatus() {
    return this.request('/integrations/status');
  },
  integrationStart(provider) {
    return this.request(`/integrations/${provider}/start`, { method: 'POST' });
  },
  integrationPoll(provider, state) {
    return this.request(`/integrations/${provider}/status?state=${encodeURIComponent(state)}`);
  },
  integrationDisconnect(provider) {
    return this.request(`/integrations/${provider}/disconnect`, { method: 'POST' });
  },
  updateAccount(payload) {
    return this.request('/account', { method: 'PATCH', json: payload });
  },
  async uploadAvatar(file) {
    const headers = { 'content-type': file.type || 'image/jpeg', 'x-file-type': file.type || 'image/jpeg' };
    if (api.token) headers.authorization = `Bearer ${api.token}`;
    const response = await fetch('/api/account/avatar', { method: 'POST', headers, body: file });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(data.error || 'Не удалось загрузить фото', response.status, data);
    return data;
  },
  requestVerification(payload = {}) {
    return this.request('/account/verification/request', { method: 'POST', json: payload });
  },
  cancelVerification() {
    return this.request('/account/verification/cancel', { method: 'POST' });
  },
  changePassword(current, next) {
    return this.request('/account/password', { method: 'POST', json: { current, next } });
  },
  deleteAccount() {
    return this.request('/account', { method: 'DELETE' });
  },

  // playlists
  createPlaylist(name, description = '') {
    return this.request('/playlists', { method: 'POST', json: { name, description } });
  },
  updatePlaylist(id, payload) {
    return this.request(`/playlists/${id}`, { method: 'PATCH', json: payload });
  },
  deletePlaylist(id) {
    return this.request(`/playlists/${id}`, { method: 'DELETE' });
  },
  addTrackToPlaylist(id, track) {
    return this.request(`/playlists/${id}/tracks`, { method: 'POST', json: { track } });
  },
  removeTrackFromPlaylist(id, trackId) {
    return this.request(`/playlists/${id}/tracks/${trackId}`, { method: 'DELETE' });
  },
  reorderPlaylist(id, from, to) {
    return this.request(`/playlists/${id}/reorder`, { method: 'POST', json: { from, to } });
  },
  importPlaylist(payload) {
    return this.request('/playlists/import', { method: 'POST', json: payload });
  },
  duplicatePlaylist(id) {
    return this.request(`/playlists/${id}/duplicate`, { method: 'POST' });
  },
  mergePlaylists(ids, name) {
    return this.request('/playlists/merge', { method: 'POST', json: { ids, name } });
  },
  removeTracksFromPlaylist(id, ids) {
    return this.request(`/playlists/${id}/tracks/remove`, { method: 'POST', json: { ids } });
  },
  clearHistory() {
    return this.request('/history', { method: 'DELETE' });
  },
  async exportAccount() {
    const headers = {};
    if (api.token) headers.authorization = `Bearer ${api.token}`;
    const response = await fetch('/api/account/export', { headers });
    if (!response.ok) throw new ApiError('Не удалось создать резервную копию', response.status, null);
    return response.text();
  },

  // local files
  async upload(file, meta = {}) {
    const headers = {
      'content-type': file.type || 'audio/mpeg',
      'x-file-type': file.type || 'audio/mpeg',
      'x-title': encodeURIComponent(meta.title || file.name.replace(/\.[^.]+$/, '')),
      'x-artist': encodeURIComponent(meta.artist || 'Мой загруз'),
      'x-album': encodeURIComponent(meta.album || ''),
      'x-duration': String(Math.round(meta.duration || 0)),
      'x-cover': encodeURIComponent(meta.cover || '')
    };
    if (api.token) headers.authorization = `Bearer ${api.token}`;
    const response = await fetch('/api/tracks/upload', { method: 'POST', headers, body: file });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(data.error || 'Не удалось загрузить файл', response.status, data);
    return data.track;
  },
  deleteUpload(id) {
    return this.request(`/tracks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // server / settings helpers
  network() {
    return this.request('/network');
  },
  updates() {
    return this.request('/updates');
  },
  proxyStatus() {
    return this.request('/proxies/status');
  },
  proxyTest(url, service = 'yandex') {
    return this.request('/proxies/test', { method: 'POST', json: { url, service } });
  },
  proxyRefresh(service = 'yandex') {
    return this.request('/proxies/refresh', { method: 'POST', json: { service } });
  },
  async uploadBackground(file) {
    const headers = {
      'content-type': 'application/octet-stream',
      'x-file-type': file.type || 'application/octet-stream',
      'x-file-name': encodeURIComponent(file.name || 'background')
    };
    if (api.token) headers.authorization = `Bearer ${api.token}`;
    const response = await fetch('/api/appearance/background', { method: 'POST', headers, body: file });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(data.error || 'Не удалось загрузить фон', response.status, data);
    return data.url;
  },

  // social
  socialConversations() {
    return this.request('/social/conversations');
  },
  socialFriends() {
    return this.request('/social/friends');
  },
  socialUserSearch(q) {
    return this.request(`/social/users/search?q=${encodeURIComponent(q)}`);
  },
  socialProfile(userId) {
    return this.request(`/social/users/${encodeURIComponent(userId)}`);
  },
  socialFriendRequest(to, message = '') {
    return this.request('/social/friends/request', { method: 'POST', json: { to, message } });
  },
  socialFriendRequests() {
    return this.request('/social/friends/requests');
  },
  socialFriendRespond(id, accept) {
    return this.request('/social/friends/respond', { method: 'POST', json: { id, accept } });
  },
  socialRemoveFriend(userId) {
    return this.request(`/social/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  },
  socialMessages(userId, after = 0) {
    return this.request(`/social/messages?with=${encodeURIComponent(userId)}&after=${Number(after) || 0}`);
  },
  socialSendMessage(to, text, replyTo = '') {
    return this.request('/social/messages', { method: 'POST', json: { to, text, replyTo } });
  },
  socialEditMessage(id, text) {
    return this.request(`/social/messages/${encodeURIComponent(id)}`, { method: 'PATCH', json: { text } });
  },
  socialDeleteMessage(id) {
    return this.request(`/social/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  socialTrackComments(sharedId) {
    return this.request(`/social/tracks/${encodeURIComponent(sharedId)}/comments`);
  },
  socialAddComment(sharedId, text) {
    return this.request(`/social/tracks/${encodeURIComponent(sharedId)}/comments`, { method: 'POST', json: { text } });
  },
  socialDeleteComment(sharedId, commentId) {
    return this.request(`/social/tracks/${encodeURIComponent(sharedId)}/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
  },
  socialTracks() {
    return this.request('/social/tracks');
  },
  socialPublish(uploadId) {
    return this.request('/social/tracks', { method: 'POST', json: { uploadId } });
  },
  socialUnpublish(sharedId) {
    return this.request(`/social/tracks/${encodeURIComponent(sharedId)}`, { method: 'DELETE' });
  },
  socialLike(sharedId) {
    return this.request(`/social/tracks/${encodeURIComponent(sharedId)}/like`, { method: 'POST' });
  },

  // moderation (owner only)
  moderationOverview() {
    return this.request('/moderation/overview');
  },
  moderationBanTrack(track) {
    return this.request('/moderation/tracks/ban', { method: 'POST', json: track });
  },
  moderationUnbanTrack(id) {
    return this.request(`/moderation/tracks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  moderationBanArtist(name) {
    return this.request('/moderation/artists/ban', { method: 'POST', json: { name } });
  },
  moderationUnbanArtist(id) {
    return this.request(`/moderation/artists/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  moderationBanUser(userId) {
    return this.request('/moderation/users/ban', { method: 'POST', json: { userId } });
  },
  moderationUnbanUser(userId) {
    return this.request(`/moderation/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  },
  moderationSetVerified(userId, verified) {
    return this.request(`/moderation/users/${encodeURIComponent(userId)}/verify`, { method: 'POST', json: { verified } });
  },
  moderationVerifications() {
    return this.request('/moderation/verifications');
  },
  moderationVerificationDecision(userId, decision, note = '') {
    return this.request(`/moderation/verifications/${encodeURIComponent(userId)}/${encodeURIComponent(decision)}`, {
      method: 'POST',
      json: { note }
    });
  },
  moderationAnnouncement(text) {
    return this.request('/moderation/announcement', { method: 'PUT', json: { text } });
  },
  moderationFeature(sharedId) {
    return this.request('/moderation/feature', { method: 'PUT', json: { sharedId } });
  },
  moderationDeleteUpload(userId, trackId) {
    return this.request(`/moderation/uploads/${encodeURIComponent(userId)}/${encodeURIComponent(trackId)}`, { method: 'DELETE' });
  },

  streamUrl(track) {
    if (!track || !track.audio) return '';
    if (track.audio.startsWith('/')) return track.audio;
    if (api.useProxy === false && /^https?:/i.test(track.audio)) return track.audio;
    return `/api/stream?u=${encodeURIComponent(track.audio)}`;
  },

  cover(track, size = 1000) {
    if (!track) return '';
    const cover = track.cover || '';
    if (!cover) return '';
    if (cover.startsWith('data:') || cover.startsWith('/')) return cover;
    if (/^https?:/i.test(cover)) {
      return `/api/image?u=${encodeURIComponent(sizedCover(cover, size))}`;
    }
    return '';
  },

  external(url) {
    if (!url) return;
    if (window.desktop && window.desktop.openExternal) window.desktop.openExternal(url);
    else window.open(url, '_blank', 'noopener');
  }
};

export { api, ApiError };
