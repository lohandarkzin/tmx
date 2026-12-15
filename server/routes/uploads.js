const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { requireAuth, requireAdmin } = require('../auth');
const { db, logAdmin, UPLOAD_DIR } = require('../db');
const router = express.Router();
const ALLOWED_IMAGE = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const ALLOWED_VIDEO = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
const ALLOWED_MEDIA = { ...ALLOWED_IMAGE, ...ALLOWED_VIDEO };
const ALLOWED_AUDIO = { 'audio/webm': '.webm', 'audio/mp4': '.mp4', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/opus': '.ogg', 'application/ogg': '.ogg', 'audio/x-m4a': '.m4a', 'audio/wav': '.wav', 'audio/aac': '.aac' };
// Áudio escolhido como arquivo (ex.: áudio do WhatsApp, que vem .opus):
// aceita também pela extensão, porque o aparelho nem sempre informa o
// tipo certo. .opus é guardado como .ogg (mesmo formato, toca no player).
const AUDIO_FILE_EXT = { opus: '.ogg', ogg: '.ogg', mp3: '.mp3', m4a: '.m4a', wav: '.wav', aac: '.aac', webm: '.webm', mp4: '.mp4' };
const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 120 * 1024 * 1024;
const AUDIO_MAX = 10 * 1024 * 1024;
// Arquivos/documentos: lista fechada de extensões seguras. Nada de
// executável nem HTML/SVG/JS — os uploads são servidos na mesma origem do
// TMX, então um .html enviado por alguém rodaria como página do site.
const ALLOWED_FILE_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt', 'ods', 'odp', 'zip', 'rar', '7z', 'epub']);
const FILE_MAX = 50 * 1024 * 1024;
function fileExtOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}
const ALL_EXT = { ...ALLOWED_MEDIA, ...ALLOWED_AUDIO };
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + (ALL_EXT[file.mimetype] || AUDIO_FILE_EXT[fileExtOf(file.originalname)] || '.bin'))
});
const mediaUpload = multer({
  storage,
  limits: { fileSize: VIDEO_MAX },
  fileFilter: (req, file, cb) => ALLOWED_MEDIA[file.mimetype] ? cb(null, true) : cb(new Error('Tipo de arquivo não permitido. Use JPG, PNG, WEBP, GIF, MP4, WEBM ou MOV.'))
});
const imageUpload = multer({
  storage,
  limits: { fileSize: IMAGE_MAX },
  fileFilter: (req, file, cb) => ALLOWED_IMAGE[file.mimetype] ? cb(null, true) : cb(new Error('Tipo de arquivo não permitido. Use JPG, PNG, WEBP ou GIF.'))
});
const audioUpload = multer({
  storage,
  limits: { fileSize: AUDIO_MAX },
  fileFilter: (req, file, cb) => (ALLOWED_AUDIO[file.mimetype] || AUDIO_FILE_EXT[fileExtOf(file.originalname)])
    ? cb(null, true)
    : cb(new Error('Tipo de áudio não permitido. Use MP3, OGG, OPUS, M4A, WAV ou AAC.'))
});
// Arquivo: a extensão vem do nome original (validada na lista fechada);
// o nome guardado no servidor é gerado, nunca o nome que veio do aparelho.
const fileStorage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + '.' + fileExtOf(file.originalname))
});
const fileUpload = multer({
  storage: fileStorage,
  limits: { fileSize: FILE_MAX },
  fileFilter: (req, file, cb) => ALLOWED_FILE_EXT.has(fileExtOf(file.originalname))
    ? cb(null, true)
    : cb(new Error('Tipo de arquivo não permitido. Use PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV, ZIP, RAR ou 7Z.'))
});
function mediaTypeOf(file) {
  return file.mimetype.startsWith('video/') ? 'video' : 'image';
}
function pickFile(req) {
  return (req.files && (req.files.image?.[0] || req.files.media?.[0])) || req.file || null;
}

// POST /api/uploads/image — imagens (até 5 MB) e vídeos (até 120 MB)
router.post('/image', requireAuth, (req, res) => {
  mediaUpload.fields([{ name: 'image', maxCount: 1 }, { name: 'media', maxCount: 1 }])(req, res, err => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Arquivo maior que o limite: vídeo até 120 MB, imagem até 5 MB' });
      return res.status(400).json({ error: err.message || 'Falha no upload' });
    }
    const file = pickFile(req);
    if (!file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    const type = mediaTypeOf(file);
    if (type === 'image' && file.size > IMAGE_MAX) {
      try { fs.unlinkSync(file.path); } catch {}
      return res.status(400).json({ error: 'Imagem maior que 5 MB' });
    }
    res.json({ path: '/uploads/' + file.filename, filename: file.filename, media_type: type });
  });
});
router.post('/avatar', requireAuth, (req, res) => {
  imageUpload.single('image')(req, res, err => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Imagem maior que 5 MB' });
      return res.status(400).json({ error: err.message || 'Falha no upload' });
    }
    if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
    db.prepare('UPDATE users SET avatar=? WHERE id=?').run('/uploads/' + req.file.filename, req.user.id);
    res.json({ path: '/uploads/' + req.file.filename });
  });
});

// POST /api/uploads/audio — mensagem de voz (até 10 MB).
router.post('/audio', requireAuth, (req, res) => {
  audioUpload.single('audio')(req, res, err => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Áudio maior que 10 MB' });
      return res.status(400).json({ error: err.message || 'Falha no upload' });
    }
    if (!req.file) return res.status(400).json({ error: 'Nenhum áudio enviado' });
    res.json({ path: '/uploads/' + req.file.filename, media_type: 'audio' });
  });
});

// POST /api/uploads/file — arquivo/documento (até 50 MB). Devolve também o
// nome original (só para mostrar na conversa e baixar com esse nome) e o
// tamanho. O nome original nunca vira caminho no servidor.
router.post('/file', requireAuth, (req, res) => {
  fileUpload.single('file')(req, res, err => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Arquivo maior que 50 MB' });
      return res.status(400).json({ error: err.message || 'Falha no upload' });
    }
    if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
    const original = path.basename(String(req.file.originalname || 'arquivo')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180) || 'arquivo';
    res.json({ path: '/uploads/' + req.file.filename, media_type: 'file', file_name: original, file_size: req.file.size });
  });
});

// GET /api/uploads/download/:filename — só administrador; baixa com attachment.
router.get('/download/:filename', requireAuth, requireAdmin, (req, res) => {
  const filename = path.basename(req.params.filename || '');
  if (!filename || filename.startsWith('.')) return res.status(400).json({ error: 'Arquivo inválido' });
  const full = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(404).json({ error: 'Arquivo não encontrado' });
  logAdmin(req.user.id, 'download_media', filename);
  res.download(full, filename);
});
module.exports = router;
