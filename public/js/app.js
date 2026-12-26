// TMX — frontend vanilla (sem build)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null, socket = null, channels = [], dms = [], users = [], identities = [], current = null, pendingImage = null, pendingFile = null, pendingShared = null, pendingGoogleItems = [], unread = {};
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Erro ' + r.status);
  return data;
}
function applyTheme(t) { document.documentElement.setAttribute('data-theme', t || 'dark'); }
// Sistema de temas: cada pessoa escolhe o tema do seu TMX (Meu perfil →
// 🎨 Tema). Fica salvo neste aparelho.
const TMX_THEMES = {
  'Roxo': { '--bg': '#0a0a14', '--bg2': '#171226', '--card': '#171226', '--text': '#f3efff', '--muted': '#a89ec7', '--accent': '#7c3aed', '--accent2': '#9333ea', '--border': '#2e2350', '--msg': '#241b3a' },
  'Azul': { '--bg': '#0a0f1e', '--bg2': '#12203d', '--card': '#12203d', '--text': '#eef4ff', '--muted': '#9db4d8', '--accent': '#2563eb', '--accent2': '#3b82f6', '--border': '#1e3a5f', '--msg': '#16294d' },
  'Verde': { '--bg': '#07130d', '--bg2': '#0f2418', '--card': '#0f2418', '--text': '#ecfdf3', '--muted': '#9fc7ae', '--accent': '#16a34a', '--accent2': '#22c55e', '--border': '#1c4630', '--msg': '#14301f' },
  'Vermelho': { '--bg': '#160a0a', '--bg2': '#2a1212', '--card': '#2a1212', '--text': '#fff1f1', '--muted': '#d8a7a7', '--accent': '#dc2626', '--accent2': '#ef4444', '--border': '#4d1f1f', '--msg': '#381818' },
  'Rosa': { '--bg': '#170a14', '--bg2': '#2b1224', '--card': '#2b1224', '--text': '#fff0f7', '--muted': '#d8a7c4', '--accent': '#db2777', '--accent2': '#ec4899', '--border': '#4d2040', '--msg': '#3a1830' },
  'Laranja': { '--bg': '#170f07', '--bg2': '#2b1c0e', '--card': '#2b1c0e', '--text': '#fff7ed', '--muted': '#d8bfa7', '--accent': '#ea580c', '--accent2': '#f97316', '--border': '#4d3016', '--msg': '#3a2412' },
  'Preto': { '--bg': '#000000', '--bg2': '#111111', '--card': '#111111', '--text': '#fafafa', '--muted': '#a3a3a3', '--accent': '#525252', '--accent2': '#737373', '--border': '#262626', '--msg': '#1a1a1a' },
  'Claro': { '--bg': '#f4f4f8', '--bg2': '#ffffff', '--card': '#ffffff', '--text': '#171226', '--muted': '#5b5470', '--accent': '#7c3aed', '--accent2': '#9333ea', '--border': '#ddd6f3', '--msg': '#ece7fa' },
};
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
  r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}
