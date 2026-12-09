const express = require('express');
const { db } = require('../db');
const { requireAuth } = require('../auth');
const { sanitizeText, publicUser, publicMessage } = require('../utils');
const { canAccess } = require('./channels');
const router = express.Router();
router.get('/', requireAuth, (req, res) => {
  const q = '%' + sanitizeText(req.query.q || '', 100) + '%';
  if (!req.query.q) return res.json({ users: [], messages: [], channels: [] });
  const users = db.prepare("SELECT * FROM users WHERE name LIKE ? OR username LIKE ? LIMIT 20").all(q, q).map(publicUser);
  const allChannels = db.prepare('SELECT * FROM channels WHERE name LIKE ? LIMIT 20').all(q).filter(c => canAccess(req.user, c));
  const accessibleIds = db.prepare('SELECT * FROM channels').all().filter(c => canAccess(req.user, c)).map(c => c.id);
  let messages = [];
  if (accessibleIds.length) {
    const placeholders = accessibleIds.map(() => '?').join(',');
    messages = db.prepare(`SELECT m.*, u.username, u.name, u.avatar, u.color FROM messages m JOIN users u ON u.id=m.user_id WHERE m.deleted_at IS NULL AND m.content LIKE ? AND (m.channel_id IN (${placeholders}) OR (m.dm_id IN (SELECT id FROM dms WHERE user1_id=? OR user2_id=?))) ORDER BY m.id DESC LIMIT 30`).all(q, ...accessibleIds, req.user.id, req.user.id).map(m => publicMessage(m, req.user));
  }
  res.json({ users, messages, channels: allChannels });
});
module.exports = router;
