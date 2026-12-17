/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { generateIcons } = require('./generate-icon');
const {
  resolveShortcutSpec,
  createWindowsShortcutWithPowerShell,
} = require('../shortcut-helper');

const DESKTOP_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { desktopDir: '', shortcutPath: '', json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) {
      opts.desktopDir = argv[i + 1];
      i += 1;
    } else if (arg === '--out' && argv[i + 1]) {
      opts.shortcutPath = argv[i + 1];
      i += 1;
    } else if (arg === '--json') {
      opts.json = true;
    }
  }
  return opts;
}

function main() {
  if (process.platform !== 'win32') {
    console.error('Ce script crée un raccourci Windows (.lnk) et doit être lancé sous Windows.');
    process.exit(1);
  }

  const icoPath = path.join(DESKTOP_ROOT, 'assets', 'icon.ico');
  if (!fs.existsSync(icoPath)) {
    generateIcons();
  }

  const opts = parseArgs(process.argv.slice(2));
  const spec = resolveShortcutSpec({ desktopRoot: DESKTOP_ROOT });
  const result = createWindowsShortcutWithPowerShell(spec, {
    desktopDir: opts.desktopDir,
    shortcutPath: opts.shortcutPath,
  });

  if (opts.json) {
    console.log(JSON.stringify(result));
    return;
  }

  console.log(`Raccourci Bureau créé : ${result.shortcutPath}`);
  console.log(`Cible : ${result.targetPath}${result.arguments ? ' ' + result.arguments : ''}`);
  console.log(`Dossier de travail : ${result.workingDirectory}`);
  console.log('Tes données restent stockées dans %APPDATA%\\Omni-Grimoire\\data.');
}

if (require.main === module) {
  main();
}
