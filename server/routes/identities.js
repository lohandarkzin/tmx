// Nomes cadastrados (identidades) — CRUD exclusivo do administrador.
const express = require('express');
const { db, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { sanitizeText, leastUsedColor } = require('../utils');
const { isValidColor } = require('../identity');
const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/', (req, res) => {
  res.json({ identities: db.prepare('SELECT * FROM identities ORDER BY name').all() });
});

router.post('/', (req, res) => {
  const name = sanitizeText(req.body.name, 50);
  if (!name) return res.status(400).json({ error: 'Nome obrigatório' });
  // Sem cor escolhida, cada nome novo ganha uma cor diferente das existentes.
  const color = isValidColor(req.body.color) ? req.body.color : leastUsedColor(db.prepare('SELECT color FROM identities').all().map(r => r.color));
  const info = db.prepare('INSERT INTO identities(name,color,created_by) VALUES(?,?,?)').run(name, color, req.user.id);
  logAdmin(req.user.id, 'create_identity', name);
  res.status(201).json({ identity: db.prepare('SELECT * FROM identities WHERE id=?').get(info.lastInsertRowid) });
});

router.put('/:id', (req, res) => {
  const ident = db.prepare('SELECT * FROM identities WHERE id=?').get(req.params.id);
  if (!ident) return res.status(404).json({ error: 'Nome não encontrado' });
  const name = req.body.name !== undefined ? sanitizeText(req.body.name, 50) : ident.name;
  const color = req.body.color !== undefined ? req.body.color : ident.color;
  if (!name) return res.status(400).json({ error: 'Nome obrigatório' });
  if (!isValidColor(color)) return res.status(400).json({ error: 'Cor inválida. Use formato #RRGGBB.' });
  db.prepare('UPDATE identities SET name=?, color=? WHERE id=?').run(name, color, ident.id);
  logAdmin(req.user.id, 'update_identity', name);
  res.json({ identity: db.prepare('SELECT * FROM identities WHERE id=?').get(ident.id) });
});

router.delete('/:id', (req, res) => {
  const ident = db.prepare('SELECT * FROM identities WHERE id=?').get(req.params.id);
  if (!ident) return res.status(404).json({ error: 'Nome não encontrado' });
  // As mensagens já enviadas mantêm o snapshot (identity_name/identity_color).
  db.prepare('DELETE FROM identities WHERE id=?').run(ident.id);
  logAdmin(req.user.id, 'delete_identity', ident.name);
  res.json({ ok: true });
});

module.exports = router;
