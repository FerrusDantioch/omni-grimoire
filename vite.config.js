import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// GitHub Pages sert le site depuis /<nom-du-depot>/, alors qu'en local
// (npm start, npm run dev) il est servi depuis la racine. Le workflow de
// deploiement pose GITHUB_PAGES ; partout ailleurs on reste a la racine.
const base = process.env.GITHUB_PAGES ? `/${process.env.GITHUB_PAGES}/` : '/';

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    VitePWA({
      // « prompt » : une nouvelle version ATTEND qu'on touche « Mettre a jour »
      // (bouton de la barre du haut, voir src/main.jsx et src/lib/usePwa.js).
      // Rien ne change par surprise, par exemple en pleine partie.
      registerType: 'prompt',
      injectRegister: null,
      // Pas de `includeAssets` : les icones et le favicon sont deja couverts
      // par `globPatterns`, et les lister deux fois les mettrait en cache en double.
      manifest: {
        id: base,
        name: 'Omni-Grimoire',
        short_name: 'Omni-Grimoire',
        description:
          "Fiches de personnage, journal d'aventure, visionneuse PDF, lanceur de dés et lecteur de musique. Fonctionne hors ligne.",
        lang: 'fr',
        dir: 'ltr',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'any',
        background_color: '#14111d',
        theme_color: '#14111d',
        categories: ['games', 'entertainment', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        shortcuts: [
          { name: 'Lancer 1d20', short_name: '1d20', url: `${base}?roll=1d20` },
          { name: 'Journal', short_name: 'Journal', url: `${base}?tab=journal` }
        ]
      },
      workbox: {
        cacheId: 'omni-grimoire',
        // Les icones citees dans le manifeste sont ajoutees automatiquement
        // par le plugin : on ne les reprend pas ici, pour eviter les doublons.
        globPatterns: ['**/*.{js,mjs,css,html,woff2,webp}', 'favicon.svg', 'icons/apple-touch-icon.png', 'licences-tierces.txt'],
        // Dependances optionnelles de jsPDF (rendu HTML/SVG) que l'application
        // n'appelle jamais : inutile de les embarquer dans le cache hors ligne.
        globIgnores: ['**/html2canvas*', '**/purify.es*', '**/canvg*'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        // Pas de skipWaiting : la nouvelle version n'est activee qu'au clic
        // sur « Mettre a jour » (message envoye par registerSW).
        skipWaiting: false,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api/, /licences-tierces\.txt$/]
      },
      devOptions: { enabled: false }
    })
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        // Seul React a un paquet impose. jsPDF et pdf.js sont deja importes a
        // la demande (import()) : Rollup leur donne leur propre paquet. Les
        // forcer ici rangeait aussi dans le paquet jsPDF le petit assistant de
        // chargement de Vite (jsPDF fait lui-meme des imports dynamiques), et
        // dans le paquet pdf.js l'adresse du worker : le paquet principal en
        // avait besoin et chargeait donc jsPDF et pdf.js (~220 Ko compresses)
        // des le demarrage, alors qu'ils ne servent qu'a l'export et aux PDF.
        manualChunks(id) {
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          return undefined;
        }
      }
    }
  },
  server: { port: 5173, host: true }
});
