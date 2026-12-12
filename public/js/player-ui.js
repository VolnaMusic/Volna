import { api } from './api.js';
import {
  art,
  esc,
  fmtTime,
  icon,
  openMenu,
  openModal,
  toast
} from './ui.js';
import {
  isLiked,
  on,
  openAddToPlaylist,
  refreshLibrary,
  sourceName,
  state,
  toggleLike,
  updateBackdrop
} from './state.js';
import { player, SPEED_PRESETS, EQ_PRESETS } from './player.js';
import { startTrackRadio } from './track-radio.js';
import { createGlyphViz } from './visualizer.js';

let speedPop = null;
let eqPop = null;
let modesPop = null;
let barViz = null;
let npViz = null;
let compactMode = false;
let nowPlayingOpen = false;
let npSettingsOpen = false;
let queueOpen = false;
let dragging = false;
let dragQueueIndex = -1;
let lastQueueDrag = 0;
let karaokeOpen = false;
let karaokeKey = '';
let karaokeData = null;
let karaokeLines = [];
let karaokeIndex = -1;
const karaokeCache = new Map();
let npLyricsKey = '';
let npLyricsLines = [];
let npLyricsIndex = -1;
let npLyricsPlain = '';
let showRemaining = localStorage.getItem('nothing.showRemaining') === 'true';
let npLyricsOffset = Number(localStorage.getItem('nothing.lyricsOffset')) || 0;

export function initPlayerUI() {
  const host = document.getElementById('player');
  host.innerHTML = `
    <div class="player__progress" id="plTop"><div class="player__progressFill" id="plTopFill"></div></div>
    <div class="player__track" id="plTrack"></div>
    <div class="player__center">
      <div class="player__controls">
        <button class="icon-btn" data-p="shuffle" title="Перемешать">${icon('shuffle')}</button>
        <button class="icon-btn" data-p="prev" title="Предыдущий">${icon('prev')}</button>
        <button class="player__play" data-p="toggle" title="Играть / пауза" aria-label="Играть">${icon('play')}</button>
        <button class="icon-btn" data-p="stop" title="Остановить">${icon('stop')}</button>
        <button class="icon-btn" data-p="next" title="Следующий">${icon('next')}</button>
        <button class="icon-btn" data-p="repeat" title="Повтор">${icon('repeat')}</button>
      </div>
      <canvas class="glyph-viz glyph-viz--bar" id="plViz" aria-hidden="true"></canvas>
      <div class="player__seekrow">
        <span class="player__time" id="plNow">0:00</span>
        <div class="seek" id="plSeek" role="slider" aria-label="Позиция" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="seek__fill" id="plSeekFill"></div><div class="seek__thumb" id="plSeekThumb"></div></div>
        <span class="player__time player__time--right" id="plDur">0:00</span>
      </div>
    </div>
    <div class="player__right">
      <button class="speed-btn" id="plSpeedBtn" title="Скорость воспроизведения">${icon('bolt')}<span>Normal</span></button>
      <div class="player__extra">
        <button class="icon-btn audio-btn modes-btn" data-audiop="modes" title="Режимы песни" aria-haspopup="true" aria-expanded="false">${icon('equalizer')}<span class="audio-btn__label">Режимы</span></button>
        <button class="icon-btn" data-p="sleep" title="Таймер сна">${icon('moon')}</button>
      </div>
      <div class="volume">
        <button class="icon-btn" data-p="mute" id="plMute" title="Звук">${icon('volume')}</button>
        <div class="volume__slider"><input class="range" type="range" min="0" max="100" id="plVolume" aria-label="Громкость"></div>
      </div>
      <button class="icon-btn queue-btn" data-p="queue" title="Очередь">${icon('queue')}</button>
      <button class="icon-btn" data-p="mini" title="Мини-плеер">${icon('pip')}</button>
      <button class="icon-btn" data-p="expand" title="Развернуть плеер">${icon('expand')}</button>
    </div>`;

  host.querySelectorAll('[data-p]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.p;
      if (action === 'shuffle') player.toggleShuffle();
      if (action === 'prev') player.prev();
      if (action === 'toggle') player.toggle();
      if (action === 'stop') player.stop();
      if (action === 'next') player.next();
      if (action === 'repeat') player.cycleRepeat();
      if (action === 'mute') player.toggleMute();
      if (action === 'queue') toggleQueue();
      if (action === 'sleep') openSleepMenu(button);
      if (action === 'mini') toggleMiniPlayer();
      if (action === 'expand') openNowPlaying();
    });
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-audiop]');
    if (!button) return;
    const action = button.dataset.audiop;
    if (action === 'modes') openModesPop(button);
    if (action === 'eq') openEqPop(button);
    if (action === 'reverb') player.setReverb(!player.reverb);
    if (action === 'karaoke') toggleKaraoke();
    refreshAudioButtons();
  });

  const seek = host.querySelector('#plSeek');
  bindSeek(seek, (ratio) => {
    const fill = host.querySelector('#plSeekFill');
    const thumb = host.querySelector('#plSeekThumb');
    if (fill) fill.style.width = `${ratio * 100}%`;
    if (thumb) thumb.style.left = `${ratio * 100}%`;
  });
  const top = host.querySelector('#plTop');
  bindSeek(top, (ratio) => {
    host.querySelector('#plTopFill').style.width = `${ratio * 100}%`;
  });

  const volume = host.querySelector('#plVolume');
  volume.value = String(Math.round(player.audio.volume * 100));
  volume.addEventListener('input', () => player.setVolume(Number(volume.value) / 100));
  const volumeHost = host.querySelector('.volume');
  if (volumeHost) {
    volumeHost.addEventListener('wheel', (event) => {
      if (!event.target.closest('.volume__slider, #plVolume')) return;
      event.preventDefault();
      const step = Number(state.settings.volumeStep) || 0.05;
      player.setVolume(player.audio.volume + (event.deltaY < 0 ? step : -step));
    }, { passive: false });
  }

  const durationLabel = host.querySelector('#plDur');
  if (durationLabel) {
    durationLabel.style.cursor = 'pointer';
    durationLabel.title = 'Показать оставшееся время';
    durationLabel.addEventListener('click', () => {
      showRemaining = !showRemaining;
      localStorage.setItem('nothing.showRemaining', String(showRemaining));
      refreshTime();
    });
  }

  host.querySelector('#plSpeedBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    openSpeedPop(event.currentTarget);
  });

  player.addEventListener('track', () => {
    refreshTrack();
    syncRows();
    npLyricsKey = '';
    if (nowPlayingOpen) renderNowPlaying();
    if (karaokeOpen) loadKaraoke();
  });
  player.addEventListener('state', () => {
    refreshState();
    syncRows();
    if (nowPlayingOpen) refreshNowPlayingState();
    if (queueOpen) {
      const panel = document.getElementById('queuePanel');
      if (panel && !panel.hidden) refreshQueueHighlight();
    }
  });
  player.addEventListener('time', () => {
    refreshTime();
    if (nowPlayingOpen) {
      refreshNowPlayingTime();
      refreshNowPlayingLyrics();
    }
    if (karaokeOpen) refreshKaraoke();
  });
  player.addEventListener('mode', () => {
    refreshModes();
    refreshTime();
    if (nowPlayingOpen) paintNowPlayingSettings();
  });
  player.addEventListener('volume', () => {
    const slider = document.getElementById('plVolume');
    if (slider) slider.value = String(Math.round(player.audio.volume * 100));
    refreshVolumeIcon();
  });
  player.addEventListener('rate', () => {
    refreshSpeed();
    if (speedPop) paintSpeedPop();
    if (nowPlayingOpen) paintNowPlayingSettings();
  });
  player.addEventListener('queue', () => {
    if (queueOpen) renderQueue();
    if (nowPlayingOpen) renderNowPlayingQueue();
  });
  player.addEventListener('loaded', refreshTime);
  player.addEventListener('sleep', () => {
    refreshSleepButtons();
    if (nowPlayingOpen) paintNowPlayingSettings();
  });
  player.addEventListener('loop', () => {
    if (nowPlayingOpen) paintNowPlayingSettings();
  });

  // Живой отсчёт таймера сна, пока он включён.
  setInterval(() => {
    if (!player.sleepActive) return;
    refreshSleepButtons();
    if (nowPlayingOpen) {
      const sleepState = document.getElementById('npSleepState');
      if (sleepState) sleepState.textContent = player.sleepLabel;
    }
  }, 15000);

  refreshTrack();
  refreshState();
  refreshTime();
  refreshModes();
  refreshSpeed();
  refreshVolumeIcon();
  refreshSleepButtons();
  player.syncAudioSettings(state.settings);
  refreshAudioButtons();
  initBarVisualizer();

  // Settings can be changed from the settings view without reloading the app.
  const syncSettings = () => {
    player.syncAudioSettings(state.settings);
    if (state.settings && typeof state.settings.karaoke === 'boolean') {
      if (state.settings.karaoke === false && karaokeOpen) toggleKaraoke(false);
      else if (state.settings.karaoke === true && !karaokeOpen && player.current) toggleKaraoke(true);
    }
    refreshAudioButtons();
    if (barViz) barViz.refresh();
    if (npViz) npViz.refresh();
    if (nowPlayingOpen) paintNowPlayingSettings();
  };
  on('settings', syncSettings);
  on('mods-applied', syncSettings);
  window.addEventListener('focus', syncSettings);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncSettings();
  });

  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('seekbackward', () => player.seekBy(-10));
    navigator.mediaSession.setActionHandler('seekforward', () => player.seekBy(10));
    try {
      navigator.mediaSession.setActionHandler('stop', () => player.stop());
    } catch {
      // не все версии Chromium поддерживают действие stop
    }
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (speedPop) closeSpeedPop();
      if (eqPop) closeEqPop();
      if (modesPop) closeModesPop();
      if (karaokeOpen) toggleKaraoke(false);
      if (nowPlayingOpen) closeNowPlaying();
      if (queueOpen) toggleQueue(false);
    }
  });
}

