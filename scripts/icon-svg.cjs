/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function resolveElectronExe() {
  return process.platform === 'win32'
    ? path.join(ROOT, 'desktop', 'node_modules', 'electron', 'dist', 'electron.exe')
    : path.join(ROOT, 'desktop', 'node_modules', '.bin', 'electron');
}

function runElectronIconRenderer(flag = '--all') {
  const electronExe = resolveElectronExe();
  if (!fs.existsSync(electronExe)) {
    return { ran: false, electronExe };
  }
  const renderer = path.join(ROOT, 'scripts', 'render-icons-electron.cjs');
  const res = spawnSync(electronExe, [renderer, flag], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Le moteur de rendu d'icônes Electron a échoué (code ${res.status ?? 'inconnu'}).`);
  }
  return { ran: true, electronExe };
}

/**
 * Génère le SVG vectoriel officiel d'Omni-Grimoire dans la charte « Violet Nuit »
 * (#14111d / #0e0d12 / #a777ff / #9d7cf4 / #8b5cf6).
 *
 * Modes :
 *  - 'full'       : fond plein carré opaque (sans coins arrondis), échelle 1.0 (Play Store & PWA any)
 *  - 'maskable'   : fond plein carré opaque, emblème recentré à 0.68 dans la zone sûre
 *  - 'foreground' : fond transparent, emblème recentré à 0.68 pour icône adaptative Android
 *  - 'desktop'    : carré arrondi (#14111d / #0e0d12) avec liseré fin, échelle 0.96
 *  - 'favicon'    : alias de 'desktop' pour public/favicon.svg
 */
