import { api } from './api.js';
import { art, avatarMarkup, confirmDialog, esc, fmtTime, icon, openModal, toast, verifiedMarkup } from './ui.js';
import { openAddToPlaylist, refreshLibrary, state } from './state.js';
import { emptyState, playTracks, timeAgo } from './views-shared.js';
import { openFilePicker } from './upload.js';

const feedView = { sort: 'new', filter: 'all' };

function feedItem(track, index) {
  const liked = Boolean(track.liked);
  const owner = track.owner || {};
  return `<article class="feed-item" data-feed-index="${index}" data-track-id="${esc(track.sharedId || track.id)}">
    <button class="feed-item__play" data-feed-play aria-label="Слушать">${icon('play')}</button>
    <div class="feed-item__art">${art(track, 'feed-item__cover')}</div>
    <div class="feed-item__meta">
      <div class="feed-item__title" title="${esc(track.title)}">${esc(track.title)}</div>
      <div class="feed-item__artist" title="${esc(track.artist)}">${esc(track.artist)}</div>
      <div class="feed-item__owner">
        <span class="feed-item__avatar">${avatarMarkup(owner)}</span>
        <span>${esc(owner.name || owner.login || track.ownerName || 'Участник')}</span>${verifiedMarkup(owner)}
        <span class="feed-item__dot">·</span>
        <span>${esc(timeAgo(track.createdAt))}</span>
      </div>
    </div>
    <div class="feed-item__time">${track.duration ? esc(fmtTime(track.duration)) : ''}</div>
    <div class="feed-item__actions">
      <button class="icon-btn ${liked ? 'is-liked is-active' : ''}" data-feed-like title="${liked ? 'Убрать лайк' : 'Нравится'}" aria-pressed="${liked}">
        ${icon('heart')}<span class="feed-item__count">${Number(track.likes) || 0}</span>
      </button>
      <button class="icon-btn" data-feed-comments title="Комментарии">
        ${icon('comment')}<span class="feed-item__count">${Number(track.comments) || 0}</span>
      </button>
      <button class="icon-btn" data-feed-add title="В плейлист">${icon('plus')}</button>
      ${track.mine ? `<button class="icon-btn" data-feed-delete title="Убрать с площадки">${icon('trash')}</button>` : ''}
    </div>
  </article>`;
}

function publishPicker(uploads, onPick) {
  openModal({
    title: 'Опубликовать трек',
    sub: 'Выберите загрузку — она появится в общей ленте Nothing',
    onMount: (root, close) => {
      const list = root.querySelector('[data-publish-list]');
      if (!uploads.length) {
        list.innerHTML = `<p class="note">Сначала загрузите файл в «Библиотеку → Загрузки».</p>`;
        return;
      }
      list.innerHTML = uploads
        .map(
          (track, index) => `<button class="picker-item" data-publish-index="${index}">
            ${art(track, 'picker-item__cover')}
            <span class="picker-item__meta"><b>${esc(track.title)}</b><small>${esc(track.artist)}</small></span>
            ${icon('upload')}
          </button>`
        )
        .join('');
      list.querySelectorAll('[data-publish-index]').forEach((button) => {
        button.addEventListener('click', async () => {
          const track = uploads[Number(button.dataset.publishIndex)];
          if (!track) return;
          await onPick(track);
          close();
        });
      });
    },
    body: `<div class="picker-list" data-publish-list></div>`
  });
}

