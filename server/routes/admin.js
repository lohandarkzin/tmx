const express = require('express');
const bcrypt = require('bcryptjs');
const { db, setting, setSetting, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { sanitizeText, isValidUsername, isValidEmail, isValidPassword, isValidColor, USER_COLORS, toISO, publicUser } = require('../utils');
const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/dashboard', (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const totalMessages = db.prepare('SELECT COUNT(*) c FROM messages WHERE deleted_at IS NULL').get().c;
  const totalChannels = db.prepare('SELECT COUNT(*) c FROM channels').get().c;
  const pendingScheduled = db.prepare("SELECT COUNT(*) c FROM scheduled_messages WHERE status='pending'").get().c;
  const online = (global.__tmxOnline || new Set()).size;
  const recent = db.prepare(`SELECT m.id,m.content,m.created_at,u.username,u.name FROM messages m JOIN users u ON u.id=m.user_id WHERE m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 10`).all().map(r => ({ ...r, created_at: toISO(r.created_at) }));
  const logs = db.prepare('SELECT * FROM admin_logs ORDER BY id DESC LIMIT 20').all().map(l => ({ ...l, created_at: toISO(l.created_at) }));
  res.json({ totalUsers, totalMessages, totalChannels, pendingScheduled, online, recent, logs });
});
router.get('/users', (req, res) => res.json({ users: db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser) }));
router.post('/users', (req, res) => {
  const name = sanitizeText(req.body.name, 100), username = sanitizeText(req.body.username, 30), emailRaw = sanitizeText(req.body.email, 120).toLowerCase(), password = req.body.password, role = req.body.role === 'admin' ? 'admin' : 'user';
  if (!name || !isValidUsername(username) || !isValidPassword(password)) return res.status(400).json({ error: 'Dados inválidos' });
  const email = emailRaw && isValidEmail(emailRaw) ? emailRaw : `${username}@tmx.local`;
  if (db.prepare('SELECT id FROM users WHERE lower(username)=lower(?) OR email=?').get(username, email)) return res.status(409).json({ error: emailRaw ? 'Usuário ou e-mail já existe' : 'Usuário já existe' });
  const info = db.prepare('INSERT INTO users(name,username,email,password_hash,role,allow_dm) VALUES(?,?,?,?,?,?)').run(name, username, email, bcrypt.hashSync(password, 10), role, req.body.allow_dm === false ? 0 : 1);
  const color = isValidColor(req.body.color) ? req.body.color : USER_COLORS[(info.lastInsertRowid - 1) % USER_COLORS.length];
  db.prepare('UPDATE users SET color=? WHERE id=?').run(color, info.lastInsertRowid);
  for (const c of db.prepare('SELECT id FROM channels WHERE is_private=0').all()) db.prepare('INSERT OR IGNORE INTO channel_members(channel_id,user_id) VALUES(?,?)').run(c.id, info.lastInsertRowid);
  logAdmin(req.user.id, 'create_user', username);
  res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)) });
});
router.put('/users/:id', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (req.body.name) db.prepare('UPDATE users SET name=? WHERE id=?').run(sanitizeText(req.body.name, 100), u.id);
  if (req.body.username && isValidUsername(req.body.username)) {
    const clash = db.prepare('SELECT id FROM users WHERE lower(username)=lower(?) AND id!=?').get(req.body.username, u.id);
    if (!clash) db.prepare('UPDATE users SET username=? WHERE id=?').run(req.body.username, u.id);
  }
  if (req.body.color && isValidColor(req.body.color)) db.prepare('UPDATE users SET color=? WHERE id=?').run(req.body.color, u.id);
  if (req.body.role === 'admin' || req.body.role === 'user') db.prepare('UPDATE users SET role=? WHERE id=?').run(req.body.role, u.id);
  if (req.body.allow_dm !== undefined) db.prepare('UPDATE users SET allow_dm=? WHERE id=?').run(req.body.allow_dm ? 1 : 0, u.id);
  if (req.body.password && isValidPassword(req.body.password)) db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(req.body.password, 10), u.id);
  if (Array.isArray(req.body.channelIds)) {
    db.prepare('DELETE FROM channel_members WHERE user_id=?').run(u.id);
    for (const cid of req.body.channelIds) db.prepare('INSERT INTO channel_members(channel_id,user_id) VALUES(?,?)').run(cid, u.id);
  }
  logAdmin(req.user.id, 'update_user', u.username);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
});
router.post('/users/:id/block', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Não é possível bloquear a si mesmo' });
  db.prepare('UPDATE users SET blocked=? WHERE id=?').run(req.body.blocked ? 1 : 0, u.id);
  logAdmin(req.user.id, req.body.blocked ? 'block_user' : 'unblock_user', u.username);
  res.json({ ok: true });
});
router.delete('/users/:id', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Não é possível excluir a si mesmo' });
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  logAdmin(req.user.id, 'delete_user', u.username);
  res.json({ ok: true });
});
router.post('/users/:id/reset-password', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado' });
  const pw = req.body.password;
  if (!isValidPassword(pw)) return res.status(400).json({ error: 'Senha precisa de 6+ caracteres' });
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(bcrypt.hashSync(pw, 10), u.id);
  logAdmin(req.user.id, 'reset_password', u.username);
  res.json({ ok: true });
});
router.get('/settings', (req, res) => res.json({ settings: { allow_dm: setting('allow_dm', '1'), allow_user_delete_message: setting('allow_user_delete_message', '1'), cleanup_enabled: setting('cleanup_enabled', '1'), cleanup_retention_days: setting('cleanup_retention_days', '30'), cleanup_delete_images: setting('cleanup_delete_images', '0'), cleanup_delete_all_daily: setting('cleanup_delete_all_daily', '1'), cleanup_last_run: setting('cleanup_last_run', '') } }));
router.put('/settings', (req, res) => {
  for (const k of ['allow_dm', 'allow_user_delete_message', 'cleanup_enabled', 'cleanup_delete_images', 'cleanup_delete_all_daily']) if (req.body[k] !== undefined) setSetting(k, req.body[k] ? '1' : '0');
  if (req.body.cleanup_retention_days !== undefined) { const d = parseInt(req.body.cleanup_retention_days, 10); if (d >= 1 && d <= 365) setSetting('cleanup_retention_days', String(d)); }
  logAdmin(req.user.id, 'update_settings', JSON.stringify(req.body));
  res.json({ ok: true });
});
router.post('/cleanup/run', (req, res) => {
  const { runCleanup } = require('../scheduler');
  const result = runCleanup();
  res.json({ ok: true, ...result });
});
// GET /api/admin/media — todas as mídias enviadas (só admin, para download)
router.get('/media', (req, res) => {
  const rows = db.prepare(`SELECT m.id, m.image_path, m.media_type, m.created_at, m.channel_id, m.dm_id,
    m.identity_name, u.username, u.name, c.name channel_name
    FROM messages m JOIN users u ON u.id=m.user_id
    LEFT JOIN channels c ON c.id=m.channel_id
    WHERE m.deleted_at IS NULL AND m.image_path IS NOT NULL
    ORDER BY m.id DESC LIMIT 200`).all();
  res.json({ media: rows.map(r => ({
    id: r.id, image_path: r.image_path,
    media_type: r.media_type || (/\.(mp4|webm|mov)$/i.test(r.image_path || '') ? 'video' : 'image'),
    filename: (r.image_path || '').split('/').pop(),
    created_at: toISO(r.created_at), channel_id: r.channel_id, dm_id: r.dm_id,
    sender: r.identity_name || r.name, channel_name: r.channel_name || null,
  })) });
});
router.get('/logs', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '100', 10) || 100, 500);
  res.json({ logs: db.prepare('SELECT l.*, u.username FROM admin_logs l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT ?').all(limit).map(l => ({ ...l, created_at: toISO(l.created_at) })) });
});
module.exports = router;
