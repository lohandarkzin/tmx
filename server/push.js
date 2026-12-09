// TMX — notificações push (Web Push com VAPID + FCM nativo para o APK).
// Sem VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY configuradas, o Web Push fica
// desativado; sem conta de serviço do Firebase, o FCM fica desativado.
// Em ambos os casos as funções viram no-op (nada quebra).
const fs = require('fs');
const { db } = require('./db');
let webpush = null;
let configured = false;
try {
  const pub = process.env.VAPID_PUBLIC_KEY || '';
  const priv = process.env.VAPID_PRIVATE_KEY || '';
  if (pub && priv) {
    webpush = require('web-push');
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@tmx.local', pub, priv);
    configured = true;
    console.log('[TMX] Notificações push ativadas (VAPID configurado)');
  } else {
    console.log('[TMX] Notificações push desativadas: configure VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY');
  }
} catch (e) { console.error('[TMX] push indisponível:', e.message); }

function isPushConfigured() { return configured; }
function vapidPublicKey() { return process.env.VAPID_PUBLIC_KEY || ''; }

// ---- FCM (Firebase Cloud Messaging) — push nativo dentro do APK ----
// O WebView do Android não tem Push API, então o Web Push nunca funciona
// no APK: o token FCM do aparelho é registrado pelo app e o servidor
// envia por aqui (FCM HTTP v1, com JWT de conta de serviço).
// Credencial: FIREBASE_SERVICE_ACCOUNT_JSON (JSON inteiro da conta de
// serviço) ou FIREBASE_SERVICE_ACCOUNT_PATH (caminho do arquivo JSON).
// Sem nenhuma das duas, o FCM fica desativado e só o Web Push funciona.
let fcm = null; // { projectId, clientEmail, privateKey }
let fcmAccessToken = null, fcmAccessTokenExp = 0;
try {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
  if (!raw && process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    try { raw = fs.readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'); }
    catch (e) { console.error('[TMX] FCM: não consegui ler FIREBASE_SERVICE_ACCOUNT_PATH:', e.message); }
  }
  if (raw) {
    const sa = JSON.parse(raw);
    if (sa.project_id && sa.client_email && sa.private_key) {
      fcm = { projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key };
      console.log('[TMX] FCM ativado (conta de serviço configurada)');
    } else {
      console.error('[TMX] FCM: conta de serviço inválida (faltam project_id, client_email ou private_key)');
    }
  } else {
    console.log('[TMX] FCM desativado: configure FIREBASE_SERVICE_ACCOUNT_JSON (o APK usa só Web Push, que não funciona no WebView)');
  }
} catch (e) { console.error('[TMX] FCM indisponível:', e.message); }

function isFcmConfigured() { return !!fcm; }

// Access token OAuth2 via JWT de conta de serviço (cache até quase expirar).
async function getFcmAccessToken() {
  if (fcmAccessToken && Date.now() < fcmAccessTokenExp) return fcmAccessToken;
  const jwt = require('jsonwebtoken');
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    { iss: fcm.clientEmail, sub: fcm.clientEmail, aud: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/firebase.messaging', iat: now, exp: now + 3600 },
    fcm.privateKey, { algorithm: 'RS256' }
  );
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw new Error('FCM token: ' + (data.error_description || data.error || ('HTTP ' + r.status)));
  fcmAccessToken = data.access_token;
  fcmAccessTokenExp = Date.now() + ((data.expires_in ? data.expires_in - 60 : 3300) * 1000);
  return fcmAccessToken;
}

// Valida um token FCM sem enviar nada (validate_only): o Firebase
// confirma se o token existe para o projeto, sem entregar mensagem.
// Retorna 'ok' (token reconhecido), 'invalid' (token não existe — 404)
// ou 'unknown' (não deu para validar: rede, 5xx ou erro de auth).
async function validateFcmToken(token) {
  if (!fcm) return 'unknown';
  try {
    const doCheck = (access) => fetch(`https://fcm.googleapis.com/v1/projects/${fcm.projectId}/messages:send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access },
      body: JSON.stringify({ validate_only: true, message: { token } }),
    });
    let r = await doCheck(await getFcmAccessToken());
    if (r.status === 401) { fcmAccessToken = null; r = await doCheck(await getFcmAccessToken()); }
    if (r.ok) return 'ok';
    if (r.status === 404) return 'invalid';
    const data = await r.json().catch(() => ({}));
    console.log('[TMX] Validação do token FCM retornou', r.status, JSON.stringify(data).slice(0, 300));
    return 'unknown';
  } catch (e) {
    console.log('[TMX] Não foi possível validar o token FCM:', e.message);
    return 'unknown';
  }
}

async function sendFcmToToken(token, payload) {
  try {
    // Log do que vai ser enviado (só título e texto genérico, sem conteúdo
    // de mensagem) — ajuda a conferir no log do Railway o que chegou.
    console.log('[TMX] Enviando push FCM:', payload.title, '|', payload.body);
    const doSend = (access) => fetch(`https://fcm.googleapis.com/v1/projects/${fcm.projectId}/messages:send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access },
      body: JSON.stringify({ message: { token, notification: { title: payload.title, body: payload.body }, android: { priority: 'high' }, data: { tag: String(payload.tag || 'tmx'), url: String(payload.url || '/') } } }),
    });
    let r = await doSend(await getFcmAccessToken());
    if (r.status === 401) { fcmAccessToken = null; r = await doSend(await getFcmAccessToken()); }
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      const err = data.error || {};
      const details = (err.details || []).map(d => d.reason || d.errorCode || '').join(',');
      const errText = (err.message || '') + ' ' + details;
      // Token inválido ou app desinstalado: remove do banco. Só apaga quando
      // o erro é do token (não apaga por erro da mensagem).
      const tokenInvalid = r.status === 404 || err.status === 'NOT_FOUND' || /UNREGISTERED|INVALID_REGISTRATION/.test(errText) || (err.status === 'INVALID_ARGUMENT' && /registration token/i.test(err.message || ''));
      if (tokenInvalid) {
        try { db.prepare('DELETE FROM fcm_tokens WHERE token=?').run(token); } catch {}
        console.log('[TMX] Token FCM removido (inválido):', String(token).slice(0, 20) + '…', '| FCM:', r.status, JSON.stringify(data).slice(0, 300));
      } else {
        console.error('[TMX] Falha ao enviar FCM:', r.status, JSON.stringify(data).slice(0, 300));
      }
      return false;
    }
    return true;
  } catch (e) { console.error('[TMX] Falha ao enviar FCM:', e.message); return false; }
}

