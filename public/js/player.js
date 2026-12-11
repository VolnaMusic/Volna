import { api } from './api.js';
import { toast } from './ui.js';
import { on, state } from './state.js';
import { listenStats } from './stats.js';

export const SPEED_PRESETS = {
  slowed: { rate: 0.82, preserve: false, label: 'Slowed', hint: '0.82×' },
  normal: { rate: 1, preserve: true, label: 'Normal', hint: '1.00×' },
  sped: { rate: 1.22, preserve: false, label: 'Speed', hint: '1.22×' }
};

export const EQ_PRESETS = {
  flat: { label: 'Ровный', short: 'Flat', low: 0, mid: 0, high: 0, lowFreq: 120, midFreq: 1800, highFreq: 8000, q: 0.9 },
  bass: { label: 'Басы', short: 'Bass', low: 6.5, mid: -1.5, high: 0.5, lowFreq: 110, midFreq: 320, highFreq: 9000, q: 0.8 },
  vocal: { label: 'Вокал', short: 'Vocal', low: -2, mid: 4.5, high: 2, lowFreq: 140, midFreq: 2600, highFreq: 7000, q: 1.1 },
  night: { label: 'Ночной', short: 'Night', low: -4, mid: -1, high: -5, lowFreq: 120, midFreq: 1000, highFreq: 8000, q: 0.7 },
  custom: { label: 'Своя', short: 'Custom', low: 0, mid: 0, high: 0, lowFreq: 120, midFreq: 1800, highFreq: 8000, q: 0.9 }
};

export class Player extends EventTarget {
  constructor() {
    super();
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = clamp(Number(localStorage.getItem('nothing.volume') ?? 0.8), 0, 1);
    this.queue = [];
    this.index = -1;
    this.order = [];
    this.orderPos = -1;
    this.context = {};
    this.shuffle = false;
    this.repeat = localStorage.getItem('nothing.repeat') || 'off';
    this.muted = false;
    this.lastVolume = this.audio.volume || 0.8;
    this.preset = localStorage.getItem('nothing.preset') || 'normal';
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
    const storedEq = (settingsEq && EQ_PRESETS[settingsEq] ? settingsEq : null) || localStorage.getItem('nothing.eqPreset');
    this.eqPreset = EQ_PRESETS[storedEq] ? storedEq : 'flat';
    this.eqGains = null;
    try {
      const savedGains = JSON.parse(localStorage.getItem('nothing.eqGains') || 'null');
      if (savedGains && ['low', 'mid', 'high'].every((key) => Number.isFinite(Number(savedGains[key])))) {
        this.eqGains = { low: Number(savedGains.low), mid: Number(savedGains.mid), high: Number(savedGains.high) };
      }
    } catch {
      this.eqGains = null;
    }
    if (this.eqPreset === 'custom' && !this.eqGains) this.eqPreset = 'flat';
    const settingsReverb = state && state.settings && typeof state.settings.reverb === 'boolean' ? state.settings.reverb : null;
    this.reverb = settingsReverb == null ? localStorage.getItem('nothing.reverb') === 'true' : settingsReverb;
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
    this.sleepTracksLeft = 0;
    this.loopA = null;
    this.loopB = null;
    this.mono = localStorage.getItem('nothing.mono') === 'true';
    this.monoNode = null;
    this.reverbAmount = clamp(localStorage.getItem('nothing.reverbAmount') ?? 0.24, 0, 0.6);
    this.crossfade = clamp(Number(state.settings && state.settings.crossfade) || 0, 0, 12);
    this._crossfading = false;
    this._crossfadeToken = 0;
    this._crossfadeVolume = null;
    this._shadowAudio = null;
    this._quietResume = false;
    this._lastTick = 0;
    this.visualizer = !(state.settings && state.settings.visualizer === false);
    this.analyser = null;
    this.analyserData = null;
    const settingsAutoplay = state && state.settings ? state.settings.autoplayRadio : null;
    this.autoplayRadio = settingsAutoplay == null ? localStorage.getItem('nothing.autoplayRadio') === 'true' : Boolean(settingsAutoplay);
    this._radioBusy = false;
    this._positionAt = 0;
    this._pendingResume = 0;
    this._persistTimer = 0;
    this._restored = false;
    this._bind();
    window.addEventListener('beforeunload', () => this._persistQueue());
    on('library', () => this._restoreLocalHistory());
    if (this.preset === 'custom') {
      this.rate = clamp(Number(localStorage.getItem('nothing.rate')) || 1, 0.5, 2);
      this.preservePitch = localStorage.getItem('nothing.pitch') !== 'false';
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
      this._handleTimeUpdate();
      this.dispatchEvent(new CustomEvent('time'));
    });
    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
      this.applyRate();
      this._applyPendingResume();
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
      toast('Не удалось воспроизвести трек', 'error', 5000, {
        label: 'Следующий',
        onClick: () => this.next()
      });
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

