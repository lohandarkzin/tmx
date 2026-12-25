const express = require('express');
const { db, setting, setSetting, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { userColorFor } = require('../utils');
const router = express.Router();

// "Ver estresse": existe UMA porcentagem de estresse única, geral, igual
// para todo mundo, controlada só pelos admins (guardada em settings,
// chave 'stress_percent'). O admin também decide, por usuário, quem tem
// permissão de usar o botão (user_stress.can_view). Quem não tem
// permissão não vê o botão e o servidor não entrega a porcentagem.
// Admin sempre pode abrir (para controlar). A coluna percent de
// user_stress é da versão anterior (estresse por pessoa) e ficou sem uso.

function isAdmin(req) { return req.user.role === 'admin'; }
function globalPercent() {
  const p = parseInt(setting('stress_percent', '0'), 10);
  return Number.isInteger(p) ? Math.max(0, Math.min(100, p)) : 0;
}
function canViewOf(userId) {
  const row = db.prepare('SELECT can_view FROM user_stress WHERE user_id=?').get(userId);
  return !!(row && row.can_view);
}
function validPercent(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
}

// GET /api/stress — estado do estresse geral. Sem permissão e não-admin:
// só {canView:false}, sem a porcentagem (não vaza o valor). Com
// permissão: {canView:true, percent} com a porcentagem geral. Admin:
// também a lista de todos os usuários com a permissão de cada um.
router.get('/', requireAuth, (req, res) => {
  if (isAdmin(req)) {
    const users = db.prepare(`SELECT u.id, u.name, u.username, u.color, u.role,
        COALESCE(s.can_view, 0) AS can_view
      FROM users u LEFT JOIN user_stress s ON s.user_id=u.id
      ORDER BY u.name COLLATE NOCASE`).all().map(u => ({
      id: u.id, name: u.name, username: u.username, role: u.role,
      color: userColorFor({ id: u.id, color: u.color }),
      canView: !!u.can_view,
    }));
    return res.json({ canView: true, is_admin: true, percent: globalPercent(), users });
  }
  if (!canViewOf(req.user.id)) return res.json({ canView: false, is_admin: false });
  res.json({ canView: true, is_admin: false, percent: globalPercent() });
});

// PUT /api/stress {percent} — só admin: muda a porcentagem geral de
// estresse (a mesma para todo mundo). Inteiro de 0 a 100.
router.put('/', requireAuth, requireAdmin, (req, res) => {
  const body = req.body || {};
  if (!validPercent(body.percent)) {
    return res.status(400).json({ error: 'A porcentagem precisa ser um número inteiro de 0 a 100' });
  }
  setSetting('stress_percent', body.percent);
  logAdmin(req.user.id, 'stress_update', `estresse geral: ${body.percent}%`);
  res.json({ ok: true, percent: body.percent });
});

// PUT /api/stress/:userId {canView} — só admin: dá ou tira a permissão
// de uma pessoa usar o botão "Ver estresse".
router.put('/:userId', requireAuth, requireAdmin, (req, res) => {
  const target = db.prepare('SELECT id, name FROM users WHERE id=?').get(+req.params.userId);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado' });
  const body = req.body || {};
  if (typeof body.canView !== 'boolean' && body.canView !== 0 && body.canView !== 1) {
    return res.status(400).json({ error: 'A permissão precisa ser verdadeiro ou falso' });
  }
  const canView = body.canView ? 1 : 0;
  db.prepare(`INSERT INTO user_stress(user_id,can_view,updated_by,updated_at)
      VALUES(?,?,?,datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET can_view=excluded.can_view,
      updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(target.id, canView, req.user.id);
  logAdmin(req.user.id, 'stress_update', `${target.name}: ${canView ? 'pode ver o estresse' : 'sem permissão de ver o estresse'}`);
  res.json({ ok: true, user_id: target.id, canView: !!canView });
});

module.exports = router;
