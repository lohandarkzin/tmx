// .env simples (sem dependência extra)
try { const fs0 = require('fs'); const p0 = require('path').join(__dirname, '..', '.env'); if (fs0.existsSync(p0)) for (const line of fs0.readFileSync(p0, 'utf8').split('\n')) { const m = line.match(/^\s*([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim(); } } catch {}
const express = require('express');
const http = require('http');
const path = require('path');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { UPLOAD_DIR } = require('./db'); // schema + seed admin/canais
const { getIcon, getBanner } = require('./icons');
const { initSocket } = require('./socket');
const { startScheduler } = require('./scheduler');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN || true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
// Arquivo da conversa (link com ?name=): força download com o nome original.
// Sem o ?name= (foto/vídeo/áudio na conversa), serve normal para exibir.
app.use('/uploads', express.static(UPLOAD_DIR, {
  setHeaders: (res) => {
    const name = res.req && res.req.query && res.req.query.name;
    if (name) {
      const safe = String(name).replace(/["\r\n]/g, '').slice(0, 180);
      if (safe) res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safe)}`);
    }
  },
}));
// Ícones do PWA gerados em tempo de execução (ver server/icons.js)
app.get('/icons/icon-:size.png', (req, res) => {
  const size = Number(req.params.size);
  if (size !== 192 && size !== 512) return res.status(404).send('Ícone não encontrado');
  res.type('image/png');
  res.set('Cache-Control', 'public, max-age=86400');
  res.send(getIcon(size));
});
// Logo do TMX (banner da tela de login)
app.get('/logo.jpg', (req, res) => {
  const banner = getBanner();
  if (!banner) return res.status(404).send('Logo não encontrada');
  res.type('image/jpeg');
  res.set('Cache-Control', 'public, max-age=86400');
  res.send(banner);
});
app.use(express.static(path.join(__dirname, '..', 'public')));

const generalLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, message: { error: 'Muitas tentativas. Tente novamente em 15 minutos.' }, standardHeaders: true, legacyHeaders: false });
app.use('/api/', generalLimiter);
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth/register', loginLimiter);

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'TMX', time: new Date().toISOString() }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/channels', require('./routes/channels'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/dms', require('./routes/dms'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/admin/identities', require('./routes/identities'));
app.use('/api/admin/scheduled', require('./routes/scheduled'));
app.use('/api/search', require('./routes/search'));
app.use('/api/uploads', require('./routes/uploads'));
app.use('/api/google-photos', require('./routes/google-photos'));
app.use('/api/push', require('./routes/push'));
app.use('/api/alerts', require('./routes/alerts'));
app.use('/api/location', require('./routes/location'));
app.use('/api/checklist', require('./routes/checklist'));
app.use('/api/stress', require('./routes/stress'));
// Manifesto do PWA com o content-type correto
app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, '..', 'public', 'manifest.webmanifest'));
});
// SPA fallback
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Rota não encontrada' });
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Erro interno do servidor' }); });

initSocket(server);
startScheduler();
server.listen(PORT, () => console.log(`[TMX] Servidor rodando em http://localhost:${PORT}`));
module.exports = { app, server };
