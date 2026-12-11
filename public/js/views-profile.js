import { api } from './api.js';
import { avatarMarkup, esc, icon, toast, verificationStatusMarkup, verifiedMarkup } from './ui.js';
import { emit, state } from './state.js';

const GENDERS = [
  ['', 'Не указан'],
  ['male', 'Мужской'],
  ['female', 'Женский'],
  ['other', 'Другой']
];

function when(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return '—';
  }
}

function genderLabel(value) {
  const item = GENDERS.find(([id]) => id === (value || ''));
  return item ? item[1] : 'Не указан';
}

function applyUser(user) {
  state.user = user;
  emit('profile');
  window.dispatchEvent(new Event('nothing:profile'));
}

export async function renderProfile(root) {
  try {
    const me = await api.me();
    if (me && me.user) applyUser(me.user);
  } catch {
    // показываем сохранённого пользователя, если сервер временно недоступен
  }

  const user = state.user || {};
  const pending = user.verificationStatus === 'pending';
  const canRequest = Boolean(user.bio && user.birthDate && user.gender);
  const note = user.moderationNote
    ? `<div class="profile-note">Решение модератора: ${esc(user.moderationNote)}</div>`
    : '';

  root.innerHTML = `
    <div class="page-enter profile-page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Мой профиль</h1>
          <div class="page-sub">Редактируйте данные и отправляйте профиль на верификацию</div>
        </div>
        <a class="btn btn--sm btn--ghost" href="#/settings">${icon('settings')} Настройки</a>
      </div>
      <div class="profile-layout">
        <aside class="panel profile-identity">
          <div class="profile-avatar">${avatarMarkup(user)}</div>
          <h2>${esc(user.name || user.login || 'Nothing')}</h2>
          <div class="profile-username">@${esc(user.username || user.login || 'nothing')}</div>
          <div class="profile-badges">${verifiedMarkup(user)}</div>
          ${verificationStatusMarkup(user)}
          ${user.status ? `<div class="profile-status">${esc(user.status)}</div>` : ''}
          <div class="profile-stats">
            <div><b>${Number((state.library.stats || {}).plays) || 0}</b><span>прослушиваний</span></div>
            <div><b>${Math.round((Number((state.library.stats || {}).seconds) || 0) / 60)}</b><span>минут</span></div>
            <div><b>${state.library.likes.length}</b><span>лайков</span></div>
            <div><b>${state.library.playlists.length}</b><span>плейлистов</span></div>
          </div>
          <div class="profile-meta">
            <div>${icon('calendar')} <span>Рождён: ${esc(user.birthDate ? when(`${user.birthDate}T00:00:00`) : '—')}</span></div>
            <div>${icon('user')} <span>Гендер: ${esc(genderLabel(user.gender))}</span></div>
            <div>${icon('clock')} <span>На Nothing с ${esc(when(user.createdAt))}</span></div>
            <div>${icon('shieldCheck')} <span>ID: ${esc(String(user.id || '').slice(0, 8))}</span></div>
          </div>
          ${user.bio ? `<p class="profile-note" style="margin-top:14px">${esc(user.bio)}</p>` : ''}
          ${note}
        </aside>

        <section class="panel">
          <h3 class="settings-title" style="margin-top:0">${icon('edit')} Редактирование профиля</h3>
          <form class="profile-form" data-profile-form>
            <div class="profile-grid">
              <div class="profile-field">
                <label for="pfName">Имя</label>
                <input id="pfName" name="name" maxlength="60" value="${esc(user.name || '')}">
              </div>
              <div class="profile-field">
                <label for="pfUsername">Юзернейм</label>
                <input id="pfUsername" name="username" maxlength="24" value="${esc(user.username || user.login || '')}" placeholder="latin_name_123">
              </div>
            </div>
            <div class="profile-field">
              <label for="pfStatus">Статус</label>
              <input id="pfStatus" name="status" maxlength="160" value="${esc(user.status || '')}" placeholder="Слушаю Nothing">
            </div>
            <div class="profile-field">
              <label for="pfBio">Описание</label>
              <textarea id="pfBio" name="bio" rows="3" maxlength="600" placeholder="Расскажите о себе">${esc(user.bio || '')}</textarea>
            </div>
            <div class="profile-grid">
              <div class="profile-field">
                <label for="pfBirth">Дата рождения</label>
                <input id="pfBirth" name="birthDate" type="date" value="${esc(user.birthDate || '')}">
              </div>
              <div class="profile-field">
                <label for="pfGender">Гендер</label>
                <select id="pfGender" name="gender">
                  ${GENDERS.map(([id, label]) => `<option value="${esc(id)}" ${user.gender === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="profile-field">
              <label>Фото профиля</label>
              <div class="profile-avatar-picker">
                <button class="btn btn--sm btn--ghost" type="button" data-pick-avatar>${icon('camera')} Выбрать фото</button>
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-avatar-file>
                <span class="profile-note">JPEG, PNG, WebP или GIF до 12 МБ</span>
              </div>
            </div>
            <div class="profile-actions">
              <button class="btn" type="submit" data-save-profile>Сохранить профиль</button>
              <button class="btn btn--sm btn--ghost" type="button" data-request-verification="verification" ${pending || !canRequest ? 'disabled' : ''}>${icon('verified')} На верификацию</button>
              <button class="btn btn--sm btn--ghost" type="button" data-request-verification="moderation" ${pending || !canRequest ? 'disabled' : ''}>${icon('shieldCheck')} На модерацию</button>
              ${pending ? `<button class="btn btn--sm btn--ghost" type="button" data-cancel-verification>Отозвать заявку</button>` : ''}
            </div>
            <div class="profile-field">
              <label for="pfVerifyNote">Сообщение модератору</label>
              <textarea id="pfVerifyNote" rows="2" maxlength="240" placeholder="Почему вы хотите получить галочку">${esc(user.verificationNote || '')}</textarea>
            </div>
            <p class="profile-note">${canRequest
              ? 'Заявка попадает в панель владельца. После одобрения появится зелёная галочка «Верифицирован модерацией». Чёрная галочка выдаётся только владельцем.'
              : 'Для отправки заявки заполните описание, дату рождения и гендер, затем сохраните профиль.'}</p>
          </form>
        </section>
      </div>
    </div>`;

  const form = root.querySelector('[data-profile-form]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[data-save-profile]');
    button.disabled = true;
    try {
      const payload = {
        name: form.elements.name.value.trim(),
        username: form.elements.username.value.trim(),
        status: form.elements.status.value.trim(),
        bio: form.elements.bio.value.trim(),
        birthDate: form.elements.birthDate.value,
        gender: form.elements.gender.value
      };
      const result = await api.updateAccount(payload);
      if (result && result.user) applyUser(result.user);
      toast('Профиль сохранён', 'success');
      await renderProfile(root);
    } catch (err) {
      toast(err.message || 'Не удалось сохранить профиль', 'error');
      button.disabled = false;
    }
  });

  const fileInput = root.querySelector('[data-avatar-file]');
  root.querySelector('[data-pick-avatar]').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      toast('Фото больше 12 МБ', 'error');
      return;
    }
    toast('Загружаю фото…', 'info', 1800);
    try {
      await api.uploadAvatar(file);
      const me = await api.me();
      if (me && me.user) applyUser(me.user);
      toast('Фото профиля обновлено', 'success');
      await renderProfile(root);
    } catch (err) {
      toast(err.message || 'Не удалось загрузить фото', 'error');
    }
  });

  root.querySelectorAll('[data-request-verification]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const type = button.dataset.requestVerification;
        const note = root.querySelector('#pfVerifyNote').value.trim();
        const result = await api.requestVerification({ type, note });
        if (result && result.user) applyUser(result.user);
        toast(type === 'moderation' ? 'Профиль отправлен на модерацию' : 'Профиль отправлен на верификацию', 'success');
        await renderProfile(root);
      } catch (err) {
        toast(err.message || 'Не удалось отправить заявку', 'error');
        button.disabled = false;
      }
    });
  });

  const cancel = root.querySelector('[data-cancel-verification]');
  if (cancel) cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    try {
      const result = await api.cancelVerification();
      if (result && result.user) applyUser(result.user);
      toast('Заявка отозвана', 'info');
      await renderProfile(root);
    } catch (err) {
      toast(err.message || 'Не удалось отозвать заявку', 'error');
      cancel.disabled = false;
    }
  });
}
