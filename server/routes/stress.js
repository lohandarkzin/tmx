const express = require('express');
const { db, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { userColorFor } = require('../utils');
const router = express.Router();

// "Ver estresse": cada usuário tem uma porcentagem de estresse (0-100)
// controlada só pelos admins. O admin também decide, por usuário, quem
// tem permissão de usar o botão (can_view). Quem não tem permissão não
// vê o botão e o servidor não entrega a porcentagem. Admin sempre pode
// abrir (para controlar) e vê a lista de todo mundo.

function isAdmin(req) { return req.user.role === 'admin'; }
function stressOf(userId) {
  const row = db.prepare('SELECT percent, can_view FROM user_stress WHERE user_id=?').get(userId);
  return { percent: row ? row.percent : 0, canView: !!(row && row.can_view) };
}

// GET /api/stress — meu estado. Sem permissão e não-admin: só
// {canView:false}, sem a porcentagem (não vaza o valor). Com permissão:
// {canView:true, percent}. Admin: também a lista de todos os usuários
// com percent/canView de cada um, para a seção de controle.
router.get('/', requireAuth, (req, res) => {
  const mine = stressOf(req.user.id);
  if (isAdmin(req)) {
    const users = db.prepare(`SELECT u.id, u.name, u.username, u.color, u.role,
        COALESCE(s.percent, 0) AS percent, COALESCE(s.can_view, 0) AS can_view
      FROM users u LEFT JOIN user_stress s ON s.user_id=u.id
      ORDER BY u.name COLLATE NOCASE`).all().map(u => ({
      id: u.id, name: u.name, username: u.username, role: u.role,
      color: userColorFor({ id: u.id, color: u.color }),
      percent: u.percent, canView: !!u.can_view,
    }));
    return res.json({ canView: true, is_admin: true, percent: mine.percent, users });
  }
  if (!mine.canView) return res.json({ canView: false, is_admin: false });
  res.json({ canView: true, is_admin: false, percent: mine.percent });
});

// PUT /api/stress/:userId {percent?, canView?} — só admin: muda a
// porcentagem e/ou a permissão de uma pessoa. percent precisa ser número
// inteiro de 0 a 100; canView, verdadeiro/falso.
router.put('/:userId', requireAuth, requireAdmin, (req, res) => {
  const target = db.prepare('SELECT id, name FROM users WHERE id=?').get(+req.params.userId);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado' });
  const body = req.body || {};
  const hasPercent = body.percent !== undefined;
  const hasCanView = body.canView !== undefined;
  if (!hasPercent && !hasCanView) {
    return res.status(400).json({ error: 'Informe a porcentagem e/ou a permissão' });
  }
  if (hasPercent && (typeof body.percent !== 'number' || !Number.isInteger(body.percent) || body.percent < 0 || body.percent > 100)) {
    return res.status(400).json({ error: 'A porcentagem precisa ser um número inteiro de 0 a 100' });
  }
  if (hasCanView && typeof body.canView !== 'boolean' && body.canView !== 0 && body.canView !== 1) {
    return res.status(400).json({ error: 'A permissão precisa ser verdadeiro ou falso' });
  }
  const cur = stressOf(target.id);
  const percent = hasPercent ? body.percent : cur.percent;
  const canView = hasCanView ? (body.canView ? 1 : 0) : (cur.canView ? 1 : 0);
  db.prepare(`INSERT INTO user_stress(user_id,percent,can_view,updated_by,updated_at)
      VALUES(?,?,?,?,datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET percent=excluded.percent, can_view=excluded.can_view,
      updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(target.id, percent, canView, req.user.id);
  logAdmin(req.user.id, 'stress_update', `${target.name}: ${percent}%${canView ? ' (pode ver)' : ' (sem permissão)'}`);
  res.json({ ok: true, user_id: target.id, percent, canView: !!canView });
});

module.exports = router;
