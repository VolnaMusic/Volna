import { api } from './api.js';
import { esc, icon, toast } from './ui.js';
import { githubIcon, googleIcon, yandexIcon } from './icons.js';

let pollTimer = 0;

const authArrow = () =>
  icon('arrowRight').replace(
    '<svg ',
    '<svg style="width:16px;height:16px;flex:0 0 16px" '
  );

function runOAuthFlow({ button, error, provider, startRequest, statusRequest, onSuccess }) {
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `<span class="spinner"></span> Открываю ${provider}…`;
  error.textContent = '';
  error.style.color = '';
  clearInterval(pollTimer);

  startRequest()
    .then(async (start) => {
      if (window.desktop && window.desktop.openExternal) {
        await window.desktop.openExternal(start.url);
      } else {
        window.open(start.url, '_blank', 'noopener');
      }
      error.style.color = 'var(--muted)';
      error.textContent = 'Подтвердите вход в браузере. Это окно обновится автоматически.';
      const startedAt = Date.now();
      pollTimer = setInterval(async () => {
        if (Date.now() - startedAt > 5 * 60 * 1000) {
          clearInterval(pollTimer);
          button.disabled = false;
          button.innerHTML = original;
          error.style.color = '';
          error.textContent = 'Время ожидания истекло. Попробуйте снова.';
          return;
        }
        try {
          const status = await statusRequest(start.state);
          if (status.status === 'done') {
            clearInterval(pollTimer);
            api.setToken(status.token);
            onSuccess(status.token, status.user);
          } else if (status.status === 'error') {
            clearInterval(pollTimer);
            button.disabled = false;
            button.innerHTML = original;
            error.style.color = '';
            error.textContent = status.error || `${provider} отклонил вход`;
          }
        } catch {
          // продолжаем ждать
        }
      }, 1600);
    })
    .catch((err) => {
      button.disabled = false;
      button.innerHTML = original;
      error.style.color = '';
      error.textContent = err.message || `Не удалось открыть ${provider}`;
    });
}

