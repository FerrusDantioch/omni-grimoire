/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RES_DIR = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const require = createRequire(import.meta.url);
const { runElectronIconRenderer } = require('./icon-svg.cjs');

export function syncAndroidIcons() {
  if (!fs.existsSync(RES_DIR)) {
    throw new Error(`Dossier res Android introuvable : ${RES_DIR}. Lance d'abord npx.cmd cap add android.`);
  }

  const { ran } = runElectronIconRenderer('--android-only');
  if (!ran) {
    for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
        const rel = path.join(RES_DIR, `mipmap-${density}`, file);
        if (!fs.existsSync(rel)) {
          throw new Error(`Icône Android manquante et Electron absent : ${rel}`);
        }
      }
    }
  }

  const anydpiDir = path.join(RES_DIR, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');

  const valuesDir = path.join(RES_DIR, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#14111D</color>\n</resources>\n`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(valuesDir, 'colors.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="colorPrimary">#14111D</color>\n    <color name="colorPrimaryDark">#0E0D12</color>\n    <color name="colorAccent">#A777FF</color>\n</resources>\n`,
    'utf8'
  );

  const stylesPath = path.join(valuesDir, 'styles.xml');
  if (fs.existsSync(stylesPath)) {
    let styles = fs.readFileSync(stylesPath, 'utf8');
    if (!styles.includes('android:windowBackground')) {
      styles = styles.replace(
        /<style name="AppTheme\.NoActionBarLaunch"[^>]*>/,
        (match) => `${match}\n        <item name="android:windowBackground">@color/colorPrimary</item>`
      );
      fs.writeFileSync(stylesPath, styles, 'utf8');
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  syncAndroidIcons();
  console.log('Icônes et couleurs Android Omni-système synchronisées.');
}