function customThemeVars(accent, bg) {
  const n = parseInt(bg.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  const dir = lum > 0.5 ? -1 : 1;
  return {
    '--bg': bg, '--bg2': shade(bg, 14 * dir), '--card': shade(bg, 14 * dir),
    '--text': lum > 0.5 ? '#171226' : '#f5f5fa', '--muted': lum > 0.5 ? '#5b5470' : '#a8a8b8',
    '--accent': accent, '--accent2': shade(accent, 24), '--border': shade(bg, 34 * dir), '--msg': shade(bg, 24 * dir),
  };
}
function applyThemeVars(vars) {
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && vars['--accent']) meta.setAttribute('content', vars['--accent']);
}
function setThemeChoice(name, vars) {
  applyThemeVars(vars);
  try { localStorage.setItem('tmx-theme-choice', JSON.stringify({ name, vars })); } catch {}
  document.querySelectorAll('#pf-themes button').forEach(b => b.style.outline = b.dataset.theme === name ? '2px solid #fff' : '');
}
function restoreThemeChoice() {
  try {
    const saved = JSON.parse(localStorage.getItem('tmx-theme-choice') || 'null');
    if (saved && saved.vars) applyThemeVars(saved.vars);
  } catch {}
}
restoreThemeChoice();
function renderThemeButtons() {
  const box = $('#pf-themes'); if (!box) return;
  let currentName = '';
  try { currentName = (JSON.parse(localStorage.getItem('tmx-theme-choice') || 'null') || {}).name || 'Roxo'; } catch {}
  box.innerHTML = '';
  for (const [name, vars] of Object.entries(TMX_THEMES)) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.theme = name;
    b.innerHTML = '<span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:' + vars['--accent'] + ';margin-right:6px;vertical-align:-1px"></span>' + name;
    b.style.background = vars['--msg']; b.style.color = vars['--text'];
    if (name === currentName) b.style.outline = '2px solid #fff';
    b.onclick = () => { setThemeChoice(name, vars); $('#pf-theme-msg').textContent = 'Tema ' + name + ' aplicado.'; };
    box.appendChild(b);
  }
}
async function loadMe() {
  const { user } = await api('/api/auth/me'); me = user; applyTheme(user.theme);
  $('#me-name').textContent = '— ' + user.name;
  $('#admin-btn').classList.toggle('hidden', user.role !== 'admin');
  if (user.must_change_password) { $('#app').classList.add('hidden'); $('#must-change').classList.remove('hidden'); }
  // Arquivo compartilhado de outro app (ex.: WhatsApp) pode já ter chegado
  // ou chegar logo depois de abrir — confere agora e mais duas vezes.
  checkShared(); setTimeout(checkShared, 1500); setTimeout(checkShared, 4000);
  resumeLocationShare();
  ensureAlwaysLocation();
}
async function loadIdentities() {
  if (!me || me.role !== 'admin') return;
  try {
    const r = await api('/api/admin/identities'); identities = r.identities || [];
    const sel = $('#send-as');
    // O nome escolhido fica até o admin trocar: guarda a seleção antes de
    // remontar a lista (a lista é recarregada quando alguém entra/sai).
    let prev = sel.value;
    try { if (!prev) prev = localStorage.getItem('tmx-send-as') || ''; } catch {}
    sel.innerHTML = '<option value="">Enviar como eu</option>' + identities.map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
    sel.value = identities.some(i => String(i.id) === String(prev)) ? prev : '';
    updatePlusDot();
    sel.classList.remove('hidden');
    const pickItem = $('#loc-pick-item'); if (pickItem) pickItem.classList.remove('hidden');
  } catch {}
}
// Lembra o nome escolhido mesmo fechando e abrindo o app.
$('#send-as').addEventListener('change', e => { try { localStorage.setItem('tmx-send-as', e.target.value); } catch {} updatePlusDot(); });
// Botão + do compositor: abre/fecha o menu com áudio, foto/vídeo, arquivo e
// o "Enviar como" (admin), liberando espaço pro campo de digitar. O pontinho
// amarelo no + avisa que está enviando como um nome cadastrado.
function updatePlusDot() { const b = $('#plus-btn'); if (b) b.classList.toggle('has-identity', !!($('#send-as') && $('#send-as').value)); }
function closeComposerMenu() { $('#composer-menu').classList.add('hidden'); $('#plus-btn').textContent = '➕'; }
$('#plus-btn').onclick = () => {
  const menu = $('#composer-menu');
  const opening = menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !opening);
  $('#plus-btn').textContent = opening ? '✖️' : '➕';
};
['mic-btn', 'img-btn', 'file-btn', 'loc-btn', 'loc-pick-btn'].forEach(id => document.getElementById(id).addEventListener('click', closeComposerMenu));
document.addEventListener('click', e => {
  const menu = $('#composer-menu');
  if (!menu.classList.contains('hidden') && !menu.contains(e.target) && e.target.id !== 'plus-btn') closeComposerMenu();
});
async function loadAll() {
  const ch = await api('/api/channels'); channels = ch.channels;
  const dm = await api('/api/dms'); dms = dm.dms;
  const us = await api('/api/users'); users = us.users;
  await loadIdentities();
  // Selo de não lidas vem do servidor (não some ao fechar e abrir o app).
  unread = {};
  for (const c of channels) if (c.unread) unread['c' + c.id] = c.unread;
  for (const d of dms) if (d.unread) unread['d' + d.id] = d.unread;
  // A conversa aberta não conta como não lida.
  if (current) unread[(current.type === 'channel' ? 'c' : 'd') + current.id] = 0;
  renderSidebar(); renderUsers();
}
function unreadBadge(n) { return n ? ` <span class="unread-badge">${n > 99 ? '99+' : n}</span>` : ''; }
function renderSidebar() {
  $('#channel-list').innerHTML = channels.map(c => `<div data-id="${c.id}" data-type="channel" class="${current?.type === 'channel' && current.id === c.id ? 'active' : ''}"># ${esc(c.name)}${unreadBadge(unread['c' + c.id])}</div>`).join('') || '<p class="muted">Nenhum canal</p>';
  $('#dm-list').innerHTML = dms.map(d => `<div data-id="${d.id}" data-type="dm" class="${current?.type === 'dm' && current.id === d.id ? 'active' : ''}">${d.other.online ? '🟢' : '⚫'} ${me?.role === 'admin' ? esc(d.other.name) : 'Conversa privada'}${unreadBadge(unread['d' + d.id])}</div>`).join('') || '<p class="muted">Sem conversas</p>';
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
// Arquivo na conversa: cartão com ícone, nome original, tamanho e Baixar
// (todo mundo da conversa pode baixar, com o nome original do arquivo).
function fmtSize(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
}
function fileIcon(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return '📕';
  if (['doc', 'docx', 'odt', 'rtf', 'txt'].includes(ext)) return '📝';
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return '📊';
  if (['ppt', 'pptx', 'odp'].includes(ext)) return '📽️';
  if (['zip', 'rar', '7z'].includes(ext)) return '🗜️';
  if (ext === 'epub') return '📚';
  if (['mp3', 'ogg', 'opus', 'm4a', 'wav', 'aac'].includes(ext)) return '🎤';
  return '📄';
}
function fileCardHtml(m) {
  const name = m.file_name || (m.image_path || '').split('/').pop() || 'arquivo';
  return `<div class="file-card"><span class="fc-icon">${fileIcon(name)}</span><div class="fc-info"><div class="fc-name">${esc(name)}</div><div class="fc-size">${esc(fmtSize(m.file_size))}</div></div><a class="fc-dl" href="${esc(m.image_path)}?name=${encodeURIComponent(name)}" download="${esc(name)}">⬇️ Baixar</a></div>`;
}
// Cartão de localização ao vivo: posição atualiza sozinha enquanto a pessoa
// compartilha (1 hora ou até parar). Tocar abre no mapa.
function locationCardHtml(m) {
  const ended = !m.location_ends_at || new Date(m.location_ends_at) <= new Date();
  const updated = m.location_updated_at ? new Date(m.location_updated_at).toLocaleTimeString('pt-BR') : '';
  const mapUrl = `https://www.google.com/maps?q=${m.lat},${m.lng}`;
  const mine = me && m.user_id === me.id;
  return `<div class="loc-card" data-loc="${m.id}"><div class="loc-title">📍 ${ended ? 'Localização encerrada' : '<span class="loc-live">●</span> Localização ao vivo'}</div><div class="loc-coords">${Number(m.lat).toFixed(5)}, ${Number(m.lng).toFixed(5)}</div><div class="loc-updated muted">${ended ? 'Última posição' : 'Atualizado'} às ${updated}</div><a class="loc-map" href="${mapUrl}" target="_blank" rel="noopener">🗺️ Abrir no mapa</a>${mine && !ended ? `<button type="button" class="loc-stop" data-loc-stop="${m.id}">Parar de compartilhar</button>` : ''}</div>`;
}
function addMessage(m, scroll = true) {
  if (document.querySelector(`.msg[data-id="${m.id}"]`)) return;
  // Som: toca quando chega mensagem de outra pessoa numa conversa que não
  // estou vendo (a que estou vendo já aparece na tela). Não toca com o app
  // em segundo plano — aí a notificação push já avisa.
  const isCurrent = current && ((m.channel_id && current.type === 'channel' && current.id === m.channel_id) || (m.dm_id && current.type === 'dm' && current.id === m.dm_id));
  if (!isCurrent && m.user_id !== me.id && !document.hidden) playNewMessageSound();
  if (current && ((m.channel_id && !(current.type === 'channel' && current.id === m.channel_id)) || (m.dm_id && !(current.type === 'dm' && current.id === m.dm_id)))) {
    if (m.channel_id) unread['c' + m.channel_id] = (unread['c' + m.channel_id] || 0) + 1;
    if (m.dm_id) unread['d' + m.dm_id] = (unread['d' + m.dm_id] || 0) + 1;
    renderSidebar(); return;
  }
  if (!current) return;
  const div = document.createElement('div'); div.className = 'msg' + (m.user_id === me.id ? ' mine' : ''); div.dataset.id = m.id;
  const isVideo = m.media_type === 'video';
  const isAudio = m.media_type === 'audio';
  const isFile = m.media_type === 'file';
  const filename = m.image_path ? m.image_path.split('/').pop() : '';
  const dlBtn = (m.image_path && me.role === 'admin' && !isFile) ? ` <a class="dl" href="/api/uploads/download/${esc(filename)}" download>⬇️ Baixar ${isVideo ? 'vídeo' : isAudio ? 'áudio' : 'foto'}</a>` : '';
  let img = '';
  if (m.media_type === 'location') {
    img = locationCardHtml(m);
  } else if (m.image_path) {
    if (isFile) {
      img = fileCardHtml(m);
    } else if (isAudio) {
      img = `<audio src="${esc(m.image_path)}" controls preload="metadata"></audio>` + dlBtn;
    } else {
      const mediaTag = isVideo
        ? `<video src="${esc(m.image_path)}" controls preload="metadata"></video>`
        : `<img src="${esc(m.image_path)}">`;
      if (m.image_view_once && me.role !== 'admin' && m.user_id !== me.id && (m.viewed_by || []).includes(me.id)) img = `<p>🔒 Mídia de visualização única já vista</p>`;
      else if (m.image_view_once && m.user_id !== me.id) img = `<div class="view-once-box" data-viewonce="${m.id}"><p>👁️ Visualização única — toque para ver</p></div>`;
      else img = mediaTag;
      img += dlBtn;
    }
  }
  const who = m.isIdentity
    ? `<span class="identity-badge" style="background:${esc(m.identityColor || '#7c3aed')}">${esc(m.name || m.username)}</span>`
    : (current?.type === 'dm' && me.role !== 'admin' ? (m.user_id === me.id ? 'Você' : 'Conversa privada') : `<span style="color:${esc(m.color || '#fff')};font-weight:700">${esc(m.name || m.username)}</span>`);
  const canEdit = m.user_id === me.id || me.role === 'admin';
  div.innerHTML = `<div class="meta">${who} <span class="time">${new Date(m.created_at).toLocaleString('pt-BR')}</span>${m.edited_at ? editedTagHtml(m.id) : ''}<span class="reply-btn" data-reply="${m.id}">↩️ Responder</span><span class="react-btn" data-react="${m.id}" title="Reagir">😊</span>${canEdit ? `<span class="edit-btn" data-edit="${m.id}">✏️ Editar</span>` : ''}${me.role === 'admin' ? `<span class="del" data-del="${m.id}">🗑️ excluir</span><span class="seen-btn" data-seen="${m.id}" title="Ver quem visualizou">👁️</span>` : ''}</div>${replyQuoteHtml(m)}<div class="msg-content">${esc(m.content).replace(/@(\w+)/g, '<b>@$1</b>')}</div>${img}<div class="reactions"></div>`;
  $('#messages').appendChild(div);
  renderReactions(div, m);
  bindEditsTag(div, m.id);
  div.querySelector('[data-reply]')?.addEventListener('click', () => startReply(m));
  div.querySelector('.quote')?.addEventListener('click', () => { const orig = m.reply_to && document.querySelector(`.msg[data-id="${m.reply_to.id}"]`); if (orig) orig.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  div.querySelector('[data-del]')?.addEventListener('click', async () => { if (confirm('Excluir esta mensagem?')) { try { await api('/api/messages/' + m.id, { method: 'DELETE' }); div.remove(); } catch (e) { alert(e.message); } } });
  // Só o admin vê quem visualizou: toca no 👁️ e mostra a lista abaixo da mensagem.
  div.querySelector('[data-seen]')?.addEventListener('click', async () => {
    let list = div.querySelector('.seen-list');
    if (list) { list.classList.toggle('hidden'); return; }
    list = document.createElement('div');
    list.className = 'seen-list';
    list.innerHTML = '<p class="muted">Carregando…</p>';
    div.appendChild(list);
    try {
      const r = await api('/api/messages/' + m.id + '/reads');
      list.innerHTML = r.reads.length
        ? '<b>Visualizado por:</b><br>' + r.reads.map(u => `<span style="color:${esc(u.color || '#fff')};font-weight:700">${esc(u.name)}</span> <span class="muted">${new Date(u.read_at).toLocaleString('pt-BR')}</span>`).join('<br>')
        : 'Ninguém visualizou ainda.';
    } catch (e) { list.innerHTML = 'Não consegui carregar.'; }
  });
  div.querySelector('[data-viewonce]')?.addEventListener('click', async (e) => {
    try {
      await api('/api/messages/' + m.id + '/view-once', { method: 'POST' });
      const box = div.querySelector('[data-viewonce]');
      const isVideo = m.media_type === 'video';
      if (box) box.outerHTML = isVideo ? `<video src="${esc(m.image_path)}" controls autoplay></video>` : `<img src="${esc(m.image_path)}">`;
    } catch (err) { alert(err.message); }
  });
  div.querySelector('[data-react]')?.addEventListener('click', () => toggleReactPicker(div, m));
  div.querySelector('[data-edit]')?.addEventListener('click', () => startEdit(div, m));
  if (scroll) scrollBottom();
}
// Histórico de edição (só admin): a tag "editada" é clicável e mostra o que
// a mensagem era antes de cada edição, com quem editou e quando.
function editedTagHtml(messageId) {
  return me.role === 'admin'
    ? ` <span class="edited-tag clickable" data-edits="${messageId}" title="Ver o que era antes">editada</span>`
    : ' <span class="edited-tag">editada</span>';
}
function bindEditsTag(div, messageId) {
  div.querySelector('[data-edits]')?.addEventListener('click', async () => {
    let list = div.querySelector('.edits-list');
    if (list) { list.classList.toggle('hidden'); return; }
    list = document.createElement('div');
    list.className = 'edits-list';
    list.innerHTML = '<p class="muted">Carregando…</p>';
    div.appendChild(list);
    try {
      const r = await api('/api/messages/' + messageId + '/edits');
      list.innerHTML = r.edits.length
        ? '<b>Antes de editar:</b><br>' + r.edits.map(e => `<span class="muted">${new Date(e.edited_at).toLocaleString('pt-BR')} — ${esc(e.editor_name)}</span><br>${esc(e.old_content)}`).join('<br><br>')
        : 'Nenhuma versão anterior registrada.';
    } catch (e) { list.innerHTML = 'Não consegui carregar.'; }
  });
}
// Reações: mostra os emojis com os nomes de quem reagiu. Tocar num chip
// reage (ou tira) com aquele emoji; o botão 😊 abre o seletor de emojis.
const REACT_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥', '👏'];
function myReactKey() {
  if (me?.role === 'admin') { const sel = $('#send-as')?.value; if (sel) return 'i' + sel; }
  return 'u' + (me?.id || 0);
}
function renderReactions(div, m) {
  const box = div.querySelector('.reactions');
  if (!box) return;
  const list = m.reactions || [];
  if (!list.length) { box.innerHTML = ''; return; }
  const mine = myReactKey();
  box.innerHTML = list.map(g => {
    const names = g.reactors.map(r => r.name);
    const shown = names.length > 5 ? names.slice(0, 5).join(', ') + ` +${names.length - 5}` : names.join(', ');
    const isMine = g.reactors.some(r => r.key === mine);
    return `<span class="react-chip${isMine ? ' mine' : ''}" data-emoji="${esc(g.emoji)}" title="${esc(shown)}">${esc(g.emoji)} <span class="react-names">${esc(shown)}</span></span>`;
  }).join('');
  box.querySelectorAll('.react-chip').forEach(ch => ch.onclick = () => sendReaction(m.id, ch.dataset.emoji));
}
async function sendReaction(messageId, emoji) {
  try {
    const body = { emoji };
    if (me?.role === 'admin') { const sel = $('#send-as')?.value; if (sel) body.identityId = +sel; }
    const r = await api('/api/messages/' + messageId + '/reactions', { method: 'POST', body: JSON.stringify(body) });
    const div = document.querySelector(`.msg[data-id="${messageId}"]`);
    if (div) renderReactions(div, { reactions: r.reactions });
  } catch (e) { alert(e.message); }
}
function toggleReactPicker(div, m) {
  let picker = div.querySelector('.react-picker');
  if (picker) { picker.remove(); return; }
  picker = document.createElement('div');
  picker.className = 'react-picker';
  const asName = (me?.role === 'admin' && $('#send-as')?.value) ? (identities.find(i => i.id === +$('#send-as').value)?.name || '') : '';
  picker.innerHTML = (asName ? `<div class="muted">Reagindo como: <b>${esc(asName)}</b></div>` : '') + REACT_EMOJIS.map(e => `<span class="react-opt" data-emoji="${e}">${e}</span>`).join('');
  div.appendChild(picker);
  picker.querySelectorAll('.react-opt').forEach(el => el.onclick = () => { sendReaction(m.id, el.dataset.emoji); picker.remove(); });
}
// Editar mensagem: troca o texto por um campo editável na própria mensagem.
function startEdit(div, m) {
  if (div.querySelector('.edit-box')) return;
  const contentDiv = div.querySelector('.msg-content');
  if (!contentDiv) return;
  const ta = document.createElement('textarea');
  ta.className = 'edit-box';
  ta.value = m.content || '';
  const row = document.createElement('div');
  row.className = 'edit-actions';
  const saveBtn = document.createElement('button');
  saveBtn.textContent = 'Salvar';
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancelar';
  row.appendChild(saveBtn);
  row.appendChild(cancelBtn);
  contentDiv.replaceWith(ta);
  ta.after(row);
  ta.focus();
  cancelBtn.onclick = () => { row.remove(); ta.replaceWith(contentDiv); };
  saveBtn.onclick = async () => {
    const text = ta.value;
    if (!text.trim()) return alert('Mensagem vazia');
    try {
      const r = await api('/api/messages/' + m.id, { method: 'PUT', body: JSON.stringify({ content: text }) });
      m.content = r.message.content;
      m.edited_at = r.message.edited_at;
      contentDiv.innerHTML = esc(m.content).replace(/@(\w+)/g, '<b>@$1</b>');
      row.remove();
      ta.replaceWith(contentDiv);
      if (!div.querySelector('.edited-tag')) {
        const timeEl = div.querySelector('.time');
        if (timeEl) { timeEl.insertAdjacentHTML('afterend', editedTagHtml(m.id)); bindEditsTag(div, m.id); }
      }
    } catch (e) { alert(e.message); }
  };
}
// Som de mensagem nova: dois tons curtos gerados no aparelho (sem arquivo).
let audioCtx = null;
function soundEnabled() { try { return localStorage.getItem('tmx-sound') !== '0'; } catch { return true; } }
function playNewMessageSound() {
  try {
    if (!soundEnabled()) return;
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    [[880, 0], [1318.5, 0.09]].forEach(([freq, delay]) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(0.15, t + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.12);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t + delay); o.stop(t + delay + 0.14);
    });
  } catch {}
}
// Mensagem de voz: grava com o microfone e envia como áudio.
let mediaRecorder = null, audioChunks = [], pendingAudio = null, recStart = 0, recTimer = null;
function fmtRecTime(ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
async function toggleRecording() {
  if (mediaRecorder && mediaRecorder.state === 'recording') { stopRecording(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '');
    mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    audioChunks = [];
    mediaRecorder.ondataavailable = e => { if (e.data.size) audioChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      clearInterval(recTimer);
      const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      pendingAudio = blob;
      const bar = $('#audio-bar');
      const url = URL.createObjectURL(blob);
      bar.innerHTML = `<audio src="${url}" controls></audio><button type="button" id="audio-send">Enviar áudio</button><button type="button" id="audio-cancel">Cancelar</button>`;
      bar.classList.remove('hidden');
      $('#audio-send').onclick = () => { $('#composer').requestSubmit(); };
      $('#audio-cancel').onclick = () => { pendingAudio = null; bar.classList.add('hidden'); bar.innerHTML = ''; if (url.startsWith('blob:')) URL.revokeObjectURL(url); };
      $('#mic-btn').textContent = '🎤';
      $('#mic-btn').classList.remove('recording');
    };
    mediaRecorder.start();
    recStart = Date.now();
    $('#mic-btn').textContent = '⏹️';
    $('#mic-btn').classList.add('recording');
    const bar = $('#audio-bar');
    bar.innerHTML = `<span class="rec-dot">🔴</span> Gravando <b id="rec-time">0:00</b> — toque em ⏹️ para parar`;
    bar.classList.remove('hidden');
    recTimer = setInterval(() => { const el = $('#rec-time'); if (el) el.textContent = fmtRecTime(Date.now() - recStart); }, 500);
  } catch (e) { alert('Não consegui acessar o microfone. Permita o acesso nas configurações do navegador.'); }
}
function stopRecording() { if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop(); }
// Aviso de print: o APK (Android 14+) dispara 'tmx-screenshot' quando tiram
// print da tela; no computador, a tecla PrintScreen também avisa. Quem
// recebe o alerta é o administrador — quem tirou o print não vê nada.
function reportScreenshot() {
  if (!me) return;
  const body = current ? (current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id }) : {};
  fetch('/api/alerts/screenshot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
}
window.addEventListener('tmx-screenshot', reportScreenshot);
document.addEventListener('keyup', (e) => { if (e.key === 'PrintScreen') reportScreenshot(); });
// Arquivo compartilhado de outro app (ex.: áudio do WhatsApp → TMX): o APK
// já enviou o arquivo pro servidor e avisa aqui; ele fica pronto pra enviar
// na conversa que a pessoa escolher, tocando em Enviar.
function checkShared() {
  try {
    let d = window.__tmxShared || null;
    if (!d && window.TmxShare && TmxShare.getShared) { const raw = TmxShare.getShared(); if (raw) d = JSON.parse(raw); }
    if (!d) return;
    window.__tmxShared = null;
    if (d.error) { alert(d.error); return; }
    pendingShared = d;
    const bar = $('#file-bar');
    const label = d.file_name || d.shared_name || (d.media_type === 'audio' ? 'Áudio compartilhado' : 'Arquivo compartilhado');
    bar.innerHTML = `<span class="fb-name">📎 <b>${esc(label)}</b> <span class="muted">pronto pra enviar — escolha a conversa e toque em Enviar</span></span><button type="button" id="file-cancel">Cancelar</button>`;
    bar.classList.remove('hidden');
    $('#file-cancel').onclick = () => { pendingShared = null; bar.classList.add('hidden'); bar.innerHTML = ''; };
  } catch (e) {}
}
window.addEventListener('tmx-shared', checkShared);
// Localização ao vivo: tocar em 📍 no menu do + compartilha a própria
// posição nesta conversa por 1 hora (o celular pede permissão). A posição
// atualiza sozinha; dá pra parar no botão do cartão. Se fechar e abrir o
// app dentro da hora, o compartilhamento continua.
let locWatchId = null, locMessageId = null, locLastSent = 0, locEndsAt = null;
function locSendUpdate(lat, lng) {
  const now = Date.now();
  if (now - locLastSent < 8000) return;
  locLastSent = now;
  api(`/api/messages/${locMessageId}/location`, { method: 'POST', body: JSON.stringify({ lat, lng }) })
    .catch(() => stopLocationShare(false));
}
function locStartWatch() {
  // No APK, quem mantém a posição atualizando em segundo plano (app
  // minimizado, tela apagada) é o serviço nativo, com notificação visível.
  if (window.TmxLocation && TmxLocation.start) {
    try { TmxLocation.start(locMessageId, new Date(locEndsAt).getTime()); return; } catch (e) {}
  }
  if (!navigator.geolocation) return;
  locWatchId = navigator.geolocation.watchPosition(
    pos => locSendUpdate(pos.coords.latitude, pos.coords.longitude),
    () => {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
function stopLocationShare(notifyServer = true) {
  if (locWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(locWatchId);
  locWatchId = null;
  if (window.TmxLocation && TmxLocation.stop) { try { TmxLocation.stop(); } catch (e) {} }
  const id = locMessageId; locMessageId = null;
  try { localStorage.removeItem('tmx-loc-share'); } catch {}
  if (notifyServer && id) api(`/api/messages/${id}/location/stop`, { method: 'POST', body: '{}' }).catch(() => {});
}
$('#loc-btn').onclick = () => {
  if (!current) { alert('Escolha uma conversa primeiro.'); return; }
  if (locMessageId) { alert('Você já está compartilhando sua localização. Para parar, toque em "Parar de compartilhar" no cartão.'); return; }
  if (!navigator.geolocation) { alert('Este aparelho não tem localização disponível.'); return; }
  navigator.geolocation.getCurrentPosition(async pos => {
    try {
      const body = { lat: pos.coords.latitude, lng: pos.coords.longitude, identityId: $('#send-as').value || undefined };
      if (current.type === 'channel') body.channel_id = current.id; else body.dm_id = current.id;
      const r = await api('/api/messages/location', { method: 'POST', body: JSON.stringify(body) });
      locMessageId = r.message.id; locLastSent = Date.now(); locEndsAt = r.message.location_ends_at;
      try { localStorage.setItem('tmx-loc-share', JSON.stringify({ id: locMessageId, endsAt: r.message.location_ends_at })); } catch {}
      addMessage(r.message);
      locStartWatch();
      alert('📍 Compartilhando sua localização ao vivo nesta conversa por 1 hora, mesmo com o app minimizado. Fica uma notificação visível enquanto compartilha. Pra parar antes, toque em "Parar" na notificação ou em "Parar de compartilhar" no cartão.');
    } catch (e) { alert(e.message); }
  }, err => {
    alert(err.code === 1
      ? 'Permissão de localização negada. Permita em Configurações → Apps → TMX → Permissões → Localização e tente de novo.'
      : 'Não consegui pegar sua localização. Confira se o GPS/localização do celular está ligado.');
  }, { enableHighAccuracy: true, timeout: 20000 });
};
// Admin: enviar localização escolhida no mapa, com o nome de alguém,
// como se a pessoa estivesse naquele lugar.
let locPickMap = null, locPickMarker = null, locPickPoint = null;
function setLocPickPoint(lat, lng) {
  locPickPoint = { lat, lng };
  if (locPickMarker) locPickMarker.setLatLng([lat, lng]);
  else if (locPickMap) locPickMarker = L.marker([lat, lng]).addTo(locPickMap);
  $('#loc-pick-coords').textContent = '📍 Ponto marcado: ' + lat.toFixed(6) + ', ' + lng.toFixed(6);
}
$('#loc-pick-btn').onclick = () => {
  if (!current) { alert('Escolha uma conversa primeiro.'); return; }
  const sel = $('#loc-pick-name');
  sel.innerHTML = '<option value="">Enviar como eu</option>' + identities.map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
  sel.value = $('#send-as').value || '';
  $('#loc-pick-msg').textContent = '';
  $('#loc-pick-modal').classList.remove('hidden');
  setTimeout(() => {
    if (!locPickMap && window.L) {
      locPickMap = L.map('loc-pick-map').setView([-1.3619, -48.3436], 13);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(locPickMap);
      locPickMap.on('click', e => setLocPickPoint(e.latlng.lat, e.latlng.lng));
    }
    if (locPickMap) locPickMap.invalidateSize();
  }, 60);
};
$('#loc-pick-search-btn').onclick = async () => {
  const q = $('#loc-pick-search').value.trim();
  if (!q) return;
  $('#loc-pick-msg').textContent = 'Buscando…';
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q));
    const d = await r.json();
    if (!d.length) { $('#loc-pick-msg').textContent = 'Lugar não encontrado. Tente com a cidade junto ou toque no mapa.'; return; }
    const lat = parseFloat(d[0].lat), lng = parseFloat(d[0].lon);
    if (locPickMap) locPickMap.setView([lat, lng], 16);
    setLocPickPoint(lat, lng);
    $('#loc-pick-msg').textContent = d[0].display_name;
  } catch { $('#loc-pick-msg').textContent = 'Não consegui buscar agora. Toque no mapa pra marcar.'; }
};
$('#loc-pick-close').onclick = () => $('#loc-pick-modal').classList.add('hidden');
$('#loc-pick-send').onclick = async () => {
  if (!locPickPoint) { $('#loc-pick-msg').textContent = 'Marque um ponto no mapa primeiro.'; return; }
  try {
    const body = { lat: locPickPoint.lat, lng: locPickPoint.lng, identityId: $('#loc-pick-name').value || undefined };
    if (current.type === 'channel') body.channel_id = current.id; else body.dm_id = current.id;
    const r = await api('/api/messages/location', { method: 'POST', body: JSON.stringify(body) });
    addMessage(r.message);
    $('#loc-pick-modal').classList.add('hidden');
  } catch (e) { $('#loc-pick-msg').textContent = e.message; }
};
document.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('[data-loc-stop]');
  if (btn && +btn.dataset.locStop === locMessageId) stopLocationShare(true);
  else if (btn) api(`/api/messages/${btn.dataset.locStop}/location/stop`, { method: 'POST', body: '{}' }).catch(err => alert(err.message));
});
// Retoma o compartilhamento se o app foi fechado e reaberto dentro da hora.
function resumeLocationShare() {
  try {
    const saved = JSON.parse(localStorage.getItem('tmx-loc-share') || 'null');
    if (!saved || locMessageId) return;
    if (new Date(saved.endsAt) <= new Date()) { localStorage.removeItem('tmx-loc-share'); return; }
    locMessageId = saved.id; locEndsAt = saved.endsAt;
    locStartWatch();
  } catch {}
}
// Aviso na tela para o admin quando alguém tira print.
function showScreenshotToast(text) {
  const div = document.createElement('div');
  div.textContent = text;
  div.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9999;background:#7c3aed;color:#fff;padding:12px 18px;border-radius:12px;font-weight:600;box-shadow:0 6px 24px rgba(0,0,0,.45);max-width:92vw;text-align:center';
  document.body.appendChild(div);
  setTimeout(() => div.remove(), 8000);
}
function connectSocket() {
  socket = io();
  // Ao (re)conectar, entra de novo na conversa aberta — sem isso, depois de
  // uma queda de rede o socket voltava sem estar na sala e nada mais chegava.
  socket.on('connect', () => { if (current) socket.emit('join', current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id }); if (document.hidden) socket.emit('away'); });
  socket.on('message', m => addMessage(m));
  socket.on('message_deleted', d => document.querySelector(`.msg[data-id="${d.id}"]`)?.remove());
  // Reação de outra pessoa: atualiza os emojis da mensagem na tela.
  socket.on('reaction', d => {
    const div = document.querySelector(`.msg[data-id="${d.message_id}"]`);
    if (div) renderReactions(div, { reactions: d.reactions });
  });
  // Mensagem editada: atualiza o texto e marca "editada" (se não estou
  // editando ela agora — aí não mexe no campo aberto).
  socket.on('message_updated', m => {
    const div = document.querySelector(`.msg[data-id="${m.id}"]`);
    if (!div || div.querySelector('.edit-box')) return;
    const contentDiv = div.querySelector('.msg-content');
    if (contentDiv) contentDiv.innerHTML = esc(m.content).replace(/@(\w+)/g, '<b>@$1</b>');
    if (m.edited_at && !div.querySelector('.edited-tag')) {
      const timeEl = div.querySelector('.time');
      if (timeEl) { timeEl.insertAdjacentHTML('afterend', editedTagHtml(m.id)); bindEditsTag(div, m.id); }
    }
  });
  socket.on('presence', () => loadAll().catch(() => {}));
  socket.on('screenshot_alert', d => { if (me && me.role === 'admin') showScreenshotToast(d.text); });
  socket.on('location_update', d => {
    const card = document.querySelector(`.loc-card[data-loc="${d.id}"]`);
    if (!card) return;
    const ended = !d.location_ends_at || new Date(d.location_ends_at) <= new Date();
    card.querySelector('.loc-title').innerHTML = ended ? '📍 Localização encerrada' : '<span class="loc-live">●</span> Localização ao vivo';
    card.querySelector('.loc-coords').textContent = `${Number(d.lat).toFixed(5)}, ${Number(d.lng).toFixed(5)}`;
    card.querySelector('.loc-updated').textContent = `${ended ? 'Última posição' : 'Atualizado'} às ${new Date(d.location_updated_at).toLocaleTimeString('pt-BR')}`;
    card.querySelector('.loc-map').href = `https://www.google.com/maps?q=${d.lat},${d.lng}`;
    if (ended) card.querySelector('[data-loc-stop]')?.remove();
  });
  // Estresse geral mudou (admin salvou ou está arrastando o slider):
  // atualiza a linha da barra lateral na hora, sem recarregar.
  socket.on('stress_update', d => applyStressUpdate(d));
  setInterval(() => socket.emit('heartbeat'), 30000);
  // Segurança: busca rápida a cada 5s pelas mensagens novas da conversa aberta,
  // para elas aparecerem sozinhas mesmo se o socket cair ou falhar.
  setInterval(pollNewMessages, 5000);
  // App em segundo plano: avisa o servidor que o usuário está "ausente",
  // para o push chegar na hora. Sem isso, o socket continua conectado com o
  // app minimizado e o servidor acha que o usuário está online — e segura
  // a notificação até o socket cair, o que pode demorar minutos.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { try { socket.emit('away'); } catch {} }
    else { try { socket.emit('back'); } catch {} pollNewMessages(); }
  });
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
  // No APK o botão ativa o FCM; no navegador, o Web Push de sempre.
  if (isApk()) { await activateFcmPush(); return; }
  try { await Notification.requestPermission(); } catch {}
  await setupPush();
  if (Notification.permission === 'granted') alert('Notificações ativadas neste aparelho.');
  else alert('Permita as notificações no navegador para receber os avisos.');
};
// Faixa no topo do chat (só no APK): mesmo botão, bem visível.
$('#fcm-banner-btn').onclick = async () => {
  if (!isApk()) return;
  const PushNotifications = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications;
  if (!PushNotifications) { alert('Este aplicativo é o antigo, sem o sistema de notificações.\nInstale o APK novo que o Muse mandou no chat, por cima deste.'); return; }
  await activateFcmPush();
};
async function setupPWA() {
  if (!('serviceWorker' in navigator)) return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    setupPush();
  } catch (e) { console.warn('service worker:', e.message); }
}
// Push nativo (Firebase/FCM) — só dentro do APK (Capacitor). No navegador
// comum, window.Capacitor não existe e este código não faz nada: o Web Push
// atual continua valendo lá. No APK, o WebView não tem Push API, então o
// token FCM é o único caminho para a notificação chegar com o app fechado.
//
// Ativação pelo botão "🔔 Ativar notificações" (na barra lateral): o botão
// aparece no APK enquanto o token não está registrado no servidor e some
// sozinho quando a ativação é confirmada. A fonte da verdade é o servidor
// (GET /api/push/status → fcmRegistered), então ele continua sumido mesmo
// fechando e abrindo o app, e volta a aparecer se o token for perdido.
function isApk() {
  const Cap = window.Capacitor;
  return !!(Cap && typeof Cap.isNativePlatform === 'function' && Cap.isNativePlatform());
}
function showFcmButton() { ['#notif-btn', '#fcm-banner-btn'].forEach(s => { const b = $(s); if (b) b.classList.remove('hidden'); }); }
function hideFcmButton() { ['#notif-btn', '#fcm-banner-btn'].forEach(s => { const b = $(s); if (b) b.classList.add('hidden'); }); }
let fcmTokenSent = null;
let fcmRejected = null; // motivo da recusa do token pelo servidor (mostrado ao tocar no botão)
async function setupFcmPush() {
  if (!isApk()) return;
  try {
    const PushNotifications = window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications;
    if (!PushNotifications) {
      console.warn('fcm: plugin PushNotifications ausente neste APK');
      // APK antigo, sem o plugin: mostra o aviso bem visível no topo do chat,
      // para o usuário saber que precisa instalar o APK novo.
      const b = $('#fcm-banner-btn');
      if (b) { b.textContent = '⚠️ Atualize o aplicativo para ativar as notificações'; b.classList.remove('hidden'); }
      return;
    }
    PushNotifications.addListener('registration', async (t) => {
      try {
        if (t && t.value && t.value !== fcmTokenSent) {
          await api('/api/push/fcm-token', { method: 'POST', body: JSON.stringify({ token: t.value }) });
          fcmTokenSent = t.value;
          hideFcmButton();
        }
      } catch (e) { console.warn('fcm-token:', e.message); fcmRejected = e.message; showFcmButton(); }
    });
    PushNotifications.addListener('registrationError', (e) => { console.warn('fcm registration:', e && e.error); showFcmButton(); });
    // App em primeiro plano: a notificação chega por aqui, então atualiza
    // a conversa aberta na hora (o push de fundo já é mostrado pelo sistema).
    PushNotifications.addListener('pushNotificationReceived', () => { try { pollNewMessages(); } catch {} });
    PushNotifications.addListener('pushNotificationActionPerformed', () => { try { if (current) openChat(current.type, current.id); } catch {} });
    // Já ativado? Esconde o botão e renova o token sem pedir permissão.
    // Não ativado? Mostra o botão e espera o toque (sem pedir permissão sozinho).
    try {
      const st = await api('/api/push/status');
      if (st.fcmRegistered) { hideFcmButton(); try { await PushNotifications.register(); } catch {} }
      else { const b = $('#fcm-banner-btn'); if (b) b.textContent = '🔔 Ativar notificações'; showFcmButton(); }
    } catch { showFcmButton(); }
  } catch (e) { console.warn('fcm:', e.message); }
}
async function activateFcmPush() {
  const PushNotifications = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PushNotifications;
  if (!PushNotifications) { alert('Este aplicativo não tem o sistema de notificações. Baixe o APK novo com o Firebase.'); return; }
  try {
    let perm = null;
    try { perm = await PushNotifications.requestPermissions(); } catch {}
    if (perm && perm.receive === 'denied') {
      alert('Notificações bloqueadas no celular.\nAtive em: Configurações → Apps → TMX → Notificações.\nDepois volte aqui e toque no botão de novo.');
      return;
    }
    await PushNotifications.register();
    // Espera o token chegar ao servidor (o evento "registration" envia).
    for (let i = 0; i < 15; i++) {
      await new Promise(r => setTimeout(r, 1000));
      if (fcmRejected) { const msg = fcmRejected; fcmRejected = null; alert(msg); return; }
      try {
        const st = await api('/api/push/status');
        if (st.fcmRegistered) { hideFcmButton(); alert('Notificações ativadas neste aparelho.'); return; }
      } catch {}
    }
    alert('Não consegui ativar agora. Confira a internet e toque no botão de novo.');
  } catch (e) { console.warn('fcm:', e.message); alert('Não consegui ativar agora. Tente de novo.'); }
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
// Senha para abrir o aplicativo (trava local deste aparelho).
async function lockHash(pass, salt) {
  const data = new TextEncoder().encode(salt + ':' + pass);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function getAppLock() { try { return JSON.parse(localStorage.getItem('tmx-app-lock')); } catch { return null; } }
async function checkAppLock() {
  const lock = getAppLock();
  if (!lock) return;
  $('#lock-screen').classList.remove('hidden');
  $('#lock-pass').focus();
  await new Promise(resolve => {
    const tryUnlock = async () => {
      const h = await lockHash($('#lock-pass').value, lock.salt);
      if (h === lock.hash) { $('#lock-screen').classList.add('hidden'); $('#lock-pass').value = ''; resolve(); }
      else { $('#lock-err').textContent = 'Senha incorreta.'; $('#lock-pass').select(); }
    };
    $('#lock-enter').onclick = tryUnlock;
    $('#lock-pass').onkeydown = e => { if (e.key === 'Enter') tryUnlock(); };
    $('#lock-forgot').onclick = async () => {
      if (!confirm('Sem a senha do aplicativo, o único jeito é sair da conta e entrar de novo com a senha da sua conta. Sair agora?')) return;
      localStorage.removeItem('tmx-app-lock');
      try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
      location.reload();
    };
  });
}
function refreshLockStatus() {
  const lock = getAppLock();
  $('#pf-lock-status').textContent = lock ? '✅ Senha do aplicativo ativada neste aparelho.' : 'Senha do aplicativo desativada.';
  $('#pf-lock-save').textContent = lock ? 'Alterar senha do aplicativo' : 'Ativar senha do aplicativo';
  $('#pf-lock-remove').classList.toggle('hidden', !lock);
  $('#pf-lock-current').classList.toggle('hidden', !lock);
  $('#pf-lock-msg').textContent = '';
}
$('#pf-lock-save').onclick = async () => {
  const lock = getAppLock();
  const nova = $('#pf-lock-new').value;
  if (nova.length < 4) { $('#pf-lock-msg').textContent = 'A senha precisa ter pelo menos 4 caracteres.'; return; }
  if (lock && await lockHash($('#pf-lock-current').value, lock.salt) !== lock.hash) { $('#pf-lock-msg').textContent = 'Senha atual do aplicativo incorreta.'; return; }
  const salt = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem('tmx-app-lock', JSON.stringify({ salt, hash: await lockHash(nova, salt) }));
  $('#pf-lock-new').value = ''; $('#pf-lock-current').value = '';
  refreshLockStatus();
  $('#pf-lock-msg').textContent = 'Pronto! Da próxima vez que abrir o TMX neste aparelho, vai pedir essa senha.';
};
$('#pf-lock-remove').onclick = async () => {
  const lock = getAppLock(); if (!lock) return;
  if (await lockHash($('#pf-lock-current').value, lock.salt) !== lock.hash) { $('#pf-lock-msg').textContent = 'Senha atual do aplicativo incorreta.'; return; }
  localStorage.removeItem('tmx-app-lock');
  $('#pf-lock-current').value = ''; $('#pf-lock-new').value = '';
  refreshLockStatus();
  $('#pf-lock-msg').textContent = 'Senha do aplicativo removida.';
};
async function boot() {
  try {
    await loadMe(); await checkAppLock(); $('#auth-screen').classList.add('hidden'); $('#app').classList.remove('hidden'); await loadAll(); connectSocket(); setupPWA(); setupFcmPush(); refreshChecklistBadge(); refreshStress(); if (channels[0]) openChat('channel', channels[0].id);
  }
  catch { showAuth(); }
}
$('#login-form').onsubmit = async e => { e.preventDefault(); try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ login: $('#login-id').value, password: $('#login-pass').value }) }); boot(); } catch (err) { $('#login-err').textContent = err.message; } };
$('#change-pass-btn').onclick = async () => { try { await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ newPassword: $('#new-pass').value }) }); location.reload(); } catch (e) { $('#change-err').textContent = e.message; } };
$('#logout-btn').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.reload(); };
$('#theme-btn').onclick = () => {
  const names = Object.keys(TMX_THEMES);
  let cur = 'Roxo';
  try { cur = (JSON.parse(localStorage.getItem('tmx-theme-choice') || 'null') || {}).name || 'Roxo'; } catch {}
  const next = names[(names.indexOf(cur) + 1) % names.length];
  setThemeChoice(next, TMX_THEMES[next]);
};
$('#pf-theme-custom').onclick = () => {
  const accent = $('#pf-theme-accent').value, bg = $('#pf-theme-bg').value;
  setThemeChoice('Minhas cores', customThemeVars(accent, bg));
  $('#pf-theme-msg').textContent = 'Suas cores foram aplicadas.';
};
$('#menu-btn').onclick = () => $('#sidebar').classList.toggle('open');
$('#profile-btn').onclick = async () => { $('#pf-name').value = me.name; $('#pf-notif').checked = me.notification_push !== false; $('#pf-sound').checked = soundEnabled(); $('#pf-notif-msg').textContent = ''; $('#profile-modal').classList.remove('hidden'); refreshLockStatus(); renderThemeButtons(); try { const r = await api('/api/location/sharing'); $('#pf-loc').checked = !!r.sharing; } catch {} };
// Localização sempre ativa (estilo Life360): liga/desliga em Meu perfil.
// No APK, o serviço nativo mantém o envio em segundo plano com notificação
// visível; desligar aqui ou na notificação para na hora.
$('#pf-loc').addEventListener('change', async e => {
  const on = e.target.checked;
  if (on) {
    if (!window.TmxLocation || !TmxLocation.startAlways) {
      e.target.checked = false;
      alert('Pra localização sempre ativa funcionar em segundo plano, instale o APK mais novo do TMX.');
      return;
    }
    if (!navigator.geolocation) { e.target.checked = false; alert('Este aparelho não tem localização disponível.'); return; }
    navigator.geolocation.getCurrentPosition(async () => {
      try {
        await api('/api/location/sharing', { method: 'POST', body: JSON.stringify({ enabled: true }) });
        TmxLocation.startAlways();
        alert('📍 Localização sempre ativa ligada. O administrador pode ver sua posição em tempo real. Fica uma notificação visível enquanto estiver ativo — desligue aqui no perfil ou na notificação quando quiser.');
      } catch (err) { e.target.checked = false; alert(err.message); }
    }, err => {
      e.target.checked = false;
      alert(err.code === 1
        ? 'Permissão de localização negada. Permita em Configurações → Apps → TMX → Permissões → Localização e tente de novo.'
        : 'Não consegui pegar sua localização. Confira se o GPS/localização do celular está ligado.');
    }, { enableHighAccuracy: true, timeout: 20000 });
  } else {
    try { await api('/api/location/sharing', { method: 'POST', body: JSON.stringify({ enabled: false }) }); } catch {}
    if (window.TmxLocation && TmxLocation.stopAlways) { try { TmxLocation.stopAlways(); } catch (err) {} }
  }
});
// Se a localização sempre ativa está ligada, garante o serviço rodando
// toda vez que o app abre.
async function ensureAlwaysLocation() {
  try {
    const r = await api('/api/location/sharing');
    if (r.sharing && window.TmxLocation && TmxLocation.startAlways) TmxLocation.startAlways();
  } catch {}
}
$('#pf-sound').onchange = () => { try { localStorage.setItem('tmx-sound', $('#pf-sound').checked ? '1' : '0'); } catch {} };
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
$('#mic-btn').onclick = () => toggleRecording();
function revokePreviewVideo() { const v = $('#preview-video'); if (v.src && v.src.startsWith('blob:')) URL.revokeObjectURL(v.src); }
function setPendingImage(f) {
  if (!f) return; pendingImage = f;
  // Vídeo: usa URL de objeto em vez de ler o arquivo inteiro na memória
  // (um vídeo de 120 MB viraria ~160 MB em base64 e travaria o celular).
  if (f.type.startsWith('video/')) {
    revokePreviewVideo();
    $('#preview-video').src = URL.createObjectURL(f);
    $('#preview-video').classList.remove('hidden'); $('#preview-img').classList.add('hidden');
    $('#preview').classList.remove('hidden');
    return;
  }
  const rd = new FileReader();
  rd.onload = () => { $('#preview-img').src = rd.result; $('#preview-img').classList.remove('hidden'); $('#preview-video').classList.add('hidden'); $('#preview').classList.remove('hidden'); };
  rd.readAsDataURL(f);
}
$('#img-input').onchange = e => setPendingImage(e.target.files[0]);
// Colar foto/print: Ctrl+V no computador ou colar pelo teclado do celular.
// A foto colada aparece na prévia, igual escolher pela galeria.
document.addEventListener('paste', e => {
  const t = e.target;
  if (t && t.id !== 'msg-input' && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
  const items = (e.clipboardData && e.clipboardData.items) || [];
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) { e.preventDefault(); setPendingImage(f); $('#msg-input').focus(); }
      return;
    }
  }
});
// No APK, o teclado do Android entrega a imagem colada pelo app, que
// repassa pra página neste evento.
window.addEventListener('tmx-paste-image', async () => {
  try {
    const dataUrl = window.__tmxPastedImage; window.__tmxPastedImage = null;
    if (!dataUrl) return;
    const blob = await (await fetch(dataUrl)).blob();
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    setPendingImage(new File([blob], 'print.' + ext, { type: blob.type }));
    $('#msg-input').focus();
  } catch (e) {}
});
$('#preview-cancel').onclick = () => { pendingImage = null; pendingGoogleItems = []; $('#preview').classList.add('hidden'); revokePreviewVideo(); $('#preview-video').classList.add('hidden'); $('#preview-video').removeAttribute('src'); $('#img-input').value = ''; };
// Enviar arquivo: botão 📎 escolhe o arquivo, mostra a barrinha com nome e
// tamanho, e o envio acontece junto com a mensagem (texto vai de legenda).
// Áudio escolhido como arquivo (ex.: áudio do WhatsApp) vai como mensagem
// de voz, com player na conversa.
const FILE_EXTS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt', 'ods', 'odp', 'zip', 'rar', '7z', 'epub'];
const AUDIO_FILE_EXTS = ['mp3', 'ogg', 'opus', 'm4a', 'wav', 'aac'];
$('#file-btn').onclick = () => $('#file-input').click();
$('#file-input').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  const isAudio = AUDIO_FILE_EXTS.includes(ext);
  if (!isAudio && !FILE_EXTS.includes(ext)) { alert('Tipo de arquivo não permitido. Use PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV, ZIP, RAR, 7Z ou áudio (MP3, OGG, OPUS, M4A).'); e.target.value = ''; return; }
  if (isAudio && f.size > 10 * 1024 * 1024) { alert('Áudio maior que 10 MB'); e.target.value = ''; return; }
  if (!isAudio && f.size > 50 * 1024 * 1024) { alert('Arquivo maior que 50 MB'); e.target.value = ''; return; }
  pendingFile = f;
  const bar = $('#file-bar');
  bar.innerHTML = `<span class="fb-name">${fileIcon(f.name)} <b>${esc(f.name)}</b> <span class="muted">(${esc(fmtSize(f.size))})</span></span><button type="button" id="file-cancel">Cancelar</button>`;
  bar.classList.remove('hidden');
  $('#file-cancel').onclick = () => { pendingFile = null; bar.classList.add('hidden'); bar.innerHTML = ''; $('#file-input').value = ''; };
  $('#msg-input').focus();
};
// Marcar com @: ao digitar @ no campo de mensagem, mostra uma lista com
// usuários e (para o admin) nomes cadastrados; tocar insere a marcação.
// O usuário marcado recebe a notificação mesmo estando online.
let mentionItems = [], mentionSel = 0;
function mentionQuery() {
  const input = $('#msg-input');
  const before = input.value.slice(0, input.selectionStart);
  const m = before.match(/@([\w.-]*)$/);
  return m ? { query: m[1].toLowerCase(), start: before.length - m[0].length } : null;
}
function renderMentionList() {
  const q = mentionQuery();
  const box = $('#mention-list');
  if (!q) { box.classList.add('hidden'); return; }
  const list = [
    ...users.filter(u => u.id !== me?.id && ((u.name || '').toLowerCase().includes(q.query) || (u.username || '').toLowerCase().includes(q.query)))
      .map(u => ({ label: u.name, sub: '@' + u.username, color: u.color || '#7c3aed', insert: u.username })),
    ...identities.filter(i => (i.name || '').toLowerCase().includes(q.query))
      .map(i => ({ label: i.name, sub: 'nome cadastrado', color: i.color || '#7c3aed', insert: i.name })),
  ];
  mentionItems = list.slice(0, 8);
  if (!mentionItems.length) { box.classList.add('hidden'); return; }
  mentionSel = 0;
  box.innerHTML = mentionItems.map((it, idx) =>
    `<div data-idx="${idx}" class="${idx === mentionSel ? 'sel' : ''}"><span class="avatar-circle" style="background:${esc(it.color)}">${esc((it.label || '?')[0].toUpperCase())}</span> ${esc(it.label)} <span class="m-tag">${esc(it.sub)}</span></div>`).join('');
  box.classList.remove('hidden');
  box.querySelectorAll('div[data-idx]').forEach(el => el.onclick = () => pickMention(+el.dataset.idx));
}
function renderMentionSel() {
  document.querySelectorAll('#mention-list div[data-idx]').forEach(el => el.classList.toggle('sel', +el.dataset.idx === mentionSel));
}
function pickMention(idx) {
  const it = mentionItems[idx]; if (!it) return;
  const input = $('#msg-input');
  const q = mentionQuery(); if (!q) return;
  const pos = input.selectionStart;
  input.value = input.value.slice(0, q.start) + '@' + it.insert + ' ' + input.value.slice(pos);
  const caret = q.start + it.insert.length + 2;
  input.focus(); input.setSelectionRange(caret, caret);
  $('#mention-list').classList.add('hidden');
}
$('#msg-input').addEventListener('input', renderMentionList);
$('#msg-input').addEventListener('keydown', e => {
  const box = $('#mention-list');
  if (box.classList.contains('hidden')) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); mentionSel = Math.min(mentionSel + 1, mentionItems.length - 1); renderMentionSel(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); mentionSel = Math.max(mentionSel - 1, 0); renderMentionSel(); }
  else if (e.key === 'Enter') { e.preventDefault(); pickMention(mentionSel); }
  else if (e.key === 'Escape') { box.classList.add('hidden'); }
});
document.addEventListener('click', e => {
  if (!e.target.closest('#mention-list') && e.target.id !== 'msg-input') $('#mention-list').classList.add('hidden');
});
// Responder a mensagem: mostra a barra acima do campo e envia com reply_to.
let replyingTo = null;
function replySnippet(r) {
  if (!r) return '';
  if (r.deleted) return 'Mensagem apagada';
  if (r.image_view_once && !r.content) return 'Mídia de visualização única';
  if (r.content) return r.content.length > 80 ? r.content.slice(0, 80) + '…' : r.content;
  if (r.media_type === 'video') return '🎬 Vídeo';
  if (r.media_type === 'image') return '📷 Foto';
  if (r.media_type === 'audio') return '🎤 Áudio';
  if (r.media_type === 'location') return '📍 Localização';
  if (r.media_type === 'file') return '📎 ' + (r.file_name || 'Arquivo');
  return 'Mensagem';
}
function replyQuoteHtml(m) {
  const r = m.reply_to; if (!r) return '';
  return `<div class="quote" data-quote="${r.id}">↩ <b>${esc(r.name || 'TMX')}</b> ${esc(replySnippet(r))}</div>`;
}
function startReply(m) {
  replyingTo = { id: m.id, name: m.name, content: m.content, media_type: m.media_type, image_view_once: m.image_view_once, file_name: m.file_name };
  const bar = $('#reply-bar');
  if (!bar) return; // página antiga em cache sem a barra de resposta
  bar.innerHTML = `<span class="rb-text">↩️ Respondendo a <b>${esc(m.name || m.username)}</b>: ${esc(replySnippet(replyingTo))}</span><button type="button" id="reply-cancel" aria-label="Cancelar resposta">✕</button>`;
  bar.classList.remove('hidden');
  $('#msg-input').focus();
}
function cancelReply() { replyingTo = null; const bar = $('#reply-bar'); if (bar) bar.classList.add('hidden'); }
// O X da barra de resposta: delegado na barra (funciona mesmo se a barra
// for remontada) e não depende do botão existir na hora do clique.
$('#reply-bar').addEventListener('click', e => { if (e.target.closest('#reply-cancel')) cancelReply(); });
// Trava contra envio duplicado: enquanto uma mensagem está sendo enviada,
// novos toques no Enviar (ou Enter repetido) são ignorados. Sem isso, cada
// toque durante a espera lia o texto ainda no campo e mandava de novo —
// foi assim que um toque só virou várias mensagens iguais.
let sending = false;
$('#composer').onsubmit = async e => {
  e.preventDefault(); if (!current) return alert('Escolha um canal ou conversa');
  if (sending) return;
  const content = $('#msg-input').value;
  if (!content.trim() && !pendingAudio && !pendingImage && !pendingFile && !pendingShared && pendingGoogleItems.length === 0) return;
  sending = true;
  const sendBtn = $('#composer button[type="submit"]');
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Enviando…'; }
  // Limpa o campo já no começo: o texto sai da tela na hora e nenhum
  // reenvio acidental consegue lê-lo de novo. Se falhar, volta pro campo.
  $('#msg-input').value = ''; $('#mention-list').classList.add('hidden');
  try {
    const attachments = [];
    if (pendingAudio) {
      const fd = new FormData(); fd.append('audio', pendingAudio);
      const r = await fetch('/api/uploads/audio', { method: 'POST', body: fd });
      const d = await r.json(); if (!r.ok) throw new Error(d.error);
      attachments.push({ path: d.path, media_type: 'audio' });
      pendingAudio = null; const bar = $('#audio-bar'); bar.classList.add('hidden'); bar.innerHTML = '';
    }
    if (pendingImage) { const fd = new FormData(); fd.append('media', pendingImage); const r = await fetch('/api/uploads/image', { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) throw new Error(d.error); attachments.push({ path: d.path, media_type: d.media_type || null }); pendingImage = null; $('#preview').classList.add('hidden'); revokePreviewVideo(); $('#preview-video').classList.add('hidden'); }
    if (pendingFile) {
      const ext = (pendingFile.name.split('.').pop() || '').toLowerCase();
      if (AUDIO_FILE_EXTS.includes(ext)) {
        const fd = new FormData(); fd.append('audio', pendingFile);
        const r = await fetch('/api/uploads/audio', { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
        attachments.push({ path: d.path, media_type: 'audio' });
      } else {
        const fd = new FormData(); fd.append('file', pendingFile);
        const r = await fetch('/api/uploads/file', { method: 'POST', body: fd }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
        attachments.push({ path: d.path, media_type: 'file', file_name: d.file_name, file_size: d.file_size });
      }
      pendingFile = null; const fb = $('#file-bar'); fb.classList.add('hidden'); fb.innerHTML = ''; $('#file-input').value = '';
    }
    if (pendingShared) {
      attachments.push({ path: pendingShared.path, media_type: pendingShared.media_type, file_name: pendingShared.file_name, file_size: pendingShared.file_size });
      pendingShared = null; const fb = $('#file-bar'); fb.classList.add('hidden'); fb.innerHTML = '';
    }
    for (const item of pendingGoogleItems) attachments.push({ path: item.path, media_type: item.media_type });
    pendingGoogleItems = [];
    const identityId = $('#send-as')?.value ? +$('#send-as').value : null;
    const dest = current.type === 'channel' ? { channel_id: current.id } : { dm_id: current.id };
    if (attachments.length === 0) {
      await api('/api/messages', { method: 'POST', body: JSON.stringify({ ...dest, content, image_view_once: $('#view-once-check').checked, ...(identityId ? { identityId } : {}), ...(replyingTo ? { reply_to: replyingTo.id } : {}) }) });
    } else {
      for (let i = 0; i < attachments.length; i++) {
        await api('/api/messages', { method: 'POST', body: JSON.stringify({ ...dest, content: i === 0 ? content : '', image_path: attachments[i].path, media_type: attachments[i].media_type, ...(attachments[i].file_name ? { file_name: attachments[i].file_name, file_size: attachments[i].file_size } : {}), image_view_once: $('#view-once-check').checked, ...(identityId ? { identityId } : {}), ...(replyingTo ? { reply_to: replyingTo.id } : {}) }) });
      }
    }
    $('#view-once-check').checked = false; cancelReply();
  } catch (err) {
    // Devolve o texto pro campo pra não perder a mensagem (se ele não
    // digitou outra coisa enquanto esperava).
    if (!$('#msg-input').value) $('#msg-input').value = content;
    alert(err.message);
  } finally {
    sending = false;
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Enviar'; }
  }
};
$('#search-btn').onclick = async () => { const q = $('#search-input').value; if (!q) return; const r = await api('/api/search?q=' + encodeURIComponent(q)); $('#search-results').innerHTML = `<b>Usuários:</b> ${r.users.map(u => esc(u.name)).join(', ') || '—'}<br><b>Canais:</b> ${r.channels.map(c => esc(c.name)).join(', ') || '—'}<br><b>Mensagens:</b> ${r.messages.map(m => esc(m.content.slice(0, 60))).join('<br>') || '—'}`; };
$('#new-dm-btn').onclick = async () => { const u = prompt('Nome de usuário para conversar:'); if (!u) return; const target = users.find(x => x.username === u); if (!target) return alert('Usuário não encontrado'); const { dm } = await api('/api/dms', { method: 'POST', body: JSON.stringify({ user_id: target.id }) }); await loadAll(); openChat('dm', dm.id); };
// ===== Checklist: tarefas pessoais =====
// Cada pessoa manda tarefa pra si mesma e só vê as suas. Usuário comum não
// marca como feita direto: tocar no checkbox pede confirmação do adm
// (⏳ aguardando) e tocar de novo cancela o pedido; depois de confirmada,
// só o admin desmarca. O admin confirma/recusa pedidos, marca/desmarca
// direto e pode ver a lista de qualquer um pelo seletor.
let checklistData = null, checklistViewUserId = null;

function updateChecklistBadge(count) {
  const badge = $('#checklist-badge');
  if (!badge) return;
  const n = +count || 0;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('hidden', n <= 0);
}
// Badge no botão da barra lateral (só admin): quantos pedidos aguardam
// confirmação. Busca ao carregar o app e ao fechar o checklist.
async function refreshChecklistBadge() {
  if (!me || me.role !== 'admin') { updateChecklistBadge(0); return; }
  try {
    const d = await api('/api/checklist');
    updateChecklistBadge(d.pending_count || 0);
  } catch { /* sem badge se falhar; abrir o checklist mostra tudo */ }
}

async function loadChecklist() {
  checklistData = await api('/api/checklist');
  if (!checklistViewUserId || !(checklistData.users || []).some(u => u.id === checklistViewUserId)) {
    checklistViewUserId = me.id;
  }
  updateChecklistBadge(checklistData.is_admin ? checklistData.pending_count : 0);
  renderChecklist();
}
function clTasksOf(userId) {
  if (!checklistData) return [];
  if (checklistData.is_admin) return (checklistData.tasks_by_user || {})[userId] || [];
  return checklistData.tasks || [];
}
function clDoneSet(userId) {
  if (!checklistData) return new Set();
  if (checklistData.is_admin) return new Set((checklistData.done_by_user || {})[userId] || []);
  return new Set(checklistData.my_done || []);
}
function clPendingSet(userId) {
  if (!checklistData) return new Set();
  if (checklistData.is_admin) return new Set((checklistData.pending_by_user || {})[userId] || []);
  return new Set(checklistData.my_pending || []);
}
// Data opcional pra cumprir (due_date YYYY-MM-DD ou null = sem data).
// Comparação no fuso do aparelho: hoje/amanhã/vencida.
function clDueHtml(t, isDone) {
  if (!t.due_date) return '';
  const [y, m, d] = t.due_date.split('-').map(Number);
  const fmt = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(y, m - 1, d) - today) / 86400000);
  if (!isDone && diff < 0) return `<div class="cl-due overdue">⚠️ venceu em ${fmt}</div>`;
  if (diff === 0) return `<div class="cl-due today">📅 hoje</div>`;
  if (diff === 1) return `<div class="cl-due">📅 amanhã</div>`;
  return `<div class="cl-due">📅 ${fmt}</div>`;
}
function renderChecklist() {
  const box = $('#checklist-content');
  if (!box || !checklistData) return;
  const d = checklistData;
  const viewingId = d.is_admin ? checklistViewUserId : me.id;
  const tasks = clTasksOf(viewingId);
  const done = clDoneSet(viewingId);
  const pending = clPendingSet(viewingId);
  const viewingUser = d.is_admin ? (d.users || []).find(u => u.id === viewingId) : null;
  const viewingOther = viewingId !== me.id;
  const whose = viewingOther ? `${esc(viewingUser ? viewingUser.name : '')} fez` : 'Você fez';
  let html = '';
  // Admin: pedidos de todo mundo aguardando confirmação, no topo.
  if (d.is_admin && (d.pending_requests || []).length) {
    html += `<div class="cl-pending-section"><h3>⏳ Aguardando sua confirmação (${d.pending_requests.length})</h3>` +
      d.pending_requests.map(r => `
      <div class="cl-pending-item">
        <div class="cl-body"><span class="cl-title">${esc(r.title)}</span>
          <div class="cl-desc">${esc(r.name)} (@${esc(r.username)})</div>
          ${r.description ? `<div class="cl-desc">${esc(r.description)}</div>` : ''}
          ${clDueHtml(r, false)}</div>
        <div class="cl-confirm-actions">
          <button type="button" data-cl-confirm="${r.task_id}" data-cl-user="${r.user_id}">✅ Confirmar</button>
          <button type="button" class="cl-reject" data-cl-reject="${r.task_id}" data-cl-user="${r.user_id}">❌ Recusar</button>
        </div>
      </div>`).join('') + `</div>`;
  }
  html += `<p class="cl-count">${whose} ${done.size} de ${tasks.length} tarefa${tasks.length === 1 ? '' : 's'}${pending.size ? ` <span class="cl-pending-count">⏳ ${pending.size} aguardando confirmação</span>` : ''}</p>`;
  if (d.is_admin) {
    html += `<label>Ver checklist de:</label><select id="cl-user-select">${(d.users || []).map(u =>
      `<option value="${u.id}"${u.id === viewingId ? ' selected' : ''}>${esc(u.name)} (@${esc(u.username)})${u.role === 'admin' ? ' • ADM' : ''} — ${u.done_count}/${u.task_count} feitas${u.pending_count ? ` • ⏳ ${u.pending_count} aguardando` : ''}</option>`).join('')}</select>`;
  }
  if (!tasks.length) html += `<p class="muted">${viewingOther ? 'Nenhuma tarefa na lista dessa pessoa ainda.' : 'Nenhuma tarefa ainda. Adiciona a primeira aqui embaixo.'}</p>`;
  // Não feitas primeiro, data mais próxima antes (sem data por último);
  // feitas por último.
  const sortedTasks = [...tasks].sort((a, b) => {
    const dA = done.has(a.id) ? 1 : 0, dB = done.has(b.id) ? 1 : 0;
    if (dA !== dB) return dA - dB;
    if (!dA) {
      if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1;
      if (a.due_date && !b.due_date) return -1;
      if (!a.due_date && b.due_date) return 1;
    }
    return a.id - b.id;
  });
  html += sortedTasks.map(t => {
    const state = done.has(t.id) ? 'done' : (pending.has(t.id) ? 'pending' : 'none');
    return `
    <label class="cl-task${state === 'done' ? ' done' : ''}${state === 'pending' ? ' pending' : ''}">
      <input type="checkbox" data-cl-toggle="${t.id}" data-cl-state="${state}"${state === 'done' ? ' checked' : ''}>
      <span class="cl-body"><span class="cl-title">${esc(t.title)}</span>${t.description ? `<div class="cl-desc">${esc(t.description)}</div>` : ''}${state === 'pending' ? '<div class="cl-pending-note">⏳ aguardando confirmação do adm</div>' : ''}${clDueHtml(t, state === 'done')}</span>
      <button type="button" class="cl-date-btn" data-cl-date="${t.id}" title="Data pra cumprir">📅</button>
      <button type="button" class="cl-del" data-cl-del="${t.id}" title="Excluir tarefa">🗑️</button>
    </label>
    ${d.is_admin && state === 'pending' ? `<div class="cl-confirm-actions cl-confirm-inline">
      <button type="button" data-cl-confirm="${t.id}" data-cl-user="${viewingId}">✅ Confirmar</button>
      <button type="button" class="cl-reject" data-cl-reject="${t.id}" data-cl-user="${viewingId}">❌ Recusar</button>
    </div>` : ''}
    <div class="cl-date-edit hidden" data-cl-date-edit="${t.id}">
      <label>Data pra cumprir (opcional)</label>
      <input type="date" data-cl-date-input="${t.id}" value="${esc(t.due_date || '')}">
      <div class="cl-date-actions">
        <button type="button" data-cl-date-save="${t.id}">Salvar data</button>
        <button type="button" class="cl-date-clear" data-cl-date-clear="${t.id}">Tirar data</button>
      </div>
    </div>`;
  }).join('');
  html += `<div class="cl-section cl-form"><h3>➕ Nova tarefa${viewingOther ? ` para ${esc(viewingUser ? viewingUser.name : '')}` : ''}</h3>
    <input id="cl-new-title" placeholder="Título da tarefa" maxlength="200">
    <textarea id="cl-new-desc" placeholder="Descrição (opcional)" maxlength="1000" rows="2"></textarea>
    <label for="cl-new-due">Data pra cumprir (opcional)</label>
    <input type="date" id="cl-new-due">
    <button type="button" id="cl-new-btn">Adicionar tarefa</button></div>`;
  box.innerHTML = html;

  const sel = $('#cl-user-select');
  if (sel) sel.onchange = () => { checklistViewUserId = +sel.value; renderChecklist(); };
  box.querySelectorAll('[data-cl-toggle]').forEach(cb => {
    // Aguardando confirmação: checkbox meio-marcado (nem feito, nem livre).
    if (cb.dataset.clState === 'pending') cb.indeterminate = true;
    cb.onchange = async () => {
      // Confirmada só o adm desmarca: avisa e mantém marcada.
      if (!d.is_admin && cb.dataset.clState === 'done') {
        cb.checked = true;
        alert('Só o administrador pode desmarcar');
        return;
      }
      try {
        await api(`/api/checklist/tasks/${cb.dataset.clToggle}/toggle`, { method: 'POST', body: '{}' });
        await loadChecklist();
      } catch (err) { alert(err.message); await loadChecklist().catch(() => {}); }
    };
  });
  const decide = async (btn, action) => {
    try {
      await api(`/api/checklist/tasks/${btn.dataset[action]}/${action === 'clConfirm' ? 'confirm' : 'reject'}`,
        { method: 'POST', body: JSON.stringify({ userId: +btn.dataset.clUser }) });
      await loadChecklist();
    } catch (err) { alert(err.message); await loadChecklist().catch(() => {}); }
  };
  box.querySelectorAll('[data-cl-confirm]').forEach(b => b.onclick = () => decide(b, 'clConfirm'));
  box.querySelectorAll('[data-cl-reject]').forEach(b => b.onclick = () => decide(b, 'clReject'));
  box.querySelectorAll('[data-cl-del]').forEach(b => b.onclick = async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    if (!confirm(viewingOther ? `Excluir essa tarefa de ${viewingUser ? viewingUser.name : 'outra pessoa'}?` : 'Excluir essa tarefa?')) return;
    try { await api(`/api/checklist/tasks/${b.dataset.clDel}`, { method: 'DELETE' }); await loadChecklist(); }
    catch (err) { alert(err.message); }
  });
  box.querySelectorAll('[data-cl-date]').forEach(b => b.onclick = (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const edit = box.querySelector(`[data-cl-date-edit="${b.dataset.clDate}"]`);
    if (!edit) return;
    const opening = edit.classList.contains('hidden');
    box.querySelectorAll('.cl-date-edit').forEach(e => e.classList.add('hidden'));
    if (opening) {
      edit.classList.remove('hidden');
      const input = edit.querySelector('input[type="date"]');
      if (input) input.focus();
    }
  });
  const saveDue = async (id, dueDate) => {
    try {
      await api(`/api/checklist/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ dueDate }) });
      await loadChecklist();
    } catch (err) { alert(err.message); }
  };
  box.querySelectorAll('[data-cl-date-save]').forEach(b => b.onclick = () => {
    const input = box.querySelector(`[data-cl-date-input="${b.dataset.clDateSave}"]`);
    saveDue(b.dataset.clDateSave, input && input.value ? input.value : null);
  });
  box.querySelectorAll('[data-cl-date-clear]').forEach(b => b.onclick = () => saveDue(b.dataset.clDateClear, null));
  const newBtn = $('#cl-new-btn');
  if (newBtn) newBtn.onclick = async () => {
    const title = $('#cl-new-title').value.trim();
    if (!title) return alert('Escreva o título da tarefa');
    try {
      const body = { title, description: $('#cl-new-desc').value.trim(), dueDate: $('#cl-new-due').value || null };
      if (d.is_admin && viewingOther) body.userId = viewingId;
      await api('/api/checklist/tasks', { method: 'POST', body: JSON.stringify(body) });
      await loadChecklist();
    } catch (err) { alert(err.message); }
  };
}
$('#checklist-btn').onclick = async () => {
  $('#sidebar').classList.remove('open');
  $('#checklist-modal').classList.remove('hidden');
  $('#checklist-content').innerHTML = 'Carregando…';
  try { await loadChecklist(); }
  catch (err) { $('#checklist-content').innerHTML = '<p class="error">' + esc(err.message) + '</p>'; }
};
$('#checklist-close').onclick = () => { $('#checklist-modal').classList.add('hidden'); refreshChecklistBadge(); };

// ===== Ver estresse =====
// Existe UMA porcentagem de estresse geral, igual para todo mundo,
// controlada só pelos admins. O botão "Ver estresse" é só do admin
// (onde ele controla a porcentagem); usuário comum não tem botão, só vê
// a porcentagem na linha "Estresse: X%" da barra lateral. Tempo real:
// admin salvando (ou arrastando o slider) atualiza a linha de todo
// mundo na hora, via evento stress_update do socket.
let stressData = null;
let stressDragging = false; // estou arrastando o slider neste aparelho
let stressPreviewUnsaved = false; // mandei preview e ainda não salvei

// Faixas de nível: 0-25 Calmo, 26-50 Moderado, 51-75 Alto, 76-100 Crítico.
function stressLevel(p) {
  if (p <= 25) return { label: 'Calmo', color: '#22c55e' };
  if (p <= 50) return { label: 'Moderado', color: '#eab308' };
  if (p <= 75) return { label: 'Alto', color: '#f97316' };
  return { label: 'Crítico', color: '#ef4444' };
}
// Mostra a porcentagem na barra lateral (para todos) com a cor do nível.
function updateStressLine(p) {
  const line = $('#stress-line');
  const pctEl = $('#stress-line-pct');
  if (!line || !pctEl) return;
  const v = Math.max(0, Math.min(100, +p || 0));
  pctEl.textContent = v + '%';
  pctEl.style.color = stressLevel(v).color;
  line.classList.remove('hidden');
}
// Atualiza o mostrador grande/barra/nível do modal (se ele estiver aberto).
function updateStressDisplay(box, v) {
  if (!box) return;
  const l = stressLevel(v);
  const big = box.querySelector('.st-percent');
  const fill = box.querySelector('.st-fill');
  const level = box.querySelector('.st-level');
  if (big) { big.textContent = v + '%'; big.style.color = l.color; }
  if (fill) { fill.style.width = v + '%'; fill.style.background = l.color; }
  if (level) { level.textContent = l.label; level.style.color = l.color; }
}
// Chegou stress_update do servidor: admin salvou um valor novo ou está
// arrastando o slider em outro aparelho (preview). Atualiza a linha da
// barra lateral e, se o modal estiver aberto aqui, o mostrador também —
// sem atrapalhar se sou eu que estou arrastando neste aparelho.
function applyStressUpdate(d) {
  const v = d?.percent;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100) return;
  if (stressDragging) return; // meu arrasto manda na minha tela
  updateStressLine(v);
  if (!d.preview && stressData) stressData.percent = v; // valor gravado
  const modal = $('#stress-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  const box = $('#stress-content');
  updateStressDisplay(box, v);
  const slider = box?.querySelector('[data-st-slider]');
  const number = box?.querySelector('[data-st-number]');
  const pct = box?.querySelector('[data-st-pct]');
  if (slider) slider.value = v;
  if (number && document.activeElement !== number) number.value = v;
  if (pct) { pct.textContent = v + '%'; pct.style.color = stressLevel(v).color; }
}
// Enquanto arrasto o slider, mando o preview pros outros verem ao vivo
// (sem gravar; o servidor só aceita de admin). No máximo a cada 120ms.
let stressPreviewLast = 0, stressPreviewTimer = null, stressPreviewPending = null;
function emitStressPreview(v) {
  if (!socket || !me || me.role !== 'admin') return;
  stressPreviewUnsaved = true;
  const send = val => { stressPreviewLast = Date.now(); try { socket.emit('stress_preview', { percent: val }); } catch {} };
  const wait = 120 - (Date.now() - stressPreviewLast);
  if (wait <= 0) { send(v); return; }
  stressPreviewPending = v;
  if (!stressPreviewTimer) {
    stressPreviewTimer = setTimeout(() => {
      stressPreviewTimer = null;
      if (stressPreviewPending != null) { const val = stressPreviewPending; stressPreviewPending = null; send(val); }
    }, wait);
  }
}
function cancelStressPreviewTimer() {
  if (stressPreviewTimer) { clearTimeout(stressPreviewTimer); stressPreviewTimer = null; }
  stressPreviewPending = null;
}
// Botão só do admin; a linha com a porcentagem aparece para todo mundo.
// Chamado após o login e ao fechar o modal (admin acabou de ajustar).
async function refreshStress() {
  const btn = $('#stress-btn');
  if (!me) return;
  if (btn) btn.classList.toggle('hidden', me.role !== 'admin');
  try {
    const d = await api('/api/stress');
    updateStressLine(d.percent);
  } catch { $('#stress-line')?.classList.add('hidden'); }
}
async function loadStress() {
  stressData = await api('/api/stress');
  renderStress();
}
function renderStress() {
  const box = $('#stress-content');
  if (!box || !stressData) return;
  const d = stressData;
  const p = Math.max(0, Math.min(100, +d.percent || 0));
  const lvl = stressLevel(p);
  let html = `<div class="st-own">
      <div class="st-percent" style="color:${lvl.color}">${p}%</div>
      <div class="st-bar"><div class="st-fill" style="width:${p}%;background:${lvl.color}"></div></div>
      <div class="st-level" style="color:${lvl.color}">${lvl.label}</div>
      <p class="muted" style="font-size:12px;margin:6px 0 0">Nível de estresse agora</p>
    </div>`;
  if (d.is_admin) {
    html += `<div class="cl-section"><h3>Controlar estresse</h3>
      <p class="muted" style="font-size:12px;margin:0 0 8px">A porcentagem é uma só, igual para todo mundo — todos veem na barra lateral, atualizando ao vivo enquanto você arrasta. Salva de verdade na hora que soltar o controle.</p>
      <div class="st-user">
        <div class="st-user-head"><span class="st-user-name">Estresse geral</span>
        <span class="st-user-pct" data-st-pct style="color:${lvl.color}">${p}%</span></div>
        <div class="st-controls">
          <input type="range" min="0" max="100" step="1" value="${p}" data-st-slider aria-label="Porcentagem do estresse geral">
          <input type="number" min="0" max="100" step="1" value="${p}" data-st-number aria-label="Porcentagem do estresse geral">
        </div>
        <div class="st-saved muted" data-st-saved></div>
      </div></div>`;
  }
  box.innerHTML = html;
  if (!d.is_admin) return;

  // Porcentagem geral: arrastando, o número, o mostrador grande, a linha
  // da barra lateral e a tela dos outros (preview ao vivo) acompanham;
  // soltou (change) ou confirmou o número, salva de verdade.
  const slider = box.querySelector('[data-st-slider]');
  const number = box.querySelector('[data-st-number]');
  const pct = box.querySelector('[data-st-pct]');
  const note = box.querySelector('[data-st-saved]');
  const preview = v => {
    const l = stressLevel(v);
    if (number) number.value = v;
    if (pct) { pct.textContent = v + '%'; pct.style.color = l.color; }
    updateStressDisplay(box, v);
    updateStressLine(v);
    if (note) note.textContent = '';
  };
  const savePercent = async v => {
    cancelStressPreviewTimer();
    try {
      const r = await api('/api/stress', { method: 'PUT', body: JSON.stringify({ percent: v }) });
      stressData.percent = r.percent;
      stressPreviewUnsaved = false;
      if (slider) slider.value = r.percent;
      preview(r.percent);
      updateStressLine(r.percent);
      if (note) note.textContent = 'Salvo ✓';
    } catch (err) {
      alert(err.message);
      await loadStress().catch(() => {});
      // Corrige o preview que os outros viram, voltando ao valor gravado.
      if (stressData) { emitStressPreview(stressData.percent); stressPreviewUnsaved = false; updateStressLine(stressData.percent); }
    }
  };
  if (slider) {
    slider.oninput = () => { stressDragging = true; preview(+slider.value); emitStressPreview(+slider.value); };
    slider.onchange = () => { stressDragging = false; savePercent(+slider.value); };
    slider.onpointerup = slider.onpointercancel = slider.onblur = () => { stressDragging = false; };
  }
  if (number) {
    number.onchange = () => {
      let v = Math.round(+number.value);
      if (!Number.isFinite(v)) v = 0;
      v = Math.max(0, Math.min(100, v));
      number.value = v;
      if (slider) slider.value = v;
      savePercent(v);
    };
  }
}
$('#stress-btn').onclick = async () => {
  if (!me || me.role !== 'admin') return; // botão é só do admin
  $('#sidebar').classList.remove('open');
  $('#stress-modal').classList.remove('hidden');
  $('#stress-content').innerHTML = 'Carregando…';
  try { await loadStress(); }
  catch (err) { $('#stress-content').innerHTML = '<p class="error">' + esc(err.message) + '</p>'; }
};
$('#stress-close').onclick = () => {
  $('#stress-modal').classList.add('hidden');
  stressDragging = false;
  cancelStressPreviewTimer();
  // Fechei sem salvar depois de arrastar: os outros viram o preview, então
  // reemito o valor gravado para a tela de todo mundo voltar a ele.
  if (stressPreviewUnsaved && stressData && socket) {
    try { socket.emit('stress_preview', { percent: stressData.percent }); } catch {}
  }
  stressPreviewUnsaved = false;
  refreshStress();
};

boot();