function buildGrimoireIconSvg({ mode = 'full', uid = 'og' } = {}) {
  const isTransparent = mode === 'foreground';
  const isRounded = mode === 'desktop' || mode === 'favicon';
  const scale =
    mode === 'maskable' || mode === 'foreground'
      ? 0.68
      : isRounded
        ? 0.95
        : 1.0;

  const transformAttr =
    scale === 1
      ? ''
      : ` transform="translate(256 256) scale(${scale}) translate(-256 -256)"`;

  const bgLayer = isTransparent
    ? ''
    : isRounded
      ? `
  <rect width="512" height="512" rx="108" fill="url(#${uid}-bg)"/>
  <rect x="6" y="6" width="500" height="500" rx="102" fill="none" stroke="#3b3356" stroke-width="4" opacity="0.72"/>`
      : `
  <rect width="512" height="512" fill="url(#${uid}-bg)"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="${uid}-bg" cx="50%" cy="46%" r="68%">
      <stop offset="0%" stop-color="#1d182b"/>
      <stop offset="55%" stop-color="#14111d"/>
      <stop offset="100%" stop-color="#0e0d12"/>
    </radialGradient>

    <radialGradient id="${uid}-aura" cx="50%" cy="46%" r="46%">
      <stop offset="0%" stop-color="#a777ff" stop-opacity="0.38"/>
      <stop offset="50%" stop-color="#8b5cf6" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#14111d" stop-opacity="0"/>
    </radialGradient>

    <linearGradient id="${uid}-cover" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#7c4de0"/>
      <stop offset="55%" stop-color="#5630a8"/>
      <stop offset="100%" stop-color="#2c1d4d"/>
    </linearGradient>

    <linearGradient id="${uid}-page-l" x1="100%" y1="20%" x2="0%" y2="40%">
      <stop offset="0%" stop-color="#cbbbe8"/>
      <stop offset="22%" stop-color="#ebe4f8"/>
      <stop offset="100%" stop-color="#f7f4fd"/>
    </linearGradient>

    <linearGradient id="${uid}-page-r" x1="0%" y1="20%" x2="100%" y2="40%">
      <stop offset="0%" stop-color="#cbbbe8"/>
      <stop offset="22%" stop-color="#ebe4f8"/>
      <stop offset="100%" stop-color="#f7f4fd"/>
    </linearGradient>

    <linearGradient id="${uid}-d20-top" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#d6c2ff"/>
      <stop offset="100%" stop-color="#a777ff"/>
    </linearGradient>

    <linearGradient id="${uid}-d20-center" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#9d7cf4"/>
      <stop offset="100%" stop-color="#6938d4"/>
    </linearGradient>

    <linearGradient id="${uid}-edge" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#efe6ff"/>
      <stop offset="100%" stop-color="#b993ff"/>
    </linearGradient>
  </defs>
  ${bgLayer}
  <g${transformAttr}>
    <!-- Halo Violet Nuit -->
    <circle cx="256" cy="240" r="218" fill="url(#${uid}-aura)"/>

    <!-- Cercle arcanique sobre -->
    <circle cx="256" cy="256" r="204" fill="none" stroke="#a777ff" stroke-opacity="0.22" stroke-width="2.5" stroke-dasharray="9 9"/>
    <line x1="256" y1="36" x2="256" y2="54" stroke="#a777ff" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>
    <line x1="256" y1="458" x2="256" y2="476" stroke="#a777ff" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>
    <line x1="36" y1="256" x2="54" y2="256" stroke="#a777ff" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>
    <line x1="458" y1="256" x2="476" y2="256" stroke="#a777ff" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>

    <!-- Signet du grimoire -->
    <path d="M244 398 L268 398 L268 446 L256 435 L244 446 Z" fill="#a777ff"/>

    <!-- Couverture ouverte du grimoire -->
    <path d="M84 294 C138 286, 206 296, 256 320 C306 296, 374 286, 428 294 L420 402 C366 392, 304 402, 256 420 C208 402, 146 392, 92 402 Z"
          fill="url(#${uid}-cover)" stroke="#d6c2ff" stroke-opacity="0.55" stroke-width="3.5" stroke-linejoin="round"/>

    <!-- Pages lumineuses du grimoire -->
    <path d="M100 282 C152 270, 212 280, 256 306 L256 404 C210 382, 152 374, 106 384 Z"
          fill="url(#${uid}-page-l)" stroke="#3b2b63" stroke-width="2" stroke-linejoin="round"/>
    <path d="M412 282 C360 270, 300 280, 256 306 L256 404 C302 382, 360 374, 406 384 Z"
          fill="url(#${uid}-page-r)" stroke="#3b2b63" stroke-width="2" stroke-linejoin="round"/>

    <!-- Reliure centrale -->
    <line x1="256" y1="306" x2="256" y2="404" stroke="#7d64b8" stroke-width="3"/>

    <!-- Lignes de texte sobres sur les pages -->
    <path d="M128 310 Q178 302 228 320" fill="none" stroke="#8569c4" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M129 334 Q178 326 226 344" fill="none" stroke="#8569c4" stroke-width="5.5" stroke-linecap="round" opacity="0.88"/>
    <path d="M130 358 Q174 351 214 366" fill="none" stroke="#8569c4" stroke-width="5.5" stroke-linecap="round" opacity="0.72"/>

    <path d="M384 310 Q334 302 284 320" fill="none" stroke="#8569c4" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M383 334 Q334 326 286 344" fill="none" stroke="#8569c4" stroke-width="5.5" stroke-linecap="round" opacity="0.88"/>
    <path d="M382 358 Q338 351 298 366" fill="none" stroke="#8569c4" stroke-width="5.5" stroke-linecap="round" opacity="0.72"/>

    <!-- Dé d20 facetté flottant au-dessus du grimoire (centre x=256, y=176, R=94) -->
    <!-- Sommets : T(256,82) TR(337,129) BR(337,223) B(256,270) BL(175,223) TL(175,129)
         Triangle central : ITL(214,144) ITR(298,144) IB(256,222) -->
    <polygon points="256,82 214,144 298,144" fill="url(#${uid}-d20-top)"/>
    <polygon points="256,82 175,129 214,144" fill="#6f42d4"/>
    <polygon points="256,82 298,144 337,129" fill="#8b5cf6"/>
    <polygon points="214,144 298,144 256,222" fill="url(#${uid}-d20-center)"/>
    <polygon points="175,129 175,223 214,144" fill="#3f1e88"/>
    <polygon points="214,144 175,223 256,222" fill="#592db8"/>
    <polygon points="337,129 298,144 337,223" fill="#4b24a0"/>
    <polygon points="298,144 256,222 337,223" fill="#6735ce"/>
    <polygon points="175,223 256,270 256,222" fill="#2d1564"/>
    <polygon points="256,222 256,270 337,223" fill="#3e1d86"/>

    <!-- Arêtes lumineuses du d20 -->
    <g fill="none" stroke="url(#${uid}-edge)" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round">
      <polygon points="256,82 337,129 337,223 256,270 175,223 175,129"/>
      <polyline points="175,129 214,144 256,82 298,144 337,129"/>
      <polygon points="214,144 298,144 256,222"/>
      <line x1="175" y1="223" x2="214" y2="144"/>
      <line x1="175" y1="223" x2="256" y2="222"/>
      <line x1="337" y1="223" x2="298" y2="144"/>
      <line x1="337" y1="223" x2="256" y2="222"/>
      <line x1="256" y1="222" x2="256" y2="270"/>
    </g>

    <!-- Points lumineux aux sommets principaux -->
    <circle cx="256" cy="82" r="4.5" fill="#f7f1ff"/>
    <circle cx="214" cy="144" r="3.5" fill="#f7f1ff" opacity="0.9"/>
    <circle cx="298" cy="144" r="3.5" fill="#f7f1ff" opacity="0.9"/>
    <circle cx="256" cy="222" r="3.5" fill="#f7f1ff" opacity="0.9"/>
    <circle cx="256" cy="270" r="4" fill="#e9ddff" opacity="0.9"/>

    <!-- Marque discrète Ω (Omni-système) au cœur du d20 -->
    <path d="M243 184 L249 184 L249 180 C245.5 177.5, 243.8 173.8, 243.8 169.5 C243.8 162, 249.2 156.5, 256 156.5 C262.8 156.5, 268.2 162, 268.2 169.5 C268.2 173.8, 266.5 177.5, 263 180 L263 184 L269 184"
          fill="none" stroke="#f7f1ff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
`;
}

module.exports = {
  buildGrimoireIconSvg,
  resolveElectronExe,
  runElectronIconRenderer,
};
