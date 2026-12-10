const fs = require('fs');
const path = require('path');
const cron = require('node-cron');
const { db, setting, setSetting, UPLOAD_DIR } = require('./db');
const { publicMessage } = require('./utils');

// Envia mensagens agendadas vencidas. Nunca envia 2x:
// marca status='sending' em transação e só então insere a mensagem.
function processScheduled() {
  const now = new Date().toISOString();
  const pending = db.prepare("SELECT * FROM scheduled_messages WHERE status='pending' AND send_at<=? ORDER BY send_at ASC LIMIT 20").all(now);
  for (const s of pending) {
    const claimed = db.prepare("UPDATE scheduled_messages SET status='sending' WHERE id=? AND status='pending'").run(s.id);
    if (claimed.changes === 0) continue; // outra instância já pegou
    try {
      const info = db.prepare('INSERT INTO messages(channel_id,dm_id,user_id,content,identity_id,identity_name,identity_color) VALUES(?,?,?,?,?,?,?)').run(s.channel_id, s.dm_id, s.user_id, s.content, s.identity_id || null, s.identity_name || null, s.identity_color || null);
      db.prepare("UPDATE scheduled_messages SET status='sent', sent_at=datetime('now') WHERE id=?").run(s.id);
      // Repetir: agenda a próxima ocorrência (todo dia ou toda semana).
      // Se o servidor ficou fora do ar por dias, pula as ocorrências
      // passadas e agenda só a próxima futura (sem mandar várias de uma vez).
      if (s.repeat === 'daily' || s.repeat === 'weekly') {
        const step = s.repeat === 'daily' ? 1 : 7;
        const next = new Date(s.send_at);
        do { next.setDate(next.getDate() + step); } while (next.getTime() <= Date.now());
        db.prepare('INSERT INTO scheduled_messages(user_id,channel_id,dm_id,recipient_id,content,send_at,identity_id,identity_name,identity_color,repeat) VALUES(?,?,?,?,?,?,?,?,?,?)').run(s.user_id, s.channel_id, s.dm_id, s.recipient_id, s.content, next.toISOString(), s.identity_id || null, s.identity_name || null, s.identity_color || null, s.repeat);
        console.log(`[TMX] Agendada ${s.id} repetida (${s.repeat}) para ${next.toISOString()}`);
      }
      const msg = db.prepare(`SELECT m.*, u.username, u.name, u.avatar, u.color FROM messages m JOIN users u ON u.id=m.user_id WHERE m.id=?`).get(info.lastInsertRowid);
      const pub = publicMessage(msg);
      if (global.__tmxEmit) global.__tmxEmit(pub);
      try { require('./push').notifyNewMessage(pub).catch(() => {}); } catch {}
      console.log(`[TMX] Mensagem agendada ${s.id} enviada`);
    } catch (e) {
      db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=?").run(s.id);
      console.error('[TMX] Falha ao enviar agendada', s.id, e.message);
    }
  }
  return pending.length;
}

function runCleanup() {
  if (setting('cleanup_enabled', '1') !== '1') return { cleaned: 0, skipped: true };
  const deleteImages = setting('cleanup_delete_images', '0') === '1';
  const deleteAll = setting('cleanup_delete_all_daily', '1') === '1';
  let imagePaths = [];
  let info;
  if (deleteAll) {
    // Apaga TODAS as mensagens do chat (canais e DMs). Contas, canais,
    // configurações e mensagens agendadas pendentes não são apagadas.
    if (deleteImages) imagePaths = db.prepare('SELECT image_path FROM messages WHERE image_path IS NOT NULL').all().map(r => r.image_path);
    info = db.prepare('DELETE FROM messages').run();
  } else {
    const days = parseInt(setting('cleanup_retention_days', '30'), 10) || 30;
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    if (deleteImages) imagePaths = db.prepare('SELECT image_path FROM messages WHERE created_at<? AND image_path IS NOT NULL').all(cutoff).map(r => r.image_path);
    info = db.prepare('DELETE FROM messages WHERE created_at<?').run(cutoff);
  }
  for (const p of imagePaths) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(p))); } catch {} }
  setSetting('cleanup_last_run', new Date().toISOString());
  console.log(`[TMX] Limpeza: ${info.changes} mensagens removidas${deleteAll ? ' (todas)' : ''}`);
  return { cleaned: info.changes };
}

function startScheduler() {
  // a cada 30s
  cron.schedule('*/30 * * * * *', processScheduled);
  // todos os dias às 05:00, horário de Brasília
  cron.schedule('0 5 * * *', runCleanup, { timezone: 'America/Sao_Paulo' });
  console.log('[TMX] Agendador ativo: mensagens agendadas a cada 30s, limpeza diária às 05:00 (Brasília)');
}
module.exports = { processScheduled, runCleanup, startScheduler };
