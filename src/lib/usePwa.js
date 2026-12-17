import { useCallback, useEffect, useState } from 'react';
import {
  estDesktop,
  estCapacitorNatif,
  estContexteNatif,
  desactiverServiceWorkerSiNatif,
} from './platform.js';

export {
  estDesktop,
  estCapacitorNatif,
  estContexteNatif,
  desactiverServiceWorkerSiNatif,
};

const isStandalone = () =>
  estContexteNatif() ||
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
  window.navigator.standalone === true;

/**
 * Capture l'évènement d'installation en mode Web/PWA pour proposer
 * un bouton « Installer » au bon moment. Masqué en contexte natif.
 */
export function useInstallPrompt() {
  const native = estContexteNatif();
  const [deferred, setDeferred] = useState(null);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    if (native) return undefined;
    const onPrompt = (event) => {
      event.preventDefault();
      setDeferred(event);
    };
    const onInstalled = () => {
      setDeferred(null);
      setInstalled(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [native]);

  const promptInstall = useCallback(async () => {
    if (native || !deferred) return 'unavailable';
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    return outcome;
  }, [native, deferred]);

  if (native) {
    return { canInstall: false, installed: true, promptInstall };
  }

  return { canInstall: Boolean(deferred), installed, promptInstall };
}

/*
 * Nouvelle version de l'application : main.jsx appelle signalerMiseAJour()
 * quand elle est téléchargée et prête. Elle attend alors qu'on touche
 * « Mettre à jour » : rien ne change par surprise.
 */
let appliquerMiseAJour = null;
const abonnes = new Set();

export function signalerMiseAJour(appliquer) {
  appliquerMiseAJour = appliquer;
  abonnes.forEach((prevenir) => prevenir());
}

export function useMiseAJour() {
  const [prete, setPrete] = useState(() => appliquerMiseAJour !== null);
  const [enCours, setEnCours] = useState(false);
  useEffect(() => {
    const prevenir = () => setPrete(true);
    abonnes.add(prevenir);
    if (appliquerMiseAJour !== null) setPrete(true);
    return () => abonnes.delete(prevenir);
  }, []);
  const mettreAJour = useCallback(async () => {
    if (!appliquerMiseAJour) return;
    setEnCours(true);
    try {
      await appliquerMiseAJour();
    } catch {
      setEnCours(false);
    }
  }, []);
  return { prete, enCours, mettreAJour };
}

export function useOnline() {
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
