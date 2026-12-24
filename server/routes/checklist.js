const express = require('express');
const { db, logAdmin } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');
const { toISO, userColorFor } = require('../utils');
const router = express.Router();

// Checklist para todos os usuários: o admin coloca as tarefas, cada pessoa
// marca as suas como feitas (o admin pode marcar/desmarcar a de qualquer
// um) e o usuário pode mandar um pedido de tarefa para análise — se o
// admin aprovar, vira tarefa para todos; se recusar, fica registrado.

const MAX_TITLE = 200;
const MAX_DESC = 1000;

function cleanTaskInput(body) {
  const title = String((body && body.title) || '').trim().slice(0, MAX_TITLE);
  const description = String((body && body.description) || '').trim().slice(0, MAX_DESC);
  return { title, description };
}
function publicTask(t) {
  return { id: t.id, title: t.title, description: t.description || '', created_at: toISO(t.created_at) };
}
function publicRequest(r) {
  return {
    id: r.id, user_id: r.user_id, title: r.title, description: r.description || '',
    status: r.status, created_at: toISO(r.created_at), reviewed_at: toISO(r.reviewed_at),
    ...(r.user_name !== undefined ? { user_name: r.user_name, username: r.username } : {}),
  };
}

// GET /api/checklist — tarefas + o que EU já fiz + meus pedidos.
// Admin recebe também: lista de usuários com contagem de feitas, os feitos
// de cada usuário e os pedidos pendentes aguardando análise.
router.get('/', requireAuth, (req, res) => {
  const tasks = db.prepare('SELECT * FROM checklist_tasks ORDER BY id').all().map(publicTask);
  const myDone = db.prepare('SELECT task_id FROM checklist_done WHERE user_id=?').all(req.user.id).map(r => r.task_id);
  const myRequests = db.prepare('SELECT * FROM checklist_requests WHERE user_id=? ORDER BY id DESC').all(req.user.id).map(publicRequest);
  const out = { tasks, my_done: myDone, my_requests: myRequests, is_admin: req.user.role === 'admin' };
  if (out.is_admin) {
    out.users = db.prepare(`SELECT u.id, u.name, u.username, u.color, u.role,
        (SELECT COUNT(*) FROM checklist_done d WHERE d.user_id=u.id) AS done_count
      FROM users u ORDER BY u.name COLLATE NOCASE`).all().map(u => ({
      id: u.id, name: u.name, username: u.username, role: u.role,
      color: userColorFor({ id: u.id, color: u.color }), done_count: u.done_count,
    }));
    out.done_by_user = {};
    for (const r of db.prepare('SELECT task_id, user_id FROM checklist_done').all()) {
      (out.done_by_user[r.user_id] = out.done_by_user[r.user_id] || []).push(r.task_id);
    }
    out.pending_requests = db.prepare(`SELECT r.*, u.name AS user_name, u.username
      FROM checklist_requests r JOIN users u ON u.id=r.user_id
      WHERE r.status='pending' ORDER BY r.id`).all().map(publicRequest);
  }
  res.json(out);
});

// POST /api/checklist/tasks {title, description} — só admin cria tarefa.
router.post('/tasks', requireAuth, requireAdmin, (req, res) => {
  const { title, description } = cleanTaskInput(req.body);
  if (!title) return res.status(400).json({ error: 'Escreva o título da tarefa' });
  const info = db.prepare('INSERT INTO checklist_tasks(title,description,created_by) VALUES(?,?,?)')
    .run(title, description, req.user.id);
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(info.lastInsertRowid);
  logAdmin(req.user.id, 'checklist_task_create', title);
  res.status(201).json({ task: publicTask(task) });
});

// DELETE /api/checklist/tasks/:id — só admin exclui (some pra todo mundo,
// junto com as marcações de feita dessa tarefa).
router.delete('/tasks/:id', requireAuth, requireAdmin, (req, res) => {
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task) return res.status(404).json({ error: 'Tarefa não encontrada' });
  db.prepare('DELETE FROM checklist_tasks WHERE id=?').run(task.id);
  logAdmin(req.user.id, 'checklist_task_delete', task.title);
  res.json({ ok: true });
});

