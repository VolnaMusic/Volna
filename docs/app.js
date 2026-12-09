(() => {
  // Year
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  // Mobile nav
  const toggle = document.getElementById('navToggle');
  const menu = document.getElementById('navMenu');
  if (toggle && menu) {
    const close = () => {
      toggle.classList.remove('is-open');
      menu.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('nav-open');
    };
    toggle.addEventListener('click', () => {
      const open = toggle.classList.toggle('is-open');
      menu.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.classList.toggle('nav-open', open);
    });
    menu.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', close));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    window.addEventListener('resize', () => { if (window.innerWidth > 760) close(); });
  }

  // Smooth scroll with fixed-nav offset
  const nav = document.getElementById('nav');
  const navH = () => (nav ? nav.offsetHeight : 0);
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      if (!id || id === '#') return;
      const target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      const top = target.getBoundingClientRect().top + window.scrollY - navH() - 16;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      history.pushState(null, '', id);
    });
  });

  // OS-aware hero CTA
  const dl = document.getElementById('heroDownload');
  const dlLabel = document.getElementById('heroDownloadLabel');
  const ua = navigator.userAgent || '';
  const isLinux = /Linux/i.test(ua) && !/Android/i.test(ua);
  if (isLinux && dlLabel) {
    dlLabel.textContent = 'Скачать для Linux';
  }
  // Keep link to releases/latest (actual assets live there); platform hint only.
})();
