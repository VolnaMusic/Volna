import { api } from './api.js';
import { toast } from './ui.js';
import { on, state } from './state.js';

export const SPEED_PRESETS = {
  slowed: { rate: 0.82, preserve: false, label: 'Slowed', hint: '0.82×' },
  normal: { rate: 1, preserve: true, label: 'Normal', hint: '1.00×' },
  sped: { rate: 1.22, preserve: false, label: 'Speed', hint: '1.22×' }
};

export const EQ_PRESETS = {
  flat: { label: 'Ровный', short: 'Flat', low: 0, mid: 0, high: 0, lowFreq: 120, midFreq: 1800, highFreq: 8000, q: 0.9 },
  bass: { label: 'Басы', short: 'Bass', low: 6.5, mid: -1.5, high: 0.5, lowFreq: 110, midFreq: 320, highFreq: 9000, q: 0.8 },
  vocal: { label: 'Вокал', short: 'Vocal', low: -2, mid: 4.5, high: 2, lowFreq: 140, midFreq: 2600, highFreq: 7000, q: 1.1 },
  night: { label: 'Ночной', short: 'Night', low: -4, mid: -1, high: -5, lowFreq: 120, midFreq: 1000, highFreq: 8000, q: 0.7 }
};

export class Player extends EventTarget {
  constructor() {
    super();
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = clamp(Number(localStorage.getItem('volna.volume') ?? 0.8), 0, 1);
    this.queue = [];
    this.index = -1;
    this.order = [];
    this.orderPos = -1;
    this.context = {};
    this.shuffle = false;
    this.repeat = localStorage.getItem('volna.repeat') || 'off';
    this.muted = false;
    this.lastVolume = this.audio.volume || 0.8;
    this.preset = localStorage.getItem('volna.preset') || 'normal';
    this.duration = 0;
    this.playing = false;
    this.loading = false;
    this.reported = false;
    this.playToken = 0;
    this.audioCtx = null;
    this.bassNode = null;
    this.sourceNode = null;
    this.hls = null;
    this.bassBoost = false;
    // Settings are authoritative when already loaded; localStorage is a fallback.
    const settingsEq = state && state.settings && state.settings.eqPreset;
    const storedEq = (settingsEq && EQ_PRESETS[settingsEq] ? settingsEq : null) || localStorage.getItem('volna.eqPreset');
    this.eqPreset = EQ_PRESETS[storedEq] ? storedEq : 'flat';
    const settingsReverb = state && state.settings && typeof state.settings.reverb === 'boolean' ? state.settings.reverb : null;
    this.reverb = settingsReverb == null ? localStorage.getItem('volna.reverb') === 'true' : settingsReverb;
    this.midNode = null;
    this.highNode = null;
    this.dryGain = null;
    this.wetGain = null;
    this.reverbNodes = null;
    this.playStarts = [];
    this._historyKey = '';
    this.sleepTimer = null;
    this.sleepEndsAt = 0;
    this.sleepMode = '';
    this._bind();
    on('library', () => this._restoreLocalHistory());
    if (this.preset === 'custom') {
      this.rate = clamp(Number(localStorage.getItem('volna.rate')) || 1, 0.5, 2);
      this.preservePitch = localStorage.getItem('volna.pitch') !== 'false';
      this.applyRate();
    } else {
      this._applyPreset(this.preset, false);
    }
    this._installMediaSession();
  }

