const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { requireAuth } = require('../auth');
const router = express.Router();
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const ALLOWED = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e9) + (ALLOWED[file.mimetype] || '.bin'))
});
const upload = multer({
  storage,
  limits: { fileSize: (parseInt(process.env.UPLOAD_MAX_MB || '5', 10)) * 1024 * 1024 },
  fileFilter: (req, file, cb) => ALLOWED[file.mimetype] ? cb(null, true) : cb(new Error('Tipo de arquivo não permitido. Use JPG, PNG, WEBP ou GIF.'))
});
router.post('/image', requireAuth, (req, res) => {
  upload.single('image')(req, res, err => {
    if (err) return res.status(400).json({ error: err.message || 'Falha no upload' });
    if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
    res.json({ path: '/uploads/' + req.file.filename, filename: req.file.filename });
  });
});
router.post('/avatar', requireAuth, (req, res) => {
  upload.single('image')(req, res, err => {
    if (err) return res.status(400).json({ error: err.message || 'Falha no upload' });
    if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
    const { db } = require('../db');
    db.prepare('UPDATE users SET avatar=? WHERE id=?').run('/uploads/' + req.file.filename, req.user.id);
    res.json({ path: '/uploads/' + req.file.filename });
  });
});
module.exports = router;
