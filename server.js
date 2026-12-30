const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Read database state from data.json
function readData() {
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  return {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    posts: Array.isArray(parsed.posts) ? parsed.posts : [],
    comments: Array.isArray(parsed.comments) ? parsed.comments : [],
    followers: Array.isArray(parsed.followers) ? parsed.followers : [],
  };
}

// Persist database state back to data.json
function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// Generate a short unique ID with a readable prefix
function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

// Build a quick lookup map of users by id
function indexUsers(users) {
  const map = new Map();
  for (const user of users) {
    map.set(user.id, user);
  }
  return map;
}

// Attach author info and comments to a post record
function hydratePost(post, userMap, allComments) {
  const author = userMap.get(post.userId) || {
    id: post.userId,
    username: 'unknown',
    displayName: 'Unknown User',
  };

  const postComments = allComments
    .filter((c) => c.postId === post.id)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map((c) => {
      const commentAuthor = userMap.get(c.userId) || {
        id: c.userId,
        username: 'unknown',
        displayName: 'Unknown User',
      };
      return {
        ...c,
        author: {
          id: commentAuthor.id,
          username: commentAuthor.username,
          displayName: commentAuthor.displayName,
        },
      };
    });

  const likes = Array.isArray(post.likes) ? post.likes : [];
  return {
    ...post,
    likes,
    likeCount: likes.length,
    commentCount: postComments.length,
    comments: postComments,
    author: {
      id: author.id,
      username: author.username,
      displayName: author.displayName,
    },
  };
}

// GET /api/users - return all users with follower/following counts
app.get('/api/users', (req, res) => {
  try {
    const data = readData();
    const enriched = data.users.map((user) => {
      const followerIds = data.followers
        .filter((f) => f.followingId === user.id)
        .map((f) => f.followerId);
      const followingIds = data.followers
        .filter((f) => f.followerId === user.id)
        .map((f) => f.followingId);

      return {
        ...user,
        followerIds,
        followingIds,
        followerCount: followerIds.length,
        followingCount: followingIds.length,
      };
    });
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read users.' });
  }
});

// POST /api/users - create a new lightweight user account
app.post('/api/users', (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim().toLowerCase();
    const username = rawUsername.replace(/[^a-z0-9_.-]/g, '');
    const displayName = String(req.body?.displayName || '').trim() || username;
    const bio = String(req.body?.bio || '').trim() || 'Student developer.';

    if (!username || username.length < 2 || username.length > 24) {
      return res.status(400).json({
        error: 'Username must be 2 to 24 characters (letters, numbers, ., _, -).',
      });
    }

    const data = readData();
    const exists = data.users.some((u) => u.username.toLowerCase() === username);
    if (exists) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }

    const newUser = {
      id: makeId('u'),
      username,
      displayName: displayName.slice(0, 40),
      bio: bio.slice(0, 160),
    };

    data.users.push(newUser);
    writeData(data);

    res.status(201).json({
      ...newUser,
      followerIds: [],
      followingIds: [],
      followerCount: 0,
      followingCount: 0,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create user.' });
  }
});

