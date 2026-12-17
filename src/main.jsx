import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.jsx';
import { signalerMiseAJour } from './lib/usePwa.js';
import { estContexteNatif, desactiverServiceWorkerSiNatif } from './lib/platform.js';
import { AppProvider } from './state/AppContext.jsx';
import { DiceProvider } from './state/DiceContext.jsx';
import { PlayerProvider } from './state/PlayerContext.jsx';
import { AmbianceProvider } from './state/AmbianceContext.jsx';
import './styles/global.css';
import './styles/parts.css';

// pdf.js 4 s'appuie sur Promise.withResolvers, absent des moteurs WebView/Chromium
// antérieurs à Chrome 119 / Safari 17.4.
if (typeof Promise.withResolvers !== 'function') {
  Promise.withResolvers = function withResolvers() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

if (!document.documentElement.dataset.theme) {
  document.documentElement.dataset.theme = 'omni-systeme';
}

// Sous Electron (desktop) et Capacitor natif (Android), le Service Worker est
// automatiquement désactivé et tout ancien cache applicatif est purgé.
if (estContexteNatif()) {
  desactiverServiceWorkerSiNatif();
} else {
  // Une nouvelle version téléchargée ATTEND : la barre du haut propose
  // « Mettre à jour », et updateSW(true) l'active puis recharge la page.
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      signalerMiseAJour(() => updateSW(true));
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          registration.update().catch(() => {});
        }
      });
    },
    onOfflineReady() {
      console.info('[pwa] prêt pour une utilisation hors ligne');
    },
    onRegisterError(error) {
      console.warn('[pwa] service worker non enregistré', error);
    },
  });
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppProvider>
      <PlayerProvider>
        <AmbianceProvider>
          <DiceProvider>
            <App />
          </DiceProvider>
        </AmbianceProvider>
      </PlayerProvider>
    </AppProvider>
  </React.StrictMode>
);
