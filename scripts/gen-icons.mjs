/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  buildGrimoireIconSvg,
  runElectronIconRenderer,
} = require('./icon-svg.cjs');

fs.writeFileSync(path.resolve('public/favicon.svg'), buildGrimoireIconSvg({ mode: 'favicon', uid: 'og-fav' }), 'utf8');
console.log('  -> public/favicon.svg');

const { ran } = runElectronIconRenderer('--all');
if (!ran) {
  console.warn(
    'Electron absent dans desktop/ : exécute `npm.cmd run desktop:install` pour regénérer les PNG/.ico via le moteur SVG.'
  );
  const required = [
    'assets/store-icon-512.png',
    'public/icons/icon-192.png',
    'public/icons/icon-512.png',
    'public/icons/icon-maskable-192.png',
    'public/icons/icon-maskable-512.png',
    'public/icons/apple-touch-icon.png',
  ];
  for (const rel of required) {
    if (!fs.existsSync(path.resolve(rel))) {
      throw new Error(`Icône manquante sans Electron disponible : ${rel}`);
    }
  }
}
