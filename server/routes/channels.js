const express = require('express');
const { db, logAdmin, unreadCount } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { sanitizeText } = require('../utils');
const router = express.Router();
function canAccess(user, channel) {
  if (!channel) return false;
  if (user.role === 'admin') return true;
  if (!channel.is_private) return true;
  return !!db.prepare('SELECT 1 FROM channel_members WHERE channel_id=? AND user_id=?').get(channel.id, user.id);
}
router.get('/', requireAuth, (req, res) => {
  const all = db.prepare('SELECT * FROM channels ORDER BY id').all();
  const list = all.filter(c => canAccess(req.user, c)).map(c => ({
    ...c, is_private: !!c.is_private,
    members: db.prepare('SELECT user_id FROM channel_members WHERE channel_id=?').all(c.id).map(r => r.user_id),
    unread: unreadCount(req.user.id, 'c' + c.id, 'channel_id=?', [c.id]),
  }));
  res.json({ channels: list });
});
router.post('/', requireAuth, requireAdmin, (req, res) => {
  const name = sanitizeText(req.body.name, 50);
  const description = sanitizeText(req.body.description || '', 200);
  const is_private = req.body.is_private ? 1 : 0;
  if (!name) return res.status(400).json({ error: 'Nome do canal é obrigatório' });
  const info = db.prepare('INSERT INTO channels(name,description,is_private,created_by) VALUES(?,?,?,?)').run(name, description, is_private, req.user.id);
  const id = info.lastInsertRowid;
  if (!is_private) for (const u of db.prepare('SELECT id FROM users').all()) db.prepare('INSERT OR IGNORE INTO channel_members(channel_id,user_id) VALUES(?,?)').run(id, u.id);
  else db.prepare('INSERT INTO channel_members(channel_id,user_id) VALUES(?,?)').run(id, req.user.id);
  if (Array.isArray(req.body.memberIds)) for (const uid of req.body.memberIds) db.prepare('INSERT OR IGNORE INTO channel_members(channel_id,user_id) VALUES(?,?)').run(id, uid);
  logAdmin(req.user.id, 'create_channel', name);
  res.status(201).json({ channel: db.prepare('SELECT * FROM channels WHERE id=?').get(id) });
});
router.put('/:id', requireAuth, requireAdmin, (req, res) => {
  const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(req.params.id);
  if (!ch) return res.status(404).json({ error: 'Canal não encontrado' });
  const name = sanitizeText(req.body.name || ch.name, 50);
  const description = sanitizeText(req.body.description ?? ch.description, 200);
  const is_private = req.body.is_private !== undefined ? (req.body.is_private ? 1 : 0) : ch.is_private;
  db.prepare('UPDATE channels SET name=?,description=?,is_private=? WHERE id=?').run(name, description, is_private, ch.id);
  if (Array.isArray(req.body.memberIds)) {
    db.prepare('DELETE FROM channel_members WHERE channel_id=?').run(ch.id);
    for (const uid of req.body.memberIds) db.prepare('INSERT INTO channel_members(channel_id,user_id) VALUES(?,?)').run(ch.id, uid);
  }
  if (!is_private) for (const u of db.prepare('SELECT id FROM users').all()) db.prepare('INSERT OR IGNORE INTO channel_members(channel_id,user_id) VALUES(?,?)').run(ch.id, u.id);
  logAdmin(req.user.id, 'update_channel', name);
  res.json({ channel: db.prepare('SELECT * FROM channels WHERE id=?').get(ch.id) });
});
router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
  const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(req.params.id);
  if (!ch) return res.status(404).json({ error: 'Canal não encontrado' });
  db.prepare('DELETE FROM channels WHERE id=?').run(ch.id);
  logAdmin(req.user.id, 'delete_channel', ch.name);
  res.json({ ok: true });
});
module.exports = router;
module.exports.canAccess = canAccess;
