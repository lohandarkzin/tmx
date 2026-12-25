const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
// Uploads podem viver dentro do volume de dados (Railway com 1 volume só):
// defina UPLOADS_DIR=/app/data/uploads e monte o volume em /app/data.
const UPLOAD_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'tmx.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
  blocked INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  allow_dm INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT,
  theme TEXT NOT NULL DEFAULT 'dark' CHECK(theme IN ('dark','light'))
);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS channels(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  is_private INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS channel_members(
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(channel_id, user_id)
);
CREATE TABLE IF NOT EXISTS dms(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user1_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user2_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user1_id, user2_id)
);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id INTEGER REFERENCES channels(id) ON DELETE CASCADE,
  dm_id INTEGER REFERENCES dms(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  image_path TEXT,
  image_view_once INTEGER NOT NULL DEFAULT 0,
  viewed_by TEXT NOT NULL DEFAULT '[]',
  viewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  edited_at TEXT,
  reply_to INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  CHECK((channel_id IS NOT NULL AND dm_id IS NULL) OR (channel_id IS NULL AND dm_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS scheduled_messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id INTEGER REFERENCES channels(id) ON DELETE CASCADE,
  dm_id INTEGER REFERENCES dms(id) ON DELETE CASCADE,
  recipient_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  send_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','cancelled','failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS identities(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#7c3aed',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS password_resets(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
-- Google Fotos (Picker API): tokens OAuth por usuário + states anti-CSRF do callback.
-- Os tokens nunca são devolvidos pela API nem escritos em logs.
CREATE TABLE IF NOT EXISTS google_tokens(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS google_oauth_states(
  state TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Notificações push (Web Push / VAPID): uma inscrição por endpoint.
CREATE TABLE IF NOT EXISTS push_subscriptions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Push nativo (Firebase/FCM) para o APK: um token por aparelho.
CREATE TABLE IF NOT EXISTS fcm_tokens(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS last_reads(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv TEXT NOT NULL,
  last_message_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id, conv)
);
CREATE TABLE IF NOT EXISTS message_reads(
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(message_id, user_id)
);
-- Histórico de edições: cada vez que uma mensagem é editada, o conteúdo
-- anterior vai para cá (quem editou e quando). Só o admin consulta.
CREATE TABLE IF NOT EXISTS message_edits(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  old_content TEXT NOT NULL,
  edited_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Reações: quem reagiu (usuário ou nome cadastrado) e com qual emoji.
-- reactor_key é 'u<id>' para usuário e 'i<id>' para nome cadastrado:
-- é ele que impede a mesma pessoa de reagir 2x com o mesmo emoji.
CREATE TABLE IF NOT EXISTS message_reactions(
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reactor_key TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  identity_id INTEGER REFERENCES identities(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(message_id, reactor_key, emoji)
);
CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, created_at);
-- Checklist: tarefas PESSOAIS — cada usuário cria as suas e só vê as suas.
-- Usuário comum não marca como feita direto: pede confirmação (pending) e
-- o admin confirma (done) ou recusa. Admin marca/desmarca direto e pode
-- ver/mexer na lista de qualquer pessoa. (checklist_requests é da versão
-- anterior, quando havia pedido de tarefa para análise; fica sem uso.)
CREATE TABLE IF NOT EXISTS checklist_tasks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS checklist_done(
  task_id INTEGER NOT NULL REFERENCES checklist_tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'done' CHECK(status IN ('done','pending')),
  done_at TEXT NOT NULL DEFAULT (datetime('now')),
  done_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY(task_id, user_id)
);
CREATE TABLE IF NOT EXISTS checklist_requests(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_dm ON messages(dm_id, created_at);
-- Estresse: UMA porcentagem geral, igual para todo mundo, controlada só
-- pelos admins (guardada em settings, chave 'stress_percent'). Aqui fica
-- só a permissão (can_view) de cada usuário para usar o botão
-- "Ver estresse". Sem permissão, a pessoa nem vê o botão e o servidor
-- não entrega o valor. A coluna percent é da versão anterior (estresse
-- por pessoa) e ficou sem uso, sem apagar dados.
CREATE TABLE IF NOT EXISTS user_stress(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  percent INTEGER NOT NULL DEFAULT 0 CHECK(percent BETWEEN 0 AND 100),
  can_view INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id);
CREATE INDEX IF NOT EXISTS idx_logs_created ON admin_logs(created_at);
`);
// Migrações leves para bancos já existentes (ex.: o do Railway):
// adiciona as colunas de identidade/mídia se ainda não existirem.
function addColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) {
    try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`); }
    catch (e) { console.error(`[TMX] migração ${table}.${column}:`, e.message); }
  }
}
addColumn('messages', 'identity_id', 'INTEGER REFERENCES identities(id) ON DELETE SET NULL');
addColumn('messages', 'identity_name', 'TEXT');
addColumn('messages', 'identity_color', 'TEXT');
addColumn('messages', 'media_type', 'TEXT');
addColumn('messages', 'reply_to', 'INTEGER REFERENCES messages(id) ON DELETE SET NULL');
addColumn('messages', 'file_name', 'TEXT');
addColumn('messages', 'file_size', 'INTEGER');
addColumn('messages', 'lat', 'REAL');
addColumn('messages', 'lng', 'REAL');
addColumn('messages', 'location_updated_at', 'TEXT');
addColumn('messages', 'location_ends_at', 'TEXT');
addColumn('scheduled_messages', 'identity_id', 'INTEGER REFERENCES identities(id) ON DELETE SET NULL');
addColumn('scheduled_messages', 'identity_name', 'TEXT');
addColumn('scheduled_messages', 'identity_color', 'TEXT');
addColumn('scheduled_messages', 'repeat', "TEXT NOT NULL DEFAULT 'none'");
addColumn('users', 'notification_push', 'INTEGER NOT NULL DEFAULT 1');
addColumn('users', 'color', 'TEXT');
addColumn('users', 'loc_lat', 'REAL');
addColumn('users', 'loc_lng', 'REAL');
addColumn('users', 'loc_updated_at', 'TEXT');
addColumn('users', 'loc_sharing', 'INTEGER NOT NULL DEFAULT 0');
addColumn('checklist_tasks', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
// Data opcional pra cumprir a tarefa (YYYY-MM-DD; NULL = sem data).
addColumn('checklist_tasks', 'due_date', 'TEXT');
// Confirmação do admin: 'pending' = usuário pediu pra marcar como feita e
// aguarda o admin; 'done' = feita de verdade. Marcações antigas ganham
// 'done' pelo padrão e continuam contando como feitas.
addColumn('checklist_done', 'status', "TEXT NOT NULL DEFAULT 'done'");
// Migração do checklist para tarefas pessoais: tarefas antigas eram
// globais (user_id NULL, iguais para todos). Cada uma vira uma cópia
// pessoal para cada usuário existente, preservando quem já tinha marcado
// como feita, e a original global é apagada. Roda só enquanto existir
// tarefa com user_id NULL — depois da primeira vez, não duplica de novo.
try {
  const legacy = db.prepare('SELECT * FROM checklist_tasks WHERE user_id IS NULL ORDER BY id').all();
  const allUsers = db.prepare('SELECT id FROM users ORDER BY id').all();
  if (legacy.length && allUsers.length) {
    const insTask = db.prepare('INSERT INTO checklist_tasks(user_id,title,description,created_by,created_at) VALUES(?,?,?,?,?)');
    const getDone = db.prepare('SELECT * FROM checklist_done WHERE task_id=? AND user_id=?');
    const insDone = db.prepare('INSERT INTO checklist_done(task_id,user_id,done_at,done_by) VALUES(?,?,?,?)');
    const delTask = db.prepare('DELETE FROM checklist_tasks WHERE id=?');
    db.exec('BEGIN');
    try {
      for (const t of legacy) {
        for (const u of allUsers) {
          const info = insTask.run(u.id, t.title, t.description || '', t.created_by, t.created_at);
          const done = getDone.get(t.id, u.id);
          if (done) insDone.run(info.lastInsertRowid, u.id, done.done_at, done.done_by);
        }
        delTask.run(t.id); // cascade apaga as marcações da tarefa global
      }
      db.exec('COMMIT');
      console.log(`[TMX] checklist: ${legacy.length} tarefa(s) global(is) viraram cópias pessoais de ${allUsers.length} usuário(s)`);
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
} catch (e) { console.error('[TMX] migração checklist pessoal:', e.message); }
// Usuários antigos sem cor ganham uma cor da paleta pelo id.
try {
  const { USER_COLORS } = require('./utils');
  for (const u of db.prepare('SELECT id FROM users WHERE color IS NULL OR color=?').all('')) {
    db.prepare('UPDATE users SET color=? WHERE id=?').run(USER_COLORS[(u.id - 1) % USER_COLORS.length], u.id);
  }
} catch (e) { console.error('[TMX] migração users.color:', e.message); }
// Nomes cadastrados que ficaram todos com a cor padrão roxa ganham cores
// diferentes (só os repetidos com '#7c3aed'; cores escolhidas não mudam).
try {
  const { leastUsedColor } = require('./utils');
  const used = [];
  for (const ident of db.prepare('SELECT id, color FROM identities ORDER BY id').all()) {
    if (ident.color === '#7c3aed' && used.includes('#7c3aed')) {
      const c = leastUsedColor(used);
      db.prepare('UPDATE identities SET color=? WHERE id=?').run(c, ident.id);
      used.push(c);
    } else {
      used.push(ident.color);
    }
  }
} catch (e) { console.error('[TMX] migração identities.color:', e.message); }

function setting(key, def) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? row.value : def;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}
function logAdmin(userId, action, details = '') {
  try { db.prepare('INSERT INTO admin_logs(user_id,action,details) VALUES(?,?,?)').run(userId, action, details); } catch (e) { console.error('logAdmin', e.message); }
}
// defaults
for (const [k, v] of [['allow_dm','1'],['cleanup_enabled','1'],['cleanup_retention_days','30'],['cleanup_delete_images','0'],['cleanup_delete_all_daily','1'],['cleanup_last_run','']]) {
  if (setting(k, null) === null) setSetting(k, v);
}
// seed channels
const chCount = db.prepare('SELECT COUNT(*) c FROM channels').get().c;
if (chCount === 0) {
  const ins = db.prepare('INSERT INTO channels(name,description,is_private,created_by) VALUES(?,?,0,NULL)');
  for (const [n, d] of [['Geral','Conversa geral do TMX'],['Avisos','Avisos importantes'],['Conversas','Conversas livres']]) ins.run(n, d);
  console.log('[TMX] Canais padrão criados: Geral, Avisos, Conversas');
}
// seed admin — senha NUNCA no código; via .env ou gerada
function seedAdmin() {
  const existing = db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
  if (existing) return null;
  const username = process.env.ADMIN_USERNAME || 'admin';
  const email = process.env.ADMIN_EMAIL || 'admin@tmx.local';
  let password = process.env.ADMIN_PASSWORD || '';
  let generated = null;
  if (!password) {
    generated = crypto.randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 16) + 'A1!';
    password = generated;
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users(name,username,email,password_hash,role,must_change_password,color) VALUES(?,?,?,?,?,1,?)').run('Administrador', username, email, hash, 'admin', '#7c3aed');
  if (generated) {
    console.log('\n============================================================');
    console.log('[TMX] ADMIN INICIAL CRIADO (senha gerada — aparece UMA VEZ)');
    console.log(`[TMX] Usuário: ${username}  |  E-mail: ${email}`);
    console.log(`[TMX] Senha inicial: ${generated}`);
    console.log('[TMX] Troque a senha no primeiro login. Defina ADMIN_PASSWORD no .env para usar senha própria.');
    console.log('============================================================\n');
  } else {
    console.log(`[TMX] Admin inicial criado: ${username} (troca de senha obrigatória no 1º login)`);
  }
  return generated;
}
const generatedAdminPassword = seedAdmin();

module.exports = { db, setting, setSetting, logAdmin, generatedAdminPassword, DATA_DIR, UPLOAD_DIR, markRead, unreadCount };

// Última mensagem lida por usuário em cada conversa (conv: 'c<id>' canal,
// 'd<id>' DM). Serve para o selo de não lidas na barra lateral.
function markRead(userId, conv, msgId) {
  if (!userId || !conv || !msgId) return;
  db.prepare(`INSERT INTO last_reads(user_id,conv,last_message_id) VALUES(?,?,?)
    ON CONFLICT(user_id,conv) DO UPDATE SET last_message_id=MAX(last_message_id,excluded.last_message_id)`).run(userId, conv, msgId);
}
// Quantas mensagens o usuário ainda não leu numa conversa (sem as próprias,
// sem as apagadas, só depois da última lida).
function unreadCount(userId, conv, whereSql, whereParams) {
  const lr = db.prepare('SELECT last_message_id FROM last_reads WHERE user_id=? AND conv=?').get(userId, conv);
  const since = lr ? lr.last_message_id : 0;
  const row = db.prepare(`SELECT COUNT(*) c FROM messages WHERE deleted_at IS NULL AND user_id!=? AND id>? AND ${whereSql}`).get(userId, since, ...whereParams);
  return row ? row.c : 0;
}
