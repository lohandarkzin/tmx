const { Server } = require('socket.io');
const { db } = require('./db');
const { socketAuth } = require('./auth');
const { publicMessage, maskDmMessage, maskReactions } = require('./utils');
let io;
const online = new Set();
global.__tmxOnline = online;
// Usuários com o app em segundo plano (socket ainda conectado, mas o
// usuário não está olhando): o push deve ser enviado como se estivessem
// offline, senão a notificação só chega quando o socket cai.
// Guarda também QUANDO foi para o fundo, para contar as mensagens
// pendentes desde então ('AAAA-MM-DD HH:MM:SS', UTC, igual ao banco).
const awaySince = new Map();

function initSocket(server) {
  io = new Server(server, { pingInterval: 10000, pingTimeout: 10000, cors: { origin: process.env.CORS_ORIGIN || true, credentials: true } });
  io.use(socketAuth);
  io.on('connection', (socket) => {
    const uid = socket.userId;
    online.add(uid);
    db.prepare("UPDATE users SET last_seen=datetime('now') WHERE id=?").run(uid);
    socket.join('user:' + uid);
    io.emit('presence', { userId: uid, online: true });
    socket.on('join', ({ channel_id, dm_id }) => {
      if (channel_id) socket.join('channel:' + channel_id);
      if (dm_id) socket.join('dm:' + dm_id);
    });
    socket.on('leave', ({ channel_id, dm_id }) => {
      if (channel_id) socket.leave('channel:' + channel_id);
      if (dm_id) socket.leave('dm:' + dm_id);
    });
    socket.on('heartbeat', () => { db.prepare("UPDATE users SET last_seen=datetime('now') WHERE id=?").run(uid); });
    // Preview do estresse geral: enquanto o admin arrasta o slider, os
    // outros já veem o valor mudando ao vivo, sem gravar no banco (o
    // valor final é gravado no PUT /api/stress, que emite stress_update).
    // Só admin pode mandar preview; percentual inválido é ignorado.
    socket.on('stress_preview', (data) => {
      if (socket.user?.role !== 'admin') return;
      const percent = data?.percent;
      if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 0 || percent > 100) return;
      socket.broadcast.emit('stress_update', { percent, preview: true });
    });
    socket.on('away', () => { awaySince.set(uid, new Date().toISOString().slice(0, 19).replace('T', ' ')); });
    socket.on('back', () => { awaySince.delete(uid); });
    socket.on('disconnect', () => {
      awaySince.delete(uid);
      // só marca offline se não houver outra conexão do mesmo usuário
      const still = [...io.sockets.sockets.values()].some(s => s.userId === uid);
      if (!still) { online.delete(uid); db.prepare("UPDATE users SET last_seen=datetime('now') WHERE id=?").run(uid); io.emit('presence', { userId: uid, online: false }); }
    });
  });
  // helpers usados pelas rotas REST
  // O remetente real (realSenderName) e o nome em DM só vão para administradores.
  const forSocket = (msg, sock) => {
    let out = msg;
    if (sock?.user?.role === 'admin') return out;
    if (out.realSenderName) { out = { ...out }; delete out.realSenderName; }
    return maskDmMessage(out, sock?.user);
  };
  const emitToRoom = (room, msg) => {
    const sockets = io.sockets.adapter.rooms.get(room);
    if (!sockets) return;
    for (const sid of sockets) {
      const s = io.sockets.sockets.get(sid);
      if (s) s.emit('message', forSocket(msg, s));
    }
  };
  global.__tmxEmit = (msg) => {
    if (!io) return;
    if (msg.channel_id) emitToRoom('channel:' + msg.channel_id, msg);
    if (msg.dm_id) {
      emitToRoom('dm:' + msg.dm_id, msg);
      const dm = db.prepare('SELECT * FROM dms WHERE id=?').get(msg.dm_id);
      if (dm) {
        for (const uid of [dm.user1_id, dm.user2_id]) {
          const room = io.sockets.adapter.rooms.get('user:' + uid);
          if (!room) continue;
          for (const sid of room) {
            const s = io.sockets.sockets.get(sid);
            if (s) s.emit('message', forSocket(msg, s));
          }
        }
      }
    }
    const unreadMsg = { ...msg };
    delete unreadMsg.realSenderName;
    io.emit('unread', { channel_id: msg.channel_id, dm_id: msg.dm_id, message: unreadMsg });
  };
  global.__tmxEmitDelete = (data) => { if (io) { if (data.channel_id) io.to('channel:' + data.channel_id).emit('message_deleted', data); if (data.dm_id) io.to('dm:' + data.dm_id).emit('message_deleted', data); } };
  // Reação: avisa quem está vendo a conversa, com o nome de quem reagiu
  // mascarado por destinatário em DM (igual às mensagens).
  global.__tmxEmitReaction = (msg, reactions) => {
    if (!io) return;
    const room = msg.channel_id ? 'channel:' + msg.channel_id : msg.dm_id ? 'dm:' + msg.dm_id : null;
    if (!room) return;
    const sockets = io.sockets.adapter.rooms.get(room);
    if (!sockets) return;
    for (const sid of sockets) {
      const s = io.sockets.sockets.get(sid);
      if (s) s.emit('reaction', { message_id: msg.id, reactions: maskReactions(reactions, msg, s.user) });
    }
  };
  // Mensagem editada: avisa quem está vendo a conversa, com a máscara de DM
  // por destinatário (igual ao envio de mensagem nova).
  global.__tmxEmitUpdate = (msg) => {
    if (!io) return;
    const room = msg.channel_id ? 'channel:' + msg.channel_id : msg.dm_id ? 'dm:' + msg.dm_id : null;
    if (!room) return;
    const sockets = io.sockets.adapter.rooms.get(room);
    if (!sockets) return;
    for (const sid of sockets) {
      const s = io.sockets.sockets.get(sid);
      if (s) s.emit('message_updated', forSocket(msg, s));
    }
  };
  // Localização ao vivo: avisa quem está vendo a conversa que a posição
  // mudou (ou que o compartilhamento acabou).
  global.__tmxEmitLocation = (msg) => {
    if (!io) return;
    const room = msg.channel_id ? 'channel:' + msg.channel_id : msg.dm_id ? 'dm:' + msg.dm_id : null;
    if (!room) return;
    io.to(room).emit('location_update', {
      id: msg.id, lat: msg.lat, lng: msg.lng,
      location_updated_at: msg.location_updated_at, location_ends_at: msg.location_ends_at,
    });
  };
  // Estresse geral salvo pelo admin: avisa todo mundo na hora, para a
  // linha "Estresse: X%" da barra lateral atualizar sem recarregar.
  global.__tmxEmitStress = (percent) => {
    if (!io) return;
    io.emit('stress_update', { percent });
  };
  return io;
}
function getIo() { return io; }
// O usuário está com o app em segundo plano (ausente para o push)?
function isUserAway(userId) { return awaySince.has(userId); }
// Quando o usuário foi para segundo plano ('AAAA-MM-DD HH:MM:SS', UTC), ou null.
function getAwaySince(userId) { return awaySince.get(userId) || null; }
// O usuário está com esta conversa aberta em algum socket?
function isUserViewing(userId, { channel_id, dm_id } = {}) {
  if (!io) return false;
  const room = channel_id ? 'channel:' + channel_id : dm_id ? 'dm:' + dm_id : null;
  if (!room) return false;
  const sockets = io.sockets.adapter.rooms.get(room);
  if (!sockets) return false;
  for (const sid of sockets) {
    const s = io.sockets.sockets.get(sid);
    if (s && s.userId === userId) return true;
  }
  return false;
}
module.exports = { initSocket, getIo, online, isUserViewing, isUserAway, getAwaySince };
