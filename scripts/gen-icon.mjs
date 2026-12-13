import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_DIR = path.resolve(__dirname, '..', 'build');
fs.mkdirSync(BUILD_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderFredIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size * 0.5;
  const cy = size * 0.52;
  const rBg = size * 0.46;

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = (y * size + x) * 4;
    const srcA = a / 255;
    const invA = 1 - srcA;
    rgba[idx] = Math.round(r * srcA + rgba[idx] * invA);
    rgba[idx + 1] = Math.round(g * srcA + rgba[idx + 1] * invA);
    rgba[idx + 2] = Math.round(b * srcA + rgba[idx + 2] * invA);
    rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * invA));
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - size * 0.5;
      const dist = Math.hypot(dx, dy);
      if (dist <= rBg) {
        // 哥特暗紫底 + 熔岩金边
        const t = dist / rBg;
        if (t > 0.89) {
          setPx(x, y, 255, 166, 43, 255);
        } else {
          const r = Math.round(36 + (1 - t) * 48);
          const g = Math.round(14 + (1 - t) * 20);
          const b = Math.round(58 + (1 - t) * 42);
          setPx(x, y, r, g, b, 255);
        }
      }
      // 卡通骷髅币/费雷德轮廓：顶部橘色呆毛 + 大圆脸 + 亮绿大眼 + 创可贴
      const fdx = (x - cx) / (size * 0.27);
      const fdy = (y - (cy + size * 0.04)) / (size * 0.25);
      const inFace = fdx * fdx + fdy * fdy <= 1.0;

      // 橘色呆毛区域
      const hdx = (x - cx) / (size * 0.30);
      const hdy = (y - (cy - size * 0.14)) / (size * 0.21);
      const spike = Math.sin((x / size) * 28) * 0.16;
      const inHair = hdx * hdx + (hdy + spike) * (hdy + spike) <= 0.88 && y < cy + size * 0.02;

      if (inHair) {
        setPx(x, y, 245, 118, 22, 255);
      }
      if (inFace) {
        setPx(x, y, 255, 206, 162, 255);
        // 眼睛
        const el = Math.hypot((x - (cx - size * 0.095)) / (size * 0.062), (y - (cy + size * 0.01)) / (size * 0.072));
        const er = Math.hypot((x - (cx + size * 0.095)) / (size * 0.062), (y - (cy + size * 0.01)) / (size * 0.072));
        if (el <= 1.0 || er <= 1.0) {
          setPx(x, y, 250, 252, 255, 255);
          if (el <= 0.56 || er <= 0.56) setPx(x, y, 42, 184, 88, 255);
          if (el <= 0.28 || er <= 0.28) setPx(x, y, 18, 22, 26, 255);
        }
        // 惊讶大嘴
        const md = Math.hypot((x - cx) / (size * 0.08), (y - (cy + size * 0.155)) / (size * 0.065));
        if (md <= 1.0) {
          setPx(x, y, 128, 24, 34, 255);
        }
        // 右颊米色创可贴
        const bx = x - (cx + size * 0.14);
        const by = y - (cy + size * 0.10);
        const rx = bx * 0.866 - by * 0.5;
        const ry = bx * 0.5 + by * 0.866;
        if (Math.abs(rx) < size * 0.075 && Math.abs(ry) < size * 0.025) {
          setPx(x, y, 244, 224, 186, 255);
        }
      }
    }
  }
  return encodePNG(size, size, rgba);
}

const png256 = renderFredIcon(256);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png256);

// 构造包含 256x256 PNG 的标准 ICO 文件
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);

const icoEntry = Buffer.alloc(16);
icoEntry[0] = 0; // 256
icoEntry[1] = 0; // 256
icoEntry[2] = 0;
icoEntry[3] = 0;
icoEntry.writeUInt16LE(1, 4);
icoEntry.writeUInt16LE(32, 6);
icoEntry.writeUInt32LE(png256.length, 8);
icoEntry.writeUInt32LE(22, 12);

fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), Buffer.concat([icoHeader, icoEntry, png256]));
console.log('Generated build/icon.png and build/icon.ico');
