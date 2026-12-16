const express = require('express');
const { db } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { toISO, userColorFor } = require('../utils');
const router = express.Router();

// Localização sempre ativa (estilo Life360): a pessoa liga em Meu perfil e
// o celular dela passa a enviar a posição continuamente (com notificação
// visível no aparelho). Só o administrador vê as posições, no Painel ADM.
// A pessoa pode desligar quando quiser, no perfil ou na notificação.

// GET /api/location/sharing — meu estado atual.
router.get('/sharing', requireAuth, (req, res) => {
  const u = db.prepare('SELECT loc_sharing FROM users WHERE id=?').get(req.user.id);
  res.json({ sharing: !!(u && u.loc_sharing) });
});

// POST /api/location/sharing {enabled} — liga/desliga o compartilhamento.
router.post('/sharing', requireAuth, (req, res) => {
  const enabled = req.body.enabled ? 1 : 0;
  db.prepare('UPDATE users SET loc_sharing=? WHERE id=?').run(enabled, req.user.id);
  res.json({ sharing: !!enabled });
});

// POST /api/location/ping {lat,lng} — posição atual (só com sharing ligado).
router.post('/ping', requireAuth, (req, res) => {
  const lat = +req.body.lat, lng = +req.body.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Localização inválida' });
  }
  const u = db.prepare('SELECT loc_sharing FROM users WHERE id=?').get(req.user.id);
  if (!u || !u.loc_sharing) return res.status(410).json({ error: 'Compartilhamento desligado' });
  db.prepare("UPDATE users SET loc_lat=?, loc_lng=?, loc_updated_at=datetime('now') WHERE id=?").run(lat, lng, req.user.id);
  res.json({ ok: true });
});

// GET /api/location/all — só admin: quem compartilha (ou já compartilhou).
router.get('/all', requireAuth, requireAdmin, (req, res) => {
  const rows = db.prepare(`SELECT id, name, username, color, loc_lat, loc_lng, loc_updated_at, loc_sharing
    FROM users WHERE loc_updated_at IS NOT NULL OR loc_sharing=1
    ORDER BY loc_sharing DESC, loc_updated_at DESC`).all();
  res.json({
    locations: rows.map(u => ({
      id: u.id, name: u.name, username: u.username,
      color: userColorFor({ id: u.id, color: u.color }),
      lat: u.loc_lat, lng: u.loc_lng,
      updated_at: toISO(u.loc_updated_at),
      sharing: !!u.loc_sharing,
    })),
  });
});

module.exports = router;
