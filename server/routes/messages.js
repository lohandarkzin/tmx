const express = require('express');
const fs = require('fs');
const path = require('path');
const { db, logAdmin, UPLOAD_DIR, markRead } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { sanitizeText, publicMessage, userColorFor, toISO } = require('../utils');
const { resolveIdentityForSend } = require('../identity');
const { canAccess } = require('./channels');
const router = express.Router();
const MSG_SQL = `SELECT m.*, u.username, u.name, u.avatar, u.color FROM messages m JOIN users u ON u.id=m.user_id WHERE m.deleted_at IS NULL`;

// GET /api/messages?channel_id=&dm_id=&limit=50&before_id=
router.get('/', requireAuth, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '50', 10) || 50, 100);
  const beforeId = req.query.before_id ? parseInt(req.query.before_id, 10) : null;
  let rows;
  if (req.query.channel_id) {
    const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(req.query.channel_id);
    if (!ch || !canAccess(req.user, ch)) return res.status(403).json({ error: 'Sem acesso a este canal' });
    rows = db.prepare(`${MSG_SQL} AND m.channel_id=? ${beforeId ? 'AND m.id<?' : ''} ORDER BY m.id DESC LIMIT ?`).all(...(beforeId ? [req.query.channel_id, beforeId, limit] : [req.query.channel_id, limit]));
  } else if (req.query.dm_id) {
    const dm = db.prepare('SELECT * FROM dms WHERE id=?').get(req.query.dm_id);
    if (!dm || (dm.user1_id !== req.user.id && dm.user2_id !== req.user.id && req.user.role !== 'admin')) return res.status(403).json({ error: 'Sem acesso a esta conversa' });
    rows = db.prepare(`${MSG_SQL} AND m.dm_id=? ${beforeId ? 'AND m.id<?' : ''} ORDER BY m.id DESC LIMIT ?`).all(...(beforeId ? [req.query.dm_id, beforeId, limit] : [req.query.dm_id, limit]));
  } else return res.status(400).json({ error: 'Informe channel_id ou dm_id' });
  // Abrir a conversa marca as mensagens como lidas (o selo de não lidas some).
  const convKey = req.query.channel_id ? 'c' + req.query.channel_id : 'd' + req.query.dm_id;
  const latest = db.prepare(`SELECT MAX(id) AS id FROM messages WHERE ${req.query.channel_id ? 'channel_id' : 'dm_id'}=? AND deleted_at IS NULL`).get(req.query.channel_id || req.query.dm_id);
  if (latest && latest.id) markRead(req.user.id, convKey, latest.id);
  // As mensagens mostradas contam como visualizadas por quem está lendo
  // (para o admin ver quem viu cada mensagem). Não marca as próprias.
  const markSeen = db.prepare('INSERT OR IGNORE INTO message_reads(message_id, user_id) VALUES(?, ?)');
  for (const row of rows) if (row.user_id !== req.user.id) markSeen.run(row.id, req.user.id);
  res.json({ messages: rows.reverse().map(m => publicMessage(m, req.user)) });
});

// GET /api/messages/:id/reads — só admin: quem visualizou a mensagem.
router.get('/:id/reads', requireAuth, requireAdmin, (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m) return res.status(404).json({ error: 'Mensagem não encontrada' });
  const rows = db.prepare(`SELECT u.id, u.name, u.username, u.color, r.read_at FROM message_reads r JOIN users u ON u.id=r.user_id WHERE r.message_id=? ORDER BY r.read_at`).all(m.id);
  res.json({ reads: rows.map(r => ({ id: r.id, name: r.name, username: r.username, color: userColorFor({ id: r.id, color: r.color }), read_at: toISO(r.read_at) })) });
});

