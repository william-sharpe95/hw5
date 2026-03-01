require('dotenv').config();
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { YoutubeTranscript } = require('youtube-transcript');

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));

const URI = process.env.REACT_APP_MONGODB_URI || process.env.MONGODB_URI || process.env.REACT_APP_MONGO_URI;
const DB = 'chatapp';
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY || '';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const CHANNEL_DATA_DIR = path.join(__dirname, 'channel-data');

if (!fs.existsSync(CHANNEL_DATA_DIR)) {
  fs.mkdirSync(CHANNEL_DATA_DIR, { recursive: true });
}

let db;
const downloadJobs = new Map();

async function connect() {
  const client = await MongoClient.connect(URI);
  db = client.db(DB);
  console.log('MongoDB connected');
}

app.get('/', (req, res) => {
  res.send(`
    <html>
      <body style="font-family:sans-serif;padding:2rem;background:#00356b;color:white;min-height:100vh;display:flex;align-items:center;justify-content:center;margin:0">
        <div style="text-align:center">
          <h1>Chat API Server</h1>
          <p>Backend is running. Use the React app at <a href="http://localhost:3000" style="color:#ffd700">localhost:3000</a></p>
          <p><a href="/api/status" style="color:#ffd700">Check DB status</a></p>
        </div>
      </body>
    </html>
  `);
});

