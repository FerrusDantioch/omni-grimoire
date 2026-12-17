/**
 * Détection d'environnement d'exécution et désactivation du Service Worker
 * en contexte natif (Electron desktop ou Android Capacitor).
 */

export function estDesktop(desktopBridge = globalThis.omniDesktop) {
  return Boolean(desktopBridge && desktopBridge.isDesktop === true);
}

export function estCapacitorNatif(cap = globalThis.Capacitor) {
  return Boolean(
    cap &&
      typeof cap.isNativePlatform === 'function' &&
      cap.isNativePlatform()
  );
}

export function estContexteNatif(opts = {}) {
  return estDesktop(opts.desktopBridge) || estCapacitorNatif(opts.capacitor);
}

export async function desactiverServiceWorkerSiNatif({
  desktopBridge = globalThis.omniDesktop,
  capacitor = globalThis.Capacitor,
  navigatorObj = typeof navigator !== 'undefined' ? navigator : null,
  cachesObj = typeof globalThis !== 'undefined' ? globalThis.caches : null,
} = {}) {
  if (!estContexteNatif({ desktopBridge, capacitor })) {
    return false;
  }

  try {
    if (
      navigatorObj &&
      'serviceWorker' in navigatorObj &&
      navigatorObj.serviceWorker &&
      typeof navigatorObj.serviceWorker.getRegistrations === 'function'
    ) {
      const regs = await navigatorObj.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    /* environnement sans accès au service worker */
  }

  try {
    if (cachesObj && typeof cachesObj.keys === 'function' && typeof cachesObj.delete === 'function') {
      const names = await cachesObj.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith('omni-grimoire') || n.startsWith('workbox'))
          .map((n) => cachesObj.delete(n).catch(() => false))
      );
    }
  } catch {
    /* CacheStorage indisponible */
  }

  return true;
}
