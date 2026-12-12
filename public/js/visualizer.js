import { player } from './player.js';

function cssVar(name, fallback) {
  const host = document.body || document.documentElement;
  const value = getComputedStyle(host).getPropertyValue(name).trim();
  return value || fallback;
}

function withAlpha(color, alpha) {
  const value = String(color || '').trim();
  const hex = /^#?([\da-f]{6})$/i.exec(value);
  if (hex) {
    const n = hex[1];
    const r = parseInt(n.slice(0, 2), 16);
    const g = parseInt(n.slice(2, 4), 16);
    const b = parseInt(n.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const parts = rgb[1].split(',').map((part) => part.trim());
    return `rgba(${parts[0]},${parts[1]},${parts[2]},${alpha})`;
  }
  return `rgba(255,255,255,${alpha})`;
}

/**
 * Dot-matrix visualiser in the spirit of Nothing OS glyphs.
 * Reads the shared analyser from the player when it exists, otherwise
 * falls back to a slow idle pulse so the widget never looks dead.
 */
export function createGlyphViz(canvas, options = {}) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cols = Math.max(8, options.cols || 34);
  const rows = Math.max(2, options.rows || 5);
  const levels = new Float32Array(cols);
  const peaks = new Float32Array(cols);
  let raf = 0;
  let running = false;
  let bins = null;
  let last = 0;
  let idlePhase = 0;
  let accent = '#d71921';
  let ink = '#f2f2f2';

  const readPalette = () => {
    accent = options.accent || cssVar('--accent', '#d71921');
    ink = options.ink || cssVar('--text', '#f2f2f2');
  };
  readPalette();

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const width = Math.max(24, Math.round(rect.width || canvas.clientWidth || 120));
    const height = Math.max(12, Math.round(rect.height || canvas.clientHeight || 24));
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width, height };
  }

  function sample() {
    const analyser = player && player.analyser;
    if (!analyser) return null;
    if (!bins || bins.length !== analyser.frequencyBinCount) {
      bins = new Uint8Array(analyser.frequencyBinCount);
    }
    analyser.getByteFrequencyData(bins);
    return bins;
  }

  function frame(now) {
    if (!running) return;
    if (!canvas.isConnected) { stop(); return; }
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(80, now - last) : 16;
    last = now;

    const { width, height } = resize();
    ctx.clearRect(0, 0, width, height);

    const data = sample();
    const playing = Boolean(player && player.playing);
    idlePhase += dt * 0.0018;

    for (let col = 0; col < cols; col += 1) {
      let target = 0;
      if (data && data.length) {
        // Logarithmic-ish spread of the spectrum across the columns.
        const start = Math.floor((col / cols) ** 1.7 * data.length * 0.62);
        const end = Math.max(start + 1, Math.floor(((col + 1) / cols) ** 1.7 * data.length * 0.62));
        let sum = 0;
        for (let i = start; i < end; i += 1) sum += data[i] || 0;
        target = sum / (end - start) / 255;
      }
      if (!playing || !data) {
        const wave = Math.sin(idlePhase * 2.4 - col * 0.42) * 0.62 + Math.sin(idlePhase * 1.15 + col * 0.18) * 0.38;
        target = 0.14 + 0.34 * ((wave + 1) / 2);
      }
      const eased = target > levels[col] ? 0.55 : 0.16;
      levels[col] += (target - levels[col]) * eased;
      peaks[col] = Math.max(peaks[col] - dt * 0.0009, levels[col]);
    }

    const padX = Math.max(3, width * 0.015);
    const padY = Math.max(3, height * 0.14);
    const usableW = Math.max(1, width - padX * 2);
    const usableH = Math.max(1, height - padY * 2);
    const stepX = usableW / Math.max(1, cols - 1);
    const stepY = usableH / Math.max(1, rows - 1);
    const radius = Math.max(0.9, Math.min(stepX, stepY) * 0.28);

    for (let col = 0; col < cols; col += 1) {
      const level = Math.min(1, levels[col] * 1.35);
      const lit = level * (rows - 1);
      const peakRow = Math.min(rows - 1, peaks[col] * 1.35 * (rows - 1));
      const x = padX + col * stepX;
      for (let row = 0; row < rows; row += 1) {
        const y = padY + (rows - 1 - row) * stepY;
        const distance = lit - row;
        let alpha = 0.1;
        let color = ink;
        if (distance >= 0.85) {
          alpha = 0.92;
          color = accent;
        } else if (distance > -0.6) {
          alpha = 0.28 + Math.max(0, distance + 0.6) * 0.55;
          color = accent;
        } else if (Math.abs(row - peakRow) < 0.5 && playing) {
          alpha = 0.5;
        }
        ctx.beginPath();
        ctx.fillStyle = withAlpha(color, alpha);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function start() {
    if (running) return;
    running = true;
    last = 0;
    readPalette();
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  const onResize = () => resize();
  window.addEventListener('resize', onResize);

  return {
    start,
    stop,
    refresh: readPalette,
    destroy() {
      stop();
      window.removeEventListener('resize', onResize);
    }
  };
}