  /* ------------------------- Resume, A-B loop, radio ------------------------- */

  _handleTimeUpdate() {
    const audio = this.audio;
    if (this.loopA != null && this.loopB != null && this.loopB > this.loopA && audio.currentTime >= this.loopB) {
      try {
        audio.currentTime = this.loopA;
      } catch {
        // поток может не разрешать перемотку
      }
    }
    const track = this.current;
    // Listening stats: only count continuous playback, not seeks.
    const delta = Number(audio.currentTime) - Number(this._lastTick || 0);
    this._lastTick = Number(audio.currentTime) || 0;
    if (track && !audio.paused && delta > 0 && delta < 3) listenStats.addSeconds(track, delta);
    if (track && track.id && !audio.paused && audio.currentTime > 5 && Date.now() - this._positionAt > 4000) {
      this._positionAt = Date.now();
      this._rememberPosition(track, audio.currentTime);
    }
    this._maybeCrossfade();
  }

  /* ----------------------------- Crossfade ----------------------------- */

  setCrossfade(seconds) {
    this.crossfade = clamp(Number(seconds) || 0, 0, 12);
    this._syncSetting('crossfade', this.crossfade);
    this.dispatchEvent(new CustomEvent('mode'));
    return this.crossfade;
  }

  _maybeCrossfade() {
    if (!this.crossfade || this._crossfading) return;
    if (this.repeat === 'one') return;
    if (this.sleepMode === 'track') return;
    if (!this.hasNext) return;
    const duration = Number(this.duration) || Number(this.audio.duration) || 0;
    if (!duration) return;
    const remaining = duration - this.audio.currentTime;
    if (remaining > this.crossfade || remaining < 0.4) return;
    this._runCrossfade();
  }

  _nextAutoIndex() {
    let pos = this.orderPos + 1;
    if (pos >= this.order.length) {
      if (this.repeat !== 'all') return -1;
      pos = 0;
    }
    return this.order[pos];
  }

  _stopShadow() {
    const shadow = this._shadowAudio;
    this._shadowAudio = null;
    if (!shadow) return;
    try {
      shadow.pause();
      shadow.removeAttribute('src');
      shadow.load();
    } catch {
      // тень уже остановлена
    }
  }

  _runCrossfade() {
    const nextIndex = this._nextAutoIndex();
    if (nextIndex < 0) {
      this._crossfading = false;
      this.next(true);
      return;
    }
    this._crossfading = true;
    const token = ++this._crossfadeToken;
    const seconds = Math.max(1, Math.min(this.crossfade, 12));
    const target = this.audio.volume;
    this._crossfadeVolume = target;

    // Второй поток играет параллельно — это настоящий кроссфейд, а не пауза.
    // HLS оставляем на плавном затухании: у SoundCloud свой загрузчик.
    const nextTrack = this.queue[nextIndex];
    const isHls = nextTrack && (nextTrack.source === 'soundcloud' || String(nextTrack.audio || '').startsWith('soundcloud:'));
    const stream = nextTrack ? api.streamUrl(nextTrack) : '';
    if (stream && !isHls) {
      try {
        const shadow = new Audio(stream);
        shadow.crossOrigin = 'anonymous';
        shadow.preload = 'auto';
        shadow.volume = 0;
        this._shadowAudio = shadow;
        const started = shadow.play();
        if (started && typeof started.catch === 'function') started.catch(() => {});
      } catch {
        this._stopShadow();
      }
    }

    const startedAt = Date.now();
    const step = () => {
      if (token !== this._crossfadeToken || !this._crossfading) {
        this._stopShadow();
        return;
      }
      const progress = Math.min(1, (Date.now() - startedAt) / (seconds * 1000));
      if (this.audio.paused && !this.audio.ended && progress < 1) {
        // Пауза во время кроссфейда — возвращаем громкость и не переключаем трек.
        this._crossfading = false;
        this._crossfadeToken += 1;
        this._stopShadow();
        this.audio.volume = target;
        this._crossfadeVolume = null;
        return;
      }
      this.audio.volume = Math.max(0, target * (1 - progress));
      if (this._shadowAudio) this._shadowAudio.volume = Math.max(0, Math.min(1, target * progress));
      if (progress < 1) {
        setTimeout(step, 60);
      } else {
        const shadow = this._shadowAudio;
        let startAt = 0;
        if (shadow && shadow.readyState >= 2) {
          try {
            startAt = Math.max(0, shadow.currentTime - 0.05);
          } catch {
            startAt = 0;
          }
        }
        this._stopShadow();
        this._crossfading = false;
        this.orderPos = this.order.indexOf(nextIndex);
        this.index = nextIndex;
        this.load(true, startAt);
        this.dispatchEvent(new CustomEvent('queue'));
        this._schedulePersist();
        this._fadeIn(target);
      }
    };
    step();
  }

