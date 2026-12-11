import { api } from './api.js';
import { confirmDialog, esc, icon, toast, verifiedMarkup } from './ui.js';
import { state } from './state.js';

function when(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '—';
  }
}

function pill(text, className = '') {
  return `<span class="mod-pill ${className}">${esc(text)}</span>`;
}

function statCard(value, label) {
  return `<div class="stat-card"><div class="stat-card__value">${esc(String(value))}</div><div class="stat-card__label">${esc(label)}</div></div>`;
}

export async function renderModeration(root) {
  if (!state.user || state.user.role !== 'owner') {
    root.innerHTML = `<div class="empty" style="margin-top:60px">${icon('shieldCheck')}<h3>Доступ только для владельца</h3><p>Эта панель скрыта от обычных пользователей.</p></div>`;
    return;
  }

  root.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div>
        <h1 class="page-title">Панель владельца</h1>
        <div class="page-sub">Управление площадкой, поиском и пользователями</div>
      </div>
      ${pill('ВЛАДЕЛЕЦ', 'mod-pill--owner')}
    </div>
    <div id="moderationBody"><div class="skeleton" style="height:240px;border-radius:16px"></div></div>
  </div>`;
  const body = root.querySelector('#moderationBody');
  let data = null;
  let verifications = [];

  async function reload() {
    const [overview, requests] = await Promise.all([
      api.moderationOverview(),
      api.moderationVerifications().catch(() => ({ requests: [] }))
    ]);
    data = overview;
    verifications = requests.requests || [];
    paint();
  }

  async function refreshConfig() {
    try {
      state.config = await api.config();
      window.dispatchEvent(new Event('nothing:announcement'));
    } catch {
      // объявление появится после следующей перезагрузки
    }
  }

  async function run(action, successText) {
    try {
      await action();
      if (successText) toast(successText, 'success');
      await reload();
    } catch (err) {
      toast(err.message || 'Не удалось выполнить действие', 'error');
    }
  }

  function paint() {
    const s = data.stats;
    body.innerHTML = `
      <div class="stat-row" style="margin:0 0 18px">
        ${statCard(s.users, 'пользователей')}
        ${statCard(s.shared, 'публикаций')}
        ${statCard(s.uploads, 'загрузок')}
        ${statCard(s.messages, 'сообщений')}
        ${statCard(s.bannedTracks + s.bannedArtists, 'запретов')}
        ${statCard(s.bannedUsers, 'блокировок')}
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Объявление на площадке</h3><p>Баннер увидят все пользователи после обновления страницы</p></div>
        <div class="panel__body" style="padding:18px 20px">
          <textarea class="input" rows="3" data-announcement placeholder="Например: сервер обновлён, музыка временно недоступна">${esc(data.announcement || '')}</textarea>
          <div class="mod-actions">
            <button class="btn btn--sm" data-save-announcement>Опубликовать</button>
            <button class="btn btn--sm btn--ghost" data-clear-announcement>Убрать баннер</button>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Заявки на верификацию</h3><p>Зелёная галочка ставится после одобрения профиля. Отклонённую заявку можно отправить повторно.</p></div>
        <div class="panel__body" style="padding:18px 20px">
          ${verifications.length ? verifications.map((item) => `
            <div class="mod-verification-row">
              <div class="mod-verification-row__head">
                <b>@${esc(item.username || item.login)}</b>
                ${verifiedMarkup(item)}
                ${pill(item.type === 'moderation' ? 'модерация' : 'верификация', 'mod-pill--owner')}
                ${pill(item.verificationStatus, item.verificationStatus === 'pending' ? 'mod-pill--danger' : '')}
                ${item.requestedAt ? `<span class="muted">${when(item.requestedAt)}</span>` : ''}
              </div>
              <div class="mod-verification-row__note">
                ${esc(item.name || '')}${item.bio ? ` · ${esc(item.bio)}` : ''}
                ${item.note ? `<div>Сообщение: ${esc(item.note)}</div>` : ''}
                ${item.moderationNote ? `<div>Решение: ${esc(item.moderationNote)}</div>` : ''}
              </div>
              <div class="input-row">
                <input class="input" data-verify-note="${esc(item.id)}" placeholder="Комментарий (необязательно)">
                <button class="btn btn--xs" data-verification-decision="approve" data-verification-id="${esc(item.id)}">Одобрить</button>
                <button class="btn btn--xs btn--ghost" data-verification-decision="reject" data-verification-id="${esc(item.id)}">Отклонить</button>
              </div>
            </div>`).join('') : '<div class="note">Заявок пока нет.</div>'}
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Закреплённая публикация</h3><p>Выбранный трек будет первым в ленте площадки</p></div>
        <div class="panel__body" style="padding:18px 20px">
          <div class="input-row">
            <select class="input" data-feature-select>
              <option value="">— не закреплено —</option>
              ${data.sharedTracks.map((track) => `<option value="${esc(track.sharedId)}" ${track.sharedId === data.featuredSharedId ? 'selected' : ''}>${esc(track.title)} — ${esc(track.artist)} (@${esc(track.owner.login)})</option>`).join('')}
            </select>
            <button class="btn btn--sm" data-save-feature>Закрепить</button>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Запрет треков и исполнителей в поиске</h3><p>Скрыто из поиска, «Моей волны» и подборок. Владелец видит такие треки с пометкой.</p></div>
        <div class="panel__body" style="padding:18px 20px">
          <div class="mod-grid">
            <form data-ban-track-form class="mod-form">
              <div class="mod-form__title">Запретить трек</div>
              <input class="input" name="title" placeholder="Название трека" required>
              <input class="input" name="artist" placeholder="Исполнитель (необязательно)">
              <button class="btn btn--sm" type="submit">Добавить</button>
            </form>
            <form data-ban-artist-form class="mod-form">
              <div class="mod-form__title">Запретить исполнителя</div>
              <input class="input" name="name" placeholder="Имя исполнителя" required>
              <button class="btn btn--sm" type="submit">Добавить</button>
            </form>
          </div>
          <div class="mod-lists">
            <div>
              <div class="mod-list__title">Треки (${data.bannedTracks.length})</div>
              ${data.bannedTracks.length ? data.bannedTracks.map((item) => `<div class="mod-item">
                <div><b>${esc(item.title || item.trackId || 'Трек')}</b>${item.artist ? `<div class="mod-item__sub">${esc(item.artist)}</div>` : ''}</div>
                <button class="btn btn--xs btn--ghost" data-unban-track="${esc(item.id)}">Снять</button>
              </div>`).join('') : '<div class="note">Список пуст</div>'}
            </div>
            <div>
              <div class="mod-list__title">Исполнители (${data.bannedArtists.length})</div>
              ${data.bannedArtists.length ? data.bannedArtists.map((item) => `<div class="mod-item">
                <div><b>${esc(item.name)}</b></div>
                <button class="btn btn--xs btn--ghost" data-unban-artist="${esc(item.id)}">Снять</button>
              </div>`).join('') : '<div class="note">Список пуст</div>'}
            </div>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Пользователи</h3><p>Блокировка, разблокировка и верификация по нику</p></div>
        <div class="panel__body" style="padding:18px 20px">
          <form data-ban-user-form class="mod-form mod-form--wide">
            <div class="mod-form__title">Заблокировать пользователя</div>
            <input class="input" name="nickname" placeholder="Ник пользователя" required>
            <button class="btn btn--sm" type="submit">Заблокировать</button>
          </form>
          <div class="mod-list__title">Участники (${data.users.length})</div>
          <div class="mod-table">
            ${data.users.map((user) => {
              const blocked = data.bannedUsers.some((entry) => entry.userId === user.id);
              return `<div class="mod-row">
                <div class="mod-row__main"><b>@${esc(user.login)}</b> ${verifiedMarkup(user)} ${user.role === 'owner' ? pill('владелец', 'mod-pill--owner') : ''}
                  ${blocked ? pill('заблокирован', 'mod-pill--danger') : ''}
                  <div class="mod-item__sub">${esc(user.name || '')}</div>
                </div>
                <div class="mod-actions">
                  ${user.role === 'owner' ? '' : `<button class="btn btn--xs btn--ghost" data-verify-user="${esc(user.id)}" data-value="${user.verified ? '0' : '1'}">${user.verified ? 'Снять галочку' : 'Верифицировать'}</button>`}
                  ${user.role === 'owner' || blocked ? '' : `<button class="btn btn--xs btn--ghost" data-ban-user="${esc(user.id)}">Заблокировать</button>`}
                  ${blocked ? `<button class="btn btn--xs btn--ghost" data-unban-user="${esc(user.id)}">Разблокировать</button>` : ''}
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Публикации на площадке</h3><p>Владелец может удалить любой трек</p></div>
        <div class="panel__body" style="padding:18px 20px">
          <div class="mod-table">
            ${data.sharedTracks.length ? data.sharedTracks.map((track) => `<div class="mod-row">
              <div class="mod-row__main"><b>${esc(track.title)}</b> — ${esc(track.artist)}
                <div class="mod-item__sub">@${esc(track.owner.login)} · ${when(track.createdAt)}
                ${track.banned ? pill('запрещён', 'mod-pill--danger') : ''}
                ${track.featured ? pill('закреплён', 'mod-pill--owner') : ''}</div>
              </div>
              <div class="mod-actions">
                <button class="btn btn--xs btn--ghost" data-ban-shared="${esc(track.sharedId)}">Запретить</button>
                <button class="btn btn--xs btn--ghost" data-feature-shared="${esc(track.sharedId)}">Закрепить</button>
                <button class="btn btn--xs btn--ghost" data-delete-shared="${esc(track.sharedId)}" style="color:#ff6b81">Удалить</button>
              </div>
            </div>`).join('') : '<div class="note">Пока нет публикаций</div>'}
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Загрузки пользователей</h3><p>Удаление файла убирает его и из библиотеки, и с площадки</p></div>
        <div class="panel__body" style="padding:18px 20px">
          <div class="mod-table">
            ${data.uploads.length ? data.uploads.map((item) => `<div class="mod-row">
              <div class="mod-row__main"><b>${esc(item.title)}</b> — ${esc(item.artist)}<div class="mod-item__sub">@${esc(item.login)}</div></div>
              <button class="btn btn--xs btn--ghost" data-delete-upload-user="${esc(item.userId)}" data-delete-upload-track="${esc(item.trackId)}" style="color:#ff6b81">Удалить</button>
            </div>`).join('') : '<div class="note">Загрузок нет</div>'}
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel__head"><h3>Журнал действий</h3><p>Последние ${data.audit.length} событий модерации</p></div>
        <div class="panel__body" style="padding:18px 20px">
          ${data.audit.length ? data.audit.map((item) => `<div class="mod-row">
            <div class="mod-row__main"><b>${esc(item.action)}</b><div class="mod-item__sub">${esc(item.detail)}</div></div>
            <div class="mod-item__sub">@${esc(item.actorLogin || 'владелец')} · ${when(item.createdAt)}</div>
          </div>`).join('') : '<div class="note">Действий пока нет</div>'}
        </div>
      </div>`;

    bind();
  }

  function bind() {
    body.querySelector('[data-save-announcement]').addEventListener('click', async () => {
      const text = body.querySelector('[data-announcement]').value;
      await run(async () => {
        await api.moderationAnnouncement(text);
        await refreshConfig();
      }, text.trim() ? 'Объявление опубликовано' : 'Баннер убран');
    });

    body.querySelector('[data-clear-announcement]').addEventListener('click', async () => {
      body.querySelector('[data-announcement]').value = '';
      await run(async () => {
        await api.moderationAnnouncement('');
        await refreshConfig();
      }, 'Баннер убран');
    });

    body.querySelector('[data-save-feature]').addEventListener('click', async () => {
      const sharedId = body.querySelector('[data-feature-select]').value;
      await run(() => api.moderationFeature(sharedId), sharedId ? 'Публикация закреплена' : 'Закреп снят');
    });

    body.querySelector('[data-ban-track-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const payload = {
        title: String(form.elements.namedItem('title').value || '').trim(),
        artist: String(form.elements.namedItem('artist').value || '').trim()
      };
      await run(() => api.moderationBanTrack(payload), 'Трек скрыт из поиска');
    });

    body.querySelector('[data-ban-artist-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      await run(() => api.moderationBanArtist(String(form.elements.namedItem('name').value || '').trim()), 'Исполнитель скрыт из поиска');
    });

    body.querySelector('[data-ban-user-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      await run(() => api.moderationBanUser(String(form.elements.namedItem('nickname').value || '').trim()), 'Пользователь заблокирован');
    });

    body.querySelectorAll('[data-unban-track]').forEach((button) => {
      button.addEventListener('click', () => run(() => api.moderationUnbanTrack(button.dataset.unbanTrack), 'Запрет снят'));
    });
    body.querySelectorAll('[data-unban-artist]').forEach((button) => {
      button.addEventListener('click', () => run(() => api.moderationUnbanArtist(button.dataset.unbanArtist), 'Запрет снят'));
    });
    body.querySelectorAll('[data-ban-user]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!await confirmDialog({ title: 'Заблокировать пользователя?', text: 'Он потеряет доступ к серверу и сообщениям.', confirm: 'Заблокировать' })) return;
        await run(() => api.moderationBanUser(button.dataset.banUser), 'Пользователь заблокирован');
      });
    });
    body.querySelectorAll('[data-unban-user]').forEach((button) => {
      button.addEventListener('click', () => run(() => api.moderationUnbanUser(button.dataset.unbanUser), 'Пользователь разблокирован'));
    });
    body.querySelectorAll('[data-verify-user]').forEach((button) => {
      button.addEventListener('click', () => run(
        () => api.moderationSetVerified(button.dataset.verifyUser, button.dataset.value === '1'),
        button.dataset.value === '1' ? 'Галочка владельца выдана' : 'Галочка владельца снята'
      ));
    });
    body.querySelectorAll('[data-verification-decision]').forEach((button) => {
      button.addEventListener('click', () => {
        const noteInput = body.querySelector(`[data-verify-note="${button.dataset.verificationId}"]`);
        run(
          () => api.moderationVerificationDecision(button.dataset.verificationId, button.dataset.verificationDecision, noteInput ? noteInput.value.trim() : ''),
          button.dataset.verificationDecision === 'approve' ? 'Профиль верифицирован' : 'Заявка отклонена'
        );
      });
    });
    body.querySelectorAll('[data-ban-shared]').forEach((button) => {
      button.addEventListener('click', async () => {
        const track = data.sharedTracks.find((item) => item.sharedId === button.dataset.banShared);
        if (!track) return;
        await run(() => api.moderationBanTrack({ id: `shared:${track.sharedId}`, title: track.title, artist: track.artist }), 'Трек скрыт из поиска');
      });
    });
    body.querySelectorAll('[data-feature-shared]').forEach((button) => {
      button.addEventListener('click', () => run(() => api.moderationFeature(button.dataset.featureShared), 'Публикация закреплена'));
    });
    body.querySelectorAll('[data-delete-shared]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!await confirmDialog({ title: 'Удалить публикацию?', text: 'Трек исчезнет с площадки у всех пользователей.', confirm: 'Удалить' })) return;
        await run(() => api.socialUnpublish(button.dataset.deleteShared), 'Публикация удалена');
      });
    });
    body.querySelectorAll('[data-delete-upload-user]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!await confirmDialog({ title: 'Удалить загрузку?', text: 'Файл будет удалён с диска и из всех библиотек.', confirm: 'Удалить' })) return;
        await run(() => api.moderationDeleteUpload(button.dataset.deleteUploadUser, button.dataset.deleteUploadTrack), 'Загрузка удалена');
      });
    });
  }

  try {
    await reload();
  } catch (err) {
    body.innerHTML = `<div class="empty">${icon('info')}<h3>Не удалось открыть панель</h3><p>${esc(err.message || '')}</p></div>`;
  }
}
