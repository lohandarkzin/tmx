const express = require('express');
const { db, logAdmin } = require('../db');
const { requireAuth } = require('../auth');
const { sendPushToUser, sendFcmToUser } = require('../push');
const router = express.Router();

// Aviso de print: o APK (Android 14+) detecta a captura de tela e avisa
// aqui; o servidor alerta os administradores (menos quem tirou o print)
// por notificação push e aviso na tela se estiverem com o TMX aberto.
// Quem tirou o print não vê nada.
const lastAlert = new Map(); // userId -> timestamp (anti-spam)
router.post('/screenshot', requireAuth, (req, res) => {
  const user = req.user;
  const now = Date.now();
  if (now - (lastAlert.get(user.id) || 0) < 20000) return res.json({ ok: true, throttled: true });
  lastAlert.set(user.id, now);
  // Onde a pessoa estava quando tirou o print
  let where = 'no TMX';
  const { channel_id, dm_id } = req.body || {};
  if (channel_id) {
    const ch = db.prepare('SELECT name FROM channels WHERE id=?').get(channel_id);
    if (ch) where = 'no canal #' + ch.name;
  } else if (dm_id) {
    const dm = db.prepare('SELECT * FROM dms WHERE id=?').get(dm_id);
    if (dm && (dm.user1_id === user.id || dm.user2_id === user.id)) {
      const otherId = dm.user1_id === user.id ? dm.user2_id : dm.user1_id;
      const other = db.prepare('SELECT name, username FROM users WHERE id=?').get(otherId);
      if (other) where = 'na conversa privada com ' + (other.name || other.username);
    }
  }
  const who = user.name || user.username;
  const text = `📸 ${who} (@${user.username}) tirou print ${where}`;
  logAdmin(user.id, 'screenshot', text);
  const admins = db.prepare("SELECT id FROM users WHERE role='admin' AND id<>?").all(user.id);
  const { getIo } = require('../socket');
  const io = getIo();
  for (const a of admins) {
    if (io) io.to('user:' + a.id).emit('screenshot_alert', { text, at: new Date().toISOString() });
    const payload = { title: 'TMX 📸 Aviso de print', body: text, tag: 'screenshot-' + user.id, url: '/' };
    sendPushToUser(a.id, payload).catch(() => {});
    sendFcmToUser(a.id, payload).catch(() => {});
  }
  res.json({ ok: true });
});
module.exports = router;
