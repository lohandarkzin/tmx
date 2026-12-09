const express = require('express');
const { db, setting, unreadCount } = require('../db');
const { requireAuth } = require('../auth');
const { publicUser, toISO } = require('../utils');
const router = express.Router();
function pair(a, b) { return a < b ? [a, b] : [b, a]; }
router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT d.*, u1.username u1name, u2.username u2name FROM dms d JOIN users u1 ON u1.id=d.user1_id JOIN users u2 ON u2.id=d.user2_id WHERE d.user1_id=? OR d.user2_id=? ORDER BY d.id DESC`).all(req.user.id, req.user.id);
  const list = rows.map(d => {
    const otherId = d.user1_id === req.user.id ? d.user2_id : d.user1_id;
    const other = db.prepare('SELECT * FROM users WHERE id=?').get(otherId);
    const otherPub = publicUser(other);
    // Só o admin vê o nome da outra pessoa na conversa privada.
    if (req.user.role !== 'admin') otherPub.name = 'Conversa privada';
    const last = db.prepare('SELECT content, created_at FROM messages WHERE dm_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(d.id);
    return { id: d.id, other: otherPub, last_message: last?.content || '', last_at: toISO(last?.created_at || d.created_at), unread: unreadCount(req.user.id, 'd' + d.id, 'dm_id=?', [d.id]) };
  });
  res.json({ dms: list });
});
router.post('/', requireAuth, (req, res) => {
  const otherId = parseInt(req.body.user_id, 10);
  if (!otherId || otherId === req.user.id) return res.status(400).json({ error: 'Usuário inválido' });
  const other = db.prepare('SELECT * FROM users WHERE id=?').get(otherId);
  if (!other) return res.status(404).json({ error: 'Usuário não encontrado' });
  if (other.blocked) return res.status(403).json({ error: 'Usuário bloqueado' });
  const allowDm = setting('allow_dm', '1') === '1';
  if (req.user.role !== 'admin' && other.role !== 'admin' && !allowDm) return res.status(403).json({ error: 'Mensagens privadas desativadas pelo administrador' });
  if (req.user.role !== 'admin' && other.role !== 'admin' && !other.allow_dm) return res.status(403).json({ error: 'Este usuário não aceita mensagens privadas' });
  const [a, b] = pair(req.user.id, otherId);
  let dm = db.prepare('SELECT * FROM dms WHERE user1_id=? AND user2_id=?').get(a, b);
  if (!dm) { const info = db.prepare('INSERT INTO dms(user1_id,user2_id) VALUES(?,?)').run(a, b); dm = db.prepare('SELECT * FROM dms WHERE id=?').get(info.lastInsertRowid); }
  const otherPub = publicUser(other);
  if (req.user.role !== 'admin') otherPub.name = 'Conversa privada';
  res.status(201).json({ dm: { id: dm.id, other: otherPub } });
});
module.exports = router;