async function sendFcmToUser(userId, payload) {
  if (!fcm) return 0;
  if (!userWantsPush(userId)) return 0;
  const tokens = db.prepare('SELECT token FROM fcm_tokens WHERE user_id=?').all(userId);
  let sent = 0;
  for (const t of tokens) if (await sendFcmToToken(t.token, payload)) sent++;
  return sent;
}

function userWantsPush(userId) {
  const row = db.prepare('SELECT notification_push FROM users WHERE id=?').get(userId);
  return row ? row.notification_push !== 0 : true;
}

async function sendToSubscription(sub, payload) {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload)
    );
    return true;
  } catch (e) {
    // Inscrição expirada ou inválida (410 Gone / 404): remove do banco.
    if (e.statusCode === 410 || e.statusCode === 404) {
      try { db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').run(sub.endpoint); } catch {}
      console.log('[TMX] Inscrição push removida (expirada):', sub.endpoint.slice(0, 60));
    } else {
      console.error('[TMX] Falha ao enviar push:', e.statusCode || e.message);
    }
    return false;
  }
}

async function sendPushToUser(userId, payload) {
  if (!configured) return 0;
  if (!userWantsPush(userId)) return 0;
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id=?').all(userId);
  let sent = 0;
  for (const sub of subs) if (await sendToSubscription(sub, payload)) sent++;
  return sent;
}

// Destinatários de uma mensagem de canal (público: todos; privado: membros).
function channelRecipients(channelId, senderId) {
  const ch = db.prepare('SELECT * FROM channels WHERE id=?').get(channelId);
  if (!ch) return [];
  if (ch.is_private) {
    return db.prepare('SELECT user_id AS id FROM channel_members WHERE channel_id=? AND user_id!=?').all(channelId, senderId).map(r => r.id);
  }
  return db.prepare('SELECT id FROM users WHERE id!=? AND blocked=0').all(senderId).map(r => r.id);
}

function isOnline(userId) {
  return (global.__tmxOnline || new Set()).has(userId);
}

