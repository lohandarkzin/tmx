const express = require('express');
const bcrypt = require('bcryptjs');
const { db, logAdmin } = require('../db');
const { signToken, clearSession, requireAuth, COOKIE_OPTS } = require('../auth');
const { sanitizeText, isValidUsername, isValidEmail, isValidPassword, publicUser, randomToken, sha256 } = require('../utils');
const router = express.Router();

// POST /api/auth/register — desativado: só o admin cria contas (Painel ADM).
router.post('/register', (req, res) => {
  return res.status(403).json({ error: 'Cadastro feito pelo administrador. Peça a ele para criar sua conta.' });
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const login = sanitizeText(req.body.login || req.body.username || req.body.email, 120);
  const password = req.body.password || '';
  // Usuário sem diferenciar maiúsculas/minúsculas: tenta exato primeiro
  // e, se não achar, busca sem diferenciar (a senha continua diferenciando).
  let user = db.prepare('SELECT * FROM users WHERE username=? OR email=?').get(login, login.toLowerCase());
  if (!user) user = db.prepare('SELECT * FROM users WHERE lower(username)=lower(?)').get(login);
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

// POST /api/auth/forgot — desativado: recuperação de senha é feita pelo admin
// (Painel ADM → redefinir senha do usuário).
router.post('/forgot', (req, res) => {
  return res.status(403).json({ error: 'Fale com o administrador para recuperar sua senha.' });
});

// POST /api/auth/reset — desativado (ver /forgot).
router.post('/reset', (req, res) => {
  return res.status(403).json({ error: 'Fale com o administrador para recuperar sua senha.' });
});
module.exports = router;