function initBarVisualizer() {
  if (barViz) return;
  const canvas = document.getElementById('plViz');
  if (!canvas) return;
  barViz = createGlyphViz(canvas, { cols: 48, rows: 3 });
  if (barViz) barViz.start();
}

export function setCompactMode(force) {
  compactMode = typeof force === 'boolean' ? force : !compactMode;
  document.body.classList.toggle('compact-player', compactMode);
  if (window.desktop && typeof window.desktop.setCompact === 'function') {
    window.desktop.setCompact(compactMode);
  }
  const button = document.querySelector('[data-p="mini"]');
  if (button) {
    button.classList.toggle('is-on', compactMode);
    button.title = compactMode ? 'Вернуться в окно' : 'Мини-плеер';
  }
  if (compactMode) {
    if (nowPlayingOpen) closeNowPlaying();
    if (queueOpen) toggleQueue(false);
  }
  if (barViz) barViz.refresh();
}

export function toggleMiniPlayer(force) {
  setCompactMode(force);
}

function refreshTrack() {
  const host = document.getElementById('plTrack');
  const shell = document.getElementById('player');
  if (!host) return;
  const track = player.current;
  if (!track) {
    if (shell) {
      shell.classList.remove('has-track');
      shell.style.removeProperty('--player-cover');
    }
    host.innerHTML = `<div class="player__empty">
      <div class="player__cover">${icon('music')}</div>
      <div>
        <div class="player__title">Тишина</div>
        <div class="player__artist">Выберите трек, включите волну или загрузите файл</div>
      </div>
    </div>`;
    document.title = 'Nothing — музыка без границ';
    return;
  }
  const cover = api.cover(track);
  if (shell) {
    shell.classList.add('has-track');
    if (cover) shell.style.setProperty('--player-cover', `url("${cover.replace(/"/g, '%22')}")`);
    else shell.style.removeProperty('--player-cover');
  }
  const liked = isLiked(track);
  host.innerHTML = `<div class="player__cover" data-open-now title="Открыть плеер">${art(track, '')}</div>
    <div class="player__meta">
      <div class="player__title" data-open-now title="${esc(track.title)}">${esc(track.title)}</div>
      <div class="player__artist">${esc(track.artist)}<span class="dim"> · ${esc(sourceName(track))}</span></div>
    </div>
    <div class="player__track-actions">
      <button class="icon-btn ${liked ? 'liked is-liked' : ''}" data-like="${esc(track.id)}" data-pl-like title="${liked ? 'Убрать из любимых' : 'В любимые'}">${icon('heart')}</button>
      <button class="icon-btn add" data-pl-add title="В плейлист">${icon('plus')}</button>
    </div>`;
  host.querySelectorAll('[data-open-now]').forEach((el) => el.addEventListener('click', openNowPlaying));
  host.querySelector('[data-pl-like]').addEventListener('click', async () => {
    const likedNow = await toggleLike(track);
    host.querySelector('[data-pl-like]').classList.toggle('liked', likedNow);
    if (likedNow) toast('Добавлено в любимые', 'success');
  });
  host.querySelector('[data-pl-add]').addEventListener('click', () => openAddToPlaylist(track));
  document.title = `${track.title} · ${track.artist} — Nothing`;
  if (state.settings.coverBackground !== false) {
    state.coverUrl = api.cover(track);
    updateBackdrop();
  }
}

function refreshState() {
  const toggle = document.querySelector('[data-p="toggle"]');
  if (toggle) toggle.innerHTML = player.playing ? icon('pause') : icon('play');
  const host = document.getElementById('player');
  if (host) host.classList.toggle('is-playing', player.playing);
  const queueButton = document.querySelector('[data-p="queue"]');
  if (queueButton) {
    queueButton.classList.toggle('is-on', queueOpen);
    queueButton.dataset.count = player.queue.length > 99 ? '99+' : String(player.queue.length);
    queueButton.title = player.queue.length ? `Очередь: ${player.queue.length}` : 'Очередь';
  }
  syncRows();
}

function refreshTime() {
  const dur = Number.isFinite(player.audio.duration) && player.audio.duration > 0 ? player.audio.duration : player.duration || 0;
  const cur = player.audio.currentTime || 0;
  const ratio = dur ? Math.min(1, cur / dur) : 0;
  const now = document.getElementById('plNow');
  const end = document.getElementById('plDur');
  if (now) now.textContent = fmtTime(cur);
  if (end) end.textContent = showRemaining && dur ? `-${fmtTime(Math.max(0, dur - cur))}` : fmtTime(dur);
  const fill = document.getElementById('plSeekFill');
  const thumb = document.getElementById('plSeekThumb');
  const topFill = document.getElementById('plTopFill');
  const top = document.getElementById('plTop');
  if (fill) fill.style.width = `${ratio * 100}%`;
  if (thumb) thumb.style.left = `${ratio * 100}%`;
  if (topFill) topFill.style.width = `${ratio * 100}%`;
  if (top) top.style.setProperty('--p', `${ratio * 100}%`);
  const seek = document.getElementById('plSeek');
  if (seek) {
    seek.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    seek.setAttribute('aria-valuetext', `${fmtTime(cur)} из ${fmtTime(dur)}`);
  }
  if ('mediaSession' in navigator && dur) {
    try {
      navigator.mediaSession.setPositionState({ duration: dur, position: Math.min(cur, dur), playbackRate: player.audio.playbackRate });
    } catch {
      // ignore
    }
  }
}

function refreshModes() {
  const shuffle = document.querySelector('[data-p="shuffle"]');
  if (shuffle) shuffle.classList.toggle('is-on', player.shuffle);
  const repeat = document.querySelector('[data-p="repeat"]');
  if (repeat) {
    repeat.classList.toggle('is-on', player.repeat !== 'off');
    repeat.innerHTML = player.repeat === 'one' ? icon('repeatOne') : icon('repeat');
    repeat.title = player.repeat === 'one' ? 'Повтор трека' : player.repeat === 'all' ? 'Повтор очереди' : 'Повтор выключен';
  }
  refreshAudioButtons();
}

function refreshAudioButtons() {
  document.querySelectorAll('[data-audiop]').forEach((button) => {
    const action = button.dataset.audiop;
    const label = button.querySelector('.audio-btn__label');
    const setLabel = (text) => {
      if (label) label.textContent = text;
      else button.textContent = text;
    };
    if (action === 'modes') {
      const active = [];
      if (karaokeOpen) active.push('Караоке');
      if (player.eqPreset && player.eqPreset !== 'flat') active.push((EQ_PRESETS[player.eqPreset] || EQ_PRESETS.flat).short);
      if (player.reverb) active.push('Реверб');
      setLabel(active.length ? active.join(' · ') : 'Режимы');
      button.title = active.length ? `Режимы песни: ${active.join(', ')}` : 'Режимы песни';
      button.classList.toggle('is-on', active.length > 0);
      button.setAttribute('aria-expanded', String(Boolean(modesPop)));
    } else if (action === 'eq') {
      const preset = EQ_PRESETS[player.eqPreset] || EQ_PRESETS.flat;
      setLabel(`EQ · ${preset.short}`);
      button.title = `Эквалайзер: ${preset.label}`;
      button.classList.toggle('is-on', Boolean(player.eqPreset && player.eqPreset !== 'flat'));
    } else if (action === 'reverb') {
      setLabel('Реверб');
      button.classList.toggle('is-on', Boolean(player.reverb));
      button.setAttribute('aria-pressed', String(Boolean(player.reverb)));
    } else if (action === 'karaoke') {
      setLabel('Караоке');
      button.classList.toggle('is-on', karaokeOpen);
      button.setAttribute('aria-pressed', String(karaokeOpen));
    }
  });
}

function refreshSpeed() {
  const button = document.getElementById('plSpeedBtn');
  if (!button) return;
  const label =
    player.preset === 'slowed' ? 'Slowed' : player.preset === 'sped' ? 'Speed' : player.preset === 'normal' ? 'Normal' : `${player.rate.toFixed(2)}×`;
  button.querySelector('span').textContent = label;
  button.classList.toggle('is-modified', Math.abs(player.rate - 1) > 0.001);
  if (speedPop) paintSpeedPop();
}

function refreshVolumeIcon() {
  const button = document.getElementById('plMute');
  if (!button) return;
  const muted = player.audio.muted || player.audio.volume === 0;
  button.innerHTML = muted ? icon('mute') : player.audio.volume < 0.4 ? icon('volumeLow') : icon('volume');
}