  _fadeIn(target) {
    const goal = clamp(Number(target) || Number(this.audio.volume) || 0.8, 0, 1);
    const duration = Math.min(1800, Math.max(600, this.crossfade * 1000));
    const startedAt = Date.now();
    const token = this.playToken;
    this._crossfadeVolume = goal;
    this.audio.volume = 0;
    const step = () => {
      if (token !== this.playToken) return;
      const progress = Math.min(1, (Date.now() - startedAt) / duration);
      this.audio.volume = Math.max(0, Math.min(1, goal * progress));
      if (progress < 1) {
        setTimeout(step, 60);
      } else {
        this.audio.volume = goal;
        this._crossfadeVolume = null;
      }
    };
    step();
  }

  setVisualizer(enabled) {
    this.visualizer = Boolean(enabled);
    if (this.visualizer) this.ensureGraph();
    this._syncSetting('visualizer', this.visualizer);
    this.dispatchEvent(new CustomEvent('mode'));
  }

  _applyPendingResume() {
    const resume = Number(this._pendingResume) || 0;
    const quiet = this._quietResume;
    this._pendingResume = 0;
    this._quietResume = false;
    if (!resume) return;
    try {
      this.audio.currentTime = resume;
      if (!quiet) {
        toast(`Продолжаю с ${Math.floor(resume / 60)}:${String(Math.floor(resume % 60)).padStart(2, '0')}`, 'info', 2200);
      }
    } catch {
      // некоторые потоки не поддерживают перемотку
    }
  }

  _positions() {
    try {
      const map = JSON.parse(localStorage.getItem('nothing.positions') || '{}');
      return map && typeof map === 'object' ? map : {};
    } catch {
      return {};
    }
  }

  _rememberPosition(track, position) {
    try {
      const map = this._positions();
      map[track.id] = { pos: Math.round(position), duration: Math.round(Number(track.duration) || 0), at: Date.now() };
      const keys = Object.keys(map);
      if (keys.length > 300) {
        keys
          .sort((a, b) => (Number(map[a].at) || 0) - (Number(map[b].at) || 0))
          .slice(0, keys.length - 300)
          .forEach((key) => delete map[key]);
      }
      localStorage.setItem('nothing.positions', JSON.stringify(map));
    } catch {
      // localStorage может быть недоступен
    }
  }

  _resumePosition(track) {
    if (!track || !track.id) return 0;
    const entry = this._positions()[track.id];
    if (!entry || Date.now() - (Number(entry.at) || 0) > 14 * 24 * 3600 * 1000) return 0;
    const pos = Number(entry.pos) || 0;
    const duration = Number(track.duration) || Number(entry.duration) || 0;
    if (pos < 30) return 0;
    if (duration && pos > duration - 20) return 0;
    return pos;
  }

  resumePositionFor(track) {
    return this._resumePosition(track);
  }

  forgetPosition(track) {
    if (!track || !track.id) return;
    try {
      const map = this._positions();
      delete map[track.id];
      localStorage.setItem('nothing.positions', JSON.stringify(map));
    } catch {
      // ignore
    }
  }

