const express = require('express');
const { setting, setSetting, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const router = express.Router();

// "Ver estresse": existe UMA porcentagem de estresse única, geral, igual
// para todo mundo, controlada só pelos admins (guardada em settings,
// chave 'stress_percent'). O botão "😰 Ver estresse" é só do admin — é
// onde ele controla a porcentagem. Usuário comum não tem botão: só VÊ a
// porcentagem, mostrada na barra lateral para todos os logados. (A tabela
// user_stress, da época da permissão por pessoa, ficou sem uso.)

function globalPercent() {
  const p = parseInt(setting('stress_percent', '0'), 10);
  return Number.isInteger(p) ? Math.max(0, Math.min(100, p)) : 0;
}
function validPercent(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
}

// GET /api/stress — porcentagem geral do estresse. Qualquer usuário
// logado pode ver (é só a porcentagem); is_admin diz se pode controlar.
router.get('/', requireAuth, (req, res) => {
  res.json({ percent: globalPercent(), is_admin: req.user.role === 'admin' });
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
  // Avisa todos os clientes conectados na hora (tempo real).
  if (global.__tmxEmitStress) global.__tmxEmitStress(body.percent);
  res.json({ ok: true, percent: body.percent });
});

module.exports = router;
