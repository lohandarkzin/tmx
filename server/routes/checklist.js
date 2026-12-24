const express = require('express');
const { db, logAdmin } = require('../db');
const { requireAuth } = require('../auth');
const { toISO, userColorFor } = require('../utils');
const router = express.Router();

// Checklist PESSOAL: cada usuário manda tarefa pra si mesmo e só vê as
// próprias. Usuário comum NÃO marca como feita direto: tocar no checkbox
// pede confirmação (status 'pending') e o admin confirma ('done') ou
// recusa (volta a não feita). Depois de confirmada, só o admin desmarca.
// O admin marca/desmarca direto, confirma/recusa pedidos e pode ver e
// mexer na lista de qualquer pessoa.
// (A tabela checklist_requests, do antigo pedido para análise, fica no
// banco sem uso — os endpoints dela foram removidos.)

const MAX_TITLE = 200;
const MAX_DESC = 1000;

function cleanTaskInput(body) {
  const title = String((body && body.title) || '').trim().slice(0, MAX_TITLE);
  const description = String((body && body.description) || '').trim().slice(0, MAX_DESC);
  return { title, description };
}
function publicTask(t) {
  return { id: t.id, user_id: t.user_id, title: t.title, description: t.description || '', due_date: t.due_date || null, created_at: toISO(t.created_at) };
}
// Data opcional pra cumprir: null/ausente/vazio = sem data. Se vier,
// precisa ser YYYY-MM-DD de verdade (ex.: 2026-02-30 não vale).
// Retorna { ok: true, value: 'YYYY-MM-DD'|null } ou { ok: false }.
function parseDueDate(value) {
  if (value == null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const v = value.trim();
  if (!v) return { ok: true, value: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return { ok: false };
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return { ok: false };
  return { ok: true, value: v };
}
function isAdmin(req) { return req.user.role === 'admin'; }

// GET /api/checklist — minhas tarefas, as confirmadas (my_done) e as
// aguardando confirmação do adm (my_pending). Admin recebe também:
// usuários com contagem (só confirmadas), tarefas/feitos/pendentes de
// cada usuário (para o seletor "Ver checklist de:") e a lista de pedidos
// pendentes de todo mundo (pending_requests) para confirmar/recusar.
router.get('/', requireAuth, (req, res) => {
  const tasks = db.prepare('SELECT * FROM checklist_tasks WHERE user_id=? ORDER BY id').all(req.user.id).map(publicTask);
  const mine = db.prepare('SELECT task_id, status FROM checklist_done WHERE user_id=?').all(req.user.id);
  const myDone = mine.filter(r => r.status === 'done').map(r => r.task_id);
  const myPending = mine.filter(r => r.status === 'pending').map(r => r.task_id);
  const out = { tasks, my_done: myDone, my_pending: myPending, is_admin: isAdmin(req) };
  if (out.is_admin) {
    out.users = db.prepare(`SELECT u.id, u.name, u.username, u.color, u.role,
        (SELECT COUNT(*) FROM checklist_tasks t WHERE t.user_id=u.id) AS task_count,
        (SELECT COUNT(*) FROM checklist_done d JOIN checklist_tasks t ON t.id=d.task_id
          WHERE t.user_id=u.id AND d.user_id=u.id AND d.status='done') AS done_count,
        (SELECT COUNT(*) FROM checklist_done d JOIN checklist_tasks t ON t.id=d.task_id
          WHERE t.user_id=u.id AND d.user_id=u.id AND d.status='pending') AS pending_count
      FROM users u ORDER BY u.name COLLATE NOCASE`).all().map(u => ({
      id: u.id, name: u.name, username: u.username, role: u.role,
      color: userColorFor({ id: u.id, color: u.color }),
      task_count: u.task_count, done_count: u.done_count, pending_count: u.pending_count,
    }));
    out.tasks_by_user = {};
    for (const t of db.prepare('SELECT * FROM checklist_tasks WHERE user_id IS NOT NULL ORDER BY id').all()) {
      (out.tasks_by_user[t.user_id] = out.tasks_by_user[t.user_id] || []).push(publicTask(t));
    }
    out.done_by_user = {};
    out.pending_by_user = {};
    for (const r of db.prepare('SELECT task_id, user_id, status FROM checklist_done').all()) {
      const bucket = r.status === 'pending' ? out.pending_by_user : out.done_by_user;
      (bucket[r.user_id] = bucket[r.user_id] || []).push(r.task_id);
    }
    out.pending_requests = db.prepare(`SELECT t.id AS task_id, t.user_id, t.title, t.description,
        t.due_date, d.done_at AS requested_at, u.name, u.username
      FROM checklist_done d
      JOIN checklist_tasks t ON t.id=d.task_id AND t.user_id=d.user_id
      JOIN users u ON u.id=d.user_id
      WHERE d.status='pending' ORDER BY d.done_at, t.id`).all().map(r => ({
      task_id: r.task_id, user_id: r.user_id, name: r.name, username: r.username,
      title: r.title, description: r.description || '', due_date: r.due_date || null,
      requested_at: toISO(r.requested_at),
    }));
    out.pending_count = out.pending_requests.length;
  }
  res.json(out);
});

// POST /api/checklist/tasks {title, description, dueDate?, userId?} — cria
// tarefa para mim (dueDate opcional, YYYY-MM-DD ou null = sem data).
// Admin pode passar userId para criar na lista de outra pessoa; usuário
// comum tentando criar para outro recebe 403.
router.post('/tasks', requireAuth, (req, res) => {
  const { title, description } = cleanTaskInput(req.body);
  if (!title) return res.status(400).json({ error: 'Escreva o título da tarefa' });
  const due = parseDueDate(req.body && (req.body.dueDate !== undefined ? req.body.dueDate : req.body.due_date));
  if (!due.ok) return res.status(400).json({ error: 'Data inválida. Use o formato ano-mês-dia ou deixe sem data' });
  let ownerId = req.user.id;
  const asked = req.body && req.body.userId != null ? +req.body.userId : null;
  if (asked != null && asked !== req.user.id) {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Você só pode criar tarefas para você mesmo' });
    const target = db.prepare('SELECT id, name FROM users WHERE id=?').get(asked);
    if (!target) return res.status(404).json({ error: 'Usuário não encontrado' });
    ownerId = target.id;
    logAdmin(req.user.id, 'checklist_task_create_for', `${title} -> ${target.name}`);
  }
  const info = db.prepare('INSERT INTO checklist_tasks(user_id,title,description,due_date,created_by) VALUES(?,?,?,?,?)')
    .run(ownerId, title, description, due.value, req.user.id);
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(info.lastInsertRowid);
  res.status(201).json({ task: publicTask(task) });
});

// DELETE /api/checklist/tasks/:id — dono exclui a própria; admin exclui a
// de qualquer um. Some junto com a marcação de feita.
router.delete('/tasks/:id', requireAuth, (req, res) => {
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task || task.user_id == null) return res.status(404).json({ error: 'Tarefa não encontrada' });
  if (task.user_id !== req.user.id && !isAdmin(req)) {
    return res.status(403).json({ error: 'Você só pode excluir as suas próprias tarefas' });
  }
  db.prepare('DELETE FROM checklist_tasks WHERE id=?').run(task.id);
  if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_delete_for', task.title);
  res.json({ ok: true });
});

// POST /api/checklist/tasks/:id/toggle — tocar no checkbox.
// Usuário comum (só na própria): não feita -> pede confirmação do adm
// (status 'pending', não conta como feita); aguardando -> cancela o
// pedido; confirmada -> 403, só o administrador desmarca.
// Admin (na lista de qualquer um, inclusive a própria): não feita ->
// marca feita direto; aguardando -> confirma; feita -> desmarca.
router.post('/tasks/:id/toggle', requireAuth, (req, res) => {
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task || task.user_id == null) return res.status(404).json({ error: 'Tarefa não encontrada' });
  if (task.user_id !== req.user.id && !isAdmin(req)) {
    return res.status(403).json({ error: 'Você só pode marcar as suas próprias tarefas' });
  }
  const existing = db.prepare('SELECT status FROM checklist_done WHERE task_id=? AND user_id=?').get(task.id, task.user_id);
  const reply = (status) => res.json({
    ok: true, task_id: task.id, user_id: task.user_id,
    status, done: status === 'done', pending: status === 'pending',
  });
  if (isAdmin(req)) {
    if (!existing) {
      db.prepare("INSERT INTO checklist_done(task_id,user_id,status,done_by) VALUES(?,?,'done',?)")
        .run(task.id, task.user_id, req.user.id);
      if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_mark_for', task.title);
      return reply('done');
    }
    if (existing.status === 'pending') {
      db.prepare("UPDATE checklist_done SET status='done', done_by=?, done_at=datetime('now') WHERE task_id=? AND user_id=?")
        .run(req.user.id, task.id, task.user_id);
      if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_confirm_for', task.title);
      return reply('done');
    }
    db.prepare('DELETE FROM checklist_done WHERE task_id=? AND user_id=?').run(task.id, task.user_id);
    if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_unmark_for', task.title);
    return reply('none');
  }
  // Usuário comum na própria tarefa.
  if (!existing) {
    db.prepare("INSERT INTO checklist_done(task_id,user_id,status,done_by) VALUES(?,?,'pending',?)")
      .run(task.id, task.user_id, req.user.id);
    return reply('pending');
  }
  if (existing.status === 'pending') {
    db.prepare('DELETE FROM checklist_done WHERE task_id=? AND user_id=?').run(task.id, task.user_id);
    return reply('none');
  }
  return res.status(403).json({ error: 'Só o administrador pode desmarcar uma tarefa confirmada' });
});

