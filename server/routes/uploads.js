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
const ALLOWED_AUDIO = { 'audio/webm': '.webm', 'audio/mp4': '.mp4', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/x-m4a': '.m4a', 'audio/wav': '.wav', 'audio/aac': '.aac' };
const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 120 * 1024 * 1024;
const AUDIO_MAX = 10 * 1024 * 1024;
const ALL_EXT = { ...ALLOWED_MEDIA, ...ALLOWED_AUDIO };
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + (ALL_EXT[file.mimetype] || '.bin'))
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
  fileFilter: (req, file, cb) => ALLOWED_AUDIO[file.mimetype] ? cb(null, true) : cb(new Error('Tipo de áudio não permitido. Use WEBM, MP4, MP3, OGG, M4A, WAV ou AAC.'))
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
