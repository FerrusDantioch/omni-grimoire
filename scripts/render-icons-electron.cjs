/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { app, BrowserWindow } = require('electron');
const { buildGrimoireIconSvg } = require('./icon-svg.cjs');

const ROOT = path.resolve(__dirname, '..');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('high-dpi-support', '1');
app.on('window-all-closed', (e) => e.preventDefault());

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c ^= buffer[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba32(size, rgbaBuffer) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filtre PNG None
    rgbaBuffer.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bitDepth = 8
  ihdr[9] = 6; // colorType = 6 (RGBA 32 bits)
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;

  entries.forEach((entry, index) => {
    const base = index * 16;
    dir[base] = entry.size >= 256 ? 0 : entry.size;
    dir[base + 1] = entry.size >= 256 ? 0 : entry.size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(entry.png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

function applyPostProcess(rgba, size, { opaque = false, roundClip = false } = {}) {
  if (opaque) {
    for (let i = 3; i < rgba.length; i += 4) {
      rgba[i] = 255;
    }
  }
  if (roundClip) {
    const cx = size / 2;
    const cy = size / 2;
    const maxR = size * 0.48;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d > maxR + 0.75) {
          rgba[(y * size + x) * 4 + 3] = 0;
        } else if (d > maxR - 0.75) {
          const factor = Math.max(0, Math.min(1, (maxR + 0.75 - d) / 1.5));
          const idx = (y * size + x) * 4 + 3;
          rgba[idx] = Math.round(rgba[idx] * factor);
        }
      }
    }
  }
  return rgba;
}

async function rasterizeSvg(win, svgString, size) {
  const dataUri = `data:image/svg+xml;base64,${Buffer.from(svgString, 'utf8').toString('base64')}`;
  const base64Rgba = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.width = ${size};
    img.height = ${size};
    await new Promise((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) => reject(new Error('SVG load error'));
      img.src = ${JSON.stringify(dataUri)};
    });
    const canvas = document.createElement('canvas');
    canvas.width = ${size};
    canvas.height = ${size};
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, ${size}, ${size});
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, ${size}, ${size});
    const data = ctx.getImageData(0, 0, ${size}, ${size}).data;
    const u8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < u8.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  })()`);
  return Buffer.from(base64Rgba, 'base64');
}

async function run() {
  const args = new Set(process.argv.slice(2));
  const doPwa = args.has('--all') || args.has('--pwa-only') || args.size === 0;
  const doAndroid = args.has('--all') || args.has('--android-only') || args.size === 0;
  const doDesktop = args.has('--all') || args.has('--desktop-only') || args.size === 0;

  await app.whenReady();
  const win = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  try {
    await win.loadURL('data:text/html;charset=utf-8,<!doctype html><html><body></body></html>');

    const svgFull = buildGrimoireIconSvg({ mode: 'full', uid: 'og-full' });
    const svgMaskable = buildGrimoireIconSvg({ mode: 'maskable', uid: 'og-mask' });
    const svgForeground = buildGrimoireIconSvg({ mode: 'foreground', uid: 'og-fg' });
    const svgDesktop = buildGrimoireIconSvg({ mode: 'desktop', uid: 'og-desk' });

    const render = async (svg, size, opts) => {
      const rgba = applyPostProcess(await rasterizeSvg(win, svg, size), size, opts);
      return encodePngRgba32(size, rgba);
    };

    if (doPwa) {
      const storeDir = path.join(ROOT, 'assets');
      const pwaDir = path.join(ROOT, 'public', 'icons');
      fs.mkdirSync(storeDir, { recursive: true });
      fs.mkdirSync(pwaDir, { recursive: true });

      const png512 = await render(svgFull, 512, { opaque: true });
      fs.writeFileSync(path.join(storeDir, 'store-icon-512.png'), png512);
      fs.writeFileSync(path.join(pwaDir, 'icon-512.png'), png512);
      fs.writeFileSync(path.join(pwaDir, 'icon-192.png'), await render(svgFull, 192, { opaque: true }));
      fs.writeFileSync(
        path.join(pwaDir, 'icon-maskable-512.png'),
        await render(svgMaskable, 512, { opaque: true })
      );
      fs.writeFileSync(
        path.join(pwaDir, 'icon-maskable-192.png'),
        await render(svgMaskable, 192, { opaque: true })
      );
      fs.writeFileSync(
        path.join(pwaDir, 'apple-touch-icon.png'),
        await render(svgFull, 180, { opaque: true })
      );
      console.log('Icônes PWA + Play Store (assets/store-icon-512.png) générées.');
    }

    if (doAndroid) {
      const resDir = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
      if (fs.existsSync(resDir)) {
        const densities = [
          ['mdpi', 48, 108],
          ['hdpi', 72, 162],
          ['xhdpi', 96, 216],
          ['xxhdpi', 144, 324],
          ['xxxhdpi', 192, 432],
        ];
        for (const [density, legacySize, fgSize] of densities) {
          const dir = path.join(resDir, `mipmap-${density}`);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(
            path.join(dir, 'ic_launcher.png'),
            await render(svgFull, legacySize, { opaque: true })
          );
          fs.writeFileSync(
            path.join(dir, 'ic_launcher_round.png'),
            await render(svgMaskable, legacySize, { opaque: true, roundClip: true })
          );
          fs.writeFileSync(
            path.join(dir, 'ic_launcher_foreground.png'),
            await render(svgForeground, fgSize, { opaque: false })
          );
        }
        console.log('Icônes Android (5 densités) générées.');
      }
    }

    if (doDesktop) {
      const desktopAssets = path.join(ROOT, 'desktop', 'assets');
      fs.mkdirSync(desktopAssets, { recursive: true });
      const sizes = [256, 64, 48, 32, 16];
      const entries = [];
      for (const size of sizes) {
        entries.push({ size, png: await render(svgDesktop, size, { opaque: false }) });
      }
      fs.writeFileSync(path.join(desktopAssets, 'icon.png'), entries[0].png);
      fs.writeFileSync(path.join(desktopAssets, 'icon.ico'), encodeIco(entries));
      console.log('Icônes desktop (.png et .ico) générées.');
    }
  } finally {
    if (!win.isDestroyed()) win.destroy();
    app.exit(0);
  }
}

run().catch((err) => {
  console.error('Échec rendu icônes :', err);
  app.exit(1);
});