function bindSeek(el, onPreview) {
  if (!el) return;
  const ratioFromEvent = (event) => {
    const rect = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  };
  el.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    dragging = true;
    el.setPointerCapture && el.setPointerCapture(event.pointerId);
    const ratio = ratioFromEvent(event);
    onPreview(ratio);
    player.seekRatio(ratio);
    const move = (moveEvent) => {
      if (!dragging) return;
      const r = ratioFromEvent(moveEvent);
      onPreview(r);
      player.seekRatio(r);
    };
    const up = () => {
      dragging = false;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
}

function refreshSleepButtons() {
  document.querySelectorAll('[data-p="sleep"], [data-np-sleep]').forEach((button) => {
    button.classList.toggle('is-on', player.sleepActive);
    button.title = player.sleepActive ? `Таймер сна: ${player.sleepLabel}` : 'Таймер сна';
  });
}

function openSleepMenu(anchor) {
  const items = [10, 15, 30, 45, 60, 90, 120].map((minutes) => ({
    key: `min-${minutes}`,
    label: `Через ${minutes} мин`,
    icon: 'clock',
    action: () => {
      player.setSleepTimer(minutes);
      refreshSleepButtons();
      toast(`Таймер сна: ${minutes} мин`, 'success');
    }
  }));
  items.push(
    { key: 'track', label: 'После текущего трека', icon: 'wave', action: () => {
      player.setSleepTimer('track');
      refreshSleepButtons();
      toast('Таймер сна: после текущего трека', 'success');
    } },
    { key: 'tracks3', label: 'Через 3 трека', icon: 'queue', action: () => {
      player.setSleepTimer('tracks:3');
      refreshSleepButtons();
      toast('Таймер сна: через 3 трека', 'success');
    } }
  );
  if (player.sleepActive) {
    items.push('-', {
      key: 'off',
      label: `Выключить таймер (${player.sleepLabel})`,
      icon: 'x',
      danger: true,
      action: () => {
        player.clearSleepTimer();
        refreshSleepButtons();
        toast('Таймер сна выключен', 'info');
      }
    });
  }
  const rect = anchor.getBoundingClientRect();
  openMenu(items, rect.right, rect.bottom + 6);
}

function openSpeedPop(anchor) {
  if (speedPop) {
    closeSpeedPop();
    return;
  }
  speedPop = document.createElement('div');
  speedPop.className = 'speed-pop';
  document.body.append(speedPop);
  paintSpeedPop();
  const rect = anchor.getBoundingClientRect();
  speedPop.style.right = `${Math.max(12, window.innerWidth - rect.right - 10)}px`;
  const close = (event) => {
    if (speedPop && !speedPop.contains(event.target) && !anchor.contains(event.target)) closeSpeedPop();
  };
  setTimeout(() => document.addEventListener('click', close), 0);
  speedPop._close = close;
}

function closeSpeedPop() {
  if (!speedPop) return;
  if (speedPop._close) document.removeEventListener('click', speedPop._close);
  speedPop.remove();
  speedPop = null;
}

function paintSpeedPop() {
  if (!speedPop) return;
  speedPop.innerHTML = `
    <div class="pop__title">Скорость и тон</div>
    <div class="speed-presets">
      ${Object.entries(SPEED_PRESETS)
        .map(
          ([id, preset]) => `<button class="speed-preset ${player.preset === id ? 'is-active' : ''}" data-preset="${id}">
            <b>${preset.label}</b><span>${preset.hint}</span>
          </button>`
        )
        .join('')}
    </div>
    <div class="speed-slider-row">
      <input class="range" type="range" min="50" max="200" value="${Math.round(player.rate * 100)}" id="spRange">
      <span class="speed-value">${player.rate.toFixed(2)}×</span>
    </div>
    <div class="pop-row">
      <span>Сохранять тон</span>
      <button class="switch ${player.preservePitch ? 'is-on' : ''}" data-pitch role="switch" aria-checked="${player.preservePitch}"></button>
    </div>
    <div class="note" style="margin-top:10px">Slowed замедляет и понижает тон. Speed ускоряет и повышает.</div>`;

  speedPop.querySelectorAll('[data-preset]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      player.setPreset(button.dataset.preset);
      paintSpeedPop();
    });
  });
  const range = speedPop.querySelector('#spRange');
  range.addEventListener('input', () => {
    player.setRate(Number(range.value) / 100, true);
    const value = speedPop.querySelector('.speed-value');
    if (value) value.textContent = player.rate.toFixed(2);
    speedPop.querySelectorAll('[data-preset]').forEach((b) => b.classList.remove('is-active'));
  });
  speedPop.querySelector('[data-pitch]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setRate(player.rate, !player.preservePitch);
    paintSpeedPop();
  });
}

/* ------------------------- Equalizer ------------------------- */

function openEqPop(anchor) {
  if (eqPop) {
    closeEqPop();
    return;
  }
  eqPop = document.createElement('div');
  eqPop.className = 'audio-pop eq-pop';
  document.body.append(eqPop);
  paintEqPop();
  const rect = anchor.getBoundingClientRect();
  eqPop.style.right = `${Math.max(12, window.innerWidth - rect.right - 10)}px`;
  const close = (event) => {
    if (eqPop && !eqPop.contains(event.target) && !event.target.closest('[data-audiop="eq"]')) closeEqPop();
  };
  setTimeout(() => document.addEventListener('click', close), 0);
  eqPop._close = close;
}

function closeEqPop() {
  if (!eqPop) return;
  if (eqPop._close) document.removeEventListener('click', eqPop._close);
  eqPop.remove();
  eqPop = null;
}

/* ------------------------- Song modes menu ------------------------- */

function openModesPop(anchor) {
  if (modesPop) {
    closeModesPop();
    return;
  }
  closeEqPop();
  modesPop = document.createElement('div');
  modesPop.className = 'audio-pop modes-pop';
  document.body.append(modesPop);
  paintModesPop();
  const rect = anchor.getBoundingClientRect();
  modesPop.style.right = `${Math.max(12, window.innerWidth - rect.right - 10)}px`;
  const close = (event) => {
    if (modesPop && !modesPop.contains(event.target) && !event.target.closest('[data-audiop="modes"]')) closeModesPop();
  };
  setTimeout(() => document.addEventListener('click', close), 0);
  modesPop._close = close;
  refreshAudioButtons();
}

function closeModesPop() {
  if (!modesPop) return;
  if (modesPop._close) document.removeEventListener('click', modesPop._close);
  modesPop.remove();
  modesPop = null;
  refreshAudioButtons();
}

function paintModesPop() {
  if (!modesPop) return;
  const eqPreset = EQ_PRESETS[player.eqPreset] || EQ_PRESETS.flat;
  const modeRow = (mode, glyph, title, subtitle, active) => `<button class="mode-row ${active ? 'is-active' : ''}" data-mode="${mode}">
    <span class="mode-row__icon">${icon(glyph)}</span>
    <span class="mode-row__text"><b>${esc(title)}</b><small>${esc(subtitle)}</small></span>
    <span class="mode-row__state">${active ? 'Вкл' : 'Выкл'}</span>
  </button>`;
  modesPop.innerHTML = `<div class="pop__title">Режимы песни</div>
    <div class="modes-list">
      ${modeRow('karaoke', 'karaoke', 'Караоке', karaokeOpen ? 'Текст на экране' : 'Синхронный текст песни', karaokeOpen)}
      ${modeRow('eq', 'equalizer', 'Эквалайзер', eqPreset.label, player.eqPreset !== 'flat')}
      ${modeRow('reverb', 'wave', 'Реверб', 'Объём и эхо', Boolean(player.reverb))}
    </div>
    <div class="pop__title pop__title--sub">Пресеты эквалайзера</div>
    <div class="eq-presets">
      ${Object.entries(EQ_PRESETS)
        .map(
          ([id, preset]) => `<button class="eq-preset ${player.eqPreset === id ? 'is-active' : ''}" data-mode-eq="${id}">
            <b>${esc(preset.label)}</b><span>${esc(preset.short)}</span>
          </button>`
        )
        .join('')}
    </div>
    <div class="pop-row">
      <span>Реверб</span>
      <button class="switch ${player.reverb ? 'is-on' : ''}" data-mode-reverb role="switch" aria-checked="${player.reverb}"></button>
    </div>
    <div class="pop-row">
      <span>Радио после очереди</span>
      <button class="switch ${player.autoplayRadio ? 'is-on' : ''}" data-mode-radio role="switch" aria-checked="${player.autoplayRadio}"></button>
    </div>
    <div class="pop-row">
      <span>Моно-звук</span>
      <button class="switch ${player.mono ? 'is-on' : ''}" data-mode-mono role="switch" aria-checked="${player.mono}"></button>
    </div>
    <button class="mode-reset" data-mode-reset>${icon('refresh')}<span>Обычный режим</span></button>
    <div class="note">Караоке загружает текст через LRCLIB. Звуковые эффекты работают через Web Audio и доступны не для всех потоков.</div>`;

  modesPop.querySelector('[data-mode="karaoke"]').addEventListener('click', (event) => {
    event.stopPropagation();
    toggleKaraoke();
    closeModesPop();
  });
  modesPop.querySelector('[data-mode="eq"]').addEventListener('click', (event) => {
    event.stopPropagation();
    const next = player.eqPreset === 'flat' ? 'bass' : 'flat';
    player.setEqPreset(next);
    paintModesPop();
    refreshAudioButtons();
  });
  modesPop.querySelector('[data-mode="reverb"]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setReverb(!player.reverb);
    paintModesPop();
    refreshAudioButtons();
  });
  modesPop.querySelectorAll('[data-mode-eq]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      player.setEqPreset(button.dataset.modeEq);
      paintModesPop();
      refreshAudioButtons();
    });
  });
  modesPop.querySelector('[data-mode-reverb]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setReverb(!player.reverb);
    paintModesPop();
    refreshAudioButtons();
  });
  modesPop.querySelector('[data-mode-radio]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setAutoplayRadio(!player.autoplayRadio);
    paintModesPop();
  });
  modesPop.querySelector('[data-mode-mono]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setMono(!player.mono);
    paintModesPop();
  });
  modesPop.querySelector('[data-mode-reset]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setEqPreset('flat');
    player.setReverb(false);
    if (karaokeOpen) toggleKaraoke(false);
    toast('Обычный режим включён');
    closeModesPop();
  });
}

