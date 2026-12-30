const STORAGE_KEY = 'noteboard_active_user_id';

const state = {
  users: [],
  posts: [],
  activeUserId: null,
  profileUsername: null,
};

// Format ISO timestamp into a short readable local string
function formatTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getActiveUser() {
  return state.users.find((u) => u.id === state.activeUserId) || state.users[0] || null;
}

function setStatus(message, isError = false) {
  const banner = document.getElementById('status-banner');
  if (!banner) return;
  banner.textContent = message;
  banner.classList.toggle('error', isError);
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload.error || `Request failed (${res.status})`);
  }
  return payload;
}

// Populate the topbar user switcher and sync active user state
function renderUserSwitcher() {
  const select = document.getElementById('user-select');
  const myProfileLink = document.getElementById('my-profile-link');
  const postAsHint = document.getElementById('post-as-hint');

  const storedId = localStorage.getItem(STORAGE_KEY);
  const matched = state.users.find((u) => u.id === storedId);
  state.activeUserId = matched ? matched.id : state.users[0]?.id || null;
  if (state.activeUserId) {
    localStorage.setItem(STORAGE_KEY, state.activeUserId);
  }

  const options = state.users.map((user) => {
    const opt = document.createElement('option');
    opt.value = user.id;
    opt.textContent = `${user.displayName} (@${user.username})`;
    if (user.id === state.activeUserId) opt.selected = true;
    return opt;
  });
  select.replaceChildren(...options);

  const activeUser = getActiveUser();
  if (myProfileLink && activeUser) {
    myProfileLink.href = `/profile.html?user=${encodeURIComponent(activeUser.username)}`;
  }
  if (postAsHint && activeUser) {
    postAsHint.textContent = `Posting as ${activeUser.displayName} (@${activeUser.username})`;
  }
}

function createProfileLink(author) {
  const link = document.createElement('a');
  link.href = `/profile.html?user=${encodeURIComponent(author.username)}`;
  link.className = 'post-author';
  link.textContent = author.displayName;
  return link;
}

function createCommentElement(comment) {
  const li = document.createElement('li');
  li.className = 'comment-item';

  const meta = document.createElement('div');
  meta.className = 'comment-meta';

  const authorLink = document.createElement('a');
  authorLink.href = `/profile.html?user=${encodeURIComponent(comment.author.username)}`;
  authorLink.className = 'comment-author';
  authorLink.textContent = comment.author.displayName;

  const handleSpan = document.createElement('span');
  handleSpan.textContent = `@${comment.author.username}`;

  const timeEl = document.createElement('time');
  timeEl.dateTime = comment.createdAt;
  timeEl.textContent = formatTimestamp(comment.createdAt);

  meta.append(authorLink, handleSpan, timeEl);

  const body = document.createElement('div');
  body.textContent = comment.text;

  li.append(meta, body);
  return li;
}