function openComments(track, onChanged) {
  let comments = [];
  const modal = openModal({
    title: `${icon('comment')} Комментарии`,
    sub: `${esc(track.title)} · ${esc(track.artist)}`,
    className: 'comments-modal',
    body: `<div class="comments-list" data-comments-list><p class="note">Загрузка…</p></div>
      <form class="comments-form" data-comments-form>
        <input class="input" data-comment-input maxlength="500" placeholder="Ваш комментарий…" aria-label="Комментарий">
        <button class="btn btn--accent" type="submit" aria-label="Отправить">${icon('arrowRight')}</button>
      </form>`,
    onMount(root) {
      const host = root.querySelector('[data-comments-list]');
      const paint = () => {
        host.innerHTML = comments.length
          ? comments
              .map(
                (comment) => `<div class="comment" data-comment-id="${esc(comment.id)}">
                  <span class="comment__avatar">${avatarMarkup(comment.author)}</span>
                  <div class="comment__body">
                    <div class="comment__head"><b>${esc((comment.author && (comment.author.name || comment.author.login)) || 'Участник')}</b>${verifiedMarkup(comment.author)}<small>${esc(timeAgo(comment.createdAt))}</small></div>
                    <div class="comment__text">${esc(comment.text)}</div>
                  </div>
                  ${comment.mine ? `<button class="icon-btn" data-comment-delete="${esc(comment.id)}" title="Удалить">${icon('trash')}</button>` : ''}
                </div>`
              )
              .join('')
          : '<p class="note">Пока никто не комментировал. Будьте первым.</p>';
        host.querySelectorAll('[data-comment-delete]').forEach((button) => {
          button.addEventListener('click', async () => {
            try {
              await api.socialDeleteComment(track.sharedId, button.dataset.commentDelete);
              comments = comments.filter((comment) => comment.id !== button.dataset.commentDelete);
              paint();
              if (onChanged) onChanged(comments.length);
            } catch (err) {
              toast(err.message || 'Не удалось удалить комментарий', 'error');
            }
          });
        });
      };
      api.socialTrackComments(track.sharedId)
        .then((data) => {
          comments = data.comments || [];
          paint();
        })
        .catch((err) => {
          host.innerHTML = `<p class="note">${esc(err.message || 'Комментарии недоступны')}</p>`;
        });
      root.querySelector('[data-comments-form]').addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = root.querySelector('[data-comment-input]');
        const text = input.value.trim();
        if (!text) return;
        try {
          const result = await api.socialAddComment(track.sharedId, text);
          comments.push(result.comment);
          input.value = '';
          paint();
          if (onChanged) onChanged(comments.length);
        } catch (err) {
          toast(err.message || 'Не удалось отправить комментарий', 'error');
        }
      });
    }
  });
  void modal;
}