app.get('/api/status', async (req, res) => {
  try {
    const usersCount = await db.collection('users').countDocuments();
    const sessionsCount = await db.collection('sessions').countDocuments();
    res.json({ usersCount, sessionsCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Users ────────────────────────────────────────────────────────────────────

app.post('/api/users', async (req, res) => {
  try {
    const { username, password, email, first_name, last_name } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = String(username).trim().toLowerCase();
    const firstName = first_name ? String(first_name).trim() : null;
    const lastName = last_name ? String(last_name).trim() : null;
    const existing = await db.collection('users').findOne({ username: name });
    if (existing) return res.status(400).json({ error: 'Username already exists' });
    const hashed = await bcrypt.hash(password, 10);
    await db.collection('users').insertOne({
      username: name,
      password: hashed,
      email: email ? String(email).trim().toLowerCase() : null,
      first_name: firstName,
      last_name: lastName,
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = username.trim().toLowerCase();
    const user = await db.collection('users').findOne({ username: name });
    if (!user) return res.status(401).json({ error: 'User not found' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid password' });
    res.json({
      ok: true,
      username: name,
      first_name: user.first_name || null,
      last_name: user.last_name || null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/users/:username', async (req, res) => {
  try {
    const username = String(req.params.username || '').trim().toLowerCase();
    if (!username) return res.status(400).json({ error: 'username required' });
    const user = await db.collection('users').findOne(
      { username },
      { projection: { password: 0 } }
    );
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({
      username: user.username,
      email: user.email || null,
      first_name: user.first_name || null,
      last_name: user.last_name || null,
      createdAt: user.createdAt,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Sessions ─────────────────────────────────────────────────────────────────

app.get('/api/sessions', async (req, res) => {
  try {
    const { username } = req.query;
    if (!username) return res.status(400).json({ error: 'username required' });
    const sessions = await db
      .collection('sessions')
      .find({ username })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(
      sessions.map((s) => ({
        id: s._id.toString(),
        agent: s.agent || null,
        title: s.title || null,
        createdAt: s.createdAt,
        messageCount: (s.messages || []).length,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const { username, agent } = req.body;
    if (!username) return res.status(400).json({ error: 'username required' });
    const { title } = req.body;
    const result = await db.collection('sessions').insertOne({
      username,
      agent: agent || null,
      title: title || null,
      createdAt: new Date().toISOString(),
      messages: [],
    });
    res.json({ id: result.insertedId.toString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sessions/:id', async (req, res) => {
  try {
    await db.collection('sessions').deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/sessions/:id/title', async (req, res) => {
  try {
    const { title } = req.body;
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { title } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Messages ─────────────────────────────────────────────────────────────────

app.post('/api/messages', async (req, res) => {
  try {
    const { session_id, role, content, imageData, charts, toolCalls } = req.body;
    if (!session_id || !role || content === undefined)
      return res.status(400).json({ error: 'session_id, role, content required' });
    const msg = {
      role,
      content,
      timestamp: new Date().toISOString(),
      ...(imageData && {
        imageData: Array.isArray(imageData) ? imageData : [imageData],
      }),
      ...(charts?.length && { charts }),
      ...(toolCalls?.length && { toolCalls }),
    };
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(session_id) },
      { $push: { messages: msg } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages', async (req, res) => {
  try {
    const { session_id } = req.query;
    if (!session_id) return res.status(400).json({ error: 'session_id required' });
    const doc = await db
      .collection('sessions')
      .findOne({ _id: new ObjectId(session_id) });
    const raw = doc?.messages || [];
    const msgs = raw.map((m, i) => {
      const arr = m.imageData
        ? Array.isArray(m.imageData)
          ? m.imageData
          : [m.imageData]
        : [];
      return {
        id: `${doc._id}-${i}`,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        images: arr.length
          ? arr.map((img) => ({ data: img.data, mimeType: img.mimeType }))
          : undefined,
        charts: m.charts?.length ? m.charts : undefined,
        toolCalls: m.toolCalls?.length ? m.toolCalls : undefined,
      };
    });
    res.json(msgs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── YouTube channel download ────────────────────────────────────────────────

const slugify = (str) =>
  String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const parseDurationSeconds = (iso) => {
  if (!iso) return null;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return null;
  const hours = parseInt(match[1] || '0', 10);
  const mins = parseInt(match[2] || '0', 10);
  const secs = parseInt(match[3] || '0', 10);
  return hours * 3600 + mins * 60 + secs;
};

const fetchJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed: ${res.status}`);
  }
  return res.json();
};

const resolveChannelId = async (channelUrl) => {
  let url;
  try {
    url = new URL(channelUrl);
  } catch {
    throw new Error('Invalid YouTube channel URL');
  }
  const pathParts = url.pathname.split('/').filter(Boolean);
  if (!pathParts.length) throw new Error('Invalid YouTube channel URL');

  if (pathParts[0] === 'channel' && pathParts[1]) {
    return { channelId: pathParts[1] };
  }
  if (pathParts[0].startsWith('@')) {
    return { handle: pathParts[0].slice(1) };
  }
  if (pathParts[0] === 'user' && pathParts[1]) {
    return { username: pathParts[1] };
  }
  if (pathParts[0] === 'c' && pathParts[1]) {
    return { custom: pathParts[1] };
  }
  return { custom: pathParts[0] };
};

const getChannelDetails = async (channelUrl) => {
  const idInfo = await resolveChannelId(channelUrl);
  let channelItem = null;

  if (idInfo.channelId) {
    const data = await fetchJson(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&id=${idInfo.channelId}&key=${YOUTUBE_API_KEY}`
    );
    channelItem = data.items?.[0] || null;
  } else if (idInfo.handle) {
    const data = await fetchJson(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&forHandle=${idInfo.handle}&key=${YOUTUBE_API_KEY}`
    );
    channelItem = data.items?.[0] || null;
  } else if (idInfo.username) {
    const data = await fetchJson(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&forUsername=${idInfo.username}&key=${YOUTUBE_API_KEY}`
    );
    channelItem = data.items?.[0] || null;
  } else if (idInfo.custom) {
    const data = await fetchJson(
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&maxResults=1&q=${encodeURIComponent(
        idInfo.custom
      )}&key=${YOUTUBE_API_KEY}`
    );
    const channelId = data.items?.[0]?.id?.channelId;
    if (channelId) {
      const detail = await fetchJson(
        `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&id=${channelId}&key=${YOUTUBE_API_KEY}`
      );
      channelItem = detail.items?.[0] || null;
    }
  }

  if (!channelItem) {
    throw new Error('Channel not found for the provided URL');
  }

  return channelItem;
};

const fetchUploads = async (uploadsPlaylistId, maxVideos) => {
  const videoItems = [];
  let pageToken = '';

  while (videoItems.length < maxVideos) {
    const res = await fetchJson(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${uploadsPlaylistId}&pageToken=${pageToken}&key=${YOUTUBE_API_KEY}`
    );
    const items = res.items || [];
    items.forEach((item) => {
      videoItems.push({
        videoId: item.contentDetails?.videoId,
        title: item.snippet?.title,
        description: item.snippet?.description,
        publishedAt: item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt,
        thumbnail:
          item.snippet?.thumbnails?.maxres?.url ||
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.default?.url ||
          null,
      });
    });
    pageToken = res.nextPageToken || '';
    if (!pageToken) break;
  }

  return videoItems.slice(0, maxVideos);
};

const fetchVideoDetails = async (videoIds) => {
  if (!videoIds.length) return {};
  const data = await fetchJson(
    `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics&id=${videoIds.join(',')}&key=${YOUTUBE_API_KEY}`
  );
  const map = {};
  (data.items || []).forEach((item) => {
    map[item.id] = item;
  });
  return map;
};

const fetchTranscript = async (videoId) => {
  try {
    const segments = await YoutubeTranscript.fetchTranscript(videoId);
    if (!segments?.length) return null;
    return segments.map((s) => s.text).join(' ');
  } catch {
    return null;
  }
};

const processDownload = async (jobId, channelUrl, maxVideos) => {
  const job = downloadJobs.get(jobId);
  if (!job) return;
  job.status = 'running';
  job.progress = 0;

  const channel = await getChannelDetails(channelUrl);
  const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error('Uploads playlist not found for channel');

  const videoItems = await fetchUploads(uploads, maxVideos);
  const detailsMap = await fetchVideoDetails(videoItems.map((v) => v.videoId).filter(Boolean));

  job.total = videoItems.length;

  const videos = [];
  for (let i = 0; i < videoItems.length; i++) {
    const item = videoItems[i];
    const details = detailsMap[item.videoId] || {};
    const stats = details.statistics || {};
    const durationSeconds = parseDurationSeconds(details.contentDetails?.duration);
    const transcript = item.videoId ? await fetchTranscript(item.videoId) : null;

    videos.push({
      title: item.title || null,
      description: item.description || null,
      transcript: transcript || null,
      duration: durationSeconds,
      release_date: item.publishedAt || null,
      view_count: stats.viewCount ? Number(stats.viewCount) : null,
      like_count: stats.likeCount ? Number(stats.likeCount) : null,
      comment_count: stats.commentCount ? Number(stats.commentCount) : null,
      video_url: item.videoId ? `https://www.youtube.com/watch?v=${item.videoId}` : null,
      thumbnail_url: item.thumbnail || null,
    });

    job.progress = i + 1;
    job.latest = item.title || `Video ${i + 1}`;
  }

  const channelInfo = {
    title: channel.snippet?.title || null,
    description: channel.snippet?.description || null,
    channel_id: channel.id,
    channel_url: channelUrl,
    fetched_at: new Date().toISOString(),
    total_results: videos.length,
    source: 'youtube_api',
  };

  const payload = { channel: channelInfo, videos };
  const fileName = `${slugify(channelInfo.title || channelInfo.channel_id)}_${videos.length}.json`;
  const filePath = path.join(CHANNEL_DATA_DIR, fileName);
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));

  job.status = 'done';
  job.fileName = fileName;
  job.filePath = filePath;
  job.data = payload;
};

app.get('/api/youtube/status', (req, res) => {
  res.json({ hasKey: !!YOUTUBE_API_KEY });
});

app.post('/api/youtube/download', async (req, res) => {
  try {
    if (!YOUTUBE_API_KEY) return res.status(400).json({ error: 'YOUTUBE_API_KEY is not set' });
    const { channel_url, max_videos } = req.body || {};
    if (!channel_url) return res.status(400).json({ error: 'channel_url required' });
    const maxVideos = Math.min(Math.max(Number(max_videos) || 10, 1), 100);

    const jobId = crypto.randomUUID();
    downloadJobs.set(jobId, {
      status: 'queued',
      progress: 0,
      total: 0,
      error: null,
      latest: null,
      data: null,
      fileName: null,
    });

    processDownload(jobId, channel_url, maxVideos).catch((err) => {
      const job = downloadJobs.get(jobId);
      if (!job) return;
      job.status = 'error';
      job.error = err.message;
    });

    res.json({ jobId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/youtube/download/:jobId', (req, res) => {
  const job = downloadJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({
    status: job.status,
    progress: job.progress,
    total: job.total,
    latest: job.latest,
    error: job.error,
    fileName: job.fileName || null,
    data: job.status === 'done' ? job.data : null,
  });
});

// ── OpenAI image generation ────────────────────────────────────────────────

app.post('/api/generate-image', async (req, res) => {
  try {
    if (!OPENAI_API_KEY) return res.status(400).json({ error: 'OPENAI_API_KEY is not set' });
    const { prompt, anchor_image } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'prompt required' });

    if (anchor_image) {
      const form = new FormData();
      form.append('model', 'gpt-image-1');
      form.append('prompt', prompt);
      form.append('size', '1024x1024');
      form.append('response_format', 'b64_json');
      const buffer = Buffer.from(anchor_image, 'base64');
      form.append('image', new Blob([buffer], { type: 'image/png' }), 'anchor.png');

      const resp = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
        body: form,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error?.message || 'OpenAI image edit failed');
      const imageBase64 = data?.data?.[0]?.b64_json;
      if (!imageBase64) throw new Error('No image returned from OpenAI');
      return res.json({ image_base64: imageBase64, mime_type: 'image/png' });
    }

    const resp = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-image-1',
        prompt,
        size: '1024x1024',
        response_format: 'b64_json',
      }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data?.error?.message || 'OpenAI image generation failed');
    const imageBase64 = data?.data?.[0]?.b64_json;
    if (!imageBase64) throw new Error('No image returned from OpenAI');
    res.json({ image_base64: imageBase64, mime_type: 'image/png' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;

connect()
  .then(() => {
    app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
