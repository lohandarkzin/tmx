const crypto = require('crypto');
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function sanitizeText(s, max = 5000) {
  if (typeof s !== 'string') return '';
  return s.trim().slice(0, max);
}
function isValidUsername(u) { return /^[a-zA-Z0-9_.-]{3,30}$/.test(u || ''); }
function isValidEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e || ''); }
function isValidPassword(p) { return typeof p === 'string' && p.length >= 6; }
function isValidColor(c) { return /^#[0-9a-fA-F]{6}$/.test(c || ''); }
// Cores dos usuários: cada usuário tem uma cor própria (avatar e nome no chat).
const USER_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef', '#ec4899', '#f43f5e'];
function userColorFor(u) {
  if (u && isValidColor(u.color)) return u.color;
  return USER_COLORS[(((u && u.id) || 1) - 1) % USER_COLORS.length];
}
// A cor da paleta menos usada entre as cores já existentes.
function leastUsedColor(usedColors) {
  const counts = {};
  for (const c of usedColors || []) counts[String(c).toLowerCase()] = (counts[String(c).toLowerCase()] || 0) + 1;
  let best = USER_COLORS[0], bestCount = Infinity;
  for (const c of USER_COLORS) {
    const n = counts[c] || 0;
    if (n < bestCount) { best = c; bestCount = n; }
  }
  return best;
}
// O banco guarda datas em UTC como "AAAA-MM-DD HH:MM:SS" (datetime('now')).
// O navegador interpreta esse formato como hora LOCAL, o que adiantava o
// horário em 3h no Brasil. Convertendo para ISO com "Z", o navegador mostra
// a hora certa no fuso do aparelho.
function toISO(v) {
  if (!v) return v;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(v)) return v.replace(' ', 'T') + 'Z';
  return v;
}
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, username: u.username, email: (u.email && !u.email.endsWith('@tmx.local')) ? u.email : null, avatar: u.avatar || null, color: userColorFor(u), role: u.role, blocked: !!u.blocked, allow_dm: !!u.allow_dm, created_at: toISO(u.created_at), last_seen: toISO(u.last_seen), theme: u.theme, must_change_password: !!u.must_change_password, notification_push: u.notification_push !== 0 };
}
function publicMessage(m, viewer) {
  if (!m) return null;
  let viewedBy = [];
  try { viewedBy = JSON.parse(m.viewed_by || '[]'); } catch {}
  const isIdentity = !!(m.identity_id || m.identity_name);
  const displayName = isIdentity ? (m.identity_name || m.name) : m.name;
  const out = {
    id: m.id, channel_id: m.channel_id, dm_id: m.dm_id, user_id: m.user_id,
    username: isIdentity ? (m.identity_name || m.username) : m.username,
    name: displayName, avatar: m.avatar, content: m.content,
    image_path: m.image_path,
    media_type: m.media_type || (m.image_path ? (/\.(mp4|webm|mov)$/i.test(m.image_path) ? 'video' : 'image') : null),
    file_name: m.file_name || null, file_size: m.file_size || null,
    lat: m.lat ?? null, lng: m.lng ?? null,
    location_updated_at: toISO(m.location_updated_at), location_ends_at: toISO(m.location_ends_at),
    image_view_once: !!m.image_view_once, viewed_by: viewedBy, viewed_at: toISO(m.viewed_at),
    created_at: toISO(m.created_at), edited_at: toISO(m.edited_at), deleted_at: toISO(m.deleted_at),
    isIdentity, identityName: m.identity_name || null, identityColor: m.identity_color || null,
    color: userColorFor({ id: m.user_id, color: m.color }),
  };
  // O remetente real só é revelado para quem lê sendo admin.
  if (isIdentity && viewer && viewer.role === 'admin') out.realSenderName = m.name;
  // Resposta a outra mensagem: inclui um resumo da original para a citação.
  // Sem o caminho da mídia (a citação é só texto) e sem vazar o conteúdo
  // de uma mídia de visualização única.
  if (m.reply_to) {
    // require preguiçoso: db.js carrega utils.js na inicialização, então
    // importar no topo criaria dependência circular (db indefinido aqui).
    const { db } = require('./db');
    const orig = db.prepare('SELECT m.*, u.username, u.name, u.avatar, u.color FROM messages m JOIN users u ON u.id=m.user_id WHERE m.id=?').get(m.reply_to);
    if (!orig || orig.deleted_at) {
      out.reply_to = { id: m.reply_to, deleted: true };
    } else {
      const origIsId = !!(orig.identity_id || orig.identity_name);
      const r = {
        id: orig.id,
        user_id: orig.user_id,
        isIdentity: origIsId,
        name: origIsId ? (orig.identity_name || orig.name) : orig.name,
        username: origIsId ? (orig.identity_name || orig.username) : orig.username,
        content: (orig.content || '').slice(0, 120),
        media_type: orig.media_type || (orig.image_path ? (/\.(mp4|webm|mov)$/i.test(orig.image_path) ? 'video' : 'image') : null),
        file_name: orig.file_name || null,
        image_view_once: !!orig.image_view_once,
        color: userColorFor({ id: orig.user_id, color: orig.color }),
      };
      // Em DM, a citação também esconde o nome real do usuário comum.
      if (m.dm_id && viewer && viewer.role !== 'admin' && !origIsId) {
        r.name = orig.user_id === viewer.id ? 'Você' : 'Conversa privada';
        r.username = orig.user_id === viewer.id ? viewer.username : 'conversa-privada';
        r.color = orig.user_id === viewer.id ? userColorFor(viewer) : '#a89ec7';
      }
      out.reply_to = r;
    }
  }
  return maskDmMessage(out, viewer);
}
// Reações: busca as reações de várias mensagens de uma vez (uma só consulta)
// e devolve um mapa id -> [{ emoji, count, reactors: [{ key, user_id, identity_id, name, color }] }].
function reactionsForMessages(messageIds) {
  const out = {};
  if (!messageIds || !messageIds.length) return out;
  const { db } = require('./db');
  const placeholders = messageIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT message_id, reactor_key, user_id, identity_id, emoji, name, color FROM message_reactions WHERE message_id IN (${placeholders}) ORDER BY created_at`).all(...messageIds);
  for (const r of rows) {
    const groups = out[r.message_id] || (out[r.message_id] = {});
    const g = groups[r.emoji] || (groups[r.emoji] = { emoji: r.emoji, count: 0, reactors: [] });
    g.count++;
    g.reactors.push({ key: r.reactor_key, user_id: r.user_id, identity_id: r.identity_id, name: r.name, color: r.color });
  }
  for (const mid of Object.keys(out)) out[mid] = Object.values(out[mid]);
  return out;
}
function reactionsForMessage(messageId) {
  return (reactionsForMessages([messageId])[messageId]) || [];
}
// Em DM, o nome de quem reagiu também é mascarado para o usuário comum
// (nomes cadastrados não são mascarados, porque são personas do admin).
function maskReactions(reactions, msg, viewer) {
  if (!reactions || !reactions.length) return reactions;
  if (!msg || !msg.dm_id || !viewer || viewer.role === 'admin') return reactions;
  return reactions.map(g => ({
    ...g,
    reactors: g.reactors.map(r => {
      if (r.identity_id) return r;
      const mine = r.user_id === viewer.id;
      return { ...r, name: mine ? 'Você' : 'Conversa privada' };
    }),
  }));
}
// Em conversa privada, só o admin vê o nome real: para o usuário comum,
// a outra pessoa aparece como "Conversa privada" e as próprias mensagens
// como "Você". Mensagens de canal e identidades não são afetadas.
// A citação da resposta também é mascarada (usa o user_id da original).
function maskDmMessage(m, viewer) {
  if (!m || !m.dm_id || !viewer || viewer.role === 'admin') return m;
  if (m.isIdentity || m.identity_id || m.identity_name) return m;
  const mine = m.user_id === viewer.id;
  const out = { ...m, name: mine ? 'Você' : 'Conversa privada', username: mine ? viewer.username : 'conversa-privada', color: mine ? userColorFor(viewer) : '#a89ec7' };
  if (out.reply_to && !out.reply_to.deleted && !out.reply_to.isIdentity && out.reply_to.user_id) {
    const origMine = out.reply_to.user_id === viewer.id;
    out.reply_to = { ...out.reply_to, name: origMine ? 'Você' : 'Conversa privada', username: origMine ? viewer.username : 'conversa-privada', color: origMine ? userColorFor(viewer) : '#a89ec7' };
  }
  return out;
}
function randomToken() { return crypto.randomBytes(32).toString('hex'); }
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
module.exports = { escapeHtml, sanitizeText, isValidUsername, isValidEmail, isValidPassword, isValidColor, USER_COLORS, userColorFor, leastUsedColor, toISO, publicUser, publicMessage, maskDmMessage, reactionsForMessages, reactionsForMessage, maskReactions, randomToken, sha256 };
