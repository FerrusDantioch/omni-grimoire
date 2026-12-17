/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { runElectronIconRenderer } = require('../../scripts/icon-svg.cjs');

const DESKTOP_ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(DESKTOP_ROOT, 'assets');

function generateIcons() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const png256Path = path.join(ASSETS_DIR, 'icon.png');
  const icoPath = path.join(ASSETS_DIR, 'icon.ico');

  const { ran } = runElectronIconRenderer('--desktop-only');
  if (!ran && (!fs.existsSync(png256Path) || !fs.existsSync(icoPath))) {
    throw new Error('Icônes desktop manquantes et Electron absent dans desktop/node_modules.');
  }

  return { png256Path, icoPath };
}

if (require.main === module) {
  const out = generateIcons();
  console.log(`Icônes desktop générées : ${out.png256Path} et ${out.icoPath}`);
}

module.exports = { generateIcons };