function paintEqPop() {
  if (!eqPop) return;
  const preset = EQ_PRESETS[player.eqPreset] || EQ_PRESETS.flat;
  const gains = player.eqPreset === 'custom' && player.eqGains ? player.eqGains : preset;
  eqPop.innerHTML = `<div class="pop__title">Эквалайзер</div>
    <div class="eq-presets">
      ${Object.entries(EQ_PRESETS)
        .map(
          ([id, item]) => `<button class="eq-preset ${player.eqPreset === id ? 'is-active' : ''}" data-eq="${id}">
            <b>${esc(item.label)}</b><span>${esc(item.short)}</span>
          </button>`
        )
        .join('')}
    </div>
    <div class="eq-bands">
      ${[
        ['low', 'Низкие', preset.lowFreq],
        ['mid', 'Средние', preset.midFreq],
        ['high', 'Высокие', preset.highFreq]
      ]
        .map(
          ([band, label, freq]) => `<div class="eq-band">
            <label>${label}<small>${freq} Гц</small></label>
            <input class="range" type="range" min="-12" max="12" step="1" value="${Math.round(Number(gains[band]) || 0)}" data-eq-band="${band}" aria-label="${label} частоты">
            <span>${Math.round(Number(gains[band]) || 0)} дБ</span>
          </div>`
        )
        .join('')}
    </div>
    <button class="mode-reset" data-eq-reset>${icon('refresh')}<span>Сбросить эквалайзер</span></button>
    <div class="pop-row">
      <span>Реверб</span>
      <button class="switch ${player.reverb ? 'is-on' : ''}" data-eq-reverb role="switch" aria-checked="${player.reverb}"></button>
    </div>
    <div class="note" style="margin-top:10px">Эффекты применяются через Web Audio и работают не для всех потоков.</div>`;
  eqPop.querySelectorAll('[data-eq]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      player.setEqPreset(button.dataset.eq);
      paintEqPop();
      refreshAudioButtons();
    });
  });
  eqPop.querySelectorAll('[data-eq-band]').forEach((range) => {
    range.addEventListener('input', () => {
      player.setEqGain(range.dataset.eqBand, Number(range.value));
      const value = range.parentElement.querySelector('span');
      if (value) value.textContent = `${range.value} дБ`;
      eqPop.querySelectorAll('[data-eq]').forEach((button) => button.classList.toggle('is-active', button.dataset.eq === 'custom'));
    });
  });
  eqPop.querySelector('[data-eq-reset]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.resetEqGains();
    paintEqPop();
    refreshAudioButtons();
  });
  eqPop.querySelector('[data-eq-reverb]').addEventListener('click', (event) => {
    event.stopPropagation();
    player.setReverb(!player.reverb);
    paintEqPop();
    refreshAudioButtons();
  });
}

export function syncRows() {
  const current = player.current;
  document.querySelectorAll('.track[data-track-id]').forEach((row) => {
    const isCurrent = Boolean(current && row.dataset.trackId === current.id);
    row.classList.toggle('is-current', isCurrent);
    const inner = row.querySelector('.track__num-inner');
    if (inner) {
      if (isCurrent) inner.innerHTML = '<span class="track__eq"><i></i><i></i><i></i></span>';
      else inner.textContent = row.dataset.index || '';
    }
  });
  document.querySelectorAll('.queue-item[data-queue-id]').forEach((row) => {
    row.classList.toggle('is-current', Boolean(current && row.dataset.queueId === current.id));
  });
  document.querySelectorAll('.tracklist').forEach((list) => {
    list.classList.toggle('is-paused', !player.playing);
  });
}

/* ------------------------- Queue panel ------------------------- */

export function toggleQueue(force) {
  queueOpen = force != null ? force : !queueOpen;
  const panel = document.getElementById('queuePanel');
  if (!panel) return;
  if (!queueOpen) {
    panel.hidden = true;
    refreshState();
    return;
  }
  panel.hidden = false;
  panel.style.display = 'flex';
  renderQueue();
  refreshState();
}

const queueView = { filter: '', sort: 'order' };

function queueEntries() {
  let list = player.queue.map((track, index) => ({ track, index }));
  const needle = queueView.filter.trim().toLowerCase();
  if (needle) {
    list = list.filter(({ track }) => `${track.title} ${track.artist}`.toLowerCase().includes(needle));
  }
  if (queueView.sort === 'title') list = [...list].sort((a, b) => String(a.track.title).localeCompare(String(b.track.title), 'ru'));
  if (queueView.sort === 'artist') list = [...list].sort((a, b) => String(a.track.artist).localeCompare(String(b.track.artist), 'ru'));
  if (queueView.sort === 'duration') list = [...list].sort((a, b) => (Number(a.track.duration) || 0) - (Number(b.track.duration) || 0));
  return list;
}

function renderQueue() {
  const panel = document.getElementById('queuePanel');
  if (!panel) return;
  const tracks = player.queue;
  panel.innerHTML = `<div class="queue-panel__head">
      <div><h3>Очередь</h3><p>${tracks.length} ${tracks.length === 1 ? 'трек' : 'треков'} · ${esc(player.context.title || 'Сейчас играет')}</p></div>
      <div class="row" style="gap:2px">
        ${tracks.length ? `<button class="icon-btn" data-q-save title="Сохранить очередь в плейлист">${icon('save')}</button>` : ''}
        <button class="icon-btn" data-q-close title="Закрыть">${icon('x')}</button>
        <button class="icon-btn" data-q-clear title="Очистить">${icon('trash')}</button>
      </div>
    </div>
    ${tracks.length ? `<div class="queue-panel__tools">
      <label class="queue-filter">${icon('search')}<input data-q-filter placeholder="Найти в очереди" aria-label="Фильтр очереди" value="${esc(queueView.filter)}"></label>
      <select class="queue-sort" data-q-sort aria-label="Сортировка очереди">
        <option value="order" ${queueView.sort === 'order' ? 'selected' : ''}>По порядку</option>
        <option value="title" ${queueView.sort === 'title' ? 'selected' : ''}>Название</option>
        <option value="artist" ${queueView.sort === 'artist' ? 'selected' : ''}>Исполнитель</option>
        <option value="duration" ${queueView.sort === 'duration' ? 'selected' : ''}>Длительность</option>
      </select>
      <button class="icon-btn" data-q-dedupe title="Убрать дубликаты">${icon('layers')}</button>
      <button class="icon-btn" data-q-played title="Убрать прослушанные">${icon('check')}</button>
    </div>` : ''}
    <div class="queue-panel__body" data-q-list></div>`;
  panel.querySelector('[data-q-close]').addEventListener('click', () => toggleQueue(false));
  const saveQueue = panel.querySelector('[data-q-save]');
  if (saveQueue) saveQueue.addEventListener('click', () => saveQueueAsPlaylist(tracks));
  panel.querySelector('[data-q-clear]').addEventListener('click', () => {
    const snapshot = { tracks: [...player.queue], index: player.index, context: { ...player.context } };
    player.clearQueue();
    renderQueue();
    toggleQueue(false);
    toast('Очередь очищена', 'info', 7000, {
      label: 'Вернуть',
      onClick: () => {
        if (player.restoreQueue(snapshot.tracks, snapshot.index, snapshot.context)) toast('Очередь восстановлена', 'success');
      }
    });
  });
  const filter = panel.querySelector('[data-q-filter]');
  if (filter) {
    filter.addEventListener('input', () => {
      queueView.filter = filter.value;
      renderQueueList();
    });
  }
  const sort = panel.querySelector('[data-q-sort]');
  if (sort) {
    sort.addEventListener('change', () => {
      queueView.sort = sort.value;
      renderQueueList();
    });
  }
  const dedupe = panel.querySelector('[data-q-dedupe]');
  if (dedupe) {
    dedupe.addEventListener('click', () => {
      const removed = player.dedupeQueue();
      toast(removed ? `Убрано дубликатов: ${removed}` : 'Дубликатов нет', removed ? 'success' : 'info');
      renderQueue();
    });
  }
  const played = panel.querySelector('[data-q-played]');
  if (played) {
    played.addEventListener('click', () => {
      const removed = player.clearPlayed();
      toast(removed ? `Убрано прослушанных: ${removed}` : 'Прослушанных треков нет', removed ? 'success' : 'info');
      renderQueue();
    });
  }
  renderQueueList();
}

