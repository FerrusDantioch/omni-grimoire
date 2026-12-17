// Tests unitaires de la couche de stockage multi-cibles, de la désactivation du Service Worker
// en contexte natif et de la validation stricte des sauvegardes JSON.
// Lancement : node --test tests/storage.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import {
  STORES,
  createStorageManager,
  validateBackup,
  safeBlobFilename,
} from '../src/lib/db.js';
import {
  estDesktop,
  estCapacitorNatif,
  estContexteNatif,
  desactiverServiceWorkerSiNatif,
} from '../src/lib/platform.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const { createDesktopStore } = require(path.join(RACINE, 'desktop', 'storage-store.js'));

function buildDesktopBridge(store) {
  return {
    isDesktop: true,
    storage: {
      getInfo: async () => ({ dataDir: store.dataDir, storePath: store.storePath }),
      getAll: async (s) => store.getAll(s),
      getOne: async (s, id) => store.getOne(s, id),
      put: async (s, row) => store.put(s, row),
      putMany: async (s, rows) => store.putMany(s, rows),
      remove: async (s, id) => store.remove(s, id),
      clearStore: async (s) => store.clearStore(s),
      getSetting: async (k) => store.getSetting(k),
      setSetting: async (k, v) => store.setSetting(k, v),
      getAllSettings: async () => store.getAllSettings(),
      trimRolls: async (keep) => store.trimRolls(keep),
      putBlob: async (s, id, bytes, mime) => store.putBlob(s, id, bytes, mime),
      readBlob: async (file) => store.readBlob(file),
      deleteBlob: async (file) => store.deleteBlob(file),
      getUsage: async () => store.getUsage(),
      wipeAll: async () => store.wipeAll(),
    },
  };
}

function createMockCapacitor() {
  const prefs = new Map();
  const files = new Map(); // `${directory}:${path}` -> { data, encoding }
  const opsLog = [];

  return {
    prefs,
    files,
    opsLog,
    capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        Preferences: {
          async get({ key }) {
            return { value: prefs.has(key) ? prefs.get(key) : null };
          },
          async set({ key, value }) {
            prefs.set(key, String(value));
            opsLog.push(`pref:set:${key}`);
          },
          async remove({ key }) {
            prefs.delete(key);
            opsLog.push(`pref:remove:${key}`);
          },
        },
        Filesystem: {
          async readFile({ path: p, directory = 'DATA' }) {
            const k = `${directory}:${p}`;
            if (!files.has(k)) throw new Error('File not found');
            return { data: files.get(k).data };
          },
          async writeFile({ path: p, data, directory = 'DATA', encoding }) {
            const k = `${directory}:${p}`;
            // Petit délai aléatoire simulé pour vérifier l'ordre séquentiel
            await new Promise((r) => setTimeout(r, 2));
            files.set(k, { data, encoding: encoding || null });
            opsLog.push(`fs:write:${p}:${encoding || 'base64'}`);
            return { uri: `file://${k}` };
          },
          async deleteFile({ path: p, directory = 'DATA' }) {
            const k = `${directory}:${p}`;
            files.delete(k);
            opsLog.push(`fs:delete:${p}`);
          },
        },
      },
    },
  };
}

