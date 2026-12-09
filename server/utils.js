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
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, username: u.username, email: u.email, avatar: u.avatar || null, role: u.role, blocked: !!u.blocked, allow_dm: !!u.allow_dm, created_at: u.created_at, last_seen: u.last_seen, theme: u.theme, must_change_password: !!u.must_change_password };
}
function publicMessage(m) {
  if (!m) return null;
  let viewedBy = [];
  try { viewedBy = JSON.parse(m.viewed_by || '[]'); } catch {}
  return { id: m.id, channel_id: m.channel_id, dm_id: m.dm_id, user_id: m.user_id, username: m.username, name: m.name, avatar: m.avatar, content: m.content, image_path: m.image_path, image_view_once: !!m.image_view_once, viewed_by: viewedBy, viewed_at: m.viewed_at, created_at: m.created_at, edited_at: m.edited_at, deleted_at: m.deleted_at };
}
function randomToken() { return crypto.randomBytes(32).toString('hex'); }
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
module.exports = { escapeHtml, sanitizeText, isValidUsername, isValidEmail, isValidPassword, publicUser, publicMessage, randomToken, sha256 };
