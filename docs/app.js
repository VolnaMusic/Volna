(() => {
  'use strict';

  const root = document.documentElement;
  root.classList.add('js');

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------------------------------------------------
     Basics: year, nav, scroll progress
     --------------------------------------------------------- */
  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());

  const nav = $('#nav');
  const navToggle = $('#navToggle');
  const navMenu = $('#navMenu');
  const scrollLine = $('#scrollLine');

  const closeMenu = () => {
    if (!navMenu || !navToggle) return;
    navMenu.classList.remove('is-open');
    navToggle.classList.remove('is-open');
    navToggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('nav-open');
  };

  if (navToggle && navMenu) {
    navToggle.addEventListener('click', () => {
      const open = navMenu.classList.toggle('is-open');
      navToggle.classList.toggle('is-open', open);
      navToggle.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('nav-open', open);
    });
    $$('.nav__link', navMenu).forEach((link) => link.addEventListener('click', closeMenu));
  }

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      if (nav) nav.classList.toggle('is-scrolled', scrollTop > 12);
      if (scrollLine) {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const pct = max > 0 ? Math.min(100, (scrollTop / max) * 100) : 0;
        scrollLine.style.width = `${pct}%`;
      }
      ticking = false;
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------------------------------------------------------
     Platform-aware hero CTA (link stays on the releases page)
     --------------------------------------------------------- */
  const dl = $('#heroDownload');
  const dlLabel = $('#heroDownloadLabel');
  const ua = navigator.userAgent || '';
  const isLinux = /Linux/i.test(ua) && !/Android/i.test(ua);
  if (isLinux && dlLabel) dlLabel.textContent = 'Скачать для Linux';
  if (isLinux && dl) {
    dl.href = 'https://github.com/nothingii/Nothing/releases/download/v1.1.0/Nothing-1.1.0-x64.tar.gz';
  }

  /* ---------------------------------------------------------
     Scroll reveal
     --------------------------------------------------------- */
  const revealItems = $$('[data-reveal]');
  if ('IntersectionObserver' in window && revealItems.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        el.classList.add('is-in');
        io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revealItems.forEach((el) => io.observe(el));
  } else {
    revealItems.forEach((el) => el.classList.add('is-in'));
  }

  /* ---------------------------------------------------------
     Decorative pixel stars in the hero
     --------------------------------------------------------- */
  const pixels = $('#heroPixels');
  if (pixels) {
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 24; i += 1) {
      const p = document.createElement('i');
      p.className = `hero__pixel${i % 6 === 0 ? ' hero__pixel--red' : ''}`;
      p.style.left = `${(rand() * 96 + 2).toFixed(2)}%`;
      p.style.top = `${(rand() * 84 + 6).toFixed(2)}%`;
      const size = 2 + Math.floor(rand() * 3);
      p.style.width = `${size}px`;
      p.style.height = `${size}px`;
      p.style.animationDelay = `${(-rand() * 5).toFixed(2)}s`;
      frag.appendChild(p);
    }
    pixels.appendChild(frag);
  }

  /* ---------------------------------------------------------
     Glyph bars and dot matrices
     --------------------------------------------------------- */
  const hash = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  $$('[data-glyph-bars]').forEach((host) => {
    const count = Math.max(8, Number(host.dataset.glyphBars) || 24);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const bar = document.createElement('i');
      const h = 4 + Math.round(hash(i + 2) * 12);
      bar.style.height = `${h}px`;
      if (i % 11 === 4) bar.classList.add('is-red');
      bar.style.animationDelay = `${(-hash(i + 4) * 1.8).toFixed(2)}s`;
      bar.style.animationDuration = `${(1.2 + hash(i + 8) * 1.4).toFixed(2)}s`;
      frag.appendChild(bar);
    }
    host.appendChild(frag);
  });

  $$('[data-glyph-strip]').forEach((host) => {
    const count = Math.max(16, Number(host.dataset.glyphStrip) || 48);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const bar = document.createElement('i');
      bar.style.height = `${14 + Math.round(hash(i + 20) * 42)}px`;
      if (i % 13 === 6) bar.classList.add('is-red');
      bar.style.animationDelay = `${(-hash(i + 30) * 2.6).toFixed(2)}s`;
      bar.style.animationDuration = `${(2 + hash(i + 40) * 2).toFixed(2)}s`;
      frag.appendChild(bar);
    }
    host.appendChild(frag);
  });

  $$('[data-dot-matrix]').forEach((host) => {
    const spec = String(host.dataset.dotMatrix || '20x6').split('x');
    const cols = Math.max(4, Number(spec[0]) || 20);
    const rows = Math.max(2, Number(spec[1]) || 6);
    host.style.setProperty('--dot-cols', cols);
    const offset = String(host.dataset.seed || 'nothing').length * 13;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < cols * rows; i += 1) {
      const dot = document.createElement('span');
      const value = hash(i + offset);
      if (value > 0.74) dot.classList.add('is-on');
      if (value > 0.965) dot.classList.add('is-red');
      frag.appendChild(dot);
    }
    host.appendChild(frag);
  });

  $$('[data-bars]').forEach((host) => {
    const count = Math.max(3, Number(host.dataset.bars) || 7);
    const heights = [34, 58, 42, 82, 64, 94, 48, 70, 38];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const bar = document.createElement('i');
      bar.style.height = `${heights[i % heights.length]}%`;
      if (i === 5) bar.classList.add('is-red');
      frag.appendChild(bar);
    }
    host.appendChild(frag);
  });

  $$('[data-count]').forEach((host) => {
    const count = Math.max(1, Number(host.dataset.count) || 13);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const dot = document.createElement('span');
      if (i < count - 1) dot.classList.add('is-on');
      if (i === count - 1) dot.classList.add('is-red');
      frag.appendChild(dot);
    }
    host.appendChild(frag);
  });

  /* ---------------------------------------------------------
     Mods filter
     --------------------------------------------------------- */
  const filterHost = $('#modsFilter');
  const modsGrid = $('#modsGrid');
  const modsEmpty = $('#modsEmpty');
  if (filterHost && modsGrid) {
    const buttons = $$('.filter-btn', filterHost);
    const cards = $$('.mod-card', modsGrid);
    const total = cards.length;

    const applyFilter = (kind) => {
      let visible = 0;
      cards.forEach((card) => {
        const show = kind === 'all' || card.dataset.kind === kind;
        card.hidden = !show;
        if (show) visible += 1;
      });
      buttons.forEach((btn) => {
        const active = btn.dataset.filter === kind;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      if (modsEmpty) modsEmpty.hidden = visible !== 0;
      const counter = $('.section__meta span', document);
      if (counter) counter.textContent = kind === 'all' ? String(total) : `${visible} из ${total}`;
    };

    buttons.forEach((btn) => btn.addEventListener('click', () => applyFilter(btn.dataset.filter || 'all')));
  }

  /* ---------------------------------------------------------
     Subtle perspective tilt on the hero app window
     --------------------------------------------------------- */
  const visual = $('.hero__visual');
  const mock = $('#appMock');
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  if (visual && mock && finePointer && !reduceMotion && window.innerWidth > 1180) {
    visual.addEventListener('pointermove', (event) => {
      const rect = mock.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) - 0.5;
      const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) - 0.5;
      mock.style.setProperty('--ry', `${(px * 7).toFixed(2)}deg`);
      mock.style.setProperty('--rx', `${(-py * 5).toFixed(2)}deg`);
    });
    visual.addEventListener('pointerleave', () => {
      mock.style.setProperty('--ry', '0deg');
      mock.style.setProperty('--rx', '0deg');
    });
  }

  /* ---------------------------------------------------------
     Interactive glyph wall
     --------------------------------------------------------- */
  const canvas = $('#glyphWall');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let dpr = 1;
    let cols = 48;
    let rows = 12;
    let stepX = 20;
    let stepY = 20;
    let padX = 24;
    let padY = 20;
    let radius = 2;
    let cells = [];
    let pointer = null;
    let frame = 0;
    let start = performance.now();
    let inView = true;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(240, rect.width);
      height = Math.max(140, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cols = Math.max(24, Math.min(58, Math.floor(width / 21)));
      rows = Math.max(8, Math.min(15, Math.floor(height / 24)));
      padX = Math.max(18, width * 0.025);
      padY = Math.max(16, height * 0.06);
      stepX = (width - padX * 2) / (cols - 1);
      stepY = (height - padY * 2) / (rows - 1);
      radius = Math.max(1.5, Math.min(2.7, Math.min(stepX, stepY) * 0.12));

      cells = Array.from({ length: cols * rows }, (_, i) => {
        const v = hash(i * 1.618 + 4.2);
        const base = v > 0.84 ? 0.18 + (v - 0.84) * 3.6 : 0;
        return { energy: base, base };
      });
    };

    const cellCenter = (c, r) => ({
      x: padX + c * stepX,
      y: padY + r * stepY
    });

    const paint = (c, r, force) => {
      if (c < 0 || r < 0 || c >= cols || r >= rows) return;
      const cell = cells[r * cols + c];
      if (!cell) return;
      cell.energy = Math.max(cell.energy, force);
    };

    const paintAround = (x, y, amount = 1) => {
      const c = Math.round((x - padX) / stepX);
      const r = Math.round((y - padY) / stepY);
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const falloff = Math.max(0, 1 - Math.hypot(dc, dr) / 2.6);
          if (falloff > 0) paint(c + dc, r + dr, amount * falloff);
        }
      }
    };

    const drawCell = (c, r, e) => {
      const value = Math.max(0, Math.min(1, e));
      if (value < 0.02) return;
      const { x, y } = cellCenter(c, r);
      const red = (c % 13 === 6 && value > 0.35) || value > 0.93;
      const alpha = 0.08 + value * 0.9;

      // soft halo
      ctx.beginPath();
      ctx.fillStyle = red
        ? `rgba(255,47,56,${(value * 0.18).toFixed(3)})`
        : `rgba(255,255,255,${(value * 0.15).toFixed(3)})`;
      ctx.arc(x, y, radius * (2.4 + value * 1.6), 0, Math.PI * 2);
      ctx.fill();

      // core
      ctx.beginPath();
      ctx.fillStyle = red
        ? `rgba(255,${Math.round(47 + (1 - value) * 90)},${Math.round(56 + (1 - value) * 80)},${alpha.toFixed(3)})`
        : `rgba(255,255,255,${alpha.toFixed(3)})`;
      ctx.arc(x, y, radius * (0.7 + value * 0.5), 0, Math.PI * 2);
      ctx.fill();
    };

    const renderStatic = () => {
      ctx.clearRect(0, 0, width, height);
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cell = cells[r * cols + c];
          if (cell) drawCell(c, r, cell.energy);
        }
      }
    };

    const draw = (now) => {
      if (!inView) {
        frame = 0;
        return;
      }
      frame = requestAnimationFrame(draw);
      const time = now - start;
      ctx.clearRect(0, 0, width, height);

      const scan = ((time * 0.055) % (width + 260)) - 130;

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cell = cells[r * cols + c];
          if (!cell) continue;

          if (!reduceMotion) {
            const wave = (Math.sin(time * 0.0017 + c * 0.42 + r * 0.62) + 1) / 2;
            const pulse = Math.pow(wave, 7) * (r % 3 === 0 ? 1 : 0.55);
            const { x } = cellCenter(c, r);
            const scanGlow = Math.max(0, 1 - Math.abs(x - scan) / 130) * 0.55;
            cell.energy = Math.max(cell.energy * 0.955, cell.base, pulse * 0.9, scanGlow);
          } else {
            cell.energy = cell.base + (cell.energy - cell.base) * 0.9;
          }

          if (pointer) {
            const { x, y } = cellCenter(c, r);
            const dist = Math.hypot(pointer.x - x, pointer.y - y);
            if (dist < 46) cell.energy = Math.max(cell.energy, (1 - dist / 46) * 0.95);
          }

          drawCell(c, r, cell.energy);
        }
      }
    };

    const toLocal = (event) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    canvas.addEventListener('pointermove', (event) => {
      pointer = toLocal(event);
      if (reduceMotion) {
        paintAround(pointer.x, pointer.y, 1);
        renderStatic();
      }
    });
    canvas.addEventListener('pointerleave', () => {
      pointer = null;
      if (reduceMotion) {
        cells.forEach((cell) => { cell.energy = cell.base; });
        renderStatic();
      }
    });
    canvas.addEventListener('pointercancel', () => {
      pointer = null;
      if (reduceMotion) {
        cells.forEach((cell) => { cell.energy = cell.base; });
        renderStatic();
      }
    });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        inView = Boolean(entries[0] && entries[0].isIntersecting);
        if (inView && !frame) frame = requestAnimationFrame(draw);
      }, { threshold: 0.05 });
      io.observe(canvas);
    }

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resize();
        if (reduceMotion) renderStatic();
      }, 140);
    });

    resize();
    if (!reduceMotion) {
      frame = requestAnimationFrame(draw);
    } else {
      renderStatic();
      frame = 0;
    }
  }
})();
