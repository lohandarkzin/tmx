const express = require('express');
const bcrypt = require('bcryptjs');
const { db, logAdmin } = require('../db');
const { signToken, clearSession, requireAuth, COOKIE_OPTS } = require('../auth');
const { sanitizeText, isValidUsername, isValidEmail, isValidPassword, publicUser, randomToken, sha256 } = require('../utils');
const router = express.Router();

// POST /api/auth/register — só nome, usuário e senha; e-mail é opcional
router.post('/register', (req, res) => {
  const name = sanitizeText(req.body.name, 100);
  const username = sanitizeText(req.body.username, 30);
  const emailRaw = sanitizeText(req.body.email, 120).toLowerCase();
  const password = req.body.password;
  if (!name || !isValidUsername(username) || !isValidPassword(password))
    return res.status(400).json({ error: 'Dados inválidos. Nome, usuário (3-30, letras/números/_) e senha com 6+ caracteres.' });
  // Sem e-mail, guarda um endereço interno derivado do usuário (nunca exibido);
  // a coluna email é NOT NULL UNIQUE, então o placeholder mantém a unicidade.
  const email = emailRaw && isValidEmail(emailRaw) ? emailRaw : `${username}@tmx.local`;
  if (db.prepare('SELECT id FROM users WHERE username=? OR email=?').get(username, email))
    return res.status(409).json({ error: emailRaw ? 'Usuário ou e-mail já cadastrado' : 'Usuário já cadastrado' });
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users(name,username,email,password_hash,role) VALUES(?,?,?,?,?)').run(name, username, email, hash, 'user');
  // Cada usuário ganha uma cor própria da paleta.
  const { USER_COLORS } = require('../utils');
  db.prepare('UPDATE users SET color=? WHERE id=?').run(USER_COLORS[(info.lastInsertRowid - 1) % USER_COLORS.length], info.lastInsertRowid);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
  // acesso automático aos canais públicos
  for (const c of db.prepare('SELECT id FROM channels WHERE is_private=0').all())
    db.prepare('INSERT OR IGNORE INTO channel_members(channel_id,user_id) VALUES(?,?)').run(c.id, user.id);
  const token = signToken(user);
  res.cookie('tmx_token', token, COOKIE_OPTS);
  res.status(201).json({ user: publicUser(user) });
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const login = sanitizeText(req.body.login || req.body.username || req.body.email, 120);
  const password = req.body.password || '';
  const user = db.prepare('SELECT * FROM users WHERE username=? OR email=?').get(login, login.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Usuário/e-mail ou senha incorretos' });
  if (user.blocked) return res.status(403).json({ error: 'Usuário bloqueado. Fale com o administrador.' });
  db.prepare('UPDATE users SET last_seen=datetime(\'now\') WHERE id=?').run(user.id);
  const token = signToken(user);
  res.cookie('tmx_token', token, COOKIE_OPTS);
  res.json({ user: publicUser(user) });
});

// POST /api/auth/logout
router.post('/logout', requireAuth, (req, res) => {
  clearSession(req.token);
  res.clearCookie('tmx_token', { path: '/' });
  res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

// POST /api/auth/change-password (obrigatória no 1º login do admin e troca normal)
router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!isValidPassword(newPassword)) return res.status(400).json({ error: 'Nova senha precisa de 6+ caracteres' });
  if (!req.user.must_change_password && !bcrypt.compareSync(currentPassword || '', req.user.password_hash))
    return res.status(401).json({ error: 'Senha atual incorreta' });
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?').run(bcrypt.hashSync(newPassword, 10), req.user.id);
  res.json({ ok: true });
});

// POST /api/auth/forgot — sem e-mail configurado, devolve token para uso local
router.post('/forgot', (req, res) => {
  const email = sanitizeText(req.body.email, 120).toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  // resposta genérica para não vazar existência, mas em ambiente local devolve token quando encontrado
  if (!user || user.email.endsWith('@tmx.local')) return res.json({ ok: true, message: 'Se o e-mail existir, um token foi gerado.' });
  const token = randomToken();
  const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES(?,?,?)').run(user.id, sha256(token), expires);
  res.json({ ok: true, message: 'Token gerado (válido por 1h). Sem servidor de e-mail configurado, use o token abaixo.', resetToken: token });
});

// POST /api/auth/reset
router.post('/reset', (req, res) => {
  const { token, newPassword } = req.body;
  if (!token || !isValidPassword(newPassword)) return res.status(400).json({ error: 'Token ou senha inválidos' });
  const row = db.prepare('SELECT * FROM password_resets WHERE token_hash=? AND used=0 AND expires_at>datetime(\'now\')').get(sha256(token));
  if (!row) return res.status(400).json({ error: 'Token inválido ou expirado' });
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?').run(bcrypt.hashSync(newPassword, 10), row.user_id);
  db.prepare('UPDATE password_resets SET used=1 WHERE id=?').run(row.id);
  res.json({ ok: true });
});
module.exports = router;
