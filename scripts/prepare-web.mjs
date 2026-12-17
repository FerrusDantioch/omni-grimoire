/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collectDistRuntimeFiles } from './web-assets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const WWW_DIR = path.join(ROOT, 'www');

export function prepareWebDir({ skipBuild = false } = {}) {
  if (!skipBuild) {
    const env = { ...process.env };
    delete env.GITHUB_PAGES;
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const res = spawnSync(npmCmd, ['run', 'build'], {
      cwd: ROOT,
      env,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (res.status !== 0) {
      throw new Error(`La compilation Vite a échoué (code ${res.status ?? 'inconnu'}).`);
    }
  }

  const runtimeFiles = collectDistRuntimeFiles(DIST_DIR);
  fs.rmSync(WWW_DIR, { recursive: true, force: true });
  fs.mkdirSync(WWW_DIR, { recursive: true });

  for (const rel of runtimeFiles) {
    const src = path.join(DIST_DIR, rel);
    const dest = path.join(WWW_DIR, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  return { wwwDir: WWW_DIR, files: runtimeFiles };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const skipBuild = process.argv.includes('--skip-build');
  const { wwwDir, files } = prepareWebDir({ skipBuild });
  console.log(`Socle web prêt pour Capacitor (${files.length} fichiers) : ${wwwDir}`);
}
