// Helpers de "Nomes cadastrados" (identidades) — só administradores podem usar.
const { db } = require('./db');

function isValidColor(c) { return /^#[0-9a-fA-F]{6}$/.test(c || ''); }

function lookupIdentity(id) {
  const n = parseInt(id, 10);
  if (!n) return null;
  return db.prepare('SELECT * FROM identities WHERE id=?').get(n) || null;
}

// Valida o uso de uma identidade no envio de mensagem.
// Retorna { identity_id, identity_name, identity_color } (todos null quando
// nenhuma identidade foi informada). Lança erro com .status para o handler.
function resolveIdentityForSend(user, identityId) {
  if (identityId === undefined || identityId === null || identityId === '') {
    return { identity_id: null, identity_name: null, identity_color: null };
  }
  if (!user || user.role !== 'admin') {
    const e = new Error('Apenas administradores podem enviar usando um nome cadastrado');
    e.status = 403;
    throw e;
  }
  const ident = lookupIdentity(identityId);
  if (!ident) {
    const e = new Error('Nome cadastrado não encontrado');
    e.status = 404;
    throw e;
  }
  return { identity_id: ident.id, identity_name: ident.name, identity_color: ident.color };
}

module.exports = { isValidColor, lookupIdentity, resolveIdentityForSend };