  setLoopPoint(which) {
    const at = Number(this.audio.currentTime) || 0;
    if (which === 'a') {
      this.loopA = at;
      if (this.loopB != null && this.loopB <= this.loopA + 0.5) this.loopB = null;
      toast(`Точка A: ${formatSeconds(at)}`, 'info', 1800);
    } else {
      if (this.loopA == null) {
        toast('Сначала отметьте точку A клавишей [', 'info', 2200);
        return;
      }
      if (at <= this.loopA + 1) {
        toast('Точка B должна быть позже точки A', 'info', 2200);
        return;
      }
      this.loopB = at;
      toast(`Повтор фрагмента ${formatSeconds(this.loopA)} – ${formatSeconds(at)}`, 'success', 2200);
    }
    this.dispatchEvent(new CustomEvent('loop'));
  }

  clearLoop() {
    if (this.loopA == null && this.loopB == null) return;
    this.loopA = null;
    this.loopB = null;
    this.dispatchEvent(new CustomEvent('loop'));
    toast('Повтор фрагмента выключен', 'info', 1800);
  }

  setAutoplayRadio(enabled, persist = true) {
    this.autoplayRadio = Boolean(enabled);
    if (persist) {
      localStorage.setItem('nothing.autoplayRadio', String(this.autoplayRadio));
      this._syncSetting('autoplayRadio', this.autoplayRadio);
    }
    this.dispatchEvent(new CustomEvent('mode'));
  }

  async _extendWithRadio() {
    if (this._radioBusy || !this.current) return false;
    this._radioBusy = true;
    try {
      const data = await api.radio(this.current);
      const known = new Set(this.queue.map((track) => track.id));
      const tracks = ((data && data.tracks) || []).filter((track) => track && api.streamUrl(track) && !known.has(track.id));
      if (!tracks.length) return false;
      this.queue.push(...tracks.slice(0, 20));
      this._buildOrder();
      this.orderPos = Math.max(0, this.order.indexOf(this.index));
      this.next(true);
      this.dispatchEvent(new CustomEvent('queue'));
      toast('Радио продолжает очередь', 'info', 2200);
      return true;
    } catch {
      return false;
    } finally {
      this._radioBusy = false;
    }
  }

  /* ------------------------- Queue persistence ------------------------- */

  _schedulePersist() {
    clearTimeout(this._persistTimer);
    this._persistTimer = setTimeout(() => this._persistQueue(), 400);
  }

  _persistQueue() {
    try {
      if (!this.queue.length) {
        localStorage.removeItem('nothing.queue');
        return;
      }
      localStorage.setItem(
        'nothing.queue',
        JSON.stringify({
          at: Date.now(),
          index: this.index,
          context: this.context || {},
          tracks: this.queue.slice(0, 120)
        })
      );
    } catch {
      // очередь не поместилась в localStorage — не критично
    }
  }

  restoreSession() {
    if (this._restored) return false;
    this._restored = true;
    if (this.current) return false;
    try {
      const saved = JSON.parse(localStorage.getItem('nothing.queue') || 'null');
      if (!saved || !Array.isArray(saved.tracks) || !saved.tracks.length) return false;
      if (Date.now() - (Number(saved.at) || 0) > 7 * 24 * 3600 * 1000) return false;
      const tracks = saved.tracks.filter((track) => track && track.id && api.streamUrl(track));
      if (!tracks.length) return false;
      this.queue = tracks;
      this.index = Math.max(0, Math.min(tracks.length - 1, Number(saved.index) || 0));
      this.context = saved.context && typeof saved.context === 'object' ? saved.context : { title: 'Прошлая сессия', type: 'restore' };
      this._buildOrder();
      this.load(false);
      this.dispatchEvent(new CustomEvent('queue'));
      toast('Продолжаю прошлую очередь', 'info', 2000);
      return true;
    } catch {
      return false;
    }
  }