export async function renderFeed(root) {
  let tracks = [];
  try {
    tracks = (await api.socialTracks()).tracks || [];
  } catch (err) {
    root.innerHTML = `<div class="empty" style="margin-top:50px">${icon('globe')}<h3>Площадка недоступна</h3><p>${esc(err.message || '')}</p></div>`;
    return;
  }

  const visibleTracks = () => {
    let list = [...tracks];
    if (feedView.filter === 'mine') list = list.filter((track) => track.mine);
    if (feedView.filter === 'liked') list = list.filter((track) => track.liked);
    if (feedView.sort === 'popular') list.sort((a, b) => (Number(b.likes) || 0) - (Number(a.likes) || 0));
    return list;
  };
  const shown = visibleTracks();

  root.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div>
        <h1 class="page-title">Площадка</h1>
        <div class="page-sub">Треки, которыми делятся пользователи Nothing</div>
      </div>
      <button class="btn btn--ghost" data-feed-refresh>${icon('refresh')} Обновить</button>
    </div>
    <div class="playlist-actions">
      <button class="btn btn--accent" data-feed-upload>${icon('upload')} Загрузить и опубликовать</button>
      <button class="btn btn--ghost" data-feed-publish>${icon('plus')} Опубликовать из загрузок</button>
      <span class="dim" style="font-size:12px">Файлы сохраняются на сервере Nothing и доступны всем пользователям</span>
    </div>
    <div class="library-tools">
      <select class="queue-sort" data-feed-sort aria-label="Сортировка площадки">
        <option value="new" ${feedView.sort === 'new' ? 'selected' : ''}>Сначала новые</option>
        <option value="popular" ${feedView.sort === 'popular' ? 'selected' : ''}>Популярные</option>
      </select>
      <div class="chips">
        <button class="chip ${feedView.filter === 'all' ? 'is-active' : ''}" data-feed-filter="all">Все</button>
        <button class="chip ${feedView.filter === 'mine' ? 'is-active' : ''}" data-feed-filter="mine">Мои</button>
        <button class="chip ${feedView.filter === 'liked' ? 'is-active' : ''}" data-feed-filter="liked">Понравившиеся</button>
      </div>
    </div>
    ${
      shown.length
        ? `<div class="feed-list">${shown.map((track) => feedItem(track, tracks.indexOf(track))).join('')}</div>`
        : tracks.length
          ? `<p class="note">Под этот фильтр ничего не подошло.</p>`
          : emptyState({
              iconName: 'globe',
              title: 'На площадке пока тихо',
              text: 'Загрузите трек или опубликуйте уже имеющийся — он появится здесь и будет доступен всем.',
              actionLabel: 'Загрузить и опубликовать',
              actionAttr: 'data-feed-empty-upload'
            })
    }
  </div>`;

  const sort = root.querySelector('[data-feed-sort]');
  sort.addEventListener('change', () => {
    feedView.sort = sort.value;
    renderFeed(root);
  });
  root.querySelectorAll('[data-feed-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      feedView.filter = button.dataset.feedFilter;
      renderFeed(root);
    });
  });

  const reload = () => renderFeed(root);

  const publishUploads = async (uploaded) => {
    try {
      for (const track of uploaded) await api.socialPublish(track.id);
      toast(`Опубликовано: ${uploaded.length}`, 'success');
      await refreshLibrary(true);
      await reload();
    } catch (err) {
      toast(err.message || 'Не удалось опубликовать трек', 'error');
    }
  };

  root.querySelector('[data-feed-upload]').addEventListener('click', () =>
    openFilePicker(publishUploads)
  );
  const emptyUpload = root.querySelector('[data-feed-empty-upload]');
  if (emptyUpload) emptyUpload.addEventListener('click', () => openFilePicker(publishUploads));
  root.querySelector('[data-feed-publish]').addEventListener('click', () => {
    publishPicker(state.library.uploads || [], async (track) => {
      try {
        await api.socialPublish(track.id);
        toast('Трек опубликован на площадке', 'success');
        await reload();
      } catch (err) {
        toast(err.message || 'Не удалось опубликовать трек', 'error');
      }
    });
  });
  root.querySelector('[data-feed-refresh]').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    await reload();
  });

  root.querySelectorAll('[data-feed-index]').forEach((element) => {
    const index = Number(element.dataset.feedIndex);
    const track = tracks[index];
    if (!track) return;
    element.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      playTracks(tracks, index, { title: 'Площадка Nothing', type: 'feed' });
    });
    element.querySelector('[data-feed-play]').addEventListener('click', (event) => {
      event.stopPropagation();
      playTracks(tracks, index, { title: 'Площадка Nothing', type: 'feed' });
    });
    element.querySelector('[data-feed-add]').addEventListener('click', (event) => {
      event.stopPropagation();
      openAddToPlaylist(track);
    });
    const commentsButton = element.querySelector('[data-feed-comments]');
    if (commentsButton) {
      commentsButton.addEventListener('click', (event) => {
        event.stopPropagation();
        openComments(track, (count) => {
          track.comments = count;
          const label = commentsButton.querySelector('.feed-item__count');
          if (label) label.textContent = String(count);
        });
      });
    }
    const like = element.querySelector('[data-feed-like]');
    like.addEventListener('click', async (event) => {
      event.stopPropagation();
      try {
        const result = await api.socialLike(track.sharedId);
        track.liked = result.liked;
        track.likes = result.likes;
        like.classList.toggle('is-liked', result.liked);
        like.classList.toggle('is-active', result.liked);
        like.setAttribute('aria-pressed', String(result.liked));
        const count = like.querySelector('.feed-item__count');
        if (count) count.textContent = String(result.likes);
      } catch (err) {
        toast(err.message || 'Не удалось поставить лайк', 'error');
      }
    });
    const remove = element.querySelector('[data-feed-delete]');
    if (remove) {
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        const ok = await confirmDialog({
          title: 'Убрать с площадки?',
          text: `«${track.title}» исчезнет из общей ленты, но останется в ваших загрузках.`,
          confirm: 'Убрать'
        });
        if (!ok) return;
        try {
          await api.socialUnpublish(track.sharedId);
          toast('Публикация удалена', 'success');
          await reload();
        } catch (err) {
          toast(err.message || 'Не удалось удалить публикацию', 'error');
        }
      });
    }
  });
}
