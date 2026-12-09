// TMX — frontend vanilla (sem build)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null, socket = null, channels = [], dms = [], users = [], identities = [], current = null, pendingImage = null, pendingGoogleItems = [], unread = {};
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
  $('#dm-list').innerHTML = dms.map(d => `<div data-id="${d.id}" data-type="dm" class="${current?.type === 'dm' && current.id === d.id ? 'active' : ''}">${d.other.online ? '🟢' : '⚫'} ${me?.role === 'admin' ? esc(d.other.name) : 'Conversa privada'} ${unread['d' + d.id] ? `<b>(${unread['d' + d.id]})</b>` : ''}</div>`).join('') || '<p class="muted">Sem conversas</p>';
  document.querySelectorAll('#channel-list div[data-id],#dm-list div[data-id]').forEach(el => el.onclick = () => openChat(el.dataset.type, +el.dataset.id));
}
function renderUsers() {
  $('#user-list').innerHTML = users.map(u => `<div><span class="avatar-circle" style="background:${u.color || '#7c3aed'}">${esc((u.name || '?')[0].toUpperCase())}</span> ${u.online ? '🟢' : '⚫'} ${esc(u.name)} <small class="muted">@${esc(u.username)}${u.role === 'admin' ? ' • ADM' : ''}${!u.online && u.last_seen ? '<br>último acesso: ' + new Date(u.last_seen).toLocaleString('pt-BR') : ''}</small> <button data-dm="${u.id}" style="padding:2px 6px">DM</button></div>`).join('');
  document.querySelectorAll('[data-dm]').forEach(b => b.onclick = async () => { try { const { dm } = await api('/api/dms', { method: 'POST', body: JSON.stringify({ user_id: +b.dataset.dm }) }); await loadAll(); openChat('dm', dm.id); } catch (e) { alert(e.message); } });
}
async function openChat(type, id) {
  current = { type, id };
  const title = type === 'channel' ? '# ' + (channels.find(c => c.id === id)?.name || '') : (me?.role === 'admin' ? (dms.find(d => d.id === id)?.other.name || 'Conversa') : 'Conversa privada');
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
  if (document.querySelector(`.msg[data-id="${m.id}"]`)) return;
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
    ? `<span class="identity-badge" style="background:${esc(m.identityColor || '#7c3aed')}">${esc(m.name || m.username)}</span>`
    : (current?.type === 'dm' && me.role !== 'admin' ? (m.user_id === me.id ? 'Você' : 'Conversa privada') : `<span style="color:${esc(m.color || '#fff')};font-weight:700">${esc(m.name || m.username)}</span>`);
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
  // Ao (re)conectar, entra de novo na conversa aberta — sem isso, depois de
  // uma queda de rede o socket voltava sem estar na sala e nada mais chegava.
  socket.on('connect', () => { if (current) socket.emit('join', current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id }); });
  socket.on('message', m => addMessage(m));
  socket.on('message_deleted', d => document.querySelector(`.msg[data-id="${d.id}"]`)?.remove());
  socket.on('presence', () => loadAll().catch(() => {}));
  socket.on('typing', t => { $('#typing').textContent = (current?.type === 'dm' && me.role !== 'admin') ? 'Conversa privada está digitando…' : t.username + ' está digitando…'; setTimeout(() => $('#typing').textContent = '', 2000); });
  setInterval(() => socket.emit('heartbeat'), 30000);
  // Segurança: busca rápida a cada 5s pelas mensagens novas da conversa aberta,
  // para elas aparecerem sozinhas mesmo se o socket cair ou falhar.
  setInterval(pollNewMessages, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollNewMessages(); });
}
let pollBusy = false;
async function pollNewMessages() {
  if (!current || pollBusy || document.hidden) return;
  pollBusy = true;
  try {
    const q = current.type === 'channel' ? `channel_id=${current.id}` : `dm_id=${current.id}`;
    const { messages } = await api('/api/messages?' + q + '&limit=50');
    messages.forEach(m => addMessage(m));
  } catch {} finally { pollBusy = false; }
}
// PWA + notificações push — registra o service worker, instala o app e
// assina o push (Web Push/VAPID). Nada quebra se o navegador não suportar.
let deferredInstallPrompt = null;
let swRegistration = null;
function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - base64.length % 4) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64); const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function setupPush() {
  if (!swRegistration || !('PushManager' in window) || !('Notification' in window)) return;
  try {
    const st = await api('/api/push/status');
    if (!st.configured) { $('#pf-notif-msg').textContent = 'Notificações push não configuradas no servidor.'; return; }
    if (!st.enabled) return;
    if (Notification.permission === 'default') {
      // Pede a permissão ao entrar. Se o navegador não mostrar o pedido
      // sem um toque do usuário, o botão "Ativar notificações" fica visível.
      try { await Notification.requestPermission(); } catch {}
    }
    if (Notification.permission !== 'granted') {
      const b = $('#notif-btn'); if (b) b.classList.remove('hidden');
      if (Notification.permission === 'denied') $('#pf-notif-msg').textContent = 'Notificações bloqueadas no navegador. Permita nas configurações do site.';
      return;
    }
    const b = $('#notif-btn'); if (b) b.classList.add('hidden');
    let sub = await swRegistration.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await api('/api/push/vapid-key');
      sub = await swRegistration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    }
    await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub }) });
  } catch (e) { console.warn('push:', e.message); }
}
$('#notif-btn').onclick = async () => {
  try { await Notification.requestPermission(); } catch {}
  await setupPush();
  if (Notification.permission === 'granted') alert('Notificações ativadas neste aparelho.');
  else alert('Permita as notificações no navegador para receber os avisos.');
};
async function setupPWA() {
  if (!('serviceWorker' in navigator)) return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    setupPush();
  } catch (e) { console.warn('service worker:', e.message); }
}
// Botão de baixar/instalar: funciona já na tela de login, antes do login.
// (setupPWA só roda depois do login, por isso a instalação fica separada.)
function showInstallButtons() { ['#install-btn', '#download-btn'].forEach(s => { const b = $(s); if (b) b.classList.remove('hidden'); }); }
function hideInstallButtons() { ['#install-btn', '#download-btn'].forEach(s => { const b = $(s); if (b) b.classList.add('hidden'); }); }
function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferredInstallPrompt = e;
    showInstallButtons();
  });
  window.addEventListener('appinstalled', () => { hideInstallButtons(); deferredInstallPrompt = null; });
  // iPhone/Safari não tem beforeinstallprompt: mostra o botão com as instruções.
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (isIOS && !isStandalone) showInstallButtons();
  if (isStandalone) hideInstallButtons();
}
async function installApp() {
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIOS) { alert('Para instalar no iPhone:\n1. Toque no botão Compartilhar do Safari (quadrado com seta).\n2. Toque em "Adicionar à Tela de Início".\n3. Toque em "Adicionar".'); return; }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') hideInstallButtons();
    deferredInstallPrompt = null;
  } else {
    alert('Para instalar no Android:\n1. Abra o menu do Chrome (⋮).\n2. Toque em "Instalar aplicativo" ou "Adicionar à tela inicial".\nSe não aparecer, atualize o Chrome e tente de novo.');
  }
}
$('#install-btn').onclick = installApp;
$('#download-btn').onclick = installApp;
setupInstallPrompt();
// auth
function showAuth() { $('#auth-screen').classList.remove('hidden'); $('#app').classList.add('hidden'); }
async function boot() {
  try {
    await loadMe(); $('#auth-screen').classList.add('hidden'); $('#app').classList.remove('hidden'); await loadAll(); connectSocket(); setupPWA(); if (channels[0]) openChat('channel', channels[0].id);
    const gp = new URLSearchParams(location.search).get('google_photos');
    if (gp === 'connected') { history.replaceState(null, '', location.pathname); alert('Google Fotos conectado! Toque em "Google Fotos" no chat para escolher as fotos.'); }
    if (gp === 'error') { history.replaceState(null, '', location.pathname); alert('Não foi possível conectar o Google Fotos. Tente novamente.'); }
  }
  catch { showAuth(); }
}
$('#tab-login').onclick = () => { ['login', 'register', 'forgot'].forEach(t => { $('#tab-' + t).classList.toggle('active', t === 'login'); $('#' + t + '-form').classList.toggle('hidden', t !== 'login'); }); };
$('#tab-register').onclick = () => { ['login', 'register', 'forgot'].forEach(t => { $('#tab-' + t).classList.toggle('active', t === 'register'); $('#' + t + '-form').classList.toggle('hidden', t !== 'register'); }); };
$('#tab-forgot').onclick = () => { ['login', 'register', 'forgot'].forEach(t => { $('#tab-' + t).classList.toggle('active', t === 'forgot'); $('#' + t + '-form').classList.toggle('hidden', t !== 'forgot'); }); };
$('#login-form').onsubmit = async e => { e.preventDefault(); try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ login: $('#login-id').value, password: $('#login-pass').value }) }); boot(); } catch (err) { $('#login-err').textContent = err.message; } };
$('#register-form').onsubmit = async e => { e.preventDefault(); try { await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: $('#reg-name').value, username: $('#reg-user').value, password: $('#reg-pass').value }) }); boot(); } catch (err) { $('#reg-err').textContent = err.message; } };
$('#forgot-form').onsubmit = async e => { e.preventDefault(); try { const r = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email: $('#forgot-email').value }) }); $('#forgot-msg').textContent = (r.message || '') + (r.resetToken ? ' Token: ' + r.resetToken : ''); } catch (err) { $('#forgot-msg').textContent = err.message; } };
$('#reset-btn').onclick = async () => { try { await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token: $('#reset-token').value, newPassword: $('#reset-pass').value }) }); alert('Senha redefinida. Faça login.'); } catch (e) { $('#reset-err').textContent = e.message; } };
$('#change-pass-btn').onclick = async () => { try { await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ newPassword: $('#new-pass').value }) }); location.reload(); } catch (e) { $('#change-err').textContent = e.message; } };
$('#logout-btn').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.reload(); };
$('#theme-btn').onclick = async () => { const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; applyTheme(t); try { await api('/api/users/me', { method: 'PUT', body: JSON.stringify({ theme: t }) }); } catch {} };
$('#menu-btn').onclick = () => $('#sidebar').classList.toggle('open');
$('#profile-btn').onclick = () => { $('#pf-name').value = me.name; $('#pf-notif').checked = me.notification_push !== false; $('#pf-notif-msg').textContent = ''; $('#profile-modal').classList.remove('hidden'); };
$('#pf-notif').onchange = async () => {
  const on = $('#pf-notif').checked;
  try {
    await api('/api/users/me', { method: 'PUT', body: JSON.stringify({ notification_push: on }) });
    me.notification_push = on;
    if (on && swRegistration && 'PushManager' in window) {
      if (Notification.permission === 'default') await Notification.requestPermission();
      await setupPush();
      $('#pf-notif-msg').textContent = Notification.permission === 'granted' ? 'Notificações ativadas neste aparelho.' : 'Permita as notificações no navegador para receber os avisos.';
    } else if (!on) {
      const sub = await swRegistration?.pushManager.getSubscription();
      if (sub) { await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }); await sub.unsubscribe(); }
    }
  } catch (e) { $('#pf-notif-msg').textContent = e.message; }
};
$('#pf-close').onclick = () => $('#profile-modal').classList.add('hidden');
$('#pf-save').onclick = async () => {
  try {
    if ($('#pf-name').value) await api('/api/users/me', { method: 'PUT', body: JSON.stringify({ name: $('#pf-name').value, avatar: $('#pf-avatar').value || undefined, notification_push: $('#pf-notif').checked }) });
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
$('#preview-cancel').onclick = () => { pendingImage = null; pendingGoogleItems = []; $('#preview').classList.add('hidden'); $('#preview-video').classList.add('hidden'); $('#preview-video').removeAttribute('src'); $('#img-input').value = ''; };
// Google Fotos (Picker API): escolhe as fotos na UI do Google e importa.
function showGooglePreview(items) {
  const first = items[0];
  if (first.media_type === 'video') { $('#preview-video').src = first.path; $('#preview-video').classList.remove('hidden'); $('#preview-img').classList.add('hidden'); }
  else { $('#preview-img').src = first.path; $('#preview-img').classList.remove('hidden'); $('#preview-video').classList.add('hidden'); }
  $('#preview').classList.remove('hidden');
  if (items.length > 1) alert(items.length + ' fotos do Google Fotos prontas para enviar.');
}
async function startGooglePicker() {
  try {
    const { pickerUri, id } = await api('/api/google-photos/session', { method: 'POST' });
    const w = window.open(pickerUri, '_blank');
    if (!w) return alert('Permita pop-ups para abrir o Google Fotos.');
    const timer = setInterval(async () => {
      try {
        const s = await api('/api/google-photos/session/' + id);
        if (s.mediaItemsSet) {
          clearInterval(timer);
          const r = await api('/api/google-photos/import', { method: 'POST', body: JSON.stringify({ sessionId: id }) });
          pendingGoogleItems = r.items || [];
          showGooglePreview(pendingGoogleItems);
          if (r.skipped?.length) alert('Alguns itens não puderam ser importados: ' + r.skipped.join('; '));
        }
      } catch (e) { clearInterval(timer); alert(e.message); }
    }, 2000);
    setTimeout(() => clearInterval(timer), 10 * 60 * 1000);
  } catch (e) { alert(e.message); }
}
$('#gphotos-btn').onclick = async () => {
  try {
    const st = await api('/api/google-photos/status');
    if (!st.configured) return alert('Google Fotos não está configurado no servidor. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI e reinicie o TMX.');
    if (!st.connected) {
      const { url } = await api('/api/google-photos/auth-url');
      const popup = window.open(url, 'google-photos-auth', 'width=600,height=700');
      if (!popup) return alert('Permita pop-ups para conectar o Google Fotos.');
      const timer = setInterval(async () => {
        try {
          const s2 = await api('/api/google-photos/status');
          if (s2.connected) { clearInterval(timer); if (!popup.closed) popup.close(); alert('Google Fotos conectado! Escolha as fotos agora.'); startGooglePicker(); }
        } catch {}
      }, 2000);
      setTimeout(() => clearInterval(timer), 5 * 60 * 1000);
      return;
    }
    startGooglePicker();
  } catch (e) { alert(e.message); }
};
$('#msg-input').addEventListener('input', () => { if (socket && current) socket.emit('typing', current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id }); });
$('#composer').onsubmit = async e => {
  e.preventDefault(); if (!current) return alert('Escolha um canal ou conversa');
  const attachments = [];
  if (pendingImage) { const fd = new FormData(); fd.append('media', pendingImage); const r = await fetch('/api/uploads/image', { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) return alert(d.error); attachments.push({ path: d.path, media_type: d.media_type || null }); pendingImage = null; $('#preview').classList.add('hidden'); $('#preview-video').classList.add('hidden'); }
  for (const item of pendingGoogleItems) attachments.push({ path: item.path, media_type: item.media_type });
  pendingGoogleItems = [];
  const content = $('#msg-input').value; if (!content.trim() && attachments.length === 0) return;
  const identityId = $('#send-as')?.value ? +$('#send-as').value : null;
  const dest = current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id };
  try {
    if (attachments.length === 0) {
      await api('/api/messages', { method: 'POST', body: JSON.stringify({ ...dest, content, image_view_once: $('#view-once-check').checked, ...(identityId ? { identityId } : {}) }) });
    } else {
      for (let i = 0; i < attachments.length; i++) {
        await api('/api/messages', { method: 'POST', body: JSON.stringify({ ...dest, content: i === 0 ? content : '', image_path: attachments[i].path, media_type: attachments[i].media_type, image_view_once: $('#view-once-check').checked, ...(identityId ? { identityId } : {}) }) });
      }
    }
    $('#msg-input').value = ''; $('#view-once-check').checked = false;
  } catch (err) { alert(err.message); }
};
$('#search-btn').onclick = async () => { const q = $('#search-input').value; if (!q) return; const r = await api('/api/search?q=' + encodeURIComponent(q)); $('#search-results').innerHTML = `<b>Usuários:</b> ${r.users.map(u => esc(u.name)).join(', ') || '—'}<br><b>Canais:</b> ${r.channels.map(c => esc(c.name)).join(', ') || '—'}<br><b>Mensagens:</b> ${r.messages.map(m => esc(m.content.slice(0, 60))).join('<br>') || '—'}`; };
$('#new-dm-btn').onclick = async () => { const u = prompt('Nome de usuário para conversar:'); if (!u) return; const target = users.find(x => x.username === u); if (!target) return alert('Usuário não encontrado'); const { dm } = await api('/api/dms', { method: 'POST', body: JSON.stringify({ user_id: target.id }) }); await loadAll(); openChat('dm', dm.id); };
boot();