// POST /api/checklist/tasks/:id/toggle {userId?} — marca/desmarca como
// feita. Sem userId (ou userId = eu): a minha. Admin pode passar o userId
// de qualquer pessoa para marcar/desmarcar a dela; usuário comum tentando
// mexer na de outro recebe 403.
router.post('/tasks/:id/toggle', requireAuth, (req, res) => {
  const task = db.prepare('SELECT id FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task) return res.status(404).json({ error: 'Tarefa não encontrada' });
  let targetId = req.user.id;
  const asked = req.body && req.body.userId != null ? +req.body.userId : null;
  if (asked != null && asked !== req.user.id) {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Você só pode marcar as suas próprias tarefas' });
    }
    const target = db.prepare('SELECT id FROM users WHERE id=?').get(asked);
    if (!target) return res.status(404).json({ error: 'Usuário não encontrado' });
    targetId = target.id;
  }
  const existing = db.prepare('SELECT task_id FROM checklist_done WHERE task_id=? AND user_id=?').get(task.id, targetId);
  if (existing) {
    db.prepare('DELETE FROM checklist_done WHERE task_id=? AND user_id=?').run(task.id, targetId);
    return res.json({ ok: true, task_id: task.id, user_id: targetId, done: false });
  }
  db.prepare('INSERT INTO checklist_done(task_id,user_id,done_by) VALUES(?,?,?)').run(task.id, targetId, req.user.id);
  res.json({ ok: true, task_id: task.id, user_id: targetId, done: true });
});

// POST /api/checklist/requests {title, description} — qualquer usuário
// manda um pedido de tarefa para o admin analisar.
router.post('/requests', requireAuth, (req, res) => {
  const { title, description } = cleanTaskInput(req.body);
  if (!title) return res.status(400).json({ error: 'Escreva o título da tarefa que você quer pedir' });
  const info = db.prepare('INSERT INTO checklist_requests(user_id,title,description) VALUES(?,?,?)')
    .run(req.user.id, title, description);
  const r = db.prepare('SELECT * FROM checklist_requests WHERE id=?').get(info.lastInsertRowid);
  res.status(201).json({ request: publicRequest(r) });
});

// POST /api/checklist/requests/:id/approve — só admin: aprova o pedido e
// ele vira tarefa para todos.
router.post('/requests/:id/approve', requireAuth, requireAdmin, (req, res) => {
  const r = db.prepare('SELECT * FROM checklist_requests WHERE id=?').get(+req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado' });
  if (r.status !== 'pending') return res.status(409).json({ error: 'Esse pedido já foi analisado' });
  const info = db.prepare('INSERT INTO checklist_tasks(title,description,created_by) VALUES(?,?,?)')
    .run(r.title, r.description || '', req.user.id);
  db.prepare("UPDATE checklist_requests SET status='approved', reviewed_by=?, reviewed_at=datetime('now') WHERE id=?")
    .run(req.user.id, r.id);
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(info.lastInsertRowid);
  logAdmin(req.user.id, 'checklist_request_approve', r.title);
  res.json({ ok: true, task: publicTask(task) });
});

// POST /api/checklist/requests/:id/reject — só admin recusa o pedido.
router.post('/requests/:id/reject', requireAuth, requireAdmin, (req, res) => {
  const r = db.prepare('SELECT * FROM checklist_requests WHERE id=?').get(+req.params.id);
  if (!r) return res.status(404).json({ error: 'Pedido não encontrado' });
  if (r.status !== 'pending') return res.status(409).json({ error: 'Esse pedido já foi analisado' });
  db.prepare("UPDATE checklist_requests SET status='rejected', reviewed_by=?, reviewed_at=datetime('now') WHERE id=?")
    .run(req.user.id, r.id);
  logAdmin(req.user.id, 'checklist_request_reject', r.title);
  res.json({ ok: true });
});

module.exports = router;