function renderQueueList() {
  const panel = document.getElementById('queuePanel');
  const body = panel && panel.querySelector('[data-q-list]');
  if (!body) return;
  const entries = queueEntries();
  const canDrag = queueView.sort === 'order' && !queueView.filter.trim();
  body.innerHTML = entries
    .map(
      ({ track, index }) => `<div class="queue-item ${player.current && player.current.id === track.id ? 'is-current' : ''}" data-queue-index="${index}" data-queue-id="${esc(track.id)}" ${canDrag ? 'draggable="true"' : ''} title="${canDrag ? 'Перетащите, чтобы изменить порядок' : esc(track.title)}">
        ${canDrag ? '<span class="queue-item__drag" aria-hidden="true">⋮⋮</span>' : '<span class="queue-item__drag" aria-hidden="true"></span>'}
        ${art(track, '', '', 250)}
        <div class="queue-item__meta">
          <div class="queue-item__title">${esc(track.title)}</div>
          <div class="queue-item__artist">${esc(track.artist)}</div>
        </div>
        <span class="queue-item__dur">${track.duration ? fmtTime(track.duration) : ''}</span>
        <button class="icon-btn queue-item__remove" data-q-remove="${index}" title="Убрать из очереди" aria-label="Убрать ${esc(track.title)} из очереди">${icon('x')}</button>
      </div>`
    )
    .join('') || `<p class="note" style="padding:16px">${player.queue.length ? 'Ничего не найдено' : 'Очередь пуста'}</p>`;
  body.querySelectorAll('[data-q-remove]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      player.removeQueueItem(Number(button.dataset.qRemove));
      renderQueue();
    });
  });
  body.querySelectorAll('[data-queue-index]').forEach((item) => {
    item.addEventListener('click', () => {
      if (Date.now() - lastQueueDrag < 250) return;
      player.jumpTo(Number(item.dataset.queueIndex));
    });
    item.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const index = Number(item.dataset.queueIndex);
      const track = player.queue[index];
      if (!track) return;
      openMenu(
        [
          { key: 'play', label: 'Играть', icon: 'play', action: () => player.jumpTo(index) },
          { key: 'next', label: 'Слушать следующим', icon: 'queue', action: () => player.addNext(track) },
          '-',
          {
            key: 'remove',
            label: 'Убрать из очереди',
            icon: 'trash',
            danger: true,
            action: () => {
              player.removeQueueItem(index);
              renderQueue();
            }
          }
        ],
        event.clientX,
        event.clientY
      );
    });
    if (!canDrag) return;
    item.addEventListener('dragstart', (event) => {
      dragQueueIndex = Number(item.dataset.queueIndex);
      lastQueueDrag = Date.now();
      item.classList.add('is-dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(dragQueueIndex));
      }
    });
    item.addEventListener('dragover', (event) => {
      if (dragQueueIndex < 0) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      item.classList.add('drag-over');
    });
    item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
    item.addEventListener('drop', (event) => {
      if (dragQueueIndex < 0) return;
      event.preventDefault();
      event.stopPropagation();
      const from = dragQueueIndex;
      const to = Number(item.dataset.queueIndex);
      dragQueueIndex = -1;
      lastQueueDrag = Date.now();
      player.moveQueueItem(from, to);
      renderQueue();
    });
    item.addEventListener('dragend', () => {
      dragQueueIndex = -1;
      lastQueueDrag = Date.now();
      item.classList.remove('is-dragging');
      item.classList.remove('drag-over');
    });
  });
}

function saveQueueAsPlaylist(tracks) {
  const unique = (tracks || []).filter(
    (track, index, list) => track && track.id && list.findIndex((item) => item.id === track.id) === index
  );
  if (!unique.length) return toast('Очередь пуста', 'info');
  const defaultName = `Очередь · ${new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`;
  openModal({
    title: 'Сохранить очередь',
    sub: `${unique.length} ${unique.length === 1 ? 'трек станет' : unique.length < 5 ? 'трека станут' : 'треков станут'} новым плейлистом`,
    body: `<div class="field"><label>Название</label><input class="input" data-name value="${esc(defaultName)}" maxlength="60"></div>
      <div class="modal__actions">
        <button class="btn btn--ghost" data-close>Отмена</button>
        <button class="btn btn--accent" data-save>${icon('save')} Сохранить</button>
      </div>`,
    onMount(root, close) {
      const input = root.querySelector('[data-name]');
      const button = root.querySelector('[data-save]');
      const submit = async () => {
        const name = input.value.trim();
        if (!name) {
          input.focus();
          return;
        }
        button.disabled = true;
        try {
          const created = await api.createPlaylist(name, 'Очередь воспроизведения Nothing');
          const id = created && created.playlist && created.playlist.id;
          if (!id) throw new Error('Сервер не вернул плейлист');
          let added = 0;
          for (const track of unique) {
            try {
              await api.addTrackToPlaylist(id, track);
              added += 1;
            } catch {
              // Трек из внешнего сервиса мог стать недоступен — сохраняем остальные.
            }
          }
          await refreshLibrary(true);
          close();
          toast(`Сохранено в «${name}»: ${added} ${added === 1 ? 'трек' : added < 5 ? 'трека' : 'треков'}`, 'success');
        } catch (err) {
          toast(err.message || 'Не удалось сохранить очередь', 'error');
        } finally {
          button.disabled = false;
        }
      };
      button.addEventListener('click', submit);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') submit();
      });
    }
  });
}

function refreshQueueHighlight() {
  syncRows();
}

/* ------------------------- Now playing ------------------------- */

export function openNowPlaying() {
  if (!player.current) {
    toast('Сначала выберите трек');
    return;
  }
  nowPlayingOpen = true;
  const overlay = document.getElementById('nowPlaying');
  overlay.hidden = false;
  renderNowPlaying();
}

export function closeNowPlaying() {
  nowPlayingOpen = false;
  npSettingsOpen = false;
  npLyricsKey = '';
  npLyricsLines = [];
  npLyricsIndex = -1;
  if (npViz) {
    npViz.destroy();
    npViz = null;
  }
  const overlay = document.getElementById('nowPlaying');
  if (overlay) overlay.hidden = true;
}

function nowPlayingSettingsHtml() {
  return `<div class="now-playing__settings" id="npSettings" ${npSettingsOpen ? '' : 'hidden'}>
    <div class="np-settings__head">
      <span>${icon('settings')} Настройки песни</span>
      <button class="icon-btn" data-np-settings-close title="Скрыть настройки">${icon('x')}</button>
    </div>
    <div class="np-settings__group">
      <div class="pop__title">Скорость и тон</div>
      <div class="speed-presets">
        ${Object.entries(SPEED_PRESETS)
          .map(
            ([id, preset]) => `<button class="speed-preset ${player.preset === id ? 'is-active' : ''}" data-np-preset="${id}">
              <b>${esc(preset.label)}</b><span>${esc(preset.hint)}</span>
            </button>`
          )
          .join('')}
      </div>
      <div class="speed-slider-row">
        <input class="range" type="range" min="50" max="200" value="${Math.round(player.rate * 100)}" id="npRateRange">
        <span class="speed-value" id="npRateValue">${player.rate.toFixed(2)}×</span>
      </div>
      <div class="pop-row">
        <span>Сохранять тон</span>
        <button class="switch ${player.preservePitch ? 'is-on' : ''}" data-np-pitch role="switch" aria-checked="${player.preservePitch}"></button>
      </div>
    </div>
    <div class="np-settings__group">
      <div class="pop__title">Звук и эффекты</div>
      <div class="eq-presets">
        ${Object.entries(EQ_PRESETS)
          .map(
            ([id, preset]) => `<button class="eq-preset ${player.eqPreset === id ? 'is-active' : ''}" data-np-eq="${id}">
              <b>${esc(preset.label)}</b><span>${esc(preset.short)}</span>
            </button>`
          )
          .join('')}
      </div>
      <div class="pop-row">
        <span>Реверб</span>
        <button class="switch ${player.reverb ? 'is-on' : ''}" data-np-reverb role="switch" aria-checked="${player.reverb}"></button>
      </div>
      <div class="pop-row">
        <span>Глубина реверба</span>
        <input class="range" type="range" min="0" max="60" value="${Math.round(player.reverbAmount * 100)}" data-np-reverb-amount aria-label="Глубина реверба">
      </div>
      <div class="pop-row">
        <span>Моно-звук</span>
        <button class="switch ${player.mono ? 'is-on' : ''}" data-np-mono role="switch" aria-checked="${player.mono}"></button>
      </div>
      <div class="pop-row">
        <span>Радио после очереди</span>
        <button class="switch ${player.autoplayRadio ? 'is-on' : ''}" data-np-autoplay role="switch" aria-checked="${player.autoplayRadio}"></button>
      </div>
      <div class="pop-row">
        <span>Караоке-текст</span>
        <button class="switch ${karaokeOpen ? 'is-on' : ''}" data-np-karaoke role="switch" aria-checked="${karaokeOpen}"></button>
      </div>
    </div>
    <div class="np-settings__group">
      <div class="pop__title">Таймер сна</div>
      <div class="sleep-presets">
        ${[15, 30, 45, 60, 90]
          .map((min) => `<button class="eq-preset" data-np-sleep-min="${min}"><b>${min} мин</b><span>стоп</span></button>`)
          .join('')}
        <button class="eq-preset ${player.sleepMode === 'track' ? 'is-active' : ''}" data-np-sleep="track"><b>После трека</b><span>стоп</span></button>
        <button class="eq-preset ${player.sleepMode === 'tracks' ? 'is-active' : ''}" data-np-sleep="tracks"><b>Через 3 трека</b><span>стоп</span></button>
      </div>
      <div class="pop-row">
        <span id="npSleepState">${player.sleepActive ? esc(player.sleepLabel) : 'Выключен'}</span>
        <button class="btn btn--sm btn--ghost" data-np-sleep-off>Выключить</button>
      </div>
    </div>
    <div class="np-settings__group">
      <div class="pop__title">Повтор фрагмента A–B</div>
      <div class="sleep-presets">
        <button class="eq-preset ${player.loopA != null ? 'is-active' : ''}" data-np-loop="a"><b>Точка A</b><span>${player.loopA != null ? fmtTime(player.loopA) : '['}</span></button>
        <button class="eq-preset ${player.loopB != null ? 'is-active' : ''}" data-np-loop="b"><b>Точка B</b><span>${player.loopB != null ? fmtTime(player.loopB) : ']'}</span></button>
        <button class="eq-preset" data-np-loop="clear"><b>Сброс</b><span>\</span></button>
      </div>
      <div class="pop-row">
        <span id="npLoopState">${player.loopA != null && player.loopB != null ? `${fmtTime(player.loopA)} – ${fmtTime(player.loopB)}` : 'Фрагмент не выбран'}</span>
      </div>
    </div>
  </div>`;
}

