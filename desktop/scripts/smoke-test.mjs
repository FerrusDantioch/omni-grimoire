/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = path.resolve(__dirname, '..');
const PACKAGED_EXE = path.join(
  DESKTOP_ROOT,
  'dist',
  'Omni-Grimoire-win32-x64',
  'Omni-Grimoire.exe'
);
const ELECTRON_EXE =
  process.platform === 'win32'
    ? path.join(DESKTOP_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
    : path.join(DESKTOP_ROOT, 'node_modules', '.bin', 'electron');

const useElectron = fs.existsSync(ELECTRON_EXE);
const targetExe = useElectron ? ELECTRON_EXE : PACKAGED_EXE;
const targetArgs = useElectron ? [DESKTOP_ROOT] : [];

if (!fs.existsSync(targetExe)) {
  console.error("Electron n'est pas installé dans desktop/. Lance : npm.cmd run desktop:install");
  process.exit(1);
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-smoke-'));
const tempDataDir = path.join(tempRoot, 'data');

try {
  const res = spawnSync(targetExe, targetArgs, {
    env: {
      ...process.env,
      OMNI_GRIMOIRE_SMOKE_TEST: '1',
      OMNI_GRIMOIRE_DATA_DIR: tempDataDir,
    },
    encoding: 'utf8',
    timeout: 45000,
  });

  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);

  if (res.error) {
    console.error('Erreur lancement smoke test Electron :', res.error.message);
    process.exit(1);
  }

  if (res.status !== 0) {
    console.error(`Smoke test Electron terminé avec le code ${res.status}.`);
    process.exit(res.status || 1);
  }

  const parsedLine = res.stdout
    .trim()
    .split(/\r?\n/)
    .reverse()
    .find((line) => line.startsWith('{'));

  if (!parsedLine) {
    console.error('Réponse JSON du smoke test absente.');
    process.exit(1);
  }

  const parsed = JSON.parse(parsedLine);
  if (!parsed.ok) {
    console.error('Smoke test en échec :', parsed);
    process.exit(1);
  }
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