// POST /api/messages
router.post('/', requireAuth, (req, res) => {
  const content = sanitizeText(req.body.content || '', 5000);
  const image_path = req.body.image_path ? sanitizeText(req.body.image_path, 300) : null;
  const image_view_once = req.body.image_view_once ? 1 : 0;
  const media_type = req.body.media_type === 'video' ? 'video' : (req.body.media_type === 'image' ? 'image' : (image_path && /\.(mp4|webm|mov)$/i.test(image_path) ? 'video' : (image_path ? 'image' : null)));
  if (!content && !image_path) return res.status(400).json({ error: 'Mensagem vazia' });
  // Enviar como um nome cadastrado: só administrador.
  let identity;
  try { identity = resolveIdentityForSend(req.user, req.body.identityId); }
  catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  let channel_id = null, dm_id = null;
  if (req.body.channel_id) {
    const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(req.body.channel_id);
    if (!ch || !canAccess(req.user, ch)) return res.status(403).json({ error: 'Sem acesso a este canal' });
    channel_id = ch.id;
  } else if (req.body.dm_id) {
    const dm = db.prepare('SELECT * FROM dms WHERE id=?').get(req.body.dm_id);
    if (!dm || (dm.user1_id !== req.user.id && dm.user2_id !== req.user.id)) return res.status(403).json({ error: 'Sem acesso a esta conversa' });
    dm_id = dm.id;
  } else return res.status(400).json({ error: 'Informe channel_id ou dm_id' });
  // Responder a uma mensagem: só vale para a mesma conversa, e a original
  // precisa existir e não ter sido apagada.
  let reply_to = null;
  if (req.body.reply_to) {
    const orig = db.prepare('SELECT * FROM messages WHERE id=? AND deleted_at IS NULL').get(req.body.reply_to);
    if (!orig) return res.status(400).json({ error: 'Mensagem original não encontrada' });
    if ((channel_id && orig.channel_id !== channel_id) || (dm_id && orig.dm_id !== dm_id)) return res.status(400).json({ error: 'Só é possível responder a uma mensagem da mesma conversa' });
    reply_to = orig.id;
  }
  const info = db.prepare('INSERT INTO messages(channel_id,dm_id,user_id,content,image_path,image_view_once,identity_id,identity_name,identity_color,media_type,reply_to) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(channel_id, dm_id, req.user.id, content, image_path, image_view_once, identity.identity_id, identity.identity_name, identity.identity_color, media_type, reply_to);
  // Quem enviou leu a própria mensagem: marca como lida para ele.
  markRead(req.user.id, channel_id ? 'c' + channel_id : 'd' + dm_id, info.lastInsertRowid);
  if (identity.identity_id) logAdmin(req.user.id, 'send_as_identity', `${identity.identity_name} (msg ${info.lastInsertRowid})`);
  const msg = db.prepare(`${MSG_SQL} AND m.id=?`).get(info.lastInsertRowid);
  const pub = publicMessage(msg, req.user);
  // broadcast via socket: emite SEM a máscara do remetente, para cada
  // destinatário receber a sua própria máscara no socket. Se emitisse o
  // `pub` (mascarado para quem enviou), o admin receberia "Você" nas
  // mensagens de outra pessoa em DM. O agendador já faz assim.
  if (global.__tmxEmit) global.__tmxEmit(publicMessage(msg));
  // notificação push (não bloqueia a resposta; falha com elegância)
  try { require('../push').notifyNewMessage(pub).catch(() => {}); } catch {}
  res.status(201).json({ message: pub });
});

// POST /api/messages/:id/view-once — marcar visualização única
router.post('/:id/view-once', requireAuth, (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=? AND deleted_at IS NULL').get(req.params.id);
  if (!m) return res.status(404).json({ error: 'Mensagem não encontrada' });
  if (!m.image_view_once || !m.image_path) return res.status(400).json({ error: 'Não é imagem de visualização única' });
  // acesso: canal ou DM
  if (m.channel_id) { const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(m.channel_id); if (!canAccess(req.user, ch)) return res.status(403).json({ error: 'Sem acesso' }); }
  if (m.dm_id) { const dm = db.prepare('SELECT * FROM dms WHERE id=?').get(m.dm_id); if (dm.user1_id !== req.user.id && dm.user2_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Sem acesso' }); }
  let viewed = [];
  try { viewed = JSON.parse(m.viewed_by || '[]'); } catch {}
  if (req.user.role !== 'admin' && viewed.includes(req.user.id)) return res.status(410).json({ error: 'Imagem já visualizada — visualização única expirada' });
  if (!viewed.includes(req.user.id)) viewed.push(req.user.id);
  db.prepare('UPDATE messages SET viewed_by=?, viewed_at=datetime(\'now\') WHERE id=?').run(JSON.stringify(viewed), m.id);
  res.json({ ok: true, image_path: m.image_path });
});

// DELETE /api/messages/:id
router.delete('/:id', requireAuth, (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=? AND deleted_at IS NULL').get(req.params.id);
  if (!m) return res.status(404).json({ error: 'Mensagem não encontrada' });
  // Só o administrador exclui mensagens (usuário comum não vê nem o botão).
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Só o administrador pode excluir mensagens' });
  db.prepare('UPDATE messages SET deleted_at=datetime(\'now\') WHERE id=?').run(m.id);
  if (m.image_path) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(m.image_path))); } catch {} }
  logAdmin(req.user.id, 'delete_message', `msg ${m.id} de usuário ${m.user_id}`);
  if (global.__tmxEmitDelete) global.__tmxEmitDelete({ id: m.id, channel_id: m.channel_id, dm_id: m.dm_id });
  res.json({ ok: true });
});
module.exports = router;