  restoreQueue(tracks, index = 0, context = {}) {
    if (!Array.isArray(tracks) || !tracks.length) return false;
    const queue = tracks.filter((track) => track && api.streamUrl(track));
    if (!queue.length) return false;
    this.queue = queue;
    this.context = context || {};
    this.index = Math.max(0, Math.min(queue.length - 1, Number(index) || 0));
    this._buildOrder();
    this.orderPos = Math.max(0, this.order.indexOf(this.index));
    this.load(false);
    this.dispatchEvent(new CustomEvent('queue'));
    this._schedulePersist();
    return true;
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
    listenStats.recordPlay(track);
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
    this._schedulePersist();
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

  async load(autoplay = true, startAt = null) {
    const track = this.current;
    if (!track) return;
    if (this.loopA != null || this.loopB != null) {
      this.loopA = null;
      this.loopB = null;
      this.dispatchEvent(new CustomEvent('loop'));
    }
    const token = ++this.playToken;
    this.loading = true;
    this.reported = false;
    this._historyKey = '';
    this.duration = Number(track.duration) || 0;
    this._pendingResume = startAt != null ? Math.max(0, Number(startAt) || 0) : this._resumePosition(track);
    this._quietResume = startAt != null;
    this._lastTick = 0;
    // Ручной переход отменяет активный кроссфейд и возвращает громкость.
    this._crossfadeToken += 1;
    this._stopShadow();
    if (this._crossfadeVolume != null) {
      this.audio.volume = clamp(Number(this._crossfadeVolume) || 0.8, 0, 1);
      this._crossfadeVolume = null;
    }
    this._crossfading = false;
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
      this._applyPendingResume();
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
    this._schedulePersist();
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
    this._schedulePersist();
  }

  jumpTo(index) {
    if (index < 0 || index >= this.queue.length) return;
    this.index = index;
    this.orderPos = this.order.indexOf(index);
    if (this.orderPos < 0) this.orderPos = 0;
    this.load(true);
    this.dispatchEvent(new CustomEvent('queue'));
    this._schedulePersist();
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
    this._schedulePersist();
    return true;
  }

  removeQueueItem(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.queue.length) return false;
    if (this.queue.length === 1) {
      this.clearQueue();
      return true;
    }
    const current = this.current;
    this.queue.splice(index, 1);
    let nextIndex = this.index;
    if (index < this.index) nextIndex -= 1;
    if (current) {
      const found = this.queue.findIndex((track) => track === current || track.id === current.id);
      nextIndex = found >= 0 ? found : Math.min(nextIndex, this.queue.length - 1);
    }
    this.index = Math.max(0, Math.min(this.queue.length - 1, nextIndex));
    this._buildOrder();
    this.orderPos = Math.max(0, this.order.indexOf(this.index));
    this.dispatchEvent(new CustomEvent('queue'));
    this._schedulePersist();
    return true;
  }

  dedupeQueue() {
    const seen = new Set();
    const current = this.current;
    const next = this.queue.filter((track) => {
      if (!track || !track.id || seen.has(track.id)) return false;
      seen.add(track.id);
      return true;
    });
    const removed = this.queue.length - next.length;
    if (removed < 1) return 0;
    this.queue = next;
    this.index = current ? Math.max(0, this.queue.findIndex((track) => track.id === current.id)) : 0;
    this._buildOrder();
    this.orderPos = Math.max(0, this.order.indexOf(this.index));
    this.dispatchEvent(new CustomEvent('queue'));
    this._schedulePersist();
    return removed;
  }

  clearPlayed() {
    if (this.index <= 0) return 0;
    const removed = this.index;
    this.queue = this.queue.slice(this.index);
    this.index = 0;
    this._buildOrder();
    this.orderPos = 0;
    this.dispatchEvent(new CustomEvent('queue'));
    this._schedulePersist();
    return removed;
  }

  get sleepActive() {
    return Boolean(this.sleepTimer || this.sleepMode === 'track');
  }

  get sleepLabel() {
    if (!this.sleepActive) return '';
    if (this.sleepMode === 'track') return 'после трека';
    if (this.sleepMode === 'tracks') {
      return `через ${this.sleepTracksLeft} ${this.sleepTracksLeft === 1 ? 'трек' : this.sleepTracksLeft < 5 ? 'трека' : 'треков'}`;
    }
    const minutes = Math.max(0, Math.ceil((this.sleepEndsAt - Date.now()) / 60000));
    return `${minutes} мин`;
  }

