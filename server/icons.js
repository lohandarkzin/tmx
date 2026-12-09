// Gera os ícones do PWA (PNG) em tempo de execução, em Node puro.
// Motivo: os ícones são arquivos binários e o fluxo de deploy do projeto
// (GitHub via snapshot) só transporta arquivos de texto — gerar no servidor
// garante que o Railway sirva os mesmos ícones sem arquivo binário no repo.
const zlib = require('zlib');

// Fonte 5x7 para as letras T, M e X ("1" = pixel branco)
const FONT = {
  T: ['01110', '00100', '00100', '00100', '00100', '00100', '00100'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
};

const BG = [0x7c, 0x3a, 0xed]; // #7c3aed (roxo)
const FG = [0xff, 0xff, 0xff];

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function pngIcon(size) {
  const scale = Math.max(4, Math.floor(size / 19));
  const gw = 17 * scale; // 3 letras de 5 + 2 espaços
  const gh = 7 * scale;
  const ox = Math.floor((size - gw) / 2);
  const oy = Math.floor((size - gh) / 2);
  const letters = ['T', 'M', 'X'];

  const raw = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 3);
    raw[rowStart] = 0; // filtro: nenhum
    for (let x = 0; x < size; x++) {
      let color = BG;
      const lx = x - ox;
      const ly = y - oy;
      if (lx >= 0 && ly >= 0 && lx < gw && ly < gh) {
        const col = Math.floor(lx / scale);
        const row = Math.floor(ly / scale);
        const letterIdx = Math.floor(col / 6);
        const px = col % 6;
        if (letterIdx < 3 && px < 5 && FONT[letters[letterIdx]][row][px] === '1') color = FG;
      }
      const off = rowStart + 1 + x * 3;
      raw[off] = color[0];
      raw[off + 1] = color[1];
      raw[off + 2] = color[2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const cache = {};
function getIcon(size) {
  if (!cache[size]) {
    try {
      const assets = require('./logo-assets.json');
      const key = size === 192 ? 'icon192' : 'icon512';
      if (assets[key]) cache[size] = Buffer.from(assets[key], 'base64');
    } catch {}
    if (!cache[size]) cache[size] = pngIcon(size); // fallback: ícone "TMX" gerado
  }
  return cache[size];
}

function getBanner() {
  try {
    const assets = require('./logo-assets.json');
    if (assets.banner) return Buffer.from(assets.banner, 'base64');
  } catch {}
  return null;
}

module.exports = { getIcon, getBanner };