// POST /api/checklist/tasks/:id/confirm {userId?} — só admin: confirma o
// pedido de uma tarefa aguardando (vira feita de verdade). userId é
// opcional; se vier, precisa ser o dono da tarefa.
router.post('/tasks/:id/confirm', requireAuth, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Só o administrador pode confirmar tarefas' });
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task || task.user_id == null) return res.status(404).json({ error: 'Tarefa não encontrada' });
  const asked = req.body && req.body.userId != null ? +req.body.userId : null;
  if (asked != null && asked !== task.user_id) return res.status(400).json({ error: 'Essa tarefa não é dessa pessoa' });
  const existing = db.prepare('SELECT status FROM checklist_done WHERE task_id=? AND user_id=?').get(task.id, task.user_id);
  if (!existing || existing.status !== 'pending') {
    return res.status(409).json({ error: 'Essa tarefa não está aguardando confirmação' });
  }
  db.prepare("UPDATE checklist_done SET status='done', done_by=?, done_at=datetime('now') WHERE task_id=? AND user_id=?")
    .run(req.user.id, task.id, task.user_id);
  if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_confirm_for', task.title);
  res.json({ ok: true, task_id: task.id, user_id: task.user_id, status: 'done', done: true, pending: false });
});

// POST /api/checklist/tasks/:id/reject {userId?} — só admin: recusa o
// pedido; a tarefa volta a não feita e o pedido some.
router.post('/tasks/:id/reject', requireAuth, (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Só o administrador pode recusar pedidos' });
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task || task.user_id == null) return res.status(404).json({ error: 'Tarefa não encontrada' });
  const asked = req.body && req.body.userId != null ? +req.body.userId : null;
  if (asked != null && asked !== task.user_id) return res.status(400).json({ error: 'Essa tarefa não é dessa pessoa' });
  const existing = db.prepare('SELECT status FROM checklist_done WHERE task_id=? AND user_id=?').get(task.id, task.user_id);
  if (!existing || existing.status !== 'pending') {
    return res.status(409).json({ error: 'Essa tarefa não está aguardando confirmação' });
  }
  db.prepare('DELETE FROM checklist_done WHERE task_id=? AND user_id=?').run(task.id, task.user_id);
  if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_reject_for', task.title);
  res.json({ ok: true, task_id: task.id, user_id: task.user_id, status: 'none', done: false, pending: false });
});