test('1. Backend desktop-file : CRUD, settings, trimRolls, séparation blobs et préservation blobRef', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-db-desktop-'));
  try {
    const store = createDesktopStore(tmpDir);
    const mgr = createStorageManager({
      desktopBridge: buildDesktopBridge(store),
      capacitor: null,
      indexedDB: null,
    });
    assert.equal(mgr.backendId, 'desktop-file');
    assert.equal(await mgr.requestPersistence(), true);

    const char = {
      id: 'char_1',
      name: 'Lyra',
      sections: [{ id: 's1', name: 'Stats', fields: [{ id: 'f1', label: 'Esprit', type: 'number', value: 14 }] }],
    };
    await mgr.put(STORES.characters, char);
    assert.equal((await mgr.getAll(STORES.characters)).length, 1);

    await mgr.setSetting('theme', 'omni-systeme');
    assert.equal(await mgr.getSetting('theme'), 'omni-systeme');

    // Aller-retour binaire PDF (documents)
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const doc = {
      id: 'doc_1',
      name: 'Carte donjon',
      size: pdfBytes.byteLength,
      blob: new Blob([pdfBytes], { type: 'application/pdf' }),
      addedAt: 1000,
      lastPage: 1,
    };
    await mgr.put(STORES.documents, doc);
    assert.ok(doc.blob instanceof Blob, 'put() ne doit pas muter doc.blob côté appelant');

    const listedDocs = await mgr.getAll(STORES.documents);
    assert.equal(listedDocs.length, 1);
    assert.equal(listedDocs[0].blob, undefined, 'getAll() retourne les métadonnées sans charger le binaire');
    assert.ok(listedDocs[0].blobRef?.file, 'blobRef.file doit être présent');

    const loadedOne = await mgr.getOne(STORES.documents, 'doc_1');
    assert.ok(loadedOne.blob instanceof Blob, 'getOne() réhydrate le Blob');
    assert.deepEqual(new Uint8Array(await loadedOne.blob.arrayBuffer()), pdfBytes);

    // Mise à jour de métadonnées seule (lastPage) sans blob : préserve blobRef
    await mgr.put(STORES.documents, { ...listedDocs[0], lastPage: 4 });
    const afterMeta = await mgr.getAll(STORES.documents);
    assert.equal(afterMeta[0].lastPage, 4);
    assert.equal(afterMeta[0].blobRef.file, listedDocs[0].blobRef.file);

    // Suppression supprime aussi le fichier blob sur disque
    const blobAbs = path.join(store.blobsDir, listedDocs[0].blobRef.file);
    assert.ok(fs.existsSync(blobAbs));
    await mgr.remove(STORES.documents, 'doc_1');
    assert.equal(fs.existsSync(blobAbs), false);

    // trimRolls
    const rolls = Array.from({ length: 10 }, (_, i) => ({
      id: `r_${i}`,
      expression: '1d20',
      total: i + 1,
      at: 1000 + i,
      terms: [],
    }));
    await mgr.putMany(STORES.rolls, rolls);
    await mgr.trimRolls(4);
    const remainingRolls = await mgr.getAll(STORES.rolls);
    assert.equal(remainingRolls.length, 4);

    const info = await mgr.getStorageInfo();
    assert.equal(info.id, 'desktop-file');
    assert.equal(info.isNativeIsolated, true);
    assert.equal(info.location, tmpDir);

    const usage = await mgr.storageEstimate();
    assert.ok(usage && usage.usage > 0);

    await mgr.wipeAll();
    assert.equal((await mgr.getAll(STORES.characters)).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. Backend capacitor-native : Preferences + Filesystem DATA, base64 sans encoding et ordre séquentiel', async () => {
  const mock = createMockCapacitor();
  const mgr = createStorageManager({
    desktopBridge: null,
    capacitor: mock.capacitor,
    indexedDB: null,
  });
  assert.equal(mgr.backendId, 'capacitor-native');
  assert.equal(await mgr.requestPersistence(), true);

  await mgr.setSetting('theme', 'omni-systeme');
  assert.ok(mock.prefs.has('omni-grimoire:settings'));

  // Écritures concurrentes dans le même magasin : toutes doivent être conservées dans l'ordre
  await Promise.all([
    mgr.put(STORES.journal, { id: 'j1', title: 'S1', content: 'A', updatedAt: 1 }),
    mgr.put(STORES.journal, { id: 'j2', title: 'S2', content: 'B', updatedAt: 2 }),
    mgr.put(STORES.journal, { id: 'j3', title: 'S3', content: 'C', updatedAt: 3 }),
  ]);
  const journalRows = await mgr.getAll(STORES.journal);
  assert.equal(journalRows.length, 3);
  assert.ok(mock.files.has('DATA:omni-grimoire/stores/journal.json'));
  assert.equal(mock.files.get('DATA:omni-grimoire/stores/journal.json').encoding, 'utf8');

  // Stockage d'un son (sans option encoding sur writeFile pour le binaire)
  const audioBytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x11, 0x22]);
  const snd = {
    id: 'snd_rain',
    name: 'Pluie',
    type: 'audio/mpeg',
    size: audioBytes.byteLength,
    blob: new Blob([audioBytes], { type: 'audio/mpeg' }),
    loop: true,
    addedAt: 2000,
  };
  await mgr.put(STORES.sounds, snd);

  const expectedFile = safeBlobFilename(STORES.sounds, 'snd_rain');
  assert.match(expectedFile, /^[a-z]+__[a-f0-9]+\.bin$/);
  const blobEntry = mock.files.get(`DATA:omni-grimoire/blobs/${expectedFile}`);
  assert.ok(blobEntry, 'Fichier binaire absent du Filesystem mock');
  assert.equal(blobEntry.encoding, null, 'Binaire Capacitor écrit en base64 sans encoding utf8');

  // Cache synchrone pour soundboard + réhydratation
  assert.ok(mgr.getCachedBlob(STORES.sounds, 'snd_rain') instanceof Blob);
  const loadedSnd = await mgr.getOne(STORES.sounds, 'snd_rain');
  assert.deepEqual(new Uint8Array(await loadedSnd.blob.arrayBuffer()), audioBytes);

  await mgr.remove(STORES.sounds, 'snd_rain');
  assert.equal(mock.files.has(`DATA:omni-grimoire/blobs/${expectedFile}`), false);
});

