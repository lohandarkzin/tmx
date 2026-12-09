// TMX — rotas de notificações push (Web Push / VAPID).
const express = require('express');
const { db } = require('../db');
const { requireAuth } = require('../auth');
const { isPushConfigured, vapidPublicKey } = require('../push');
const router = express.Router();

function notConfigured(res) {
  return res.status(501).json({ error: 'Notificações push não estão configuradas no servidor. Configure VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.' });
}

// GET /api/push/vapid-key — chave pública para o navegador assinar
router.get('/vapid-key', requireAuth, (req, res) => {
  if (!isPushConfigured()) return notConfigured(res);
  res.json({ publicKey: vapidPublicKey() });
});

// GET /api/push/status — push configurado? usuário tem inscrição ativa?
router.get('/status', requireAuth, (req, res) => {
  const count = db.prepare('SELECT COUNT(*) c FROM push_subscriptions WHERE user_id=?').get(req.user.id).c;
  const user = db.prepare('SELECT notification_push FROM users WHERE id=?').get(req.user.id);
  res.json({ configured: isPushConfigured(), subscribed: count > 0, enabled: user ? user.notification_push !== 0 : true });
});

// POST /api/push/subscribe — salva/atualiza a inscrição do usuário logado
router.post('/subscribe', requireAuth, (req, res) => {
  if (!isPushConfigured()) return notConfigured(res);
  const sub = req.body.subscription || req.body;
  if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
    return res.status(400).json({ error: 'Inscrição de push inválida' });
  }
  db.prepare('INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth').run(req.user.id, sub.endpoint, sub.keys.p256dh, sub.keys.auth);
  res.json({ ok: true });
});

// POST /api/push/unsubscribe — remove a inscrição
router.post('/unsubscribe', requireAuth, (req, res) => {
  const endpoint = req.body.endpoint;
  if (endpoint) db.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?').run(endpoint, req.user.id);
  else db.prepare('DELETE FROM push_subscriptions WHERE user_id=?').run(req.user.id);
  res.json({ ok: true });
});

module.exports = router;