// PATCH /api/checklist/tasks/:id {dueDate} — coloca/troca/tira a data de
// uma tarefa que já existe (dueDate null ou vazio = tirar a data). Dono
// mexe na própria; admin pode mexer na de qualquer pessoa.
router.patch('/tasks/:id', requireAuth, (req, res) => {
  const task = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(+req.params.id);
  if (!task || task.user_id == null) return res.status(404).json({ error: 'Tarefa não encontrada' });
  if (task.user_id !== req.user.id && !isAdmin(req)) {
    return res.status(403).json({ error: 'Você só pode mudar a data das suas próprias tarefas' });
  }
  if (!req.body || (req.body.dueDate === undefined && req.body.due_date === undefined)) {
    return res.status(400).json({ error: 'Informe a data (ou null para tirar a data)' });
  }
  const due = parseDueDate(req.body.dueDate !== undefined ? req.body.dueDate : req.body.due_date);
  if (!due.ok) return res.status(400).json({ error: 'Data inválida. Use o formato ano-mês-dia ou deixe sem data' });
  db.prepare('UPDATE checklist_tasks SET due_date=? WHERE id=?').run(due.value, task.id);
  if (task.user_id !== req.user.id) logAdmin(req.user.id, 'checklist_task_due_for', `${task.title} -> ${due.value || 'sem data'}`);
  const updated = db.prepare('SELECT * FROM checklist_tasks WHERE id=?').get(task.id);
  res.json({ ok: true, task: publicTask(updated) });
});

module.exports = router;
