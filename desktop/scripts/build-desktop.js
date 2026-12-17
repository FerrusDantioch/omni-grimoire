/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { packager } = require('@electron/packager');

const DESKTOP_ROOT = path.resolve(__dirname, '..');
const APP_ROOT = path.resolve(DESKTOP_ROOT, '..');
const pkg = require('../package.json');
const electronPkg = require('../node_modules/electron/package.json');

async function buildDesktop() {
  const iconPath = path.join(DESKTOP_ROOT, 'assets', 'icon.ico');
  if (!fs.existsSync(iconPath)) {
    throw new Error(`Icône desktop introuvable : ${iconPath}. Lance d’abord scripts/generate-icon.js.`);
  }

  const distDir = path.join(APP_ROOT, 'dist');
  const webAssets = await import(
    pathToFileURL(path.join(APP_ROOT, 'scripts', 'web-assets.mjs')).href
  );
  const runtimeFiles = webAssets.collectDistRuntimeFiles(distDir);
  if (!Array.isArray(runtimeFiles) || runtimeFiles.length === 0) {
    throw new Error('Aucun fichier runtime collecté depuis dist/.');
  }

  const stageDir = path.join(DESKTOP_ROOT, '.stage-build');
  const outDir = path.join(DESKTOP_ROOT, 'dist');
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(stageDir, 'app'), { recursive: true });
  fs.mkdirSync(path.join(stageDir, 'assets'), { recursive: true });

  for (const file of ['main.js', 'preload.js', 'storage-store.js', 'shortcut-helper.js', 'package.json']) {
    fs.copyFileSync(path.join(DESKTOP_ROOT, file), path.join(stageDir, file));
  }
  fs.copyFileSync(iconPath, path.join(stageDir, 'assets', 'icon.ico'));
  const pngIcon = path.join(DESKTOP_ROOT, 'assets', 'icon.png');
  if (fs.existsSync(pngIcon)) {
    fs.copyFileSync(pngIcon, path.join(stageDir, 'assets', 'icon.png'));
  }

  for (const rel of runtimeFiles) {
    const dest = path.join(stageDir, 'app', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(distDir, rel), dest);
  }

  try {
    const appPaths = await packager({
      dir: stageDir,
      out: outDir,
      name: 'Omni-Grimoire',
      executableName: 'Omni-Grimoire',
      platform: 'win32',
      arch: 'x64',
      electronVersion: electronPkg.version,
      appVersion: pkg.version,
      icon: iconPath,
      overwrite: true,
      asar: false,
      prune: false,
      win32metadata: {
        CompanyName: 'Ferrus Dantioch — Omni-système',
        FileDescription: 'Omni-Grimoire — Compagnon de jeu de rôle hors ligne',
        ProductName: 'Omni-Grimoire',
        OriginalFilename: 'Omni-Grimoire.exe',
      },
    });

    const bundleDir = appPaths[0];
    const exePath = path.join(bundleDir, 'Omni-Grimoire.exe');
    if (!fs.existsSync(exePath)) {
      throw new Error(`Exécutable attendu introuvable : ${exePath}`);
    }
    const sizeMb = (fs.statSync(exePath).size / (1024 * 1024)).toFixed(1);
    console.log(`Build PC terminé : ${exePath} (${sizeMb} Mo)`);
    return exePath;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  buildDesktop().catch((err) => {
    console.error('Échec du build desktop Omni-Grimoire :', err);
    process.exit(1);
  });
}

module.exports = { buildDesktop };