// Build a single post card with Like toggle and inline comment list/form
function createPostCard(post, onUpdate) {
  const activeUser = getActiveUser();
  const isLiked = activeUser ? post.likes.includes(activeUser.id) : false;

  const article = document.createElement('article');
  article.className = 'post-card';

  const header = document.createElement('div');
  header.className = 'post-header';

  const authorWrap = document.createElement('div');
  const handleSpan = document.createElement('span');
  handleSpan.className = 'post-handle';
  handleSpan.textContent = `@${post.author.username}`;
  authorWrap.append(createProfileLink(post.author), handleSpan);

  const timeEl = document.createElement('time');
  timeEl.className = 'post-time';
  timeEl.dateTime = post.createdAt;
  timeEl.textContent = formatTimestamp(post.createdAt);

  header.append(authorWrap, timeEl);

  const textP = document.createElement('p');
  textP.className = 'post-text';
  textP.textContent = post.text;

  const actions = document.createElement('div');
  actions.className = 'post-actions';

  const likeBtn = document.createElement('button');
  likeBtn.type = 'button';
  likeBtn.className = isLiked ? 'btn-active' : '';
  likeBtn.setAttribute('aria-pressed', String(isLiked));
  likeBtn.textContent = `${isLiked ? 'Liked' : 'Like'} (${post.likeCount})`;

  const commentsSectionId = `comments-${post.id}`;
  const hasComments = post.comments.length > 0;

  const commentToggleBtn = document.createElement('button');
  commentToggleBtn.type = 'button';
  commentToggleBtn.setAttribute('aria-expanded', String(hasComments));
  commentToggleBtn.setAttribute('aria-controls', commentsSectionId);
  commentToggleBtn.textContent = `Comments (${post.commentCount})`;

  actions.append(likeBtn, commentToggleBtn);

  const commentsSection = document.createElement('div');
  commentsSection.id = commentsSectionId;
  commentsSection.className = 'comments-section';
  commentsSection.hidden = !hasComments;

  const commentList = document.createElement('ul');
  commentList.className = 'comment-list';
  commentList.replaceChildren(...post.comments.map(createCommentElement));

  const commentForm = document.createElement('form');
  commentForm.className = 'comment-form';

  const inputId = `comment-input-${post.id}`;
  const commentLabel = document.createElement('label');
  commentLabel.htmlFor = inputId;
  commentLabel.className = 'visually-hidden';
  commentLabel.textContent = 'Add a comment';

  const commentInput = document.createElement('input');
  commentInput.type = 'text';
  commentInput.id = inputId;
  commentInput.name = 'comment';
  commentInput.required = true;
  commentInput.maxLength = 300;
  commentInput.placeholder = 'Write a comment...';

  const commentSubmitBtn = document.createElement('button');
  commentSubmitBtn.type = 'submit';
  commentSubmitBtn.textContent = 'Comment';

  commentForm.append(commentLabel, commentInput, commentSubmitBtn);
  commentsSection.append(commentList, commentForm);

  likeBtn.addEventListener('click', async () => {
    const current = getActiveUser();
    if (!current) return;
    likeBtn.disabled = true;
    try {
      await apiJson(`/api/posts/${encodeURIComponent(post.id)}/like`, {
        method: 'POST',
        body: JSON.stringify({ userId: current.id }),
      });
      await onUpdate();
    } catch (err) {
      setStatus(err.message, true);
      likeBtn.disabled = false;
    }
  });

  commentToggleBtn.addEventListener('click', () => {
    const willShow = commentsSection.hidden;
    commentsSection.hidden = !willShow;
    commentToggleBtn.setAttribute('aria-expanded', String(willShow));
    if (willShow) {
      commentInput.focus();
    }
  });

  commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const current = getActiveUser();
    const text = commentInput.value.trim();
    if (!current || !text) return;

    commentSubmitBtn.disabled = true;
    try {
      await apiJson(`/api/posts/${encodeURIComponent(post.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ userId: current.id, text }),
      });
      commentInput.value = '';
      setStatus('Comment added.');
      await onUpdate();
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      commentSubmitBtn.disabled = false;
    }
  });

  article.append(header, textP, actions, commentsSection);
  return article;
}

function renderPostList(container, posts, emptyMessage, onUpdate) {
  if (!posts.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = emptyMessage;
    container.replaceChildren(empty);
    return;
  }
  const cards = posts.map((post) => createPostCard(post, onUpdate));
  container.replaceChildren(...cards);
}

async function loadFeedPage() {
  state.posts = await apiJson('/api/posts');
  const feedList = document.getElementById('feed-list');
  renderPostList(feedList, state.posts, 'No posts yet. Write the first one above.', loadFeedPage);
}

async function loadProfilePage() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('user');
  const activeUser = getActiveUser();

  const targetUser = requested
    ? state.users.find(
        (u) =>
          u.username.toLowerCase() === requested.toLowerCase() ||
          u.id.toLowerCase() === requested.toLowerCase(),
      )
    : activeUser;

  const nameEl = document.getElementById('profile-name');
  const handleEl = document.getElementById('profile-handle');
  const bioEl = document.getElementById('profile-bio');
  const followerCountEl = document.getElementById('follower-count');
  const followingCountEl = document.getElementById('following-count');
  const actionSlot = document.getElementById('profile-action-slot');
  const postsEl = document.getElementById('profile-posts');
  const postsHeading = document.getElementById('profile-posts-heading');

  if (!targetUser) {
    nameEl.textContent = 'User not found';
    handleEl.textContent = '';
    bioEl.textContent = 'No account matches that username.';
    followerCountEl.textContent = '0';
    followingCountEl.textContent = '0';
    actionSlot.replaceChildren();
    postsEl.replaceChildren();
    return;
  }

  document.title = `${targetUser.displayName} | Noteboard`;
  nameEl.textContent = targetUser.displayName;
  handleEl.textContent = `@${targetUser.username}`;
  bioEl.textContent = targetUser.bio;
  followerCountEl.textContent = String(targetUser.followerCount);
  followingCountEl.textContent = String(targetUser.followingCount);
  postsHeading.textContent = `Posts by ${targetUser.displayName}`;

  if (activeUser && activeUser.id === targetUser.id) {
    const selfNote = document.createElement('span');
    selfNote.className = 'hint';
    selfNote.textContent = 'Your profile';
    actionSlot.replaceChildren(selfNote);
  } else if (activeUser) {
    const isFollowing = targetUser.followerIds.includes(activeUser.id);
    const followBtn = document.createElement('button');
    followBtn.type = 'button';
    followBtn.className = isFollowing ? '' : 'btn-primary';
    followBtn.setAttribute('aria-pressed', String(isFollowing));
    followBtn.textContent = isFollowing ? 'Unfollow' : 'Follow';

    followBtn.addEventListener('click', async () => {
      followBtn.disabled = true;
      try {
        const result = await apiJson(`/api/users/${encodeURIComponent(targetUser.id)}/follow`, {
          method: 'POST',
          body: JSON.stringify({ followerId: activeUser.id }),
        });
        state.users = await apiJson('/api/users');
        renderUserSwitcher();
        setStatus(result.following ? `Following @${targetUser.username}.` : `Unfollowed @${targetUser.username}.`);
        await loadProfilePage();
      } catch (err) {
        setStatus(err.message, true);
        followBtn.disabled = false;
      }
    });

    actionSlot.replaceChildren(followBtn);
  }

  const userPosts = await apiJson(`/api/posts?user=${encodeURIComponent(targetUser.username)}`);
  renderPostList(postsEl, userPosts, 'This user has not posted yet.', loadProfilePage);
}

function setupHeaderControls(refreshCurrentPage) {
  const select = document.getElementById('user-select');
  const toggleBtn = document.getElementById('toggle-new-user');
  const panel = document.getElementById('new-user-panel');
  const newUserForm = document.getElementById('new-user-form');

  select.addEventListener('change', async () => {
    state.activeUserId = select.value;
    localStorage.setItem(STORAGE_KEY, state.activeUserId);
    renderUserSwitcher();
    const activeUser = getActiveUser();
    if (activeUser) {
      setStatus(`Switched active user to @${activeUser.username}.`);
    }
    await refreshCurrentPage();
  });

  toggleBtn.addEventListener('click', () => {
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    toggleBtn.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) {
      document.getElementById('new-username').focus();
    }
  });

  newUserForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = newUserForm.querySelector('button[type="submit"]');
    const username = document.getElementById('new-username').value.trim();
    const displayName = document.getElementById('new-display-name').value.trim();
    const bio = document.getElementById('new-bio').value.trim();

    submitBtn.disabled = true;
    try {
      const created = await apiJson('/api/users', {
        method: 'POST',
        body: JSON.stringify({ username, displayName, bio }),
      });
      localStorage.setItem(STORAGE_KEY, created.id);
      state.users = await apiJson('/api/users');
      renderUserSwitcher();
      newUserForm.reset();
      panel.hidden = true;
      toggleBtn.setAttribute('aria-expanded', 'false');
      setStatus(`Created and switched to @${created.username}.`);
      await refreshCurrentPage();
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      submitBtn.disabled = false;
    }
  });
}

function setupNewPostForm(refreshCurrentPage) {
  const form = document.getElementById('new-post-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const textarea = document.getElementById('post-text');
    const submitBtn = form.querySelector('button[type="submit"]');
    const text = textarea.value.trim();
    const activeUser = getActiveUser();
    if (!activeUser || !text) return;

    submitBtn.disabled = true;
    try {
      await apiJson('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ userId: activeUser.id, text }),
      });
      textarea.value = '';
      setStatus('Post published.');
      await refreshCurrentPage();
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      submitBtn.disabled = false;
    }
  });
}

async function init() {
  const page = document.body.dataset.page;
  const refresh = page === 'profile' ? loadProfilePage : loadFeedPage;

  try {
    state.users = await apiJson('/api/users');
    renderUserSwitcher();
    setupHeaderControls(refresh);
    setupNewPostForm(refresh);
    await refresh();
  } catch (err) {
    setStatus(err.message || 'Failed to load application data.', true);
  }
}

init();
