/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

import fs from 'node:fs';
import path from 'node:path';

const EXCLUDED_EXACT = new Set(['sw.js', 'registerSW.js']);
const EXCLUDED_PATTERNS = [
  /^(?:assets\/)?workbox-.*\.js$/i,
  /^assets\/(?:html2canvas|purify\.es|canvg)/i,
  /\.map$/i,
];

function walkFiles(dir, baseDir, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(abs, baseDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, abs).split(path.sep).join('/');
      if (EXCLUDED_EXACT.has(rel)) continue;
      if (EXCLUDED_PATTERNS.some((re) => re.test(rel))) continue;
      out.push(rel);
    }
  }
}

export function collectDistRuntimeFiles(distDir) {
  if (!fs.existsSync(distDir)) {
    throw new Error(`Dossier dist introuvable : ${distDir}. Lance d'abord npm.cmd run build.`);
  }
  const files = [];
  walkFiles(distDir, distDir, files);
  files.sort();
  return files;
}
