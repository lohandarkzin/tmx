// TMX — Google Fotos via Google Photos Picker API (oficial).
//
// Fluxo (documentação Google Photos APIs):
//   1. OAuth 2.0 com escopo photospicker.mediaitems.readonly
//      (access_type=offline para receber refresh_token).
//   2. POST https://photospicker.googleapis.com/v1/sessions
//      → { id, pickerUri } — o usuário escolhe as fotos na UI do Google.
//   3. GET  https://photospicker.googleapis.com/v1/sessions/{id}
//      → polling até mediaItemsSet === true.
//   4. GET  https://photospicker.googleapis.com/v1/mediaItems?sessionId={id}
//      → itens escolhidos, cada um com mediaFile.baseUrl.
//   5. Download do conteúdo original: baseUrl + "=d" (imagem) ou "=dv"
//      (vídeo), SEMPRE com header Authorization: Bearer. As baseUrls
//      expiram em ~60 minutos, por isso o download é imediato.
//   6. DELETE /v1/sessions/{id} para limpar a sessão.
//
// Tokens ficam no banco (tabela google_tokens) por usuário e NUNCA são
// devolvidos pela API nem escritos em logs.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, UPLOAD_DIR } = require('./db');

const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PICKER_BASE = 'https://photospicker.googleapis.com/v1';

const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 25 * 1024 * 1024;
const ALLOWED = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
};

function isConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
function redirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  return `${proto}://${req.get('host')}/api/google-photos/callback`;
}
function authUrl(req, state) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    include_granted_scopes: 'true',
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function exchangeCode(code, req) {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri(req),
    grant_type: 'authorization_code',
  });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error_description || data.error || 'Falha ao trocar o código do Google');
  return data; // { access_token, refresh_token?, expires_in, ... }
}

async function refreshAccessToken(userId) {
  const row = db.prepare('SELECT refresh_token FROM google_tokens WHERE user_id=?').get(userId);
  if (!row?.refresh_token) throw new Error('Conta do Google desconectada. Conecte novamente.');
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    refresh_token: row.refresh_token,
    grant_type: 'refresh_token',
  });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error_description || data.error || 'Falha ao renovar o acesso ao Google Fotos');
  const expiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000).toISOString();
  db.prepare('UPDATE google_tokens SET access_token=?, expires_at=? WHERE user_id=?').run(data.access_token, expiresAt, userId);
  return data.access_token;
}

// Access token válido do usuário (renova com refresh_token se expirado).
async function getAccessToken(userId) {
  const row = db.prepare('SELECT access_token, refresh_token, expires_at FROM google_tokens WHERE user_id=?').get(userId);
  if (!row) throw Object.assign(new Error('Google Fotos não conectado'), { status: 401 });
  if (new Date(row.expires_at).getTime() > Date.now() + 60 * 1000) return row.access_token;
  return refreshAccessToken(userId);
}

async function pickerFetch(userId, path, opts = {}) {
  const token = await getAccessToken(userId);
  const r = await fetch(PICKER_BASE + path, {
    ...opts,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error?.message || `Google Fotos: erro ${r.status}`);
  return data;
}

async function createSession(userId) {
  return pickerFetch(userId, '/sessions', { method: 'POST', body: JSON.stringify({}) });
}
async function getSession(userId, sessionId) {
  return pickerFetch(userId, `/sessions/${encodeURIComponent(sessionId)}`);
}
async function deleteSession(userId, sessionId) {
  try { await pickerFetch(userId, `/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }); } catch {}
}
async function listMediaItems(userId, sessionId) {
  const items = [];
  let pageToken = null;
  do {
    const q = new URLSearchParams({ sessionId, pageSize: '100', ...(pageToken ? { pageToken } : {}) });
    const data = await pickerFetch(userId, `/mediaItems?${q.toString()}`);
    for (const item of data.mediaItems || []) items.push(item);
    pageToken = data.nextPageToken || null;
  } while (pageToken);
  return items;
}

// Baixa os bytes originais de um item escolhido e salva em UPLOAD_DIR.
// Devolve { path, media_type, filename } ou null quando o tipo não é aceito.
async function downloadItem(userId, item) {
  const mediaFile = item.mediaFile || {};
  const mime = mediaFile.mimeType || item.mimeType || '';
  const ext = ALLOWED[mime];
  if (!ext) return { skipped: true, reason: `Tipo não suportado: ${mime || 'desconhecido'}` };
  const isVideo = mime.startsWith('video/');
  const maxBytes = isVideo ? VIDEO_MAX : IMAGE_MAX;
  const suffix = isVideo ? '=dv' : '=d';
  const token = await getAccessToken(userId);
  const r = await fetch(mediaFile.baseUrl + suffix, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok || !r.body) throw new Error(`Falha ao baixar do Google Fotos (${r.status})`);
  const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  const full = path.join(UPLOAD_DIR, filename);
  const stream = fs.createWriteStream(full);
  let bytes = 0;
  try {
    for await (const chunk of r.body) {
      bytes += chunk.length;
      if (bytes > maxBytes) { r.body.destroy(); throw new Error(isVideo ? 'Vídeo maior que 25 MB' : 'Imagem maior que 5 MB'); }
      if (!stream.write(chunk)) await new Promise(res => stream.once('drain', res));
    }
  } finally {
    stream.end();
    await new Promise(res => stream.on('finish', res));
  }
  if (bytes === 0) { try { fs.unlinkSync(full); } catch {} throw new Error('Arquivo vazio do Google Fotos'); }
  return { path: '/uploads/' + filename, media_type: isVideo ? 'video' : 'image', filename };
}

function saveTokens(userId, tokens) {
  const expiresAt = new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString();
  const existing = db.prepare('SELECT refresh_token FROM google_tokens WHERE user_id=?').get(userId);
  const refreshToken = tokens.refresh_token || existing?.refresh_token || null;
  db.prepare(`INSERT INTO google_tokens(user_id, access_token, refresh_token, expires_at)
    VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET access_token=excluded.access_token,
    refresh_token=excluded.refresh_token, expires_at=excluded.expires_at`)
    .run(userId, tokens.access_token, refreshToken, expiresAt);
}
function isConnected(userId) {
  return Boolean(db.prepare('SELECT 1 FROM google_tokens WHERE user_id=?').get(userId));
}
function disconnect(userId) {
  db.prepare('DELETE FROM google_tokens WHERE user_id=?').run(userId);
}
function createState(userId) {
  const state = crypto.randomBytes(24).toString('hex');
  db.prepare('DELETE FROM google_oauth_states WHERE user_id=?').run(userId);
  db.prepare('INSERT INTO google_oauth_states(state, user_id) VALUES(?,?)').run(state, userId);
  return state;
}
function consumeState(state, userId) {
  const row = db.prepare('SELECT * FROM google_oauth_states WHERE state=? AND user_id=?').get(state, userId);
  if (!row) return false;
  db.prepare('DELETE FROM google_oauth_states WHERE state=?').run(state);
  const created = new Date(row.created_at).getTime();
  return Date.now() - created < 10 * 60 * 1000; // state válido por 10 minutos
}

module.exports = {
  SCOPE, isConfigured, redirectUri, authUrl, exchangeCode, getAccessToken,
  createSession, getSession, deleteSession, listMediaItems, downloadItem,
  saveTokens, isConnected, disconnect, createState, consumeState,
};
