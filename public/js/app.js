// TMX — frontend vanilla (sem build)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null, socket = null, channels = [], dms = [], users = [], identities = [], current = null, pendingImage = null, unread = {};
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Erro ' + r.status);
  return data;
}
function applyTheme(t) { document.documentElement.setAttribute('data-theme', t || 'dark'); }
async function loadMe() {
  const { user } = await api('/api/auth/me'); me = user; applyTheme(user.theme);
  $('#me-name').textContent = '— ' + user.name;
  $('#admin-btn').classList.toggle('hidden', user.role !== 'admin');
  if (user.must_change_password) { $('#app').classList.add('hidden'); $('#must-change').classList.remove('hidden'); }
}
async function loadIdentities() {
  if (!me || me.role !== 'admin') return;
  try {
    const r = await api('/api/admin/identities'); identities = r.identities || [];
    const sel = $('#send-as');
    sel.innerHTML = '<option value="">Enviar como eu</option>' + identities.map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
    sel.classList.remove('hidden');
  } catch {}
}
async function loadAll() {
  const ch = await api('/api/channels'); channels = ch.channels;
  const dm = await api('/api/dms'); dms = dm.dms;
  const us = await api('/api/users'); users = us.users;
  await loadIdentities();
  renderSidebar(); renderUsers();
}
function renderSidebar() {
  $('#channel-list').innerHTML = channels.map(c => `<div data-id="${c.id}" data-type="channel" class="${current?.type === 'channel' && current.id === c.id ? 'active' : ''}"># ${esc(c.name)} ${unread['c' + c.id] ? `<b>(${unread['c' + c.id]})</b>` : ''}</div>`).join('') || '<p class="muted">Nenhum canal</p>';
  $('#dm-list').innerHTML = dms.map(d => `<div data-id="${d.id}" data-type="dm" class="${current?.type === 'dm' && current.id === d.id ? 'active' : ''}">${d.other.online ? '🟢' : '⚫'} ${esc(d.other.name)} ${unread['d' + d.id] ? `<b>(${unread['d' + d.id]})</b>` : ''}</div>`).join('') || '<p class="muted">Sem conversas</p>';
  document.querySelectorAll('#channel-list div[data-id],#dm-list div[data-id]').forEach(el => el.onclick = () => openChat(el.dataset.type, +el.dataset.id));
}
function renderUsers() {
  $('#user-list').innerHTML = users.map(u => `<div>${u.online ? '🟢' : '⚫'} ${esc(u.name)} <small class="muted">@${esc(u.username)}${u.role === 'admin' ? ' • ADM' : ''}${!u.online && u.last_seen ? '<br>último acesso: ' + new Date(u.last_seen).toLocaleString('pt-BR') : ''}</small> <button data-dm="${u.id}" style="padding:2px 6px">DM</button></div>`).join('');
  document.querySelectorAll('[data-dm]').forEach(b => b.onclick = async () => { try { const { dm } = await api('/api/dms', { method: 'POST', body: JSON.stringify({ user_id: +b.dataset.dm }) }); await loadAll(); openChat('dm', dm.id); } catch (e) { alert(e.message); } });
  $('#online-count').textContent = users.filter(u => u.online).length + ' online';
}
async function openChat(type, id) {
  current = { type, id };
  const title = type === 'channel' ? '# ' + (channels.find(c => c.id === id)?.name || '') : (dms.find(d => d.id === id)?.other.name || 'Conversa');
  $('#chat-title').textContent = title; unread[(type === 'channel' ? 'c' : 'd') + id] = 0; renderSidebar();
  $('#messages').innerHTML = '<p class="muted">Carregando…</p>';
  const q = type === 'channel' ? `channel_id=${id}` : `dm_id=${id}`;
  const { messages } = await api('/api/messages?' + q + '&limit=50');
  $('#messages').innerHTML = '';
  messages.forEach(m => addMessage(m, false));
  scrollBottom();
  if (socket) socket.emit('join', type === 'channel' ? { channel_id: id } : { dm_id: id });
  $('#sidebar').classList.remove('open');
}
function scrollBottom() { const m = $('#messages'); m.scrollTop = m.scrollHeight; }
function addMessage(m, scroll = true) {
  if (current && ((m.channel_id && !(current.type === 'channel' && current.id === m.channel_id)) || (m.dm_id && !(current.type === 'dm' && current.id === m.dm_id)))) {
    if (m.channel_id) unread['c' + m.channel_id] = (unread['c' + m.channel_id] || 0) + 1;
    if (m.dm_id) unread['d' + m.dm_id] = (unread['d' + m.dm_id] || 0) + 1;
    renderSidebar(); return;
  }
  if (!current) return;
  const div = document.createElement('div'); div.className = 'msg' + (m.user_id === me.id ? ' mine' : ''); div.dataset.id = m.id;
  const isVideo = m.media_type === 'video';
  const filename = m.image_path ? m.image_path.split('/').pop() : '';
  const dlBtn = (m.image_path && me.role === 'admin') ? ` <a class="dl" href="/api/uploads/download/${esc(filename)}" download>⬇️ Baixar ${isVideo ? 'vídeo' : 'foto'}</a>` : '';
  let img = '';
  if (m.image_path) {
    const mediaTag = isVideo
      ? `<video src="${esc(m.image_path)}" controls preload="metadata"></video>`
      : `<img src="${esc(m.image_path)}">`;
    if (m.image_view_once && me.role !== 'admin' && m.user_id !== me.id && (m.viewed_by || []).includes(me.id)) img = `<p>🔒 Mídia de visualização única já vista</p>`;
    else if (m.image_view_once && m.user_id !== me.id) img = `<div class="view-once-box" data-viewonce="${m.id}"><p>👁️ Visualização única — toque para ver</p></div>`;
    else img = mediaTag;
    img += dlBtn;
  }
  const who = m.isIdentity
    ? `<span class="identity-badge" style="background:${esc(m.identityColor || '#7c3aed')}">${esc(m.name || m.username)}</span>${me.role === 'admin' && m.realSenderName ? ` <small class="muted">(enviado por ${esc(m.realSenderName)})</small>` : ''}`
    : esc(m.name || m.username);
  div.innerHTML = `<div class="meta">${who} <span class="time">${new Date(m.created_at).toLocaleString('pt-BR')}</span>${(me.role === 'admin' || m.user_id === me.id) ? `<span class="del" data-del="${m.id}">🗑️ excluir</span>` : ''}</div><div>${esc(m.content).replace(/@(\w+)/g, '<b>@$1</b>')}</div>${img}`;
  $('#messages').appendChild(div);
  div.querySelector('[data-del]')?.addEventListener('click', async () => { if (confirm('Excluir esta mensagem?')) { try { await api('/api/messages/' + m.id, { method: 'DELETE' }); div.remove(); } catch (e) { alert(e.message); } } });
  div.querySelector('[data-viewonce]')?.addEventListener('click', async (e) => {
    try {
      await api('/api/messages/' + m.id + '/view-once', { method: 'POST' });
      const box = div.querySelector('[data-viewonce]');
      const isVideo = m.media_type === 'video';
      if (box) box.outerHTML = isVideo ? `<video src="${esc(m.image_path)}" controls autoplay></video>` : `<img src="${esc(m.image_path)}">`;
    } catch (err) { alert(err.message); }
  });
  if (scroll) scrollBottom();
}
function connectSocket() {
  socket = io();
  socket.on('message', m => addMessage(m));
  socket.on('message_deleted', d => document.querySelector(`.msg[data-id="${d.id}"]`)?.remove());
  socket.on('presence', () => loadAll().catch(() => {}));
  socket.on('typing', t => { $('#typing').textContent = t.username + ' está digitando…'; setTimeout(() => $('#typing').textContent = '', 2000); });
  setInterval(() => socket.emit('heartbeat'), 30000);
}
// auth
function showAuth() { $('#auth-screen').classList.remove('hidden'); $('#app').classList.add('hidden'); }
async function boot() {
  try { await loadMe(); $('#auth-screen').classList.add('hidden'); $('#app').classList.remove('hidden'); await loadAll(); connectSocket(); if (channels[0]) openChat('channel', channels[0].id); }
  catch { showAuth(); }
}
$('#tab-login').onclick = () => { ['login', 'register', 'forgot'].forEach(t => { $('#tab-' + t).classList.toggle('active', t === 'login'); $('#' + t + '-form').classList.toggle('hidden', t !== 'login'); }); };
$('#tab-register').onclick = () => { ['login', 'register', 'forgot'].forEach(t => { $('#tab-' + t).classList.toggle('active', t === 'register'); $('#' + t + '-form').classList.toggle('hidden', t !== 'register'); }); };
$('#tab-forgot').onclick = () => { ['login', 'register', 'forgot'].forEach(t => { $('#tab-' + t).classList.toggle('active', t === 'forgot'); $('#' + t + '-form').classList.toggle('hidden', t !== 'forgot'); }); };
$('#login-form').onsubmit = async e => { e.preventDefault(); try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ login: $('#login-id').value, password: $('#login-pass').value }) }); boot(); } catch (err) { $('#login-err').textContent = err.message; } };
$('#register-form').onsubmit = async e => { e.preventDefault(); try { await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: $('#reg-name').value, username: $('#reg-user').value, email: $('#reg-email').value, password: $('#reg-pass').value }) }); boot(); } catch (err) { $('#reg-err').textContent = err.message; } };
$('#forgot-form').onsubmit = async e => { e.preventDefault(); try { const r = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email: $('#forgot-email').value }) }); $('#forgot-msg').textContent = (r.message || '') + (r.resetToken ? ' Token: ' + r.resetToken : ''); } catch (err) { $('#forgot-msg').textContent = err.message; } };
$('#reset-btn').onclick = async () => { try { await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token: $('#reset-token').value, newPassword: $('#reset-pass').value }) }); alert('Senha redefinida. Faça login.'); } catch (e) { $('#reset-err').textContent = e.message; } };
$('#change-pass-btn').onclick = async () => { try { await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ newPassword: $('#new-pass').value }) }); location.reload(); } catch (e) { $('#change-err').textContent = e.message; } };
$('#logout-btn').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.reload(); };
$('#theme-btn').onclick = async () => { const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; applyTheme(t); try { await api('/api/users/me', { method: 'PUT', body: JSON.stringify({ theme: t }) }); } catch {} };
$('#menu-btn').onclick = () => $('#sidebar').classList.toggle('open');
$('#profile-btn').onclick = () => { $('#pf-name').value = me.name; $('#profile-modal').classList.remove('hidden'); };
$('#pf-close').onclick = () => $('#profile-modal').classList.add('hidden');
$('#pf-save').onclick = async () => {
  try {
    if ($('#pf-name').value) await api('/api/users/me', { method: 'PUT', body: JSON.stringify({ name: $('#pf-name').value, avatar: $('#pf-avatar').value || undefined }) });
    if ($('#pf-new').value) await api('/api/users/me/password', { method: 'PUT', body: JSON.stringify({ currentPassword: $('#pf-current').value, newPassword: $('#pf-new').value }) });
    $('#pf-msg').textContent = 'Perfil atualizado.'; await loadMe(); await loadAll();
  } catch (e) { $('#pf-msg').textContent = e.message; }
};
$('#pf-avatar-file').onchange = async e => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('image', f); const r = await fetch('/api/uploads/avatar', { method: 'POST', body: fd }); const d = await r.json(); if (d.path) { $('#pf-avatar').value = d.path; } else alert(d.error || 'Falha no upload'); };
$('#img-btn').onclick = () => $('#img-input').click();
$('#img-input').onchange = e => {
  const f = e.target.files[0]; if (!f) return; pendingImage = f;
  const rd = new FileReader();
  rd.onload = () => {
    if (f.type.startsWith('video/')) { $('#preview-video').src = rd.result; $('#preview-video').classList.remove('hidden'); $('#preview-img').classList.add('hidden'); }
    else { $('#preview-img').src = rd.result; $('#preview-img').classList.remove('hidden'); $('#preview-video').classList.add('hidden'); }
    $('#preview').classList.remove('hidden');
  };
  rd.readAsDataURL(f);
};
$('#preview-cancel').onclick = () => { pendingImage = null; $('#preview').classList.add('hidden'); $('#preview-video').classList.add('hidden'); $('#preview-video').removeAttribute('src'); $('#img-input').value = ''; };
$('#msg-input').addEventListener('input', () => { if (socket && current) socket.emit('typing', current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id }); });
$('#composer').onsubmit = async e => {
  e.preventDefault(); if (!current) return alert('Escolha um canal ou conversa');
  let image_path = null, media_type = null;
  if (pendingImage) { const fd = new FormData(); fd.append('media', pendingImage); const r = await fetch('/api/uploads/image', { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) return alert(d.error); image_path = d.path; media_type = d.media_type || null; pendingImage = null; $('#preview').classList.add('hidden'); $('#preview-video').classList.add('hidden'); }
  const content = $('#msg-input').value; if (!content.trim() && !image_path) return;
  const identityId = $('#send-as')?.value ? +$('#send-as').value : null;
  try { await api('/api/messages', { method: 'POST', body: JSON.stringify({ ...(current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id }), content, image_path, media_type, image_view_once: $('#view-once-check').checked, ...(identityId ? { identityId } : {}) }) }); $('#msg-input').value = ''; $('#view-once-check').checked = false; } catch (err) { alert(err.message); }
};
$('#search-btn').onclick = async () => { const q = $('#search-input').value; if (!q) return; const r = await api('/api/search?q=' + encodeURIComponent(q)); $('#search-results').innerHTML = `<b>Usuários:</b> ${r.users.map(u => esc(u.name)).join(', ') || '—'}<br><b>Canais:</b> ${r.channels.map(c => esc(c.name)).join(', ') || '—'}<br><b>Mensagens:</b> ${r.messages.map(m => esc(m.content.slice(0, 60))).join('<br>') || '—'}`; };
$('#new-dm-btn').onclick = async () => { const u = prompt('Nome de usuário para conversar:'); if (!u) return; const target = users.find(x => x.username === u); if (!target) return alert('Usuário não encontrado'); const { dm } = await api('/api/dms', { method: 'POST', body: JSON.stringify({ user_id: target.id }) }); await loadAll(); openChat('dm', dm.id); };
boot();