test('3. Priorité de détection des backends et désactivation du Service Worker en natif', async () => {
  const capMock = createMockCapacitor();
  const fakeDesktop = { isDesktop: true, storage: { getAll: async () => [] } };
  const fakeIdb = { open: () => {} };

  assert.equal(
    createStorageManager({ desktopBridge: fakeDesktop, capacitor: capMock.capacitor, indexedDB: fakeIdb }).backendId,
    'desktop-file'
  );
  assert.equal(
    createStorageManager({ desktopBridge: null, capacitor: capMock.capacitor, indexedDB: fakeIdb }).backendId,
    'capacitor-native'
  );
  assert.equal(
    createStorageManager({ desktopBridge: null, capacitor: null, indexedDB: fakeIdb }).backendId,
    'indexeddb'
  );
  assert.equal(
    createStorageManager({ desktopBridge: null, capacitor: null, indexedDB: null }).backendId,
    'memory'
  );

  assert.equal(estDesktop(fakeDesktop), true);
  assert.equal(estDesktop(null), false);
  assert.equal(estCapacitorNatif(capMock.capacitor), true);
  assert.equal(estContexteNatif({ desktopBridge: fakeDesktop, capacitor: null }), true);
  assert.equal(estContexteNatif({ desktopBridge: null, capacitor: null }), false);

  let unregistered = 0;
  const deletedCaches = [];
  const fakeNav = {
    serviceWorker: {
      getRegistrations: async () => [{ unregister: async () => { unregistered += 1; return true; } }],
    },
  };
  const fakeCaches = {
    keys: async () => ['omni-grimoire-v1', 'workbox-precache-v2', 'unrelated-cache'],
    delete: async (k) => {
      deletedCaches.push(k);
      return true;
    },
  };

  assert.equal(
    await desactiverServiceWorkerSiNatif({
      desktopBridge: null,
      capacitor: null,
      navigatorObj: fakeNav,
      cachesObj: fakeCaches,
    }),
    false
  );
  assert.equal(unregistered, 0);

  assert.equal(
    await desactiverServiceWorkerSiNatif({
      desktopBridge: fakeDesktop,
      capacitor: null,
      navigatorObj: fakeNav,
      cachesObj: fakeCaches,
    }),
    true
  );
  assert.equal(unregistered, 1);
  assert.deepEqual(deletedCaches, ['omni-grimoire-v1', 'workbox-precache-v2']);
});