  _bind() {
    this.audio.addEventListener('play', () => {
      this.playing = true;
      this._recordPlayStart();
      this._reportServerPlay();
      this.dispatchEvent(new CustomEvent('state'));
    });
    this.audio.addEventListener('pause', () => {
      this.playing = false;
      this.dispatchEvent(new CustomEvent('state'));
    });
    this.audio.addEventListener('timeupdate', () => {
      this.dispatchEvent(new CustomEvent('time'));
    });
    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
      this.applyRate();
      this.dispatchEvent(new CustomEvent('loaded'));
      this.dispatchEvent(new CustomEvent('time'));
    });
    this.audio.addEventListener('durationchange', () => {
      if (Number.isFinite(this.audio.duration)) {
        this.duration = this.audio.duration;
        this.dispatchEvent(new CustomEvent('time'));
      }
    });
    this.audio.addEventListener('ended', () => this._onEnded());
    this.audio.addEventListener('error', () => {
      if (!this.current) return;
      this.loading = false;
      this.dispatchEvent(new CustomEvent('state'));
      toast('Не удалось воспроизвести трек — попробуйте следующий', 'error');
    });
    this.audio.addEventListener('waiting', () => {
      this.loading = true;
      this.dispatchEvent(new CustomEvent('state'));
    });
    this.audio.addEventListener('playing', () => {
      this.loading = false;
      this.dispatchEvent(new CustomEvent('state'));
    });
  }

  // One local history entry per loaded track; the matching server entry is sent
  // once by _reportServerPlay() when playback actually starts.
  _recordPlayStart() {
    const track = this.current;
    if (!track || !track.id) return;
    const key = `${this.playToken}:${track.id}`;
    if (this._historyKey === key) return;
    this._historyKey = key;
    const entry = {
      trackId: track.id,
      title: track.title || '',
      artist: track.artist || '',
      source: track.source || '',
      at: Date.now(),
      track,
      local: true
    };
    this.playStarts = [entry, ...this.playStarts].slice(0, 100);
    state.library.history = [entry, ...(state.library.history || [])].slice(0, 100);
  }

  // applyLibrary() replaces history with server data; keep local starts that
  // have not reached the server yet, without counting a play twice.
  _restoreLocalHistory() {
    if (!this.playStarts.length) return;
    const current = state.library.history || [];
    const missing = this.playStarts.filter((entry) => !current.some((item) => {
      const id = item && (item.trackId || (item.track && item.track.id));
      return id === entry.trackId && Math.abs((Number(item && item.at) || 0) - entry.at) < 60000;
    }));
    if (!missing.length) return;
    state.library.history = [...missing, ...current]
      .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
      .slice(0, 100);
  }

  // Writes history through the existing api.play() endpoint as soon as a track
  // starts. `reported` is reset in load(), so resume/pause does not duplicate it.
  _reportServerPlay() {
    if (this.reported) return;
    const track = this.current;
    if (!track || !track.id) return;
    this.reported = true;
    api.play(track, Math.max(0, Number(this.audio.currentTime) || 0));
  }

  get current() {
    return this.queue[this.index] || null;
  }

  get hasNext() {
    return this.queue.length > 0 && (this.orderPos < this.order.length - 1 || this.repeat === 'all');
  }

  setQueue(tracks, startIndex = 0, context = {}) {
    if (!Array.isArray(tracks) || !tracks.length) return false;
    const target = tracks[startIndex];
    if (!target) return false;
    if (!api.streamUrl(target)) {
      toast('Источник не отдаёт аудиопоток', 'error');
      return false;
    }
    const playable = tracks.filter((t) => t && api.streamUrl(t));
    const playableStart = Math.max(0, playable.findIndex((t) => t.id === target.id));
    this.queue = playable;
    this.context = context || {};
    this.index = playableStart;
    this._buildOrder();
    this.load(true);
    this.dispatchEvent(new CustomEvent('queue'));
    return true;
  }

  _buildOrder() {
    if (!this.queue.length) {
      this.order = [];
      this.orderPos = -1;
      return;
    }
    const currentPos = this.index >= 0 ? this.index : 0;
    if (this.shuffle) {
      const rest = this.order.filter((pos) => pos !== currentPos);
      for (let i = rest.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      this.order = [currentPos, ...rest];
      this.orderPos = 0;
    } else {
      this.order = this.queue.map((_, i) => i);
      this.orderPos = currentPos;
    }
  }

  async load(autoplay = true) {
    const track = this.current;
    if (!track) return;
    const token = ++this.playToken;
    this.loading = true;
    this.reported = false;
    this._historyKey = '';
    this.duration = Number(track.duration) || 0;
    const stream = api.streamUrl(track);
    if (!stream) {
      this.loading = false;
      this.dispatchEvent(new CustomEvent('state'));
      return;
    }
    this._teardownHls();
    const isHls = track.source === 'soundcloud' || String(track.audio || '').startsWith('soundcloud:');
    if (isHls) {
      this._startHls(track, autoplay, token);
    } else {
      this.audio.src = stream;
      this.audio.currentTime = 0;
    }
    this.applyRate();
    this.dispatchEvent(new CustomEvent('track'));
    this.dispatchEvent(new CustomEvent('time'));
    this.dispatchEvent(new CustomEvent('state'));
    this._mediaMeta(track);
    if (autoplay && !isHls) {
      try {
        await this.audio.play();
      } catch (err) {
        if (token !== this.playToken) return;
        this.loading = false;
        this.playing = false;
        this.dispatchEvent(new CustomEvent('state'));
      }
    }
  }

  _teardownHls() {
    if (!this.hls) return;
    try {
      this.hls.destroy();
    } catch {
      // плеер уже уничтожен
    }
    this.hls = null;
  }

  _startHls(track, autoplay, token) {
    const Hls = window.Hls;
    if (!Hls || !Hls.isSupported()) {
      this.loading = false;
      this.dispatchEvent(new CustomEvent('state'));
      toast('HLS-поток не поддерживается на этом устройстве', 'error');
      return;
    }
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    const hls = new Hls({ enableWorker: true, lowLatencyMode: false, backBufferLength: 90 });
    this.hls = hls;
    let recoveries = 0;
    hls.attachMedia(this.audio);
    hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      if (token !== this.playToken) return;
      hls.loadSource(`/api/hls?u=${encodeURIComponent(track.audio)}`);
    });
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (token !== this.playToken) return;
      this.audio.currentTime = 0;
      if (autoplay) {
        this.audio.play().catch(() => {
          if (token !== this.playToken) return;
          this.loading = false;
          this.playing = false;
          this.dispatchEvent(new CustomEvent('state'));
        });
      }
    });
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data || !data.fatal || token !== this.playToken) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && recoveries < 2) {
        recoveries += 1;
        hls.startLoad();
        return;
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && recoveries < 2) {
        recoveries += 1;
        hls.recoverMediaError();
        return;
      }
      this.loading = false;
      this.playing = false;
      this.dispatchEvent(new CustomEvent('state'));
      toast('Не удалось воспроизвести трек — попробуйте следующий', 'error');
      this._teardownHls();
    });
  }

  async play() {
    if (!this.current) return;
    this.ensureGraph();
    try {
      await this.audio.play();
    } catch {
      // автовоспроизведение заблокировано — ждём действия пользователя
    }
  }

  pause() {
    this.audio.pause();
  }

  stop() {
    this.audio.pause();
    try {
      this.audio.currentTime = 0;
    } catch {
      // Некоторые потоки не разрешают перемотку до загрузки метаданных.
    }
    this.playing = false;
    this.loading = false;
    this.dispatchEvent(new CustomEvent('state'));
    this.dispatchEvent(new CustomEvent('time'));
  }

  toggle() {
    if (!this.current) return;
    if (this.audio.paused) this.play();
    else this.pause();
  }

  next(auto = false) {
    if (!this.queue.length) return;
    if (auto && this.repeat === 'one') {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    let pos = this.orderPos + 1;
    if (pos >= this.order.length) {
      if (this.repeat === 'all') pos = 0;
      else {
        this.audio.pause();
        this.audio.currentTime = 0;
        this.dispatchEvent(new CustomEvent('time'));
        return;
      }
    }
    this.orderPos = pos;
    this.index = this.order[pos];
    this.load(true);
    this.dispatchEvent(new CustomEvent('queue'));
  }

  prev() {
    if (!this.queue.length) return;
    if (this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
      return;
    }
    let pos = this.orderPos - 1;
    if (pos < 0) pos = this.repeat === 'all' ? this.order.length - 1 : 0;
    this.orderPos = pos;
    this.index = this.order[pos];
    this.load(true);
    this.dispatchEvent(new CustomEvent('queue'));
  }

  jumpTo(index) {
    if (index < 0 || index >= this.queue.length) return;
    this.index = index;
    this.orderPos = this.order.indexOf(index);
    if (this.orderPos < 0) this.orderPos = 0;
    this.load(true);
    this.dispatchEvent(new CustomEvent('queue'));
  }

  jumpToId(trackId) {
    const index = this.queue.findIndex((t) => t.id === trackId);
    if (index >= 0) this.jumpTo(index);
  }

  moveQueueItem(from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return false;
    if (from < 0 || from >= this.queue.length || to < 0 || to >= this.queue.length) return false;
    const current = this.current;
    const [moved] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, moved);
    if (current) {
      let index = this.queue.findIndex((track) => track === current);
      if (index < 0) index = this.queue.findIndex((track) => track.id === current.id);
      if (index >= 0) this.index = index;
    }
    this._buildOrder();
    this.dispatchEvent(new CustomEvent('queue'));
    return true;
  }

  get sleepActive() {
    return Boolean(this.sleepTimer || this.sleepMode === 'track');
  }

  get sleepLabel() {
    if (!this.sleepActive) return '';
    if (this.sleepMode === 'track') return 'после трека';
    const minutes = Math.max(0, Math.ceil((this.sleepEndsAt - Date.now()) / 60000));
    return `${minutes} мин`;
  }

  setSleepTimer(value) {
    this.clearSleepTimer(false);
    if (value === 'track') {
      this.sleepMode = 'track';
    } else {
      const minutes = Number(value);
      if (!Number.isFinite(minutes) || minutes <= 0) return false;
      this.sleepMode = 'time';
      this.sleepEndsAt = Date.now() + minutes * 60000;
      this.sleepTimer = setTimeout(() => this._finishSleep(), minutes * 60000);
    }
    this.dispatchEvent(new CustomEvent('sleep'));
    return true;
  }

  clearSleepTimer(emitEvent = true) {
    if (this.sleepTimer) clearTimeout(this.sleepTimer);
    this.sleepTimer = null;
    this.sleepEndsAt = 0;
    this.sleepMode = '';
    if (emitEvent) this.dispatchEvent(new CustomEvent('sleep'));
  }

  _finishSleep() {
    this.sleepTimer = null;
    this.sleepEndsAt = 0;
    this.sleepMode = '';
    this.pause();
    this.dispatchEvent(new CustomEvent('sleep'));
    toast('Таймер сна: воспроизведение остановлено', 'info', 4000);
  }

  _onEnded() {
    if (this.sleepMode === 'track') {
      this._finishSleep();
      return;
    }
    if (this.repeat === 'one') {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    const atEnd = this.orderPos >= this.order.length - 1;
    if (atEnd && this.repeat !== 'all') {
      this.playing = false;
      this.audio.currentTime = 0;
      this.dispatchEvent(new CustomEvent('state'));
      this.dispatchEvent(new CustomEvent('time'));
      return;
    }
    this.next(true);
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    this._buildOrder();
    this.dispatchEvent(new CustomEvent('mode'));
    this.dispatchEvent(new CustomEvent('queue'));
    toast(this.shuffle ? 'Перемешивание включено' : 'Перемешивание выключено');
  }

  cycleRepeat() {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    localStorage.setItem('volna.repeat', this.repeat);
    this.dispatchEvent(new CustomEvent('mode'));
  }

  seekTo(seconds) {
    if (!Number.isFinite(this.audio.duration) && !this.duration) return;
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.duration;
    this.audio.currentTime = Math.min(Math.max(0, seconds), Math.max(0, dur - 0.05));
    this.dispatchEvent(new CustomEvent('time'));
  }

  seekRatio(ratio) {
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.duration;
    if (!dur) return;
    this.seekTo(dur * Math.min(1, Math.max(0, ratio)));
  }

  seekBy(delta) {
    this.seekTo(this.audio.currentTime + delta);
  }

  setVolume(value, persist = true) {
    const volume = clamp(value, 0, 1);
    this.audio.volume = volume;
    this.audio.muted = false;
    this.muted = false;
    if (volume > 0) this.lastVolume = volume;
    else this.muted = true;
    if (persist) localStorage.setItem('volna.volume', String(volume));
    this.dispatchEvent(new CustomEvent('volume'));
  }

  toggleMute() {
    if (this.audio.muted || this.audio.volume === 0) {
      this.audio.muted = false;
      this.audio.volume = this.lastVolume || 0.8;
    } else {
      this.lastVolume = this.audio.volume;
      this.audio.muted = true;
    }
    this.dispatchEvent(new CustomEvent('volume'));
  }

  applyRate() {
    if (!this.audio) return;
    this.audio.preservesPitch = this.preservePitch;
    this.audio.webkitPreservesPitch = this.preservePitch;
    this.audio.mozPreservesPitch = this.preservePitch;
    this.audio.playbackRate = this.rate;
  }

  _applyPreset(name, persist = true) {
    const preset = SPEED_PRESETS[name] || SPEED_PRESETS.normal;
    this.preset = SPEED_PRESETS[name] ? name : 'normal';
    this.rate = preset.rate;
    this.preservePitch = preset.preserve;
    this.applyRate();
    if (persist) {
      localStorage.setItem('volna.preset', this.preset);
      localStorage.setItem('volna.rate', String(this.rate));
      localStorage.setItem('volna.pitch', String(this.preservePitch));
    }
    this.dispatchEvent(new CustomEvent('rate'));
  }

  setPreset(name) {
    this._applyPreset(name, true);
  }

  setRate(value, preserve = true) {
    this.rate = clamp(value, 0.5, 2);
    this.preservePitch = preserve;
    this.preset = 'custom';
    this.applyRate();
    localStorage.setItem('volna.rate', String(this.rate));
    localStorage.setItem('volna.pitch', String(this.preservePitch));
    localStorage.setItem('volna.preset', 'custom');
    this.dispatchEvent(new CustomEvent('rate'));
  }

  setBassBoost(enabled) {
    this.bassBoost = Boolean(enabled);
    this.ensureGraph();
    this._applyEq();
    this.dispatchEvent(new CustomEvent('mode'));
  }

  setEqPreset(name, persist = true) {
    const preset = EQ_PRESETS[name] ? name : 'flat';
    this.eqPreset = preset;
    this.ensureGraph();
    this._applyEq();
    if (persist) this._syncSetting('eqPreset', preset);
    this.dispatchEvent(new CustomEvent('mode'));
  }

  setReverb(enabled, persist = true) {
    this.reverb = Boolean(enabled);
    if (this.reverb) this.ensureGraph();
    this._applyReverb();
    if (persist) this._syncSetting('reverb', this.reverb);
    this.dispatchEvent(new CustomEvent('mode'));
  }

  // Reads state.settings when the settings view has provided these keys;
  // localStorage is only a fallback for older sessions.
  syncAudioSettings(settings = state.settings) {
    if (!settings || typeof settings !== 'object') return;
    if (typeof settings.eqPreset === 'string' && EQ_PRESETS[settings.eqPreset] && settings.eqPreset !== this.eqPreset) {
      this.setEqPreset(settings.eqPreset, false);
    } else {
      this.ensureGraph();
      this._applyEq();
    }
    if ('reverb' in settings && Boolean(settings.reverb) !== this.reverb) {
      this.setReverb(Boolean(settings.reverb), false);
    } else {
      this._applyReverb();
    }
    this.dispatchEvent(new CustomEvent('mode'));
  }

  _syncSetting(key, value) {
    try {
      if (state && state.settings) state.settings[key] = value;
      localStorage.setItem(`volna.${key}`, String(value));
      if (state.user) api.updateSettings({ [key]: value }).catch(() => {});
    } catch {
      // настройки необязательны — воспроизведение важнее
    }
  }

  _needsGraph() {
    return Boolean(this.bassBoost || this.reverb || (this.eqPreset && this.eqPreset !== 'flat'));
  }

  _canBuildGraph() {
    if (!this.audio || !this.audio.src) return false;
    try {
      const url = new URL(this.audio.src, window.location.href);
      if (/^https?:$/.test(url.protocol) && url.origin !== window.location.origin) return false;
    } catch {
      return false;
    }
    return true;
  }

  _applyEq() {
    const preset = EQ_PRESETS[this.eqPreset] || EQ_PRESETS.flat;
    const set = (node, type, frequency, gain, q) => {
      if (!node) return;
      try {
        node.type = type;
        node.frequency.value = frequency;
        if (q != null && 'Q' in node) node.Q.value = q;
        node.gain.value = gain;
      } catch {
        // старый браузер может не поддерживать узел — оставляем звук как есть
      }
    };
    set(this.bassNode, 'lowshelf', preset.lowFreq, preset.low + (this.bassBoost ? 6.5 : 0));
    set(this.midNode, 'peaking', preset.midFreq, preset.mid, preset.q);
    set(this.highNode, 'highshelf', preset.highFreq, preset.high);
  }

  _applyReverb() {
    if (!this.wetGain || !this.audioCtx) return;
    try {
      const now = this.audioCtx.currentTime;
      this.wetGain.gain.cancelScheduledValues(now);
      this.wetGain.gain.setTargetAtTime(this.reverb ? 0.24 : 0, now, 0.04);
    } catch {
      try { this.wetGain.gain.value = this.reverb ? 0.24 : 0; } catch { /* ignore */ }
    }
  }

  ensureGraph() {
    if (this.sourceNode) {
      if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});
      this._applyEq();
      this._applyReverb();
      return;
    }
    if (!this._needsGraph() || !this._canBuildGraph()) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    let connected = false;
    try {
      this.audioCtx = new Ctx();
      this.sourceNode = this.audioCtx.createMediaElementSource(this.audio);
      this.bassNode = this.audioCtx.createBiquadFilter();
      this.midNode = this.audioCtx.createBiquadFilter();
      this.highNode = this.audioCtx.createBiquadFilter();
      this.dryGain = this.audioCtx.createGain();
      this.wetGain = this.audioCtx.createGain();
      this.sourceNode.connect(this.bassNode);
      this.bassNode.connect(this.midNode);
      this.midNode.connect(this.highNode);
      this.highNode.connect(this.dryGain);
      this.dryGain.connect(this.audioCtx.destination);

      // Delay-feedback reverb: no impulse file or extra network request needed.
      const delay = this.audioCtx.createDelay(1);
      delay.delayTime.value = 0.19;
      const feedback = this.audioCtx.createGain();
      feedback.gain.value = 0.24;
      const damp = this.audioCtx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 3200;
      this.highNode.connect(delay);
      delay.connect(damp);
      damp.connect(feedback);
      feedback.connect(delay);
      delay.connect(this.wetGain);
      this.wetGain.connect(this.audioCtx.destination);
      this.dryGain.gain.value = 1;
      this.wetGain.gain.value = 0;
      this.reverbNodes = { delay, feedback, damp };
      connected = true;
      this.audioCtx.resume().catch(() => {});
      this._applyEq();
      this._applyReverb();
    } catch {
      // CORS or an unsupported node must never stop plain playback.
      if (this.sourceNode && !connected) {
        try { this.sourceNode.connect(this.audioCtx.destination); } catch { /* ignore */ }
      }
      this.reverbNodes = null;
    }
  }

  addNext(track) {
    if (!track || !api.streamUrl(track)) return;
    if (!this.queue.length) {
      this.setQueue([track], 0, { title: 'Очередь', type: 'queue' });
      return;
    }
    this.queue.splice(this.index + 1, 0, track);
    this._buildOrder();
    this.dispatchEvent(new CustomEvent('queue'));
    toast('Будет играть следующим', 'success');
  }

  addToQueue(track) {
    if (!track || !api.streamUrl(track)) return;
    if (!this.queue.length) {
      this.setQueue([track], 0, { title: 'Очередь', type: 'queue' });
      return;
    }
    this.queue.push(track);
    this._buildOrder();
    this.dispatchEvent(new CustomEvent('queue'));
    toast('Добавлено в очередь', 'success');
  }

  clearQueue() {
    if (!this.queue.length) return;
    this.queue = [];
    this.index = -1;
    this.order = [];
    this.orderPos = -1;
    this._historyKey = '';
    this._teardownHls();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.duration = 0;
    this.dispatchEvent(new CustomEvent('track'));
    this.dispatchEvent(new CustomEvent('queue'));
    this.dispatchEvent(new CustomEvent('state'));
  }

  _mediaMeta(track) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'Volna',
        artwork: track.cover ? [{ src: api.cover(track, 512), sizes: '512x512', type: 'image/jpeg' }] : []
      });
    } catch {
      // метаданные необязательны
    }
  }

  _installMediaSession() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', () => this.play());
    navigator.mediaSession.setActionHandler('pause', () => this.pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
    navigator.mediaSession.setActionHandler('previoustrack', () => this.prev());
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime != null) this.seekTo(details.seekTime);
    });
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

export const player = new Player();