export function renderAuth(host, { config, onSuccess }) {
  let mode = 'login';
  host.hidden = false;
  host.innerHTML = `<div class="auth__bg"></div><div class="auth__noise"></div>
    <div class="auth__inner">
      <div class="auth__promo">
        <div class="auth__logo"><span class="brand-mark"></span>nothing</div>
        <h1>Музыка<span>ничего лишнего.</span></h1>
        <p>Один плеер для Deezer, Apple Music, Bandcamp, Яндекс Музыки, Spotify, YouTube Music, VK и ваших локальных файлов. Персональная волна, плейлисты и красивый звук.</p>
        <div class="auth__features">
          <div class="auth__feature">${icon('layers')} Все музыкальные сервисы в одном месте</div>
          <div class="auth__feature">${icon('wave')} «Моя волна» подстраивается под вкус</div>
          <div class="auth__feature">${icon('bolt')} Slowed, Speed и тонкая настройка звука</div>
          <div class="auth__feature">${icon('shield')} Данные хранятся только на этом компьютере</div>
        </div>
      </div>
      <div class="auth-card">
        <div class="auth-card__title">${mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</div>
        <div class="auth-card__sub">${mode === 'login' ? 'Войдите, чтобы вернуться к своей музыке' : 'Пара секунд — и ваша библиотека готова'}</div>
        <div class="auth-tabs">
          <button data-mode="login" class="${mode === 'login' ? 'is-active' : ''}">Вход</button>
          <button data-mode="register" class="${mode === 'register' ? 'is-active' : ''}">Регистрация</button>
        </div>
        <form id="authForm" autocomplete="on">
          <div class="field"><label for="authLogin">Логин или e-mail</label><input class="input" id="authLogin" name="login" autocomplete="username" placeholder="Например, kirill" required></div>
          <div class="field ${mode === 'register' ? '' : 'hidden'}" data-name-field><label for="authName">Имя</label><input class="input" id="authName" name="name" autocomplete="name" placeholder="Как к вам обращаться"></div>
          <div class="field ${mode === 'register' ? '' : 'hidden'}" data-email-field><label for="authEmail">E-mail (необязательно)</label><input class="input" id="authEmail" name="email" type="email" autocomplete="email" placeholder="you@example.com"></div>
          <div class="field"><label for="authPassword">Пароль</label>
            <div class="password-wrap">
              <input class="input" id="authPassword" name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" placeholder="Минимум 6 символов" minlength="6" required>
              <button type="button" class="password-toggle" data-password-toggle aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
            </div>
            <div class="password-meter" data-password-meter hidden><i></i><i></i><i></i><i></i><i></i><span></span></div>
            <div class="caps-lock" data-caps hidden>${icon('info')} Caps Lock включён</div>
          </div>
          <div class="auth-error" id="authError"></div>
          <button class="auth-submit" type="submit" id="authSubmit">${authArrow()} ${mode === 'login' ? 'Войти' : 'Зарегистрироваться'}</button>
        </form>
        <div class="auth-divider">или</div>
        <div class="auth-oauth">
          <button class="google-btn" id="googleBtn" ${config && config.google ? '' : 'disabled title="Google OAuth не настроен"'}>
            ${googleIcon()} ${config && config.google ? 'Продолжить через Google' : 'Google OAuth не настроен'}
          </button>
          <button class="google-btn github-btn" id="githubBtn" ${config && config.github ? '' : 'disabled title="GitHub OAuth не настроен"'}>
            ${githubIcon()} ${config && config.github ? 'Продолжить через GitHub' : 'GitHub OAuth не настроен'}
          </button>
          <button class="google-btn yandex-btn" id="yandexBtn" ${config && config.yandex ? '' : 'disabled title="Яндекс ID не настроен"'}>
            ${yandexIcon()} ${config && config.yandex ? 'Продолжить через Яндекс ID' : 'Яндекс ID не настроен'}
          </button>
        </div>
        <div class="auth-legal">Продолжая, вы соглашаетесь с тем, что приложение хранит ваши плейлисты и настройки локально. Nothing не связано с музыкальными сервисами.</div>
        ${
          config && (config.redirectUri || config.githubRedirectUri || config.yandexRedirectUri)
            ? `<div class="note" style="margin-top:10px;text-align:center">${[
                config.redirectUri ? `Google: <b>${esc(config.redirectUri)}</b>` : '',
                config.githubRedirectUri ? `GitHub: <b>${esc(config.githubRedirectUri)}</b>` : '',
                config.yandexRedirectUri ? `Яндекс ID: <b>${esc(config.yandexRedirectUri)}</b>` : ''
              ].filter(Boolean).join('<br>')}</div>`
            : ''
        }
      </div>
    </div>`;

  const form = host.querySelector('#authForm');
  const error = host.querySelector('#authError');
  const passwordInput = host.querySelector('#authPassword');
  const passwordToggle = host.querySelector('[data-password-toggle]');
  const passwordMeter = host.querySelector('[data-password-meter]');
  const capsLock = host.querySelector('[data-caps]');

  const scorePassword = (value) => {
    let score = 0;
    if (value.length >= 6) score += 1;
    if (value.length >= 10) score += 1;
    if (/[A-ZА-Я]/.test(value) && /[a-zа-я]/.test(value)) score += 1;
    if (/\d/.test(value)) score += 1;
    if (/[^\w\s]/.test(value)) score += 1;
    return Math.min(5, score);
  };
  const paintPasswordMeter = () => {
    if (!passwordMeter) return;
    const value = passwordInput.value;
    if (mode !== 'register' || !value) {
      passwordMeter.hidden = true;
      return;
    }
    const score = scorePassword(value);
    passwordMeter.hidden = false;
    passwordMeter.dataset.score = String(score);
    const labels = ['Очень слабый', 'Слабый', 'Средний', 'Хороший', 'Надёжный', 'Отличный'];
    const label = passwordMeter.querySelector('span');
    if (label) label.textContent = labels[score] || '';
    passwordMeter.querySelectorAll('i').forEach((bar, index) => bar.classList.toggle('is-on', index < score));
  };
  passwordToggle.addEventListener('click', () => {
    const show = passwordInput.type === 'password';
    passwordInput.type = show ? 'text' : 'password';
    passwordToggle.classList.toggle('is-on', show);
    passwordToggle.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
    passwordToggle.title = show ? 'Скрыть пароль' : 'Показать пароль';
    passwordInput.focus();
  });
  passwordInput.addEventListener('input', paintPasswordMeter);
  passwordInput.addEventListener('keyup', (event) => {
    if (!capsLock) return;
    capsLock.hidden = !(event.getModifierState && event.getModifierState('CapsLock'));
  });
  passwordInput.addEventListener('blur', () => {
    if (capsLock) capsLock.hidden = true;
  });

  const setMode = (next) => {
    mode = next;
    host.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === mode));
    host.querySelector('[data-name-field]').classList.toggle('hidden', mode !== 'register');
    host.querySelector('[data-email-field]').classList.toggle('hidden', mode !== 'register');
    host.querySelector('.auth-card__title').textContent = mode === 'login' ? 'С возвращением' : 'Создать аккаунт';
    host.querySelector('.auth-card__sub').textContent =
      mode === 'login' ? 'Войдите, чтобы вернуться к своей музыке' : 'Пара секунд — и ваша библиотека готова';
    host.querySelector('#authSubmit').innerHTML = `${authArrow()} ${mode === 'login' ? 'Войти' : 'Зарегистрироваться'}`;
    host.querySelector('#authPassword').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
    error.textContent = '';
    paintPasswordMeter();
  };

  host.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    const submit = host.querySelector('#authSubmit');
    const data = new FormData(form);
    const payload = {
      login: String(data.get('login') || '').trim(),
      password: String(data.get('password') || '')
    };
    if (mode === 'register') {
      payload.name = String(data.get('name') || '').trim();
      payload.email = String(data.get('email') || '').trim();
    }
    if (!payload.login || !payload.password) {
      error.textContent = 'Заполните логин и пароль';
      return;
    }
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span> Подождите';
    try {
      const res = mode === 'login' ? await api.login(payload) : await api.register(payload);
      api.setToken(res.token);
      onSuccess(res.token, res.user);
    } catch (err) {
      error.textContent = err.message || 'Ошибка входа';
      submit.disabled = false;
      submit.innerHTML = `${authArrow()} ${mode === 'login' ? 'Войти' : 'Зарегистрироваться'}`;
    }
  });

  host.querySelector('#googleBtn').addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (button.disabled) {
      toast('Google OAuth не настроен в config.json', 'error');
      return;
    }
    runOAuthFlow({
      button,
      error,
      provider: 'Google',
      startRequest: () => api.googleStart(),
      statusRequest: (state) => api.googleStatus(state),
      onSuccess
    });
  });

  host.querySelector('#githubBtn').addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (button.disabled) {
      toast('GitHub OAuth не настроен в config.json', 'error');
      return;
    }
    runOAuthFlow({
      button,
      error,
      provider: 'GitHub',
      startRequest: () => api.githubStart(),
      statusRequest: (state) => api.githubStatus(state),
      onSuccess
    });
  });

  host.querySelector('#yandexBtn').addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (button.disabled) {
      toast('Яндекс ID не настроен в config.json', 'error');
      return;
    }
    runOAuthFlow({
      button,
      error,
      provider: 'Яндекс ID',
      startRequest: () => api.yandexStart(),
      statusRequest: (state) => api.yandexStatus(state),
      onSuccess
    });
  });

  host.querySelector('#authLogin').focus();
}
