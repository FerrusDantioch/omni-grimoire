// Vérifications statiques multi-cibles (Capacitor Android, Electron isolé, edge-to-edge, charte, documentation).
// Lancement : node --test tests/verifier-statique.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(__dirname, '..');

const lire = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8');
const existe = (rel) => fs.existsSync(path.join(RACINE, rel));

function lireDimensionsPng(rel) {
  const buf = fs.readFileSync(path.join(RACINE, rel));
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} : signature PNG invalide`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${rel} : bloc IHDR manquant`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
    size: buf.length,
  };
}

function inspecterPng(rel, colorTypeAttendu) {
  const buf = fs.readFileSync(path.join(RACINE, rel));
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} : signature PNG invalide`);
  const chunks = [];
  const idatParts = [];
  let offset = 8;
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    chunks.push(type);
    if (type === 'IDAT') {
      idatParts.push(buf.subarray(offset + 8, offset + 8 + length));
    }
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  assert.equal(offset, buf.length, `${rel} : données résiduelles après IEND`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  assert.equal(bitDepth, 8, `${rel} : profondeur 8 bits attendue`);
  assert.equal(colorType, colorTypeAttendu, `${rel} : colorType ${colorTypeAttendu} attendu`);

  const canaux = colorTypeAttendu === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const stride = width * canaux + 1;
  assert.equal(raw.length, stride * height, `${rel} : taille décompressée incohérente`);
  const pixel = (x, y) => {
    const rowStart = y * stride;
    assert.equal(raw[rowStart], 0, `${rel} : filtre PNG ligne ${y} inattendu`);
    const p = rowStart + 1 + x * canaux;
    return Array.from(raw.subarray(p, p + canaux));
  };
  return {
    width,
    height,
    bitDepth,
    colorType,
    size: buf.length,
    chunks,
    corners: [
      pixel(0, 0),
      pixel(width - 1, 0),
      pixel(0, height - 1),
      pixel(width - 1, height - 1),
    ],
  };
}

const inspecterPngRgba32 = (rel) => inspecterPng(rel, 6);
const inspecterPngRgb24 = (rel) => inspecterPng(rel, 2);

function listerFichiersRec(relDir, exts = null) {
  const absDir = path.join(RACINE, relDir);
  if (!fs.existsSync(absDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const rel = path.posix.join(relDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listerFichiersRec(rel, exts));
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(rel);
    }
  }
  return out;
}

test('1. Racine sans dépendance Electron et avec dépendances Capacitor 7', () => {
  const pkg = JSON.parse(lire('package.json'));
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const nom of Object.keys(deps)) {
    assert.ok(nom !== 'electron' && !nom.startsWith('@electron/'), `Dépendance Electron interdite à la racine : ${nom}`);
  }
  for (const capDep of ['@capacitor/core', '@capacitor/android', '@capacitor/filesystem', '@capacitor/preferences', '@capacitor/cli']) {
    assert.ok(deps[capDep], `Dépendance Capacitor manquante à la racine : ${capDep}`);
  }

  assert.ok(existe('package-lock.json'), 'package-lock.json manquant');
  const lock = JSON.parse(lire('package-lock.json'));
  for (const p of Object.keys(lock.packages || {})) {
    assert.ok(
      !/(^|\/)node_modules\/(@electron\/|electron$)/.test(p),
      `package-lock.json racine ne doit pas contenir Electron (${p})`
    );
  }
});

test('2. Configuration Capacitor et Android (Play Store : SDK 24/36, HTTPS, zéro INTERNET)', () => {
  const cap = JSON.parse(lire('capacitor.config.json'));
  assert.equal(cap.appId, 'com.omnisysteme.grimoire');
  assert.equal(cap.appName, 'Omni-Grimoire');
  assert.equal(cap.webDir, 'www');
  assert.equal(cap.server?.androidScheme, 'https');
  assert.equal(cap.server?.cleartext, false);
  assert.equal(cap.android?.backgroundColor, '#14111d');
  assert.equal(cap.android?.allowMixedContent, false);
  assert.equal(cap.android?.webContentsDebuggingEnabled, false);
  assert.equal(cap.android?.adjustMarginsForEdgeToEdge, 'disable');

  const vars = lire('android/variables.gradle');
  assert.match(vars, /minSdkVersion\s*=\s*24\b/);
  assert.match(vars, /compileSdkVersion\s*=\s*36\b/);
  assert.match(vars, /targetSdkVersion\s*=\s*36\b/);

  const buildGradle = lire('android/app/build.gradle');
  assert.match(buildGradle, /namespace\s+["']com\.omnisysteme\.grimoire["']/);
  assert.match(buildGradle, /applicationId\s+["']com\.omnisysteme\.grimoire["']/);
  assert.match(buildGradle, /versionCode\s+110\b/);
  assert.match(buildGradle, /versionName\s+"1\.1\.0"/);

  const manifestXml = lire('android/app/src/main/AndroidManifest.xml');
  assert.match(manifestXml, /android:usesCleartextTraffic\s*=\s*"false"/);
  assert.match(manifestXml, /android:windowSoftInputMode\s*=\s*"adjustResize"/);
  assert.equal(/android\.permission\.INTERNET/.test(manifestXml), false, 'Aucune permission INTERNET ne doit être déclarée');
});

test('3. Protection edge-to-edge Android 15/16 (MainActivity, styles.xml, CSS safe-area-inset et barres opaques)', () => {
  const mainActivity = lire('android/app/src/main/java/com/omnisysteme/grimoire/MainActivity.java');
  assert.match(mainActivity, /WindowCompat\.getInsetsController/);
  assert.match(mainActivity, /ViewCompat\.setOnApplyWindowInsetsListener/);
  assert.match(mainActivity, /WindowInsetsCompat\.Type\.systemBars\(\)/);
  assert.match(mainActivity, /WindowInsetsCompat\.Type\.displayCutout\(\)/);
  assert.match(mainActivity, /WindowInsetsCompat\.Type\.ime\(\)/);
  assert.match(mainActivity, /WindowInsetsCompat\.CONSUMED/);

  const stylesXml = lire('android/app/src/main/res/values/styles.xml');
  assert.match(stylesXml, /android:windowBackground/);
  assert.match(stylesXml, /android:statusBarColor/);
  assert.match(stylesXml, /android:navigationBarColor/);
  assert.match(stylesXml, /android:windowLightStatusBar/);

  const globalCss = lire('src/styles/global.css');
  assert.match(globalCss, /env\(safe-area-inset-top,\s*0px\)/);
  assert.match(globalCss, /env\(safe-area-inset-bottom,\s*0px\)/);
  const topbarBlock = globalCss.match(/\.topbar\s*\{([^}]*)\}/);
  assert.ok(topbarBlock && /background:\s*var\(--bg-1\)/.test(topbarBlock[1]), '.topbar doit être opaque');
  assert.doesNotMatch(topbarBlock[1], /transparent|backdrop-filter/);
  const tabbarBlock = globalCss.match(/\.tabbar\s*\{([^}]*)\}/);
  assert.ok(tabbarBlock && /background:\s*var\(--bg-1\)/.test(tabbarBlock[1]), '.tabbar doit être opaque');
  assert.doesNotMatch(tabbarBlock[1], /transparent|backdrop-filter/);

  const diceCss = lire('src/components/dice.css');
  assert.match(diceCss, /env\(safe-area-inset-bottom,\s*0px\)/);
  const pdfCss = lire('src/views/pdf.css');
  assert.match(pdfCss, /env\(safe-area-inset-top,\s*0px\)/);
});

test('4. Identité Omni-Grimoire, manifeste PWA, icônes PNG 32 bits, visuels Play Store (512×512 et 1024×500) et adaptatives Android', () => {
  assert.match(lire('index.html'), /<title>Omni-Grimoire<\/title>/);

  const stringsXml = lire('android/app/src/main/res/values/strings.xml');
  assert.match(stringsXml, /<string name="app_name">Omni-Grimoire<\/string>/);
  assert.match(stringsXml, /<string name="title_activity_main">Omni-Grimoire<\/string>/);

  const viteCfg = lire('vite.config.js');
  assert.match(viteCfg, /injectRegister:\s*null/);
  assert.match(viteCfg, /name:\s*['"]Omni-Grimoire['"]/);
  assert.match(viteCfg, /short_name:\s*['"]Omni-Grimoire['"]/);
  assert.match(viteCfg, /display:\s*['"]standalone['"]/);
  assert.match(viteCfg, /background_color:\s*['"]#14111d['"]/i);
  assert.match(viteCfg, /theme_color:\s*['"]#14111d['"]/i);

  for (const relManifest of ['dist/manifest.webmanifest', 'www/manifest.webmanifest']) {
    if (!existe(relManifest)) continue;
    const m = JSON.parse(lire(relManifest));
    assert.equal(m.name, 'Omni-Grimoire');
    assert.equal(m.short_name, 'Omni-Grimoire');
    assert.equal(m.display, 'standalone');
    assert.equal(m.theme_color.toLowerCase(), '#14111d');
    assert.equal(m.background_color.toLowerCase(), '#14111d');
    assert.ok((m.icons || []).some((i) => i.src === 'icons/icon-192.png' && i.sizes === '192x192'));
    assert.ok((m.icons || []).some((i) => i.src === 'icons/icon-512.png' && i.sizes === '512x512'));
  }

  for (const [rel, expected] of [
    ['public/icons/icon-192.png', 192],
    ['public/icons/icon-512.png', 512],
    ['public/icons/icon-maskable-192.png', 192],
    ['public/icons/icon-maskable-512.png', 512],
  ]) {
    const info = inspecterPngRgba32(rel);
    assert.equal(info.width, expected, `${rel} largeur`);
    assert.equal(info.height, expected, `${rel} hauteur`);
    for (const [r, g, b, a] of info.corners) {
      assert.equal(a, 255, `${rel} doit avoir des coins opaques`);
      assert.ok(r <= 45 && g <= 45 && b <= 45, `${rel} doit avoir un fond sombre plein`);
    }
  }

  // Icône Play Store 512×512 PNG 32 bits, fond plein sans coins arrondis artificiels
  assert.ok(existe('assets/store-icon-512.png'), 'assets/store-icon-512.png manquante');
  const storeInfo = inspecterPngRgba32('assets/store-icon-512.png');
  assert.equal(storeInfo.width, 512);
  assert.equal(storeInfo.height, 512);
  const ESSENTIELS = new Set(['IHDR', 'IDAT', 'IEND']);
  for (const c of storeInfo.chunks) {
    assert.ok(ESSENTIELS.has(c), `assets/store-icon-512.png contient un chunk non essentiel : ${c}`);
  }
  for (const [r, g, b, a] of storeInfo.corners) {
    assert.equal(a, 255, 'assets/store-icon-512.png : aucun coin arrondi transparent autorisé');
    assert.ok(r <= 45 && g <= 45 && b <= 45, 'assets/store-icon-512.png : coin sombre attendu (#14111d/#0e0d12)');
  }
  assert.equal(existe('android/app/src/main/res/store-icon-512.png'), false);
  assert.equal(existe('www/assets/store-icon-512.png'), false);

  // Bannière Play Store (Feature Graphic) 1024×500 PNG 24 bits sans transparence (max 15 Mo)
  assert.ok(existe('assets/store-feature-1024x500.png'), 'assets/store-feature-1024x500.png manquante');
  const featureInfo = inspecterPngRgb24('assets/store-feature-1024x500.png');
  assert.equal(featureInfo.width, 1024);
  assert.equal(featureInfo.height, 500);
  assert.ok(
    featureInfo.size > 0 && featureInfo.size <= 15 * 1024 * 1024,
    'assets/store-feature-1024x500.png : taille hors limite Play Store (max 15 Mo)'
  );
  for (const c of featureInfo.chunks) {
    assert.ok(ESSENTIELS.has(c), `assets/store-feature-1024x500.png contient un chunk non essentiel : ${c}`);
  }
  for (const [r, g, b] of featureInfo.corners) {
    assert.ok(r <= 80 && g <= 80 && b <= 100, 'assets/store-feature-1024x500.png : coin sombre attendu');
  }
  assert.equal(existe('android/app/src/main/res/store-feature-1024x500.png'), false);
  assert.equal(existe('www/assets/store-feature-1024x500.png'), false);

  assert.ok(existe('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'));
  assert.ok(existe('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml'));
  assert.match(lire('android/app/src/main/res/values/ic_launcher_background.xml'), /#14111d/i);

  for (const densite of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    for (const fichier of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const rel = `android/app/src/main/res/mipmap-${densite}/${fichier}`;
      assert.ok(existe(rel), `Icône adaptative manquante : ${rel}`);
      lireDimensionsPng(rel);
    }
  }
});

test('5. Dossier www/ (si généré) ne contient que les fichiers runtime attendus sans sw.js', () => {
  if (!existe('www')) return;

  assert.ok(existe('www/index.html'));
  assert.ok(existe('www/manifest.webmanifest'));
  assert.ok(existe('www/licences-tierces.txt'));
  assert.ok(existe('www/theme-init.js'));
  assert.ok(existe('www/icons/icon-192.png'));
  assert.ok(existe('www/icons/icon-512.png'));

  const assets = listerFichiersRec('www/assets');
  assert.ok(assets.some((f) => f.endsWith('.js') || f.endsWith('.mjs')), 'Actifs JS absents de www/assets/');
  assert.ok(assets.some((f) => f.endsWith('.css')), 'CSS absent de www/assets/');
  assert.ok(assets.some((f) => f.includes('oxanium') && f.endsWith('.woff2')), 'Police Oxanium absente de www/assets/');
  assert.ok(assets.some((f) => f.includes('literata') && f.endsWith('.woff2')), 'Police Literata absente de www/assets/');
  assert.ok(assets.some((f) => f.includes('jetbrains-mono') && f.endsWith('.woff2')), 'Police JetBrains Mono absente de www/assets/');

  for (const interdit of ['www/sw.js', 'www/registerSW.js', 'www/desktop', 'www/tests', 'www/android', 'www/src', 'www/scripts', 'www/node_modules']) {
    assert.equal(existe(interdit), false, `Élément non-runtime présent dans www/ : ${interdit}`);
  }
  assert.equal(assets.some((f) => /workbox-/i.test(f)), false, 'workbox-*.js ne doit pas être copié dans www/');
});

test('6. Enveloppe desktop/ isolée, durcie (contextIsolation/sandbox/réseau/SW) et syntaxe valide', () => {
  const desktopPkg = JSON.parse(lire('desktop/package.json'));
  assert.equal(desktopPkg.private, true);
  assert.equal(desktopPkg.productName, 'Omni-Grimoire');
  assert.ok(desktopPkg.devDependencies?.electron);
  assert.ok(desktopPkg.devDependencies?.['@electron/packager']);

  const mainJs = lire('desktop/main.js');
  assert.match(mainJs, /contextIsolation\s*:\s*true/);
  assert.match(mainJs, /nodeIntegration\s*:\s*false/);
  assert.match(mainJs, /sandbox\s*:\s*true/);
  assert.match(mainJs, /onBeforeRequest/);
  assert.match(mainJs, /will-navigate/);
  assert.match(mainJs, /protocol\.handle\(\s*['"]app['"]/);

  const preloadJs = lire('desktop/preload.js');
  assert.match(preloadJs, /exposeInMainWorld\(\s*['"]omniDesktop['"]/);

  const mainEntry = lire('src/main.jsx');
  assert.match(mainEntry, /estContexteNatif\(\)/);
  assert.match(mainEntry, /desactiverServiceWorkerSiNatif\(\)/);

  assert.ok(existe('desktop/lancer-omni-grimoire.cmd'));
  assert.ok(existe('Lancer Omni-Grimoire.cmd'));
  assert.ok(existe('desktop/assets/icon.ico'));
  const ico = fs.readFileSync(path.join(RACINE, 'desktop/assets/icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  const icoCount = ico.readUInt16LE(4);
  assert.ok(icoCount >= 4, `icon.ico doit contenir au moins 4 tailles (trouvé ${icoCount})`);
  const icoWidths = [];
  for (let i = 0; i < icoCount; i += 1) {
    icoWidths.push(ico[6 + i * 16]);
  }
  assert.ok(icoWidths.includes(0), 'icon.ico doit inclure la taille 256×256');
  assert.ok(icoWidths.includes(16), 'icon.ico doit inclure la taille 16×16');

  for (const rel of [
    'desktop/main.js',
    'desktop/preload.js',
    'desktop/storage-store.js',
    'desktop/shortcut-helper.js',
    'desktop/scripts/generate-icon.js',
    'desktop/scripts/build-desktop.js',
    'desktop/scripts/create-desktop-shortcut.js',
    'desktop/scripts/smoke-test.mjs',
    'scripts/icon-svg.cjs',
    'scripts/render-icons-electron.cjs',
    'scripts/web-assets.mjs',
    'scripts/prepare-web.mjs',
    'scripts/sync-android-icons.mjs',
    'src/lib/platform.js',
  ]) {
    assert.ok(existe(rel), `Script manquant : ${rel}`);
    execFileSync(process.execPath, ['--check', path.join(RACINE, rel)], { stdio: 'pipe' });
  }
});

test('7. Charte Omni-Système, polices hors ligne, licence CC BY-NC-ND 4.0, nettoyage textes navigateur et MULTI-TARGET-PREP.md', () => {
  const globalCss = lire('src/styles/global.css');
  assert.match(globalCss, /#14111d/i);
  assert.match(globalCss, /#a777ff/i);
  assert.match(globalCss, /@font-face[\s\S]*Oxanium/i);
  assert.match(globalCss, /@font-face[\s\S]*Literata/i);
  assert.match(globalCss, /@font-face[\s\S]*JetBrains Mono/i);

  for (const font of ['src/assets/oxanium.woff2', 'src/assets/literata.woff2', 'src/assets/jetbrains-mono.woff2']) {
    assert.ok(existe(font), `Police hors ligne manquante : ${font}`);
    assert.ok(fs.statSync(path.join(RACINE, font)).size > 1000);
  }

  assert.match(lire('index.html'), /font-src\s+'self'/);

  const policesOfl = lire('POLICES-OFL.txt');
  assert.ok(policesOfl.includes('Omni-Grimoire'));
  assert.equal(/Omni-Oracle|Omni-Time|Omni-Calculateur/i.test(policesOfl), false);

  const docMulti = lire('MULTI-TARGET-PREP.md');
  for (const [nom, contenu] of [
    ['src/views/SettingsView.jsx', lire('src/views/SettingsView.jsx')],
    ['README.md', lire('README.md')],
    ['MULTI-TARGET-PREP.md', docMulti],
  ]) {
    assert.ok(contenu.includes('Ferrus Dantioch'), `Auteur manquant dans ${nom}`);
    assert.ok(contenu.includes('BY-NC-ND 4.0'), `Licence manquante dans ${nom}`);
    assert.ok(contenu.includes('omni-systeme.choking513@passmail.net'), `Contact manquant dans ${nom}`);
  }

  for (const token of ['cap:sync', 'JAVA_HOME', 'bundleRelease', 'desktop:build', 'desktop:shortcut', 'com.omnisysteme.grimoire']) {
    assert.ok(docMulti.includes(token), `MULTI-TARGET-PREP.md doit documenter ${token}`);
  }
  assert.ok(/Play\s+Store/i.test(docMulti));

  // Aucune mention résiduelle de stockage « dans/sur/de ton navigateur »
  const forbiddenBrowserStorageRe = /(?:stockage\s+local\s+de\s+ton\s+navigateur|(?:stock[eé]s?|enregistr[eé]s?|conserv[eé]s?|restent)\s+(?:dans|sur)\s+(?:le|ton)\s+navigateur)/i;
  for (const rel of [
    ...listerFichiersRec('src', ['.js', '.jsx']),
    'index.html',
    'vite.config.js',
    'README.md',
    'MULTI-TARGET-PREP.md',
  ]) {
    assert.equal(
      forbiddenBrowserStorageRe.test(lire(rel)),
      false,
      `Mention résiduelle de stockage dans le navigateur trouvée dans ${rel}`
    );
  }
});
