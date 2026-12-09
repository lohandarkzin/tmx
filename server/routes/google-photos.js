// TMX — Google Fotos (Picker API): autorização OAuth, sessões e importação.
// Todas as rotas exigem login no TMX (requireAuth). Sem GOOGLE_CLIENT_ID e
// GOOGLE_CLIENT_SECRET configurados, respondem 501 com mensagem clara.
// Tokens do Google nunca saem do servidor.
const express = require('express');
const { requireAuth } = require('../auth');
const gp = require('../google-photos');
const router = express.Router();

function notConfigured(res) {
  return res.status(501).json({
    error: 'Google Fotos não está configurado no servidor. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI nas variáveis de ambiente (veja o README) e reinicie o TMX.',
  });
}

// GET /api/google-photos/status
router.get('/status', requireAuth, (req, res) => {
  res.json({ configured: gp.isConfigured(), connected: gp.isConfigured() && gp.isConnected(req.user.id) });
});

// GET /api/google-photos/auth-url
router.get('/auth-url', requireAuth, (req, res) => {
  if (!gp.isConfigured()) return notConfigured(res);
  const state = gp.createState(req.user.id);
  res.json({ url: gp.authUrl(req, state) });
});

// GET /api/google-photos/callback?code=...&state=...
// O Google redireciona o navegador para cá após a autorização.
router.get('/callback', requireAuth, async (req, res) => {
  if (!gp.isConfigured()) return res.status(501).send('Google Fotos não está configurado no servidor.');
  const { code, state, error } = req.query;
  if (error) return res.redirect('/?google_photos=error');
  if (!code || !state || !gp.consumeState(String(state), req.user.id)) {
    return res.status(400).send('Autorização do Google inválida ou expirada. Tente novamente.');
  }
  try {
    const tokens = await gp.exchangeCode(String(code), req);
    gp.saveTokens(req.user.id, tokens);
    res.redirect('/?google_photos=connected');
  } catch (e) {
    console.error('[TMX] Google Fotos callback:', e.message);
    res.redirect('/?google_photos=error');
  }
});

// POST /api/google-photos/disconnect
router.post('/disconnect', requireAuth, (req, res) => {
  gp.disconnect(req.user.id);
  res.json({ ok: true });
});

// POST /api/google-photos/session — cria sessão e devolve pickerUri
router.post('/session', requireAuth, async (req, res) => {
  if (!gp.isConfigured()) return notConfigured(res);
  try {
    const session = await gp.createSession(req.user.id);
    res.json({ id: session.id, pickerUri: session.pickerUri, expireTime: session.expireTime || null });
  } catch (e) {
    res.status(502).json({ error: 'Não foi possível criar a sessão do Google Fotos: ' + e.message });
  }
});

// GET /api/google-photos/session/:id — status da sessão (polling)
router.get('/session/:id', requireAuth, async (req, res) => {
  if (!gp.isConfigured()) return notConfigured(res);
  try {
    const session = await gp.getSession(req.user.id, req.params.id);
    res.json({ id: session.id, mediaItemsSet: Boolean(session.mediaItemsSet), pollingConfig: session.pollingConfig || null });
  } catch (e) {
    res.status(502).json({ error: 'Não foi possível consultar a sessão do Google Fotos: ' + e.message });
  }
});

// POST /api/google-photos/import { sessionId, mediaItemIds? }
// Baixa os itens escolhidos e devolve [{ path, media_type, filename }].
router.post('/import', requireAuth, async (req, res) => {
  if (!gp.isConfigured()) return notConfigured(res);
  const sessionId = req.body.sessionId ? String(req.body.sessionId) : '';
  if (!sessionId) return res.status(400).json({ error: 'Informe sessionId' });
  try {
    const session = await gp.getSession(req.user.id, sessionId);
    if (!session.mediaItemsSet) return res.status(409).json({ error: 'Escolha as fotos no Google Fotos e toque em Concluir antes de importar.' });
    let items = await gp.listMediaItems(req.user.id, sessionId);
    const wanted = Array.isArray(req.body.mediaItemIds) ? new Set(req.body.mediaItemIds.map(String)) : null;
    if (wanted) items = items.filter(i => wanted.has(String(i.id)));
    if (items.length === 0) return res.status(404).json({ error: 'Nenhuma foto escolhida nesta sessão.' });
    if (items.length > 10) items = items.slice(0, 10);
    const imported = [];
    const skipped = [];
    for (const item of items) {
      try {
        const result = await gp.downloadItem(req.user.id, item);
        if (result.skipped) skipped.push(result.reason);
        else imported.push(result);
      } catch (e) { skipped.push(e.message); }
    }
    await gp.deleteSession(req.user.id, sessionId);
    if (imported.length === 0) return res.status(400).json({ error: 'Não foi possível importar as fotos escolhidas.' + (skipped[0] ? ' ' + skipped[0] : '') });
    res.json({ items: imported, skipped });
  } catch (e) {
    res.status(502).json({ error: 'Falha ao importar do Google Fotos: ' + e.message });
  }
});

module.exports = router;
