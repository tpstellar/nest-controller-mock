require('dotenv').config();
const express = require('express');
const axios = require('axios');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const PROJECT_ID = process.env.GOOGLE_PROJECT_ID;
const REDIRECT_URI = process.env.REDIRECT_URI || `http://localhost:${PORT}/auth/callback`;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SDM_BASE = 'https://smartdevicemanagement.googleapis.com/v1';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  store: new FileStore({
    path: path.join(__dirname, 'sessions'),
    ttl: 86400,
    retries: 1,
    logFn: () => {},
  }),
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 },
}));

// ── Config & auth status ──────────────────────────────────────────────────────

app.get('/api/config', (req, res) => {
  res.json({
    configured: !!(CLIENT_ID && CLIENT_SECRET && PROJECT_ID),
    authenticated: !!req.session.tokens,
    redirectUri: REDIRECT_URI,
  });
});

// ── OAuth 2.0 ─────────────────────────────────────────────────────────────────

app.get('/auth/login', (req, res) => {
  if (!CLIENT_ID || !PROJECT_ID) return res.redirect('/?error=not_configured');

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/sdm.service',
    access_type: 'offline',
    prompt: 'consent',
  });
  res.redirect(`${GOOGLE_AUTH_URL}?${params}`);
});

app.get('/auth/callback', async (req, res) => {
  const { code, error } = req.query;
  if (error) return res.redirect(`/?error=${encodeURIComponent(error)}`);

  try {
    const { data } = await axios.post(GOOGLE_TOKEN_URL, {
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT_URI,
    });
    req.session.tokens = {
      ...data,
      expires_at: Date.now() + data.expires_in * 1000,
    };
    res.redirect('/');
  } catch (err) {
    console.error('Auth callback error:', err.response?.data || err.message);
    res.redirect('/?error=auth_failed');
  }
});

app.get('/auth/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// ── Token refresh ─────────────────────────────────────────────────────────────

async function refreshIfNeeded(tokens) {
  if (!tokens.expires_at || Date.now() < tokens.expires_at - 60_000) return tokens;
  if (!tokens.refresh_token) throw new Error('No refresh token available — please re-login');

  const { data } = await axios.post(GOOGLE_TOKEN_URL, {
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token',
  });
  return { ...tokens, ...data, expires_at: Date.now() + data.expires_in * 1000 };
}

async function withAuth(req, res, fn) {
  if (!req.session.tokens) return res.status(401).json({ error: 'Not authenticated' });

  try {
    req.session.tokens = await refreshIfNeeded(req.session.tokens);
    return await fn(req.session.tokens.access_token);
  } catch (err) {
    const status = err.response?.status || 500;
    const message = err.response?.data?.error?.message || err.message;
    console.error('API error:', message);
    res.status(status).json({ error: message });
  }
}

// ── SDM API proxy ─────────────────────────────────────────────────────────────

app.get('/api/structures', async (req, res) => {
  await withAuth(req, res, async (token) => {
    const { data } = await axios.get(
      `${SDM_BASE}/enterprises/${PROJECT_ID}/structures`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    res.json(data);
  });
});

app.get('/api/rooms', async (req, res) => {
  await withAuth(req, res, async (token) => {
    const { data } = await axios.get(
      `${SDM_BASE}/enterprises/${PROJECT_ID}/structures/-/rooms`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    res.json(data);
  });
});

app.get('/api/devices', async (req, res) => {
  await withAuth(req, res, async (token) => {
    const { data } = await axios.get(
      `${SDM_BASE}/enterprises/${PROJECT_ID}/devices`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    res.json(data);
  });
});

app.post('/api/command', async (req, res) => {
  const { deviceName, command, params } = req.body;
  if (!deviceName || !command) return res.status(400).json({ error: 'Missing deviceName or command' });

  await withAuth(req, res, async (token) => {
    const { data } = await axios.post(
      `${SDM_BASE}/${deviceName}:executeCommand`,
      { command, params: params || {} },
      { headers: { Authorization: `Bearer ${token}` } },
    );
    res.json(data);
  });
});

// Camera: generate a WebRTC stream offer
app.post('/api/camera/stream', async (req, res) => {
  const { deviceName } = req.body;
  if (!deviceName) return res.status(400).json({ error: 'Missing deviceName' });

  await withAuth(req, res, async (token) => {
    const { data } = await axios.post(
      `${SDM_BASE}/${deviceName}:executeCommand`,
      {
        command: 'sdm.devices.commands.CameraLiveStream.GenerateRtspStream',
        params: {},
      },
      { headers: { Authorization: `Bearer ${token}` } },
    );
    res.json(data);
  });
});

// Camera: extend stream
app.post('/api/camera/stream/extend', async (req, res) => {
  const { deviceName, streamExtensionToken } = req.body;

  await withAuth(req, res, async (token) => {
    const { data } = await axios.post(
      `${SDM_BASE}/${deviceName}:executeCommand`,
      {
        command: 'sdm.devices.commands.CameraLiveStream.ExtendRtspStream',
        params: { streamExtensionToken },
      },
      { headers: { Authorization: `Bearer ${token}` } },
    );
    res.json(data);
  });
});

app.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`Google Home Controller → http://${displayHost}:${PORT}`);
  if (HOST === '0.0.0.0') console.log(`Accessible on your local network at port ${PORT}`);
  if (!CLIENT_ID || !CLIENT_SECRET || !PROJECT_ID) {
    console.warn('\n⚠  No credentials configured — copy .env.example to .env and fill it in.\n');
  }
});
