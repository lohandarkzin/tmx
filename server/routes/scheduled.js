const express = require('express');
const { db, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { sanitizeText, toISO } = require('../utils');
const { resolveIdentityForSend } = require('../identity');
const router = express.Router();
router.use(requireAuth, requireAdmin);
router.get('/', (req, res) => {
  const rows = db.prepare(`SELECT s.*, c.name channel_name, u.username recipient_username, i.name identity_display_name FROM scheduled_messages s LEFT JOIN channels c ON c.id=s.channel_id LEFT JOIN users u ON u.id=s.recipient_id LEFT JOIN identities i ON i.id=s.identity_id ORDER BY s.send_at ASC`).all();
  res.json({ scheduled: rows.map(r => ({ ...r, created_at: toISO(r.created_at), time_left_ms: Math.max(0, new Date(r.send_at).getTime() - Date.now()) })) });
});
router.post('/', (req, res) => {
  const content = sanitizeText(req.body.content, 5000);
  const send_at = req.body.send_at;
  if (!content) return res.status(400).json({ error: 'Mensagem obrigatória' });
  const sendDate = new Date(send_at);
  if (isNaN(sendDate.getTime()) || sendDate.getTime() <= Date.now()) return res.status(400).json({ error: 'Data/hora deve ser no futuro' });
  let channel_id = null, dm_id = null, recipient_id = null;
  if (req.body.channel_id) { const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(req.body.channel_id); if (!ch) return res.status(404).json({ error: 'Canal não encontrado' }); channel_id = ch.id; }
  else if (req.body.recipient_id) {
    recipient_id = parseInt(req.body.recipient_id, 10);
    const other = db.prepare('SELECT * FROM users WHERE id=?').get(recipient_id);
    if (!other) return res.status(404).json({ error: 'Destinatário não encontrado' });
    const [a, b] = req.user.id < recipient_id ? [req.user.id, recipient_id] : [recipient_id, req.user.id];
    let dm = db.prepare('SELECT * FROM dms WHERE user1_id=? AND user2_id=?').get(a, b);
    if (!dm) { const info = db.prepare('INSERT INTO dms(user1_id,user2_id) VALUES(?,?)').run(a, b); dm = db.prepare('SELECT * FROM dms WHERE id=?').get(info.lastInsertRowid); }
    dm_id = dm.id;
  } else return res.status(400).json({ error: 'Escolha um canal ou um destinatário' });
  let identity;
  try { identity = resolveIdentityForSend(req.user, req.body.identityId); }
  catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  const repeat = ['daily', 'weekly'].includes(req.body.repeat) ? req.body.repeat : 'none';
  const info = db.prepare('INSERT INTO scheduled_messages(user_id,channel_id,dm_id,recipient_id,content,send_at,identity_id,identity_name,identity_color,repeat) VALUES(?,?,?,?,?,?,?,?,?,?)').run(req.user.id, channel_id, dm_id, recipient_id, content, sendDate.toISOString(), identity.identity_id, identity.identity_name, identity.identity_color, repeat);
  logAdmin(req.user.id, 'schedule_message', (identity.identity_name ? `[${identity.identity_name}] ` : '') + content.slice(0, 80));
  res.status(201).json({ scheduled: db.prepare('SELECT * FROM scheduled_messages WHERE id=?').get(info.lastInsertRowid) });
});
router.put('/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM scheduled_messages WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Não encontrada' });
  if (s.status !== 'pending') return res.status(400).json({ error: 'Só é possível editar mensagens pendentes' });
  const content = sanitizeText(req.body.content || s.content, 5000);
  const send_at = req.body.send_at ? new Date(req.body.send_at) : new Date(s.send_at);
  if (isNaN(send_at.getTime()) || send_at.getTime() <= Date.now()) return res.status(400).json({ error: 'Data/hora deve ser no futuro' });
  let identity = { identity_id: s.identity_id, identity_name: s.identity_name, identity_color: s.identity_color };
  if (req.body.identityId !== undefined) {
    try { identity = resolveIdentityForSend(req.user, req.body.identityId); }
    catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  }
  const repeat = req.body.repeat !== undefined ? (['daily', 'weekly'].includes(req.body.repeat) ? req.body.repeat : 'none') : s.repeat;
  db.prepare('UPDATE scheduled_messages SET content=?, send_at=?, identity_id=?, identity_name=?, identity_color=?, repeat=? WHERE id=?').run(content, send_at.toISOString(), identity.identity_id, identity.identity_name, identity.identity_color, repeat, s.id);
  logAdmin(req.user.id, 'update_scheduled', `id ${s.id}`);
  res.json({ scheduled: db.prepare('SELECT * FROM scheduled_messages WHERE id=?').get(s.id) });
});
router.post('/:id/cancel', (req, res) => {
  const s = db.prepare('SELECT * FROM scheduled_messages WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Não encontrada' });
  if (s.status !== 'pending') return res.status(400).json({ error: 'Só é possível cancelar mensagens pendentes' });
  db.prepare("UPDATE scheduled_messages SET status='cancelled' WHERE id=?").run(s.id);
  logAdmin(req.user.id, 'cancel_scheduled', `id ${s.id}`);
  res.json({ ok: true });
});
router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM scheduled_messages WHERE id=?').run(req.params.id);
  logAdmin(req.user.id, 'delete_scheduled', `id ${req.params.id}`);
  res.json({ ok: true });
});
module.exports = router;