// Quantidade de mensagens pendentes para o usuário: mensagens que ele
// ainda não viu, criadas depois da última vez que ele estava ativo
// (quando foi para segundo plano, ou quando desconectou). Sem conteúdo,
// só o número — a notificação nunca mostra o texto de ninguém.
function pendingCount(userId) {
  const { getAwaySince } = require('./socket');
  const user = db.prepare('SELECT last_seen FROM users WHERE id=?').get(userId);
  if (!user) return 0;
  const since = getAwaySince(userId) || user.last_seen;
  if (!since) return 0;
  const row = db.prepare(`
    SELECT COUNT(*) c FROM messages m
    WHERE m.deleted_at IS NULL AND m.user_id != ? AND m.created_at >= ?
    -- >= (e não >): as datas têm precisão de segundo, e uma mensagem criada
    -- no mesmo segundo em que o usuário foi para o fundo (ou desconectou)
    -- ainda é nova para ele; com > ela ficaria fora da conta.
    AND (
      (m.channel_id IS NOT NULL AND (
        EXISTS (SELECT 1 FROM channels ch WHERE ch.id = m.channel_id AND ch.is_private = 0)
        OR EXISTS (SELECT 1 FROM channel_members cm WHERE cm.channel_id = m.channel_id AND cm.user_id = ?)
      ))
      OR (m.dm_id IS NOT NULL AND EXISTS (SELECT 1 FROM dms d WHERE d.id = m.dm_id AND (d.user1_id = ? OR d.user2_id = ?)))
    )`).get(userId, since, userId, userId, userId);
  return row ? row.c : 0;
}

// Decide e dispara o push de uma mensagem nova (canal ou DM).
// pub é o objeto de publicMessage: { channel_id, dm_id, user_id, name, content,
// image_path, media_type, image_view_once, ... }.
// Regras: nunca para o remetente; quem já está com a conversa aberta não recebe;
// quem está online em outra conversa só recebe se for mencionado (@username);
// quem está offline recebe sempre.
// A notificação é genérica e nunca mostra conteúdo: só avisa que há
// mensagens novas e quantas estão pendentes.
async function notifyNewMessage(pub) {
  if ((!configured && !fcm) || !pub) return;
  const { isUserViewing, isUserAway } = require('./socket');
  const senderId = pub.user_id;
  let recipients = [];
  const url = '/';
  if (pub.channel_id) {
    recipients = channelRecipients(pub.channel_id, senderId);
  } else if (pub.dm_id) {
    const dm = db.prepare('SELECT * FROM dms WHERE id=?').get(pub.dm_id);
    if (!dm) return;
    recipients = [dm.user1_id === senderId ? dm.user2_id : dm.user1_id];
  } else return;

  const mentions = new Set([...(pub.content || '').matchAll(/@([\w.-]+)/g)].map(m => m[1].toLowerCase()));
  const mentionedIds = mentions.size
    ? db.prepare(`SELECT id, username FROM users WHERE lower(username) IN (${[...mentions].map(() => '?').join(',')})`).all(...mentions).map(r => r.id)
    : [];

  const tag = pub.channel_id ? 'channel-' + pub.channel_id : 'dm-' + pub.dm_id;
  for (const uid of recipients) {
    // App em segundo plano: trata como offline para o push (o usuário não
    // está olhando, mesmo com o socket ainda conectado).
    const userAway = isUserAway(uid);
    if (!userAway && isUserViewing(uid, { channel_id: pub.channel_id, dm_id: pub.dm_id })) continue;
    const mentioned = mentionedIds.includes(uid);
    if (isOnline(uid) && !userAway && !mentioned) continue; // online em outra conversa: só com menção
    // Notificação genérica, sem conteúdo: só avisa que há mensagens novas
    // e quantas estão pendentes. Nada de quem enviou, onde, nem o texto.
    const count = pendingCount(uid);
    const body = count > 1 ? `Tem ${count} mensagens novas` : 'Tem 1 mensagem nova';
    sendPushToUser(uid, { title: 'TMX', body, tag, url }).catch(() => {});
    // Push nativo para quem está no APK (token FCM); sem token, só Web Push.
    sendFcmToUser(uid, { title: 'TMX', body, tag, url }).catch(() => {});
  }
}

module.exports = { isPushConfigured, vapidPublicKey, isFcmConfigured, validateFcmToken, sendPushToUser, sendFcmToUser, notifyNewMessage };