function renderNowPlaying() {
  const overlay = document.getElementById('nowPlaying');
  if (!overlay || !nowPlayingOpen) return;
  const track = player.current;
  if (!track) {
    closeNowPlaying();
    return;
  }
  const cover = api.cover(track);
  const liked = isLiked(track);
  overlay.innerHTML = `
    <div class="now-playing__bg" style="${cover ? `background-image:url('${cover.replace(/'/g, '%27')}')` : ''}"></div>
    <div class="now-playing__top">
      <div>
        <div class="now-playing__kicker">${esc(player.context.title || 'Сейчас играет')}</div>
      </div>
      <div class="row" style="gap:4px">
        <button class="icon-btn" data-np-queue title="Очередь">${icon('queue')}</button>
        <button class="icon-btn" data-np-close title="Свернуть">${icon('collapse')}</button>
      </div>
    </div>
    <div class="now-playing__body">
      <div class="now-playing__art">${art(track, '', '', 1000)}</div>
      <div class="now-playing__info">
        <div class="now-playing__title">${esc(track.title)}</div>
        <div class="now-playing__artist">${esc(track.artist)}</div>
        <div class="now-playing__album">${esc(track.album || '')} ${track.source ? `· ${esc(sourceName(track))}` : ''}</div>
        <canvas class="glyph-viz glyph-viz--np" id="npViz" aria-hidden="true"></canvas>
        <div class="now-playing__seek">
          <div class="seek" id="npSeek" role="slider" aria-label="Позиция трека" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="seek__fill" id="npFill"></div><div class="seek__thumb" id="npThumb"></div></div>
          <div class="now-playing__times"><span id="npCur">0:00</span><span id="npDur">0:00</span></div>
        </div>
        <div class="now-playing__controls">
          <button class="icon-btn ${player.shuffle ? 'is-on' : ''}" data-np-shuffle title="Перемешать">${icon('shuffle')}</button>
          <button class="icon-btn" data-np-prev title="Предыдущий">${icon('prev')}</button>
          <button class="now-playing__play" data-np-toggle title="Играть / пауза">${player.playing ? icon('pause') : icon('play')}</button>
          <button class="icon-btn" data-np-stop title="Остановить">${icon('stop')}</button>
          <button class="icon-btn" data-np-next title="Следующий">${icon('next')}</button>
          <button class="icon-btn ${player.repeat !== 'off' ? 'is-on' : ''}" data-np-repeat title="Повтор">${icon(player.repeat === 'one' ? 'repeatOne' : 'repeat')}</button>
        </div>
        <div class="now-playing__bottom">
          <button class="icon-btn ${liked ? 'is-liked liked' : ''}" data-np-like data-like="${esc(track.id)}" title="Любимое">${icon('heart')}</button>
          <button class="icon-btn" data-np-add title="В плейлист">${icon('plus')}</button>
          <button class="icon-btn" data-np-radio title="Радио по треку">${icon('wave')}</button>
          <div class="volume" style="flex:1;gap:8px">
            <button class="icon-btn" data-np-mute title="Звук">${icon(player.audio.muted ? 'mute' : 'volume')}</button>
            <input class="range" type="range" min="0" max="100" value="${Math.round(player.audio.volume * 100)}" id="npVolume" style="flex:1">
          </div>
          <button class="btn btn--sm btn--ghost" data-np-speed title="Скорость воспроизведения">${icon('bolt')} <span>${speedLabel()}</span></button>
          <button class="btn btn--sm btn--ghost audio-btn modes-btn" data-audiop="modes" aria-haspopup="true" aria-expanded="false" title="Режимы песни">${icon('equalizer')}<span class="audio-btn__label">Режимы</span></button>
          <button class="btn btn--sm btn--ghost ${npSettingsOpen ? 'is-on' : ''}" data-np-settings aria-expanded="${npSettingsOpen}" title="Настройки песни">${icon('settings')}<span class="audio-btn__label">Настройки</span></button>
          <button class="icon-btn" data-np-info title="Информация о треке">${icon('info')}</button>
          <button class="icon-btn ${player.sleepActive ? 'is-on' : ''}" data-np-sleep title="Таймер сна">${icon('moon')}</button>
        </div>
        ${nowPlayingSettingsHtml()}
        <div class="now-playing__queue" id="npQueue"></div>
      </div>
      <aside class="now-playing__lyrics" id="npLyrics">
        <div class="now-playing__lyrics-head">
          <span>${icon('karaoke')} Текст песни</span>
          <div class="row" style="gap:2px">
            <button class="icon-btn" data-np-lyrics-minus title="Текст раньше на 0,5 с">−</button>
            <button class="icon-btn" data-np-lyrics-plus title="Текст позже на 0,5 с">+</button>
            <button class="icon-btn" data-np-lyrics-refresh title="Обновить текст">${icon('refresh')}</button>
          </div>
        </div>
        <div class="now-playing__lyrics-body" id="npLyricsBody"><p class="lyrics-state">Загрузка текста…</p></div>
      </aside>
    </div>`;

  overlay.querySelector('[data-np-close]').addEventListener('click', closeNowPlaying);
  overlay.querySelector('[data-np-queue]').addEventListener('click', () => toggleQueue(true));
  overlay.querySelector('[data-np-toggle]').addEventListener('click', () => player.toggle());
  overlay.querySelector('[data-np-stop]').addEventListener('click', () => player.stop());
  overlay.querySelector('[data-np-prev]').addEventListener('click', () => player.prev());
  overlay.querySelector('[data-np-next]').addEventListener('click', () => player.next());
  overlay.querySelector('[data-np-shuffle]').addEventListener('click', () => player.toggleShuffle());
  overlay.querySelector('[data-np-repeat]').addEventListener('click', () => player.cycleRepeat());
  overlay.querySelector('[data-np-like]').addEventListener('click', async () => {
    const nowLiked = await toggleLike(track);
    overlay.querySelector('[data-np-like]').classList.toggle('liked', nowLiked);
    if (nowLiked) toast('Добавлено в любимые', 'success');
  });
  overlay.querySelector('[data-np-add]').addEventListener('click', () => openAddToPlaylist(track));
  overlay.querySelector('[data-np-radio]').addEventListener('click', () => startTrackRadio(track));
  overlay.querySelector('[data-np-sleep]').addEventListener('click', (event) => openSleepMenu(event.currentTarget));
  overlay.querySelector('[data-np-info]').addEventListener('click', () => openTrackInfo(track));
  overlay.querySelector('[data-np-mute]').addEventListener('click', () => {
    player.toggleMute();
    overlay.querySelector('[data-np-mute]').innerHTML = icon(player.audio.muted ? 'mute' : 'volume');
  });
  const volume = overlay.querySelector('#npVolume');
  volume.addEventListener('input', () => player.setVolume(Number(volume.value) / 100));
  overlay.querySelector('[data-np-speed]').addEventListener('click', () => {
    const ids = Object.keys(SPEED_PRESETS);
    const next = ids[(ids.indexOf(player.preset) + 1 + ids.length) % ids.length] || 'normal';
    player.setPreset(next);
    const label = overlay.querySelector('[data-np-speed] span');
    if (label) label.textContent = speedLabel();
    toast(`Скорость: ${SPEED_PRESETS[next]?.label || speedLabel()}`, 'info', 1400);
  });
  overlay.querySelector('[data-np-lyrics-refresh]').addEventListener('click', () => loadNowPlayingLyrics(true));
  overlay.querySelector('[data-np-lyrics-minus]').addEventListener('click', () => shiftLyrics(-0.5));
  overlay.querySelector('[data-np-lyrics-plus]').addEventListener('click', () => shiftLyrics(0.5));
  bindNowPlayingSettings(overlay);
  paintNowPlayingSettings();
  bindSeek(overlay.querySelector('#npSeek'), (ratio) => {
    const fill = overlay.querySelector('#npFill');
    const thumb = overlay.querySelector('#npThumb');
    if (fill) fill.style.width = `${ratio * 100}%`;
    if (thumb) thumb.style.left = `${ratio * 100}%`;
  });
  renderNowPlayingQueue();
  refreshNowPlayingTime();
  refreshAudioButtons();
  if (npViz) {
    npViz.destroy();
    npViz = null;
  }
  const npCanvas = overlay.querySelector('#npViz');
  if (npCanvas) {
    npViz = createGlyphViz(npCanvas, { cols: 72, rows: 6 });
    if (npViz) npViz.start();
  }
  loadNowPlayingLyrics();
}

function bindNowPlayingSettings(overlay) {
  const toggle = overlay.querySelector('[data-np-settings]');
  const close = overlay.querySelector('[data-np-settings-close]');
  const setOpen = (open) => {
    npSettingsOpen = open;
    const panel = document.getElementById('npSettings');
    if (panel) panel.hidden = !open;
    if (toggle) {
      toggle.classList.toggle('is-on', open);
      toggle.setAttribute('aria-expanded', String(open));
    }
  };
  if (toggle) toggle.addEventListener('click', () => setOpen(!npSettingsOpen));
  if (close) close.addEventListener('click', () => setOpen(false));

  overlay.querySelectorAll('[data-np-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      player.setPreset(button.dataset.npPreset);
      paintNowPlayingSettings();
      refreshAudioButtons();
      toast(`Скорость: ${SPEED_PRESETS[button.dataset.npPreset]?.label || speedLabel()}`, 'info', 1400);
    });
  });
  const range = overlay.querySelector('#npRateRange');
  if (range) {
    range.addEventListener('input', () => {
      player.setRate(Number(range.value) / 100, true);
      paintNowPlayingSettings();
    });
  }
  const pitch = overlay.querySelector('[data-np-pitch]');
  if (pitch) {
    pitch.addEventListener('click', () => {
      player.setRate(player.rate, !player.preservePitch);
      paintNowPlayingSettings();
    });
  }
  overlay.querySelectorAll('[data-np-eq]').forEach((button) => {
    button.addEventListener('click', () => {
      player.setEqPreset(button.dataset.npEq);
      paintNowPlayingSettings();
      refreshAudioButtons();
    });
  });
  const reverb = overlay.querySelector('[data-np-reverb]');
  if (reverb) {
    reverb.addEventListener('click', () => {
      player.setReverb(!player.reverb);
      paintNowPlayingSettings();
      refreshAudioButtons();
    });
  }
  const karaoke = overlay.querySelector('[data-np-karaoke]');
  if (karaoke) {
    karaoke.addEventListener('click', () => {
      toggleKaraoke();
      paintNowPlayingSettings();
      refreshAudioButtons();
    });
  }
  overlay.querySelectorAll('[data-np-sleep-min]').forEach((button) => {
    button.addEventListener('click', () => {
      const minutes = Number(button.dataset.npSleepMin);
      player.setSleepTimer(minutes);
      refreshSleepButtons();
      paintNowPlayingSettings();
      toast(`Таймер сна: ${minutes} мин`, 'success');
    });
  });
  const sleepTrack = overlay.querySelector('[data-np-sleep="track"]');
  if (sleepTrack) {
    sleepTrack.addEventListener('click', () => {
      player.setSleepTimer('track');
      refreshSleepButtons();
      paintNowPlayingSettings();
      toast('Таймер сна: после текущего трека', 'success');
    });
  }
  const sleepTracks = overlay.querySelector('[data-np-sleep="tracks"]');
  if (sleepTracks) {
    sleepTracks.addEventListener('click', () => {
      player.setSleepTimer('tracks:3');
      refreshSleepButtons();
      paintNowPlayingSettings();
      toast('Таймер сна: через 3 трека', 'success');
    });
  }
  overlay.querySelectorAll('[data-np-loop]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.npLoop === 'clear') player.clearLoop();
      else player.setLoopPoint(button.dataset.npLoop);
      paintNowPlayingSettings();
    });
  });
  const reverbAmount = overlay.querySelector('[data-np-reverb-amount]');
  if (reverbAmount) {
    reverbAmount.addEventListener('input', () => player.setReverbAmount(Number(reverbAmount.value) / 100));
  }
  const mono = overlay.querySelector('[data-np-mono]');
  if (mono) {
    mono.addEventListener('click', () => {
      player.setMono(!player.mono);
      paintNowPlayingSettings();
    });
  }
  const autoplay = overlay.querySelector('[data-np-autoplay]');
  if (autoplay) {
    autoplay.addEventListener('click', () => {
      player.setAutoplayRadio(!player.autoplayRadio);
      paintNowPlayingSettings();
      toast(player.autoplayRadio ? 'Радио продолжит очередь' : 'Радио после очереди выключено', 'info', 1800);
    });
  }
  const sleepOff = overlay.querySelector('[data-np-sleep-off]');
  if (sleepOff) {
    sleepOff.addEventListener('click', () => {
      player.clearSleepTimer();
      refreshSleepButtons();
      paintNowPlayingSettings();
      toast('Таймер сна выключен', 'info');
    });
  }
}

function paintNowPlayingSettings() {
  if (!nowPlayingOpen) return;
  const panel = document.getElementById('npSettings');
  if (!panel) return;
  panel.querySelectorAll('[data-np-preset]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.npPreset === player.preset);
  });
  panel.querySelectorAll('[data-np-eq]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.npEq === player.eqPreset);
  });
  const range = panel.querySelector('#npRateRange');
  if (range && document.activeElement !== range) range.value = String(Math.round(player.rate * 100));
  const value = panel.querySelector('#npRateValue');
  if (value) value.textContent = `${player.rate.toFixed(2)}×`;
  const switches = [
    ['[data-np-pitch]', player.preservePitch],
    ['[data-np-reverb]', Boolean(player.reverb)],
    ['[data-np-mono]', player.mono],
    ['[data-np-autoplay]', player.autoplayRadio],
    ['[data-np-karaoke]', karaokeOpen]
  ];
  switches.forEach(([selector, active]) => {
    const button = panel.querySelector(selector);
    if (!button) return;
    button.classList.toggle('is-on', active);
    button.setAttribute('aria-checked', String(active));
  });
  const sleepState = panel.querySelector('#npSleepState');
  if (sleepState) sleepState.textContent = player.sleepActive ? player.sleepLabel : 'Выключен';
  const sleepTrack = panel.querySelector('[data-np-sleep="track"]');
  if (sleepTrack) sleepTrack.classList.toggle('is-active', player.sleepMode === 'track');
  const sleepTracks = panel.querySelector('[data-np-sleep="tracks"]');
  if (sleepTracks) sleepTracks.classList.toggle('is-active', player.sleepMode === 'tracks');
  const loopA = panel.querySelector('[data-np-loop="a"]');
  const loopB = panel.querySelector('[data-np-loop="b"]');
  if (loopA) {
    loopA.classList.toggle('is-active', player.loopA != null);
    const hint = loopA.querySelector('span');
    if (hint) hint.textContent = player.loopA != null ? fmtTime(player.loopA) : '[';
  }
  if (loopB) {
    loopB.classList.toggle('is-active', player.loopB != null);
    const hint = loopB.querySelector('span');
    if (hint) hint.textContent = player.loopB != null ? fmtTime(player.loopB) : ']';
  }
  const loopState = panel.querySelector('#npLoopState');
  if (loopState) {
    loopState.textContent = player.loopA != null && player.loopB != null
      ? `${fmtTime(player.loopA)} – ${fmtTime(player.loopB)}`
      : player.loopA != null ? `Точка A: ${fmtTime(player.loopA)}` : 'Фрагмент не выбран';
  }
  refreshSleepButtons();
  const toggle = document.querySelector('[data-np-settings]');
  if (toggle) {
    toggle.classList.toggle('is-on', npSettingsOpen);
    toggle.setAttribute('aria-expanded', String(npSettingsOpen));
  }
}

function openTrackInfo(track) {
  if (!track) return;
  const rows = [
    ['Название', track.title],
    ['Исполнитель', track.artist],
    ['Альбом', track.album],
    ['Источник', sourceName(track)],
    ['Длительность', track.duration ? fmtTime(track.duration) : ''],
    ['ID', track.id]
  ].filter(([, value]) => value);
  openModal({
    title: 'О треке',
    sub: `${esc(track.artist)} — ${esc(track.title)}`,
    body: `<div class="info-list">${rows
      .map(([label, value]) => `<div class="info-row"><span>${esc(label)}</span><b>${esc(String(value))}</b></div>`)
      .join('')}</div>
      <div class="modal__actions">
        ${track.page ? `<button class="btn btn--sm btn--ghost" data-info-open>${icon('external')} Открыть в ${esc(sourceName(track))}</button>` : ''}
        <button class="btn btn--sm" data-close>Закрыть</button>
      </div>`,
    onMount(root) {
      const open = root.querySelector('[data-info-open]');
      if (open) open.addEventListener('click', () => api.external(track.page));
    }
  });
}

function renderNowPlayingQueue() {
  const holder = document.getElementById('npQueue');
  if (!holder) return;
  const items = player.queue.slice(0, 30);
  holder.innerHTML = items
    .map(
      (track, i) => `<div class="queue-item ${player.current && player.current.id === track.id ? 'is-current' : ''}" data-np-queue-index="${i}">
        ${art(track, '', '', 250)}
        <div class="queue-item__meta"><div class="queue-item__title">${esc(track.title)}</div><div class="queue-item__artist">${esc(track.artist)}</div></div>
        <span class="queue-item__dur">${track.duration ? fmtTime(track.duration) : ''}</span>
      </div>`
    )
    .join('');
  holder.querySelectorAll('[data-np-queue-index]').forEach((item) => {
    item.addEventListener('click', () => player.jumpTo(Number(item.dataset.npQueueIndex)));
  });
}

function refreshNowPlayingState() {
  const toggle = document.querySelector('[data-np-toggle]');
  if (toggle) toggle.innerHTML = player.playing ? icon('pause') : icon('play');
  const shuffle = document.querySelector('[data-np-shuffle]');
  if (shuffle) shuffle.classList.toggle('is-on', player.shuffle);
  const repeat = document.querySelector('[data-np-repeat]');
  if (repeat) repeat.classList.toggle('is-on', player.repeat !== 'off');
  const speed = document.querySelector('[data-np-speed] span');
  if (speed) speed.textContent = speedLabel();
  paintNowPlayingSettings();
}

function refreshNowPlayingTime() {
  const dur = Number.isFinite(player.audio.duration) && player.audio.duration > 0 ? player.audio.duration : player.duration || 0;
  const cur = player.audio.currentTime || 0;
  const ratio = dur ? cur / dur : 0;
  const fill = document.getElementById('npFill');
  const thumb = document.getElementById('npThumb');
  const now = document.getElementById('npCur');
  const end = document.getElementById('npDur');
  if (fill) fill.style.width = `${ratio * 100}%`;
  if (thumb) thumb.style.left = `${ratio * 100}%`;
  if (now) now.textContent = fmtTime(cur);
  if (end) end.textContent = fmtTime(dur);
  const seek = document.getElementById('npSeek');
  if (seek) {
    seek.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    seek.setAttribute('aria-valuetext', `${fmtTime(cur)} из ${fmtTime(dur)}`);
  }
}

function npLyricsSourceNote(data) {
  if (data && data.source === 'genius') return 'Источник: Genius — синхронизация недоступна, показываем обычный текст';
  return 'Синхронизация недоступна — показываем обычный текст';
}

async function loadNowPlayingLyrics(force = false) {
  const body = document.getElementById('npLyricsBody');
  if (!body || !nowPlayingOpen) return;
  const track = player.current;
  if (!track) return;
  const key = `${track.artist || ''}|${track.title || ''}`;
  if (!force && key === npLyricsKey) return;
  npLyricsKey = key;
  npLyricsLines = [];
  npLyricsPlain = '';
  npLyricsIndex = -1;
  body.innerHTML = '<p class="lyrics-state">Загрузка текста…</p>';
  let data = karaokeCache.get(key);
  if (!data || force) {
    try {
      data = await api.lyrics(track);
      karaokeCache.set(key, data);
    } catch (err) {
      if (key !== npLyricsKey || !nowPlayingOpen) return;
      body.innerHTML = `<p class="lyrics-state">Текст песни недоступен</p><p class="lyrics-note">${esc((err && err.message) || 'Не удалось получить текст')}</p>`;
      return;
    }
  }
  if (key !== npLyricsKey || !nowPlayingOpen) return;
  npLyricsLines = parseLrc(data && data.syncedLyrics);
  npLyricsPlain = String((data && data.plainLyrics) || '');
  if (npLyricsLines.length) {
    body.innerHTML = npLyricsLines
      .map((line, i) => `<div class="lyrics-line" data-np-line="${i}">${esc(line.text)}</div>`)
      .join('');
    refreshNowPlayingLyrics();
  } else if (npLyricsPlain) {
    body.innerHTML = npLyricsPlain
      .split(/\n\s*\n/)
      .filter(Boolean)
      .map((block) => `<p class="lyrics-paragraph">${esc(block)}</p>`)
      .join('') + `<p class="lyrics-note">${npLyricsSourceNote(data)}</p>`;
  } else {
    body.innerHTML = '<p class="lyrics-state">Текст песни не найден</p>';
  }
}

function shiftLyrics(delta) {
  npLyricsOffset = Math.max(-10, Math.min(10, Math.round((npLyricsOffset + delta) * 10) / 10));
  localStorage.setItem('nothing.lyricsOffset', String(npLyricsOffset));
  npLyricsIndex = -1;
  karaokeIndex = -1;
  refreshNowPlayingLyrics();
  refreshKaraoke();
  toast(`Сдвиг текста: ${npLyricsOffset > 0 ? '+' : ''}${npLyricsOffset.toFixed(1)} с`, 'info', 1400);
}

function refreshNowPlayingLyrics() {
  if (!npLyricsLines.length) return;
  const time = (Number(player.audio.currentTime) || 0) - npLyricsOffset;
  let index = -1;
  for (let i = 0; i < npLyricsLines.length; i += 1) {
    if (npLyricsLines[i].time <= time + 0.05) index = i;
    else break;
  }
  if (index === npLyricsIndex) return;
  npLyricsIndex = index;
  const holder = document.getElementById('npLyricsBody');
  if (!holder) return;
  holder.querySelectorAll('[data-np-line]').forEach((element, i) => {
    element.classList.toggle('is-active', i === index);
  });
  const active = holder.querySelector(`[data-np-line="${index}"]`);
  if (active && active.scrollIntoView) active.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function speedLabel() {
  if (player.preset === 'slowed') return 'Slowed';
  if (player.preset === 'sped') return 'Speed';
  if (player.preset === 'normal') return 'Normal';
  return `${player.rate.toFixed(2)}×`;
}

/* ------------------------- Karaoke ------------------------- */

function toggleKaraoke(force) {
  const next = force == null ? !karaokeOpen : Boolean(force);
  if (next === karaokeOpen) return;
  karaokeOpen = next;
  try {
    if (state.settings) state.settings.karaoke = karaokeOpen;
    localStorage.setItem('nothing.karaoke', String(karaokeOpen));
  } catch {
    // локальная настройка необязательна
  }
  if (state.user) api.updateSettings({ karaoke: karaokeOpen }).catch(() => {});
  if (karaokeOpen) openKaraokeOverlay();
  else closeKaraokeOverlay();
  refreshAudioButtons();
  if (nowPlayingOpen) paintNowPlayingSettings();
}

function openKaraokeOverlay() {
  let overlay = document.getElementById('karaokeOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'karaokeOverlay';
    overlay.className = 'karaoke-overlay';
    overlay.innerHTML = `<div class="karaoke">
      <div class="karaoke__head">
        <div><div class="karaoke__title"></div><div class="karaoke__sub">Караоке</div></div>
        <button class="icon-btn karaoke__close" data-k-close title="Закрыть">${icon('x')}</button>
      </div>
      <div class="karaoke__body">
        <div class="karaoke__lines"></div>
        <div class="karaoke__note"></div>
      </div>
    </div>`;
    document.body.append(overlay);
    overlay.querySelector('[data-k-close]').addEventListener('click', () => toggleKaraoke(false));
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) toggleKaraoke(false);
    });
  }
  overlay.hidden = false;
  loadKaraoke();
}

function closeKaraokeOverlay() {
  const overlay = document.getElementById('karaokeOverlay');
  if (overlay) overlay.hidden = true;
}

async function loadKaraoke() {
  const overlay = document.getElementById('karaokeOverlay');
  if (!overlay || !karaokeOpen) return;
  const holder = overlay.querySelector('.karaoke__lines');
  const note = overlay.querySelector('.karaoke__note');
  const track = player.current;
  if (!track) {
    holder.innerHTML = '<p class="karaoke__empty">Включите трек, чтобы увидеть текст</p>';
    note.textContent = '';
    return;
  }
  const key = `${track.artist || ''}|${track.title || ''}`;
  karaokeKey = key;
  karaokeLines = [];
  karaokeIndex = -1;
  overlay.querySelector('.karaoke__title').textContent = track.title || '';
  overlay.querySelector('.karaoke__sub').textContent = `${track.artist || ''} · Караоке`;
  holder.innerHTML = '<p class="karaoke__loading">Загрузка текста…</p>';
  note.textContent = '';
  let data = karaokeCache.get(key);
  if (!data) {
    try {
      data = await api.lyrics(track);
      karaokeCache.set(key, data);
    } catch (err) {
      if (key !== karaokeKey || !karaokeOpen) return;
      holder.innerHTML = '<p class="karaoke__empty">Текст песни недоступен</p>';
      note.textContent = (err && err.message) || 'Не удалось получить текст';
      return;
    }
  }
  if (key !== karaokeKey || !karaokeOpen) return;
  karaokeData = data || {};
  karaokeLines = parseLrc(karaokeData.syncedLyrics);
  renderKaraokeLyrics();
  refreshKaraoke();
}

function renderKaraokeLyrics() {
  const overlay = document.getElementById('karaokeOverlay');
  if (!overlay || !karaokeData) return;
  const holder = overlay.querySelector('.karaoke__lines');
  const note = overlay.querySelector('.karaoke__note');
  if (karaokeLines.length) {
    holder.innerHTML = karaokeLines
      .map((line, i) => `<div class="karaoke__line" data-karaoke-line="${i}">${esc(line.text)}</div>`)
      .join('');
    note.textContent = '';
  } else if (karaokeData.plainLyrics) {
    holder.innerHTML = String(karaokeData.plainLyrics)
      .split(/\n\s*\n/)
      .filter(Boolean)
      .map((block) => `<p class="karaoke__plain">${esc(block)}</p>`)
      .join('');
    note.textContent = karaokeData.source === 'genius'
      ? 'Источник: Genius — синхронизация недоступна, показываем обычный текст'
      : 'Синхронизация недоступна — показываем обычный текст';
  } else {
    holder.innerHTML = '<p class="karaoke__empty">Текст песни не найден</p>';
    note.textContent = '';
  }
}

function refreshKaraoke() {
  if (!karaokeOpen || !karaokeLines.length) return;
  const overlay = document.getElementById('karaokeOverlay');
  if (!overlay) return;
  const time = (Number(player.audio.currentTime) || 0) - npLyricsOffset;
  let index = -1;
  for (let i = 0; i < karaokeLines.length; i += 1) {
    if (karaokeLines[i].time <= time + 0.05) index = i;
    else break;
  }
  if (index === karaokeIndex) return;
  karaokeIndex = index;
  const lines = overlay.querySelectorAll('[data-karaoke-line]');
  lines.forEach((line, i) => line.classList.toggle('is-active', i === index));
  const active = lines[index];
  if (active && active.scrollIntoView) active.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function parseLrc(text) {
  const lines = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach((raw) => {
      const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      if (!stamps.length) return;
      const content = raw.replace(/\[[^\]]+\]/g, '').trim();
      if (!content) return;
      stamps.forEach((stamp) => {
        const fraction = stamp[3] || '0';
        const fractionValue = Number(fraction) / (fraction.length === 3 ? 1000 : fraction.length === 2 ? 100 : 10);
        const time = (Number(stamp[1]) || 0) * 60 + (Number(stamp[2]) || 0) + fractionValue;
        lines.push({ time, text: content });
      });
    });
  return lines.sort((a, b) => a.time - b.time);
}

export function closeOverlays() {
  closeNowPlaying();
  if (queueOpen) toggleQueue(false);
  closeSpeedPop();
  closeEqPop();
  closeModesPop();
  if (karaokeOpen) toggleKaraoke(false);
}