test('4. Sauvegarde JSON : export complet/léger, validation stricte et import fusion/remplacement', async () => {
  const mgr = createStorageManager({ desktopBridge: null, capacitor: null, indexedDB: null });
  await mgr.put(STORES.characters, {
    id: 'c1',
    name: 'Kael',
    sections: [{ id: 's1', name: 'Base', fields: [{ id: 'f1', label: 'Force', type: 'number', value: 16 }] }],
  });
  await mgr.put(STORES.documents, {
    id: 'd1',
    name: 'Carte',
    size: 4,
    blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'application/pdf' }),
  });
  await mgr.setSetting('theme', 'omni-systeme');

  const lightDump = await mgr.exportBackup({ includeFiles: false });
  assert.equal(lightDump.data.documents[0].blobOmitted, true);
  assert.equal(validateBackup(lightDump).summary.omittedFiles, 1);

  const fullDump = await mgr.exportBackup({ includeFiles: true });
  assert.equal(fullDump.data.documents[0].blobEncoded, true);
  assert.equal(fullDump.settings.theme, 'omni-systeme');
  const validated = validateBackup(JSON.stringify(fullDump));
  assert.equal(validated.summary.total, 2);

  // Import dans un gestionnaire neuf (avec un personnage existant c2)
  const mgr2 = createStorageManager({ desktopBridge: null, capacitor: null, indexedDB: null });
  await mgr2.put(STORES.characters, { id: 'c2', name: 'Existant', sections: [] });
  await mgr2.importBackup(fullDump, { merge: true });
  assert.equal((await mgr2.getAll(STORES.characters)).length, 2);
  assert.equal((await mgr2.getAll(STORES.documents)).length, 1);
  assert.equal(await mgr2.getSetting('theme'), 'omni-systeme');

  // Remplacement complet supprime c2
  await mgr2.importBackup(fullDump, { merge: false });
  const charsAfterReplace = await mgr2.getAll(STORES.characters);
  assert.equal(charsAfterReplace.length, 1);
  assert.equal(charsAfterReplace[0].id, 'c1');

  // Rejets stricts
  assert.throws(() => validateBackup(''), /vide/);
  assert.throws(() => validateBackup('{pas-du-json'), /JSON valide/);
  assert.throws(() => validateBackup({ format: 'autre', data: {} }), /non reconnu/);
  assert.throws(() => validateBackup({ format: 'grimoire-backup', application: 'Autre', data: {} }), /Omni-Grimoire/);
  assert.throws(() => validateBackup({ format: 'grimoire-backup', version: 99, data: {} }), /Version/);
  assert.throws(() => validateBackup({ format: 'grimoire-backup', data: { inconnu: [] } }), /Magasin inconnu|magasin inconnu/i);
  assert.throws(
    () => validateBackup('{"format":"grimoire-backup","data":{"characters":[]},"__proto__":{"polluted":true}}'),
    /clés interdites/
  );
  assert.throws(
    () =>
      validateBackup({
        format: 'grimoire-backup',
        data: {
          characters: [
            { id: 'dup', name: 'A', sections: [] },
            { id: 'dup', name: 'B', sections: [] },
          ],
        },
      }),
    /double/
  );
  assert.throws(
    () =>
      validateBackup({
        format: 'grimoire-backup',
        data: { documents: [{ id: 'x', blobEncoded: true, blob: 'https://exemple.fr/a.pdf' }] },
      }),
    /data:/
  );
  assert.throws(
    () =>
      validateBackup({
        format: 'grimoire-backup',
        data: {},
        settings: { theme: 'invalide' },
      }),
    /thème/
  );
  assert.throws(
    () =>
      validateBackup({
        format: 'grimoire-backup',
        data: {},
        settings: { cleInconnue: 123 },
      }),
    /réglage inconnu/
  );
});