  setSleepTimer(value) {
    this.clearSleepTimer(false);
    if (value === 'track') {
      this.sleepMode = 'track';
    } else if (String(value).startsWith('tracks:')) {
      const count = Math.max(1, Math.min(50, Number(String(value).slice(7)) || 1));
      this.sleepMode = 'tracks';
      this.sleepTracksLeft = count;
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
    this.sleepTracksLeft = 0;
    this._fadeOutPause();
    this.dispatchEvent(new CustomEvent('sleep'));
    toast('Таймер сна: воспроизведение остановлено', 'info', 4000);
  }

  _fadeOutPause(seconds = 4) {
    if (this.audio.paused) {
      this.pause();
      return;
    }
    const start = this.audio.volume;
    const startedAt = Date.now();
    const step = () => {
      const progress = Math.min(1, (Date.now() - startedAt) / (seconds * 1000));
      this.audio.volume = Math.max(0, start * (1 - progress));
      if (progress < 1) {
        setTimeout(step, 100);
      } else {
        this.pause();
        this.audio.volume = start;
      }
    };
    step();
  }

  _onEnded() {
    this.forgetPosition(this.current);
    if (this.sleepMode === 'track') {
      this._finishSleep();
      return;
    }
    if (this.sleepMode === 'tracks') {
      this.sleepTracksLeft -= 1;
      if (this.sleepTracksLeft <= 0) {
        this._finishSleep();
        return;
      }
      this.dispatchEvent(new CustomEvent('sleep'));
    }
    if (this.repeat === 'one') {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    const atEnd = this.orderPos >= this.order.length - 1;
    if (atEnd && this.repeat !== 'all') {
      if (this.autoplayRadio) {
        this._extendWithRadio().then((extended) => {
          if (!extended) {
            this.playing = false;
            this.audio.currentTime = 0;
            this.dispatchEvent(new CustomEvent('state'));
            this.dispatchEvent(new CustomEvent('time'));
          }
        });
        return;
      }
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
    localStorage.setItem('nothing.repeat', this.repeat);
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
    if (persist) localStorage.setItem('nothing.volume', String(volume));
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
      localStorage.setItem('nothing.preset', this.preset);
      localStorage.setItem('nothing.rate', String(this.rate));
      localStorage.setItem('nothing.pitch', String(this.preservePitch));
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
    localStorage.setItem('nothing.rate', String(this.rate));
    localStorage.setItem('nothing.pitch', String(this.preservePitch));
    localStorage.setItem('nothing.preset', 'custom');
    this.dispatchEvent(new CustomEvent('rate'));
  }

  setBassBoost(enabled) {
    this.bassBoost = Boolean(enabled);
    this.ensureGraph();
    this._applyEq();
    this.dispatchEvent(new CustomEvent('mode'));
  }

  setEqPreset(name, persist = true) {
    let preset = EQ_PRESETS[name] ? name : 'flat';
    if (preset === 'custom' && !this.eqGains) preset = 'flat';
    this.eqPreset = preset;
    this.ensureGraph();
    this._applyEq();
    if (persist) this._syncSetting('eqPreset', preset);
    this.dispatchEvent(new CustomEvent('mode'));
  }

  setEqGain(band, value) {
    if (!['low', 'mid', 'high'].includes(band)) return;
    const preset = EQ_PRESETS[this.eqPreset] || EQ_PRESETS.flat;
    const base = this.eqPreset === 'custom' && this.eqGains
      ? this.eqGains
      : { low: preset.low, mid: preset.mid, high: preset.high };
    this.eqGains = { ...base, [band]: clamp(value, -12, 12) };
    this.eqPreset = 'custom';
    localStorage.setItem('nothing.eqGains', JSON.stringify(this.eqGains));
    this.ensureGraph();
    this._applyEq();
    this._syncSetting('eqPreset', 'custom');
    this.dispatchEvent(new CustomEvent('mode'));
  }

  resetEqGains() {
    this.eqGains = null;
    localStorage.removeItem('nothing.eqGains');
    this.setEqPreset('flat');
  }

  setReverb(enabled, persist = true) {
    this.reverb = Boolean(enabled);
    if (this.reverb) this.ensureGraph();
    this._applyReverb();
    if (persist) this._syncSetting('reverb', this.reverb);
    this.dispatchEvent(new CustomEvent('mode'));
  }

  setReverbAmount(value, persist = true) {
    this.reverbAmount = clamp(value, 0, 0.6);
    this._applyReverb();
    if (persist) {
      localStorage.setItem('nothing.reverbAmount', String(this.reverbAmount));
      this._syncSetting('reverbAmount', this.reverbAmount);
    }
    this.dispatchEvent(new CustomEvent('mode'));
  }

  setMono(enabled, persist = true) {
    this.mono = Boolean(enabled);
    localStorage.setItem('nothing.mono', String(this.mono));
    if (this.monoNode) this.monoNode.channelCount = this.mono ? 1 : 2;
    if (persist) this._syncSetting('mono', this.mono);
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
    if ('mono' in settings && Boolean(settings.mono) !== this.mono) this.setMono(Boolean(settings.mono), false);
    if ('reverbAmount' in settings && Number(settings.reverbAmount) !== this.reverbAmount) {
      this.setReverbAmount(Number(settings.reverbAmount), false);
    }
    if ('autoplayRadio' in settings && Boolean(settings.autoplayRadio) !== this.autoplayRadio) {
      this.setAutoplayRadio(Boolean(settings.autoplayRadio), false);
    }
    if ('crossfade' in settings) {
      const next = clamp(Number(settings.crossfade) || 0, 0, 12);
      if (next !== this.crossfade) {
        this.crossfade = next;
        this._syncSetting('crossfade', next);
      }
    }
    if ('visualizer' in settings) {
      const on = settings.visualizer !== false;
      if (on !== this.visualizer) this.setVisualizer(on);
    }
    this.dispatchEvent(new CustomEvent('mode'));
  }

  _syncSetting(key, value) {
    try {
      if (state && state.settings) state.settings[key] = value;
      localStorage.setItem(`nothing.${key}`, String(value));
      if (state.user) api.updateSettings({ [key]: value }).catch(() => {});
    } catch {
      // настройки необязательны — воспроизведение важнее
    }
  }

  _needsGraph() {
    return Boolean(this.bassBoost || this.reverb || this.mono || this.visualizer || (this.eqPreset && this.eqPreset !== 'flat'));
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
    const gains = this.eqPreset === 'custom' && this.eqGains ? this.eqGains : preset;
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
    set(this.bassNode, 'lowshelf', preset.lowFreq, gains.low + (this.bassBoost ? 6.5 : 0));
    set(this.midNode, 'peaking', preset.midFreq, gains.mid, preset.q);
    set(this.highNode, 'highshelf', preset.highFreq, gains.high);
  }

  _applyReverb() {
    if (!this.wetGain || !this.audioCtx) return;
    const amount = this.reverb ? this.reverbAmount : 0;
    try {
      const now = this.audioCtx.currentTime;
      this.wetGain.gain.cancelScheduledValues(now);
      this.wetGain.gain.setTargetAtTime(amount, now, 0.04);
    } catch {
      try { this.wetGain.gain.value = amount; } catch { /* ignore */ }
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
      this.monoNode = this.audioCtx.createGain();
      this.monoNode.channelCountMode = 'explicit';
      this.monoNode.channelCount = this.mono ? 1 : 2;
      this.dryGain = this.audioCtx.createGain();
      this.wetGain = this.audioCtx.createGain();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.74;
      this.analyserData = new Uint8Array(this.analyser.frequencyBinCount);
      this.sourceNode.connect(this.bassNode);
      this.bassNode.connect(this.midNode);
      this.midNode.connect(this.highNode);
      this.highNode.connect(this.analyser);
      this.analyser.connect(this.monoNode);
      this.monoNode.connect(this.dryGain);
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
    this._schedulePersist();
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
    this._schedulePersist();
    toast('Добавлено в очередь', 'success');
  }

  enqueue(tracks) {
    const list = (tracks || []).filter((track) => track && api.streamUrl(track));
    if (!list.length) return false;
    if (!this.queue.length) {
      this.setQueue(list, 0, { title: 'Очередь', type: 'queue' });
      return true;
    }
    this.queue.push(...list);
    this._buildOrder();
    this.dispatchEvent(new CustomEvent('queue'));
    this._schedulePersist();
    return true;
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
    this._schedulePersist();
  }

  _mediaMeta(track) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'Nothing',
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

function formatSeconds(value) {
  const total = Math.max(0, Math.floor(Number(value) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export const player = new Player();