// GET /api/posts - return posts newest first, optionally filtered by ?user=...
app.get('/api/posts', (req, res) => {
  try {
    const data = readData();
    const userMap = indexUsers(data.users);
    const userFilter = String(req.query.user || '').trim().toLowerCase();

    let posts = data.posts;
    if (userFilter) {
      const target = data.users.find(
        (u) => u.username.toLowerCase() === userFilter || u.id.toLowerCase() === userFilter,
      );
      posts = target ? posts.filter((p) => p.userId === target.id) : [];
    }

    const hydrated = posts
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((post) => hydratePost(post, userMap, data.comments));

    res.json(hydrated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load posts.' });
  }
});

// POST /api/posts - create a new post
app.post('/api/posts', (req, res) => {
  try {
    const userId = String(req.body?.userId || '').trim();
    const text = String(req.body?.text || '').trim();

    if (!userId || !text) {
      return res.status(400).json({ error: 'Both userId and post text are required.' });
    }
    if (text.length > 500) {
      return res.status(400).json({ error: 'Post text must be 500 characters or fewer.' });
    }

    const data = readData();
    const userMap = indexUsers(data.users);
    if (!userMap.has(userId)) {
      return res.status(404).json({ error: 'Author user not found.' });
    }

    const newPost = {
      id: makeId('p'),
      userId,
      text,
      createdAt: new Date().toISOString(),
      likes: [],
    };

    data.posts.push(newPost);
    writeData(data);

    res.status(201).json(hydratePost(newPost, userMap, data.comments));
  } catch (err) {
    res.status(500).json({ error: 'Failed to create post.' });
  }
});

// POST /api/posts/:id/like - toggle like for a user on a post
app.post('/api/posts/:id/like', (req, res) => {
  try {
    const postId = req.params.id;
    const userId = String(req.body?.userId || '').trim();
    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    const data = readData();
    const userExists = data.users.some((u) => u.id === userId);
    if (!userExists) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const post = data.posts.find((p) => p.id === postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    if (!Array.isArray(post.likes)) {
      post.likes = [];
    }

    const existingIdx = post.likes.indexOf(userId);
    let liked;
    if (existingIdx >= 0) {
      post.likes.splice(existingIdx, 1);
      liked = false;
    } else {
      post.likes.push(userId);
      liked = true;
    }

    writeData(data);
    res.json({
      postId: post.id,
      likes: post.likes,
      likeCount: post.likes.length,
      liked,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update like.' });
  }
});

// POST /api/posts/:id/comments - add a comment to a post
app.post('/api/posts/:id/comments', (req, res) => {
  try {
    const postId = req.params.id;
    const userId = String(req.body?.userId || '').trim();
    const text = String(req.body?.text || '').trim();

    if (!userId || !text) {
      return res.status(400).json({ error: 'Both userId and comment text are required.' });
    }
    if (text.length > 300) {
      return res.status(400).json({ error: 'Comment must be 300 characters or fewer.' });
    }

    const data = readData();
    const author = data.users.find((u) => u.id === userId);
    if (!author) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const post = data.posts.find((p) => p.id === postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const newComment = {
      id: makeId('c'),
      postId,
      userId,
      text,
      createdAt: new Date().toISOString(),
    };

    data.comments.push(newComment);
    writeData(data);

    res.status(201).json({
      ...newComment,
      author: {
        id: author.id,
        username: author.username,
        displayName: author.displayName,
      },
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add comment.' });
  }
});

// POST /api/users/:id/follow - toggle follow relationship between followerId and target :id
app.post('/api/users/:id/follow', (req, res) => {
  try {
    const targetId = req.params.id;
    const followerId = String(req.body?.followerId || '').trim();

    if (!followerId) {
      return res.status(400).json({ error: 'followerId is required.' });
    }
    if (followerId === targetId) {
      return res.status(400).json({ error: 'You cannot follow yourself.' });
    }

    const data = readData();
    const targetExists = data.users.some((u) => u.id === targetId);
    const followerExists = data.users.some((u) => u.id === followerId);
    if (!targetExists || !followerExists) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const existingIdx = data.followers.findIndex(
      (f) => f.followerId === followerId && f.followingId === targetId,
    );

    let following;
    if (existingIdx >= 0) {
      data.followers.splice(existingIdx, 1);
      following = false;
    } else {
      data.followers.push({ followerId, followingId: targetId });
      following = true;
    }

    writeData(data);

    const followerCount = data.followers.filter((f) => f.followingId === targetId).length;
    const followingCount = data.followers.filter((f) => f.followerId === targetId).length;

    res.json({
      targetId,
      followerId,
      following,
      followerCount,
      followingCount,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to toggle follow.' });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
