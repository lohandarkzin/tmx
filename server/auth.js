const jwt = require('jsonwebtoken');
const { db } = require('./db');
const { publicUser } = require('./utils');
const JWT_SECRET = process.env.JWT_SECRET || 'tmx-dev-secret-troque-em-producao';
const COOKIE_OPTS = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' };

function signToken(user) {
  const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { sha256 } = require('./utils');
  db.prepare('INSERT INTO sessions(user_id,token_hash,expires_at) VALUES(?,?,?)').run(user.id, sha256(token), expires);
  return token;
}
function clearSession(token) {
  if (!token) return;
  const { sha256 } = require('./utils');
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(token));
}
function requireAuth(req, res, next) {
  const token = req.cookies?.tmx_token;
  if (!token) return res.status(401).json({ error: 'Não autenticado' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const { sha256 } = require('./utils');
    const sess = db.prepare('SELECT id FROM sessions WHERE token_hash=?').get(sha256(token));
    if (!sess) return res.status(401).json({ error: 'Sessão inválida' });
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Usuário não encontrado' });
    if (user.blocked) return res.status(403).json({ error: 'Usuário bloqueado' });
    req.user = user;
    req.token = token;
    next();
  } catch (e) { return res.status(401).json({ error: 'Sessão expirada' }); }
}
function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso restrito ao administrador' });
  next();
}
// Socket.io auth (mesmo JWT, via cookie ou auth.token)
function socketAuth(socket, next) {
  const cookie = socket.handshake.headers.cookie || '';
  const m = cookie.match(/tmx_token=([^;]+)/);
  const token = socket.handshake.auth?.token || (m && decodeURIComponent(m[1]));
  if (!token) return next(new Error('Não autenticado'));
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.id);
    if (!user || user.blocked) return next(new Error('Usuário inválido'));
    socket.user = publicUser(user);
    socket.userId = user.id;
    next();
  } catch (e) { next(new Error('Sessão expirada')); }
}
module.exports = { signToken, clearSession, requireAuth, requireAdmin, socketAuth, COOKIE_OPTS, JWT_SECRET };
