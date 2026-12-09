const express = require('express');
const bcrypt = require('bcryptjs');
const { db, setting } = require('../db');
const { requireAuth } = require('../auth');
const { sanitizeText, isValidUsername, isValidEmail, isValidPassword, publicUser } = require('../utils');
const router = express.Router();
function onlineIds() { return global.__tmxOnline || new Set(); }
router.get('/', requireAuth, (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY name').all().map(publicUser);
  const online = onlineIds();
  res.json({ users: users.map(u => ({ ...u, online: online.has(u.id) })) });
});
router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));
// perfil próprio
router.put('/me', requireAuth, (req, res) => {
  const name = sanitizeText(req.body.name, 100);
  const theme = req.body.theme;
  if (name) db.prepare('UPDATE users SET name=? WHERE id=?').run(name, req.user.id);
  if (theme === 'dark' || theme === 'light') db.prepare('UPDATE users SET theme=? WHERE id=?').run(theme, req.user.id);
  if (req.body.avatar !== undefined) db.prepare('UPDATE users SET avatar=? WHERE id=?').run(sanitizeText(req.body.avatar, 300) || null, req.user.id);
  if (req.body.notification_push !== undefined) db.prepare('UPDATE users SET notification_push=? WHERE id=?').run(req.body.notification_push ? 1 : 0, req.user.id);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  res.json({ user: publicUser(u) });
});
router.put('/me/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!isValidPassword(newPassword)) return res.status(400).json({ error: 'Nova senha precisa de 6+ caracteres' });
  if (!bcrypt.compareSync(currentPassword || '', req.user.password_hash)) return res.status(401).json({ error: 'Senha atual incorreta' });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(newPassword, 10), req.user.id);
  res.json({ ok: true });
});
router.get('/:id', requireAuth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado' });
  const online = onlineIds();
  res.json({ user: { ...publicUser(u), online: online.has(u.id) } });
});
module.exports = router;
