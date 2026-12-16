// TMX — painel admin (js/admin.js)
async function apiA(p, o = {}) { const r = await fetch(p, { headers: { 'Content-Type': 'application/json' }, ...o }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Erro'); return d; }
function fmtLeft(ms) { if (ms <= 0) return 'agora'; const s = Math.floor(ms / 1000); if (s < 60) return s + 's'; const m = Math.floor(s / 60); if (m < 60) return m + ' min'; const h = Math.floor(m / 60); if (h < 24) return h + 'h'; return Math.floor(h / 24) + 'd'; }
async function openAdmin() {
  $('#admin-panel').classList.remove('hidden');
  const el = $('#admin-content'); el.innerHTML = 'Carregando…';
  try {
    const dash = await apiA('/api/admin/dashboard');
    const users = await apiA('/api/admin/users');
    const sched = await apiA('/api/admin/scheduled');
    const settings = await apiA('/api/admin/settings');
    const chans = await apiA('/api/channels');
    const idents = await apiA('/api/admin/identities');
    const media = await apiA('/api/admin/media');
    const locs = await apiA('/api/location/all').catch(() => ({ locations: [] }));
    const s = settings.settings;
    el.innerHTML = `
    <h3>Dashboard</h3><p>Usuários: <b>${dash.totalUsers}</b> • Mensagens: <b>${dash.totalMessages}</b> • Canais: <b>${dash.totalChannels}</b> • Agendadas pendentes: <b>${dash.pendingScheduled}</b></p>
    <h3>📍 Localizações sempre ativas (só admin)</h3>
    <p class="muted">Quem ligou "Compartilhar minha localização sempre" em Meu perfil aparece aqui em tempo real. <button id="loc-refresh">Atualizar</button></p>
    <table><tr><th>Nome</th><th>Status</th><th>Posição</th><th>Atualizado</th><th>Mapa</th></tr>
    ${locs.locations.map(u => `<tr><td><span style="color:${esc(u.color || '#fff')};font-weight:700">${esc(u.name)}</span> <span class="muted">@${esc(u.username)}</span></td><td>${u.sharing ? '<span style="color:#4ade80">● compartilhando</span>' : '<span class="muted">desligado</span>'}</td><td>${u.lat != null ? Number(u.lat).toFixed(5) + ', ' + Number(u.lng).toFixed(5) : '—'}</td><td>${u.updated_at ? new Date(u.updated_at).toLocaleString('pt-BR') : '—'}</td><td>${u.lat != null ? `<a href="https://www.google.com/maps?q=${u.lat},${u.lng}" target="_blank" rel="noopener">🗺️ Abrir no mapa</a>` : '—'}</td></tr>`).join('') || '<tr><td colspan="5">Ninguém ligou a localização sempre ativa ainda</td></tr>'}</table>
    <h3>Nomes cadastrados (só admin)</h3>
    <p class="muted">Cadastre nomes para enviar mensagens como eles no chat e nas mensagens agendadas. Só administradores veem quem enviou de verdade.</p>
    <table><tr><th>Nome</th><th>Cor</th><th>Ações</th></tr>
    ${idents.identities.map(i => `<tr><td><span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${i.color}"></span> ${i.name}</td><td>${i.color}</td><td><button data-editident="${i.id}" data-n="${i.name}" data-c="${i.color}">Editar</button> <button data-delident="${i.id}">Excluir</button></td></tr>`).join('') || '<tr><td colspan="3">Nenhum nome cadastrado</td></tr>'}</table>
    <input id="ni-name" placeholder="Nome (ex: Atendimento)"><input id="ni-color" type="color" value="#7c3aed" style="width:60px"><button id="ni-save">Cadastrar nome</button><p id="ni-msg"></p>
    <h3>Fotos, vídeos e arquivos (só admin — download)</h3>
    <table><tr><th>Mídia</th><th>Tipo</th><th>Enviada por</th><th>Data</th><th>Ações</th></tr>
    ${media.media.map(x => `<tr><td>${{ video: '🎬', audio: '🎤', file: '📎' }[x.media_type] || '🖼️'} <a href="${x.image_path}" target="_blank">${x.file_name || x.filename}</a></td><td>${{ video: 'Vídeo', audio: 'Áudio', file: 'Arquivo' }[x.media_type] || 'Foto'}</td><td>${x.sender}</td><td>${new Date(x.created_at).toLocaleString('pt-BR')}</td><td><a href="/api/uploads/download/${x.filename}" download>Baixar</a></td></tr>`).join('') || '<tr><td colspan="5">Nenhuma mídia enviada</td></tr>'}</table>
    <h3>Agendar mensagem (só admin)</h3>
    <textarea id="sch-content" placeholder="Mensagem…"></textarea>
    <select id="sch-identity"><option value="">Enviar como eu</option>${idents.identities.map(i => `<option value="${i.id}">Como: ${i.name}</option>`).join('')}</select>
    <select id="sch-channel"><option value="">— Canal —</option>${chans.channels.map(c => `<option value="${c.id}"># ${c.name}</option>`).join('')}</select>
    <select id="sch-user"><option value="">— ou destinatário (DM) —</option>${users.users.map(u => `<option value="${u.id}">${u.name} (@${u.username})</option>`).join('')}</select>
    <select id="sch-repeat" title="Repetir"><option value="none">Não repetir</option><option value="daily">Repetir todo dia</option><option value="weekly">Repetir toda semana</option></select>
    <div>${[['5m', 5], ['10m', 10], ['15m', 15], ['30m', 30], ['1h', 60], ['2h', 120], ['6h', 360], ['12h', 720], ['1d', 1440]].map(([l, m]) => `<button data-quick="${m}">${l}</button>`).join(' ')}</div>
    <input type="datetime-local" id="sch-datetime"><button id="sch-save">Agendar</button><p id="sch-msg"></p>
    <h3>Mensagens agendadas</h3><table><tr><th>Mensagem</th><th>Destino</th><th>Enviar em</th><th>Restante</th><th>Status</th><th>Ações</th></tr>
    ${sched.scheduled.map(x => `<tr><td>${x.content.slice(0, 60)}${x.identity_display_name ? `<br><small class="muted">Como: ${x.identity_display_name}</small>` : ''}${x.repeat === 'daily' ? `<br><small class="muted">🔁 todo dia</small>` : x.repeat === 'weekly' ? `<br><small class="muted">🔁 toda semana</small>` : ''}</td><td>${x.channel_name ? '#' + x.channel_name : '@' + (x.recipient_username || '')}</td><td>${new Date(x.send_at).toLocaleString('pt-BR')}</td><td>${x.status === 'pending' ? fmtLeft(x.time_left_ms) : '—'}</td><td>${x.status}</td><td>${x.status === 'pending' ? `<button data-cancel="${x.id}">Cancelar</button>` : ''} <button data-dels="${x.id}">Excluir</button></td></tr>`).join('')}</table>
    <h3>Usuários</h3><table><tr><th>Cor</th><th>Nome</th><th>Usuário</th><th>Papel</th><th>Bloqueado</th><th>Ações</th></tr>
    ${users.users.map(u => `<tr><td><input type="color" value="${u.color || '#7c3aed'}" data-color="${u.id}" title="Cor de ${esc(u.name)}" style="width:40px;padding:0"></td><td>${u.name}</td><td>@${u.username}</td><td>${u.role}</td><td>${u.blocked ? 'Sim' : 'Não'}</td><td><button data-role="${u.id}" data-r="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Tirar admin' : 'Tornar admin'}</button> <button data-block="${u.id}" data-b="${u.blocked ? 0 : 1}">${u.blocked ? 'Desbloquear' : 'Bloquear'}</button> <button data-deluser="${u.id}">Excluir</button></td></tr>`).join('')}</table>
    <h3>Criar usuário</h3><input id="nu-name" placeholder="Nome"><input id="nu-user" placeholder="Usuário"><input id="nu-pass" type="password" placeholder="Senha"><label>Cor <input id="nu-color" type="color" value="#7c3aed" style="width:60px"></label><select id="nu-role"><option value="user">Usuário</option><option value="admin">Admin</option></select><button id="nu-save">Criar</button>
    <h3>Criar canal</h3><input id="nc-name" placeholder="Nome do canal"><input id="nc-desc" placeholder="Descrição"><label><input type="checkbox" id="nc-priv"> Privado</label><button id="nc-save">Criar canal</button>
    <h3>Configurações</h3>
    <label><input type="checkbox" id="set-dm" ${s.allow_dm === '1' ? 'checked' : ''}> Permitir DM entre usuários</label><br>
    <label><input type="checkbox" id="set-clean" ${s.cleanup_enabled === '1' ? 'checked' : ''}> Limpeza automática às 05:00 (horário de Brasília)</label><br>
    <label><input type="checkbox" id="set-delall" ${s.cleanup_delete_all_daily === '1' ? 'checked' : ''}> Apagar TODAS as mensagens na limpeza</label><br>
    Retenção (dias — só vale se "apagar todas" estiver desligado): <input id="set-ret" type="number" value="${s.cleanup_retention_days}" style="width:80px"> <label><input type="checkbox" id="set-delimg" ${s.cleanup_delete_images === '1' ? 'checked' : ''}> Apagar imagens na limpeza</label>
    <p class="muted">Última limpeza: ${s.cleanup_last_run || 'nunca'}</p>
    <button id="set-save">Salvar configurações</button> <button id="clean-run">Rodar limpeza agora</button>
    <h3>Logs administrativos</h3><table>${dash.logs.map(l => `<tr><td>${new Date(l.created_at).toLocaleString('pt-BR')}</td><td>${l.action}</td><td>${l.details || ''}</td></tr>`).join('')}</table>`;
    // O seletor de cor do novo nome já vem com uma cor diferente das existentes.
    const PALETTE = ['#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef', '#ec4899', '#f43f5e'];
    const usedColors = {};
    idents.identities.forEach(i => { const c = String(i.color).toLowerCase(); usedColors[c] = (usedColors[c] || 0) + 1; });
    const suggested = PALETTE.slice().sort((a, b) => (usedColors[a] || 0) - (usedColors[b] || 0))[0];
    const niColor = $('#ni-color'); if (niColor) niColor.value = suggested;
    const locRefresh = $('#loc-refresh'); if (locRefresh) locRefresh.onclick = () => openAdmin();
    document.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => { const d = new Date(Date.now() + (+b.dataset.quick) * 60000); const p = n => String(n).padStart(2, '0'); $('#sch-datetime').value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; });
    $('#ni-save').onclick = async () => { try { await apiA('/api/admin/identities', { method: 'POST', body: JSON.stringify({ name: $('#ni-name').value, color: $('#ni-color').value }) }); openAdmin(); } catch (e) { $('#ni-msg').textContent = e.message; } };
    document.querySelectorAll('[data-editident]').forEach(b => b.onclick = async () => { const n = prompt('Novo nome:', b.dataset.n); if (n === null) return; const c = prompt('Nova cor (#RRGGBB):', b.dataset.c); try { await apiA('/api/admin/identities/' + b.dataset.editident, { method: 'PUT', body: JSON.stringify({ name: n, ...(c ? { color: c } : {}) }) }); openAdmin(); } catch (e) { alert(e.message); } });
    document.querySelectorAll('[data-delident]').forEach(b => b.onclick = async () => { if (confirm('Excluir este nome? As mensagens já enviadas continuam mostrando o nome.')) { await apiA('/api/admin/identities/' + b.dataset.delident, { method: 'DELETE' }); openAdmin(); } });
    $('#sch-save').onclick = async () => { try { const body = { content: $('#sch-content').value, send_at: new Date($('#sch-datetime').value).toISOString() }; if ($('#sch-channel').value) body.channel_id = +$('#sch-channel').value; else if ($('#sch-user').value) body.recipient_id = +$('#sch-user').value; if ($('#sch-identity').value) body.identityId = +$('#sch-identity').value; if ($('#sch-repeat').value && $('#sch-repeat').value !== 'none') body.repeat = $('#sch-repeat').value; await apiA('/api/admin/scheduled', { method: 'POST', body: JSON.stringify(body) }); $('#sch-msg').textContent = 'Agendada com sucesso.'; openAdmin(); } catch (e) { $('#sch-msg').textContent = e.message; } };
    document.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { await apiA('/api/admin/scheduled/' + b.dataset.cancel + '/cancel', { method: 'POST' }); openAdmin(); });
    document.querySelectorAll('[data-dels]').forEach(b => b.onclick = async () => { if (confirm('Excluir agendamento?')) { await apiA('/api/admin/scheduled/' + b.dataset.dels, { method: 'DELETE' }); openAdmin(); } });
    document.querySelectorAll('[data-block]').forEach(b => b.onclick = async () => { await apiA('/api/admin/users/' + b.dataset.block + '/block', { method: 'POST', body: JSON.stringify({ blocked: +b.dataset.b === 1 }) }); openAdmin(); });
    document.querySelectorAll('[data-role]').forEach(b => b.onclick = async () => { await apiA('/api/admin/users/' + b.dataset.role, { method: 'PUT', body: JSON.stringify({ role: b.dataset.r }) }); openAdmin(); });
    document.querySelectorAll('[data-deluser]').forEach(b => b.onclick = async () => { if (confirm('Excluir usuário?')) { await apiA('/api/admin/users/' + b.dataset.deluser, { method: 'DELETE' }); openAdmin(); } });
    $('#nu-save').onclick = async () => { try { await apiA('/api/admin/users', { method: 'POST', body: JSON.stringify({ name: $('#nu-name').value, username: $('#nu-user').value, password: $('#nu-pass').value, role: $('#nu-role').value, color: $('#nu-color').value }) }); openAdmin(); } catch (e) { alert(e.message); } };
    document.querySelectorAll('[data-color]').forEach(inp => inp.onchange = async () => { try { await apiA('/api/admin/users/' + inp.dataset.color, { method: 'PUT', body: JSON.stringify({ color: inp.value }) }); } catch (e) { alert(e.message); openAdmin(); } });
    $('#nc-save').onclick = async () => { try { await apiA('/api/channels', { method: 'POST', body: JSON.stringify({ name: $('#nc-name').value, description: $('#nc-desc').value, is_private: $('#nc-priv').checked }) }); openAdmin(); } catch (e) { alert(e.message); } };
    $('#set-save').onclick = async () => { await apiA('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ allow_dm: $('#set-dm').checked, cleanup_enabled: $('#set-clean').checked, cleanup_retention_days: +$('#set-ret').value, cleanup_delete_images: $('#set-delimg').checked, cleanup_delete_all_daily: $('#set-delall').checked }) }); alert('Configurações salvas.'); };
    $('#clean-run').onclick = async () => { const r = await apiA('/api/admin/cleanup/run', { method: 'POST' }); alert('Limpeza concluída: ' + r.cleaned + ' mensagens removidas.'); openAdmin(); };
  } catch (e) { el.innerHTML = 'Erro: ' + e.message; }
}
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('admin-btn')?.addEventListener('click', openAdmin);
  document.getElementById('admin-close')?.addEventListener('click', () => document.getElementById('admin-panel').classList.add('hidden'));
});
