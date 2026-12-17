import { openDB } from 'idb';
import { downloadBlob, pickFiles } from './utils.js';

const DB_NAME = 'grimoire-jdr';
const DB_VERSION = 2;

export const APP_NAME = 'Omni-Grimoire';
export const BACKUP_FORMAT = 'grimoire-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 250 * 1024 * 1024; // 250 Mio (inclut PDF, battlemaps et audio)

/** Tous les magasins à clé primaire `id`, sauf `settings` (clé/valeur). */
export const STORES = {
  characters: 'characters',
  journal: 'journal',
  documents: 'documents',
  tracks: 'tracks',
  playlists: 'playlists',
  rolls: 'rolls',
  encounters: 'encounters',
  sounds: 'sounds',
};

export const KEYED = Object.values(STORES);
const KEYED_SET = new Set(KEYED);
export const BLOB_STORES = new Set([STORES.documents, STORES.tracks, STORES.sounds]);

const SETTINGS_STORE_KEY = 'omni-grimoire:settings';
const CAP_BASE_DIR = 'omni-grimoire';
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']);
const SAFE_BLOB_FILE_RE = /^[a-z]+__[a-f0-9]+\.bin$/;

const VALID_THEMES = new Set(['omni-systeme', 'grimoire', 'parchemin']);
const VALID_DARK_THEMES = new Set(['omni-systeme', 'grimoire']);
const VALID_REPEAT = new Set(['off', 'all', 'one']);
const ALLOWED_SETTINGS_KEYS = new Set([
  'theme',
  'lastDarkTheme',
  'vibration',
  'activeCharacterId',
  'volume',
  'sfxVolume',
  'repeat',
  'shuffle',
]);

const isPlainObject = (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const isOptionalString = (v) => v === undefined || typeof v === 'string';
const isOptionalNumber = (v) => v === undefined || v === null || Number.isFinite(v);

function hasDangerousKeys(root, maxDepth = 40) {
  const seen = new Set();
  const stack = [{ value: root, depth: 0 }];
  while (stack.length) {
    const { value, depth } = stack.pop();
    if (!value || typeof value !== 'object') continue;
    if (typeof Blob !== 'undefined' && value instanceof Blob) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    if (depth > maxDepth) return true;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        stack.push({ value: value[i], depth: depth + 1 });
      }
      continue;
    }
    for (const key of Object.getOwnPropertyNames(value)) {
      if (DANGEROUS_KEYS.has(key)) return true;
      stack.push({ value: value[key], depth: depth + 1 });
    }
  }
  return false;
}

function utf8ByteLength(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

/** Encodage base64 par tranches de 32 Ko (sans dépassement de pile). */
export function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof btoa === 'function') {
    const CHUNK = 0x8000;
    const parts = [];
    for (let i = 0; i < u8.length; i += CHUNK) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK)));
    }
    return btoa(parts.join(''));
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  }
  throw new Error('Encodage base64 indisponible.');
}

export function base64ToBytes(base64) {
  const clean = String(base64 ?? '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  throw new Error('Décodage base64 indisponible.');
}

/** Nom de fichier binaire déterministe et sûr pour Capacitor Filesystem. */
export function safeBlobFilename(store, id) {
  const cleanStore = String(store ?? '')
    .toLowerCase()
    .replace(/[^a-z]/g, '') || 'blob';
  const input = `${cleanStore}:${String(id ?? '')}`;
  const raw = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(input) : Array.from(input, (c) => c.charCodeAt(0));
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < raw.length; i += 1) {
    const b = raw[i];
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (b + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (b * 31 + 7), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (b ^ 0xa5), 0x27d4eb2f) >>> 0;
  }
  const hex = [h1, h2, h3, h4].map((n) => n.toString(16).padStart(8, '0')).join('');
  return `${cleanStore}__${hex}.bin`;
}

export const blobToDataURL = (blob) => {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  return blob.arrayBuffer().then((buf) => {
    const mime = blob.type || 'application/octet-stream';
    return `data:${mime};base64,${bytesToBase64(new Uint8Array(buf))}`;
  });
};

export function dataURLToBlob(dataUrl) {
  if (typeof dataUrl !== 'string' || !/^data:/i.test(dataUrl)) {
    throw new Error('URL de données invalide : préfixe data: requis.');
  }
  const comma = dataUrl.indexOf(',');
  if (comma === -1) {
    throw new Error('URL de données malformée.');
  }
  const header = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  const parts = header.split(';').filter(Boolean);
  const isBase64 = parts.some((p) => p.toLowerCase() === 'base64');
  const mime =
    parts.find((p) => !p.includes('=') && p.toLowerCase() !== 'base64') || 'application/octet-stream';

  if (isBase64) {
    const bytes = base64ToBytes(payload);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(payload)], { type: mime });
}

function validateBackupRow(store, row, index) {
  const prefix = `Sauvegarde invalide (${store}[${index}])`;
  if (!isPlainObject(row)) {
    throw new Error(`${prefix} : entrée non valide.`);
  }
  if (typeof row.id !== 'string' || row.id.length === 0 || DANGEROUS_KEYS.has(row.id)) {
    throw new Error(`${prefix} : identifiant manquant ou invalide.`);
  }

  switch (store) {
    case STORES.characters:
      if (
        !isOptionalString(row.name) ||
        !isOptionalString(row.system) ||
        !isOptionalString(row.role) ||
        !isOptionalString(row.notes) ||
        !isOptionalString(row.templateId) ||
        !Array.isArray(row.sections) ||
        !row.sections.every(
          (s) =>
            isPlainObject(s) &&
            isOptionalString(s.id) &&
            isOptionalString(s.name) &&
            Array.isArray(s.fields) &&
            s.fields.every((f) => isPlainObject(f))
        )
      ) {
        throw new Error(`${prefix} : structure de fiche personnage invalide.`);
      }
      return;

    case STORES.journal:
      if (
        typeof row.title !== 'string' ||
        typeof row.content !== 'string' ||
        !isOptionalString(row.date) ||
        !isOptionalString(row.chapter) ||
        (row.characterIds !== undefined &&
          (!Array.isArray(row.characterIds) || !row.characterIds.every((id) => typeof id === 'string')))
      ) {
        throw new Error(`${prefix} : structure d'entrée de journal invalide.`);
      }
      return;

    case STORES.documents:
    case STORES.tracks:
    case STORES.sounds: {
      if (!isOptionalString(row.name) || !isOptionalNumber(row.size)) {
        throw new Error(`${prefix} : métadonnées média invalides.`);
      }
      const hasBlobInstance = typeof Blob !== 'undefined' && row.blob instanceof Blob;
      const hasEncoded = row.blobEncoded === true && typeof row.blob === 'string';
      if (row.blobOmitted !== true && !hasBlobInstance && !hasEncoded) {
        throw new Error(`${prefix} : contenu binaire manquant ou invalide.`);
      }
      if (hasEncoded) {
        try {
          dataURLToBlob(row.blob);
        } catch (err) {
          throw new Error(`${prefix} : ${err.message}`);
        }
      }
      return;
    }

    case STORES.playlists:
      if (
        !isOptionalString(row.name) ||
        !Array.isArray(row.trackIds) ||
        !row.trackIds.every((id) => typeof id === 'string')
      ) {
        throw new Error(`${prefix} : structure de playlist invalide.`);
      }
      return;

    case STORES.rolls:
      if (
        typeof row.expression !== 'string' ||
        !Number.isFinite(row.total) ||
        !Number.isFinite(row.at) ||
        !Array.isArray(row.terms)
      ) {
        throw new Error(`${prefix} : jet de dés invalide.`);
      }
      return;

    case STORES.encounters:
      if (
        !isOptionalString(row.name) ||
        !isOptionalNumber(row.round) ||
        !Array.isArray(row.combatants) ||
        !row.combatants.every(
          (c) =>
            isPlainObject(c) &&
            typeof c.id === 'string' &&
            c.id.length > 0 &&
            Number.isFinite(c.initiative) &&
            isOptionalNumber(c.initBonus) &&
            isOptionalNumber(c.hp) &&
            isOptionalNumber(c.hpMax)
        )
      ) {
        throw new Error(`${prefix} : structure de rencontre invalide.`);
      }
      return;

    default:
      throw new Error(`Magasin inconnu dans la sauvegarde : ${store}.`);
  }
}

function validateBackupSettings(settings) {
  if (settings === undefined) return null;
  if (!isPlainObject(settings)) {
    throw new Error('Sauvegarde invalide : section des réglages corrompue.');
  }
  for (const key of Object.keys(settings)) {
    if (!ALLOWED_SETTINGS_KEYS.has(key)) {
      throw new Error(`Sauvegarde invalide : réglage inconnu (« ${key} »).`);
    }
  }
  const clean = {};
  if (settings.theme !== undefined) {
    if (typeof settings.theme !== 'string' || !VALID_THEMES.has(settings.theme)) {
      throw new Error('Sauvegarde invalide : thème inconnu.');
    }
    clean.theme = settings.theme;
  }
  if (settings.lastDarkTheme !== undefined) {
    if (typeof settings.lastDarkTheme !== 'string' || !VALID_DARK_THEMES.has(settings.lastDarkTheme)) {
      throw new Error('Sauvegarde invalide : thème sombre précédent inconnu.');
    }
    clean.lastDarkTheme = settings.lastDarkTheme;
  }
  for (const boolKey of ['vibration', 'shuffle']) {
    if (settings[boolKey] !== undefined) {
      if (typeof settings[boolKey] !== 'boolean') {
        throw new Error(`Sauvegarde invalide : valeur booléenne attendue pour « ${boolKey} ».`);
      }
      clean[boolKey] = settings[boolKey];
    }
  }
  if (settings.activeCharacterId !== undefined) {
    if (
      settings.activeCharacterId !== null &&
      (typeof settings.activeCharacterId !== 'string' || settings.activeCharacterId.length === 0)
    ) {
      throw new Error('Sauvegarde invalide : identifiant de personnage actif invalide.');
    }
    clean.activeCharacterId = settings.activeCharacterId;
  }
  for (const volKey of ['volume', 'sfxVolume']) {
    if (settings[volKey] !== undefined) {
      if (typeof settings[volKey] !== 'number' || !Number.isFinite(settings[volKey]) || settings[volKey] < 0 || settings[volKey] > 1) {
        throw new Error(`Sauvegarde invalide : volume « ${volKey} » hors intervalle [0, 1].`);
      }
      clean[volKey] = settings[volKey];
    }
  }
  if (settings.repeat !== undefined) {
    if (typeof settings.repeat !== 'string' || !VALID_REPEAT.has(settings.repeat)) {
      throw new Error('Sauvegarde invalide : mode de répétition inconnu.');
    }
    clean.repeat = settings.repeat;
  }
  return clean;
}

/**
 * Valide strictement une sauvegarde JSON (chaîne brute ou objet).
 * Rejette toute clé dangereuse, format inconnu, champ invalide ou URL réseau.
 */
export function validateBackup(input, { maxBytes = MAX_BACKUP_BYTES } = {}) {
  let parsed = input;
  if (typeof input === 'string') {
    if (input.trim().length === 0) {
      throw new Error('Ce fichier de sauvegarde est vide ou illisible.');
    }
    if (utf8ByteLength(input) > maxBytes) {
      throw new Error('Ce fichier dépasse la taille maximale autorisée.');
    }
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error('Ce fichier n’est pas un fichier JSON valide.');
    }
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Fichier de sauvegarde non reconnu.');
  }
  if (hasDangerousKeys(parsed)) {
    throw new Error('Fichier de sauvegarde rejeté : clés interdites détectées.');
  }
  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error('Fichier de sauvegarde non reconnu.');
  }
  if (parsed.application !== undefined && parsed.application !== APP_NAME) {
    throw new Error('Ce fichier ne provient pas d’Omni-Grimoire.');
  }
  if (parsed.version !== undefined && parsed.version !== BACKUP_VERSION) {
    throw new Error('Version de sauvegarde non prise en charge.');
  }
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== BACKUP_VERSION) {
    throw new Error('Version de schéma de sauvegarde non prise en charge.');
  }
  if (!isPlainObject(parsed.data)) {
    throw new Error('Sauvegarde invalide : bloc « data » manquant.');
  }

  const dataKeys = Object.keys(parsed.data);
  for (const store of dataKeys) {
    if (!KEYED_SET.has(store)) {
      throw new Error(`Sauvegarde invalide : magasin inconnu (« ${store} »).`);
    }
  }

  const counts = {};
  let total = 0;
  let omittedFiles = 0;

  for (const store of KEYED) {
    const rows = parsed.data[store];
    if (rows === undefined) {
      counts[store] = 0;
      continue;
    }
    if (!Array.isArray(rows)) {
      throw new Error(`Sauvegarde invalide : « ${store} » doit être une liste.`);
    }
    const seenIds = new Set();
    let validRows = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      validateBackupRow(store, row, i);
      if (seenIds.has(row.id)) {
        throw new Error(`Sauvegarde invalide (${store}[${i}]) : identifiant en double (« ${row.id} »).`);
      }
      seenIds.add(row.id);
      if (row.blobOmitted) {
        omittedFiles += 1;
      } else {
        validRows += 1;
      }
    }
    counts[store] = validRows;
    total += validRows;
  }

  const cleanSettings = validateBackupSettings(parsed.settings);
  const hasSettings = Boolean(cleanSettings && Object.keys(cleanSettings).length > 0);

  return {
    dump: parsed,
    summary: {
      counts,
      total,
      omittedFiles,
      hasSettings,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    },
  };
}

export function createStorageManager(options = {}) {
  const desktopBridge =
    options.desktopBridge !== undefined ? options.desktopBridge : (globalThis.omniDesktop || null);
  const capacitorGlobal =
    options.capacitor !== undefined ? options.capacitor : (globalThis.Capacitor || null);
  const idbFactory =
    options.indexedDB !== undefined
      ? options.indexedDB
      : (typeof globalThis.indexedDB !== 'undefined' ? globalThis.indexedDB : null);

  const isDesktop = Boolean(desktopBridge && desktopBridge.isDesktop === true && desktopBridge.storage);
  const pluginsCap = capacitorGlobal?.Plugins || null;
  const hasCapPrefs = Boolean(pluginsCap?.Preferences);
  const hasCapFs = Boolean(pluginsCap?.Filesystem);
  const isCapacitor = Boolean(
    !isDesktop &&
      capacitorGlobal &&
      typeof capacitorGlobal.isNativePlatform === 'function' &&
      capacitorGlobal.isNativePlatform() &&
      (hasCapPrefs || hasCapFs)
  );

  let backendId = 'memory';
  if (isDesktop) backendId = 'desktop-file';
  else if (isCapacitor) backendId = 'capacitor-native';
  else if (idbFactory) backendId = 'indexeddb';

  let dbPromise = null;
  const memStores = new Map(KEYED.map((k) => [k, new Map()]));
  const memSettings = new Map();

  // Suivi des blobs déjà écrits sur disque/natif pour éviter la réécriture sur simple update de métadonnées.
  const blobKeyByInstance = new WeakMap(); // Blob -> file
  const persistedBlobKeyByRowId = new Map(); // `${store}:${id}` -> file
  const soundBlobCache = new Map(); // soundId -> Blob (pour lancement synchrone sur geste tactile)
  const capQueues = new Map(); // key -> Promise

  function enqueueCap(key, fn) {
    const prev = capQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    let tracked;
    tracked = next.finally(() => {
      if (capQueues.get(key) === tracked) capQueues.delete(key);
    });
    capQueues.set(key, tracked);
    return tracked;
  }

  function getDB() {
    if (backendId !== 'indexeddb' || !idbFactory) {
      return Promise.resolve(null);
    }
    if (!dbPromise) {
      dbPromise = openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          for (const name of KEYED) {
            if (!db.objectStoreNames.contains(name)) {
              const store = db.createObjectStore(name, { keyPath: 'id' });
              if (name === STORES.rolls) store.createIndex('at', 'at');
              if (name === STORES.journal) store.createIndex('updatedAt', 'updatedAt');
            }
          }
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings');
          }
        },
        blocked() {
          console.warn('[db] mise à jour bloquée par un autre onglet');
        },
      });
    }
    return dbPromise;
  }

  /* ---------- helpers Capacitor natif ---------- */
  async function capReadStoreMap(store) {
    if (hasCapFs) {
      try {
        const res = await pluginsCap.Filesystem.readFile({
          path: `${CAP_BASE_DIR}/stores/${store}.json`,
          directory: 'DATA',
          encoding: 'utf8',
        });
        if (typeof res?.data === 'string' && res.data.trim()) {
          const parsed = JSON.parse(res.data);
          return isPlainObject(parsed) ? parsed : {};
        }
        return {};
      } catch {
        return {};
      }
    }
    if (hasCapPrefs) {
      const res = await pluginsCap.Preferences.get({ key: `omni-grimoire:store:${store}` });
      if (typeof res?.value === 'string' && res.value.trim()) {
        try {
          const parsed = JSON.parse(res.value);
          return isPlainObject(parsed) ? parsed : {};
        } catch {
          return {};
        }
      }
    }
    return {};
  }

  async function capWriteStoreMap(store, mapObj) {
    const json = JSON.stringify(mapObj);
    if (hasCapFs) {
      await pluginsCap.Filesystem.writeFile({
        path: `${CAP_BASE_DIR}/stores/${store}.json`,
        data: json,
        directory: 'DATA',
        encoding: 'utf8',
        recursive: true,
      });
      return;
    }
    if (hasCapPrefs) {
      await pluginsCap.Preferences.set({ key: `omni-grimoire:store:${store}`, value: json });
    }
  }

  async function capReadSettingsMap() {
    if (hasCapPrefs) {
      const res = await pluginsCap.Preferences.get({ key: SETTINGS_STORE_KEY });
      if (typeof res?.value === 'string' && res.value.trim()) {
        try {
          const parsed = JSON.parse(res.value);
          return isPlainObject(parsed) ? parsed : {};
        } catch {
          return {};
        }
      }
      return {};
    }
    if (hasCapFs) {
      try {
        const res = await pluginsCap.Filesystem.readFile({
          path: `${CAP_BASE_DIR}/settings.json`,
          directory: 'DATA',
          encoding: 'utf8',
        });
        const parsed = typeof res?.data === 'string' ? JSON.parse(res.data) : {};
        return isPlainObject(parsed) ? parsed : {};
      } catch {
        return {};
      }
    }
    return {};
  }

  async function capWriteSettingsMap(obj) {
    const json = JSON.stringify(obj);
    if (hasCapPrefs) {
      await pluginsCap.Preferences.set({ key: SETTINGS_STORE_KEY, value: json });
      return;
    }
    if (hasCapFs) {
      await pluginsCap.Filesystem.writeFile({
        path: `${CAP_BASE_DIR}/settings.json`,
        data: json,
        directory: 'DATA',
        encoding: 'utf8',
        recursive: true,
      });
    }
  }

  async function capDeleteBlobFile(file) {
    if (!hasCapFs || typeof file !== 'string' || !SAFE_BLOB_FILE_RE.test(file)) return;
    await pluginsCap.Filesystem.deleteFile({
      path: `${CAP_BASE_DIR}/blobs/${file}`,
      directory: 'DATA',
    }).catch(() => {});
  }

  async function capPutBlob(store, id, bytes, mime) {
    const file = safeBlobFilename(store, id);
    if (hasCapFs) {
      await enqueueCap(`blob:${file}`, () =>
        pluginsCap.Filesystem.writeFile({
          path: `${CAP_BASE_DIR}/blobs/${file}`,
          data: bytesToBase64(bytes),
          directory: 'DATA',
          recursive: true,
        })
      );
      return { file, mime: mime || 'application/octet-stream', size: bytes.byteLength };
    }
    return {
      file,
      mime: mime || 'application/octet-stream',
      size: bytes.byteLength,
      inlineDataUrl: `data:${mime || 'application/octet-stream'};base64,${bytesToBase64(bytes)}`,
    };
  }

  async function capReadBlob(blobRef, fallbackType) {
    if (!blobRef || typeof blobRef.file !== 'string') return null;
    if (typeof blobRef.inlineDataUrl === 'string') {
      return dataURLToBlob(blobRef.inlineDataUrl);
    }
    if (!hasCapFs || !SAFE_BLOB_FILE_RE.test(blobRef.file)) return null;
    try {
      const res = await pluginsCap.Filesystem.readFile({
        path: `${CAP_BASE_DIR}/blobs/${blobRef.file}`,
        directory: 'DATA',
      });
      if (typeof res?.data !== 'string') return null;
      const bytes = base64ToBytes(res.data);
      return new Blob([bytes], { type: blobRef.mime || fallbackType || 'application/octet-stream' });
    } catch {
      return null;
    }
  }

  /* ---------- sérialisation sans mutation des blobs ---------- */
  async function prepareRowForNativeStore(store, row, { existingRowLookup } = {}) {
    if (!BLOB_STORES.has(store)) {
      return { ...row };
    }

    const rowKey = `${store}:${row.id}`;
    const copy = { ...row };

    if (typeof Blob !== 'undefined' && row.blob instanceof Blob) {
      const knownFile = blobKeyByInstance.get(row.blob);
      const expectedPersistedFile = persistedBlobKeyByRowId.get(rowKey);
      const existingRefFile = copy.blobRef?.file;

      if (knownFile && (knownFile === existingRefFile || knownFile === expectedPersistedFile)) {
        copy.blobRef = copy.blobRef || {
          file: knownFile,
          mime: row.blob.type || row.type || 'application/octet-stream',
          size: row.blob.size,
        };
        delete copy.blob;
        if (store === STORES.sounds) soundBlobCache.set(row.id, row.blob);
        return copy;
      }

      const bytes = new Uint8Array(await row.blob.arrayBuffer());
      const mime = row.blob.type || row.type || 'application/octet-stream';
      const ref =
        backendId === 'desktop-file'
          ? await desktopBridge.storage.putBlob(store, row.id, bytes, mime)
          : await capPutBlob(store, row.id, bytes, mime);

      blobKeyByInstance.set(row.blob, ref.file);
      persistedBlobKeyByRowId.set(rowKey, ref.file);
      if (store === STORES.sounds) soundBlobCache.set(row.id, row.blob);
      copy.blobRef = ref;
      delete copy.blob;
      return copy;
    }

    delete copy.blob;
    if (!copy.blobRef && typeof existingRowLookup === 'function') {
      const existing = await existingRowLookup(row.id);
      if (existing?.blobRef) {
        copy.blobRef = existing.blobRef;
      }
    }
    if (copy.blobRef?.file) {
      persistedBlobKeyByRowId.set(rowKey, copy.blobRef.file);
    }
    return copy;
  }

  /* ---------- API publique CRUD ---------- */
  async function getAll(store) {
    if (backendId === 'desktop-file') {
      const rows = await desktopBridge.storage.getAll(store);
      for (const r of rows) {
        if (r?.blobRef?.file) persistedBlobKeyByRowId.set(`${store}:${r.id}`, r.blobRef.file);
      }
      return rows;
    }
    if (backendId === 'capacitor-native') {
      const mapObj = await capReadStoreMap(store);
      const rows = Object.values(mapObj);
      for (const r of rows) {
        if (r?.blobRef?.file) persistedBlobKeyByRowId.set(`${store}:${r.id}`, r.blobRef.file);
      }
      return rows;
    }
    if (backendId === 'indexeddb') {
      return (await getDB()).getAll(store);
    }
    return Array.from(memStores.get(store)?.values() || []);
  }

  async function getBlob(store, row) {
    if (!row) return null;
    if (typeof Blob !== 'undefined' && row.blob instanceof Blob) {
      if (store === STORES.sounds && row.id) soundBlobCache.set(row.id, row.blob);
      return row.blob;
    }
    if (store === STORES.sounds && row.id && soundBlobCache.has(row.id)) {
      return soundBlobCache.get(row.id);
    }
    if (!row.blobRef?.file) return null;

    let blob = null;
    if (backendId === 'desktop-file') {
      const raw = await desktopBridge.storage.readBlob(row.blobRef.file);
      if (raw) {
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
        blob = new Blob([bytes], { type: row.blobRef.mime || row.type || 'application/octet-stream' });
      }
    } else if (backendId === 'capacitor-native') {
      blob = await capReadBlob(row.blobRef, row.type);
    }

    if (blob) {
      blobKeyByInstance.set(blob, row.blobRef.file);
      if (row.id) persistedBlobKeyByRowId.set(`${store}:${row.id}`, row.blobRef.file);
      if (store === STORES.sounds && row.id) soundBlobCache.set(row.id, blob);
    }
    return blob;
  }

  function getCachedBlob(store, id) {
    if (store === STORES.sounds && id) {
      return soundBlobCache.get(id) || null;
    }
    return null;
  }

  async function getOne(store, id) {
    if (backendId === 'desktop-file') {
      const row = await desktopBridge.storage.getOne(store, id);
      if (!row) return undefined;
      if (row.blobRef?.file) {
        const blob = await getBlob(store, row);
        return blob ? { ...row, blob } : row;
      }
      return row;
    }
    if (backendId === 'capacitor-native') {
      const mapObj = await capReadStoreMap(store);
      const row = mapObj[id];
      if (!row) return undefined;
      if (row.blobRef?.file) {
        const blob = await getBlob(store, row);
        return blob ? { ...row, blob } : row;
      }
      return row;
    }
    if (backendId === 'indexeddb') {
      return (await getDB()).get(store, id);
    }
    return memStores.get(store)?.get(id);
  }

  async function put(store, value) {
    if (backendId === 'desktop-file') {
      const prepared = await prepareRowForNativeStore(store, value, {
        existingRowLookup: (id) => desktopBridge.storage.getOne(store, id),
      });
      await desktopBridge.storage.put(store, prepared);
      return value;
    }
    if (backendId === 'capacitor-native') {
      await enqueueCap(`store:${store}`, async () => {
        const mapObj = await capReadStoreMap(store);
        const prepared = await prepareRowForNativeStore(store, value, {
          existingRowLookup: (id) => mapObj[id],
        });
        mapObj[prepared.id] = prepared;
        await capWriteStoreMap(store, mapObj);
      });
      return value;
    }
    if (backendId === 'indexeddb') {
      await (await getDB()).put(store, value);
      return value;
    }
    memStores.get(store)?.set(value.id, { ...value });
    return value;
  }

  async function putMany(store, values) {
    if (!Array.isArray(values) || values.length === 0) return values;
    if (backendId === 'desktop-file') {
      const preparedList = [];
      for (const value of values) {
        preparedList.push(
          await prepareRowForNativeStore(store, value, {
            existingRowLookup: (id) => desktopBridge.storage.getOne(store, id),
          })
        );
      }
      await desktopBridge.storage.putMany(store, preparedList);
      return values;
    }
    if (backendId === 'capacitor-native') {
      await enqueueCap(`store:${store}`, async () => {
        const mapObj = await capReadStoreMap(store);
        for (const value of values) {
          const prepared = await prepareRowForNativeStore(store, value, {
            existingRowLookup: (id) => mapObj[id],
          });
          mapObj[prepared.id] = prepared;
        }
        await capWriteStoreMap(store, mapObj);
      });
      return values;
    }
    if (backendId === 'indexeddb') {
      const db = await getDB();
      const tx = db.transaction(store, 'readwrite');
      await Promise.all([...values.map((v) => tx.store.put(v)), tx.done]);
      return values;
    }
    const map = memStores.get(store);
    for (const value of values) map?.set(value.id, { ...value });
    return values;
  }

  async function remove(store, id) {
    persistedBlobKeyByRowId.delete(`${store}:${id}`);
    if (store === STORES.sounds) soundBlobCache.delete(id);

    if (backendId === 'desktop-file') {
      await desktopBridge.storage.remove(store, id);
      return;
    }
    if (backendId === 'capacitor-native') {
      let blobFileToDelete = null;
      await enqueueCap(`store:${store}`, async () => {
        const mapObj = await capReadStoreMap(store);
        const existing = mapObj[id];
        blobFileToDelete = existing?.blobRef?.file || null;
        delete mapObj[id];
        await capWriteStoreMap(store, mapObj);
      });
      if (blobFileToDelete) await capDeleteBlobFile(blobFileToDelete);
      return;
    }
    if (backendId === 'indexeddb') {
      await (await getDB()).delete(store, id);
      return;
    }
    memStores.get(store)?.delete(id);
  }

  async function clearStore(store) {
    for (const key of Array.from(persistedBlobKeyByRowId.keys())) {
      if (key.startsWith(`${store}:`)) persistedBlobKeyByRowId.delete(key);
    }
    if (store === STORES.sounds) soundBlobCache.clear();

    if (backendId === 'desktop-file') {
      await desktopBridge.storage.clearStore(store);
      return;
    }
    if (backendId === 'capacitor-native') {
      const filesToDelete = [];
      await enqueueCap(`store:${store}`, async () => {
        const mapObj = await capReadStoreMap(store);
        for (const row of Object.values(mapObj)) {
          if (row?.blobRef?.file) filesToDelete.push(row.blobRef.file);
        }
        await capWriteStoreMap(store, {});
      });
      await Promise.all(filesToDelete.map((f) => capDeleteBlobFile(f)));
      return;
    }
    if (backendId === 'indexeddb') {
      await (await getDB()).clear(store);
      return;
    }
    memStores.get(store)?.clear();
  }

  async function getSetting(key, fallback = null) {
    if (backendId === 'desktop-file') {
      const value = await desktopBridge.storage.getSetting(key);
      return value === undefined ? fallback : value;
    }
    if (backendId === 'capacitor-native') {
      const mapObj = await capReadSettingsMap();
      return Object.prototype.hasOwnProperty.call(mapObj, key) && mapObj[key] !== undefined
        ? mapObj[key]
        : fallback;
    }
    if (backendId === 'indexeddb') {
      const value = await (await getDB()).get('settings', key);
      return value === undefined ? fallback : value;
    }
    return memSettings.has(key) ? memSettings.get(key) : fallback;
  }

  async function setSetting(key, value) {
    if (backendId === 'desktop-file') {
      await desktopBridge.storage.setSetting(key, value);
      return value;
    }
    if (backendId === 'capacitor-native') {
      await enqueueCap('settings', async () => {
        const mapObj = await capReadSettingsMap();
        mapObj[key] = value;
        await capWriteSettingsMap(mapObj);
      });
      return value;
    }
    if (backendId === 'indexeddb') {
      await (await getDB()).put('settings', value, key);
      return value;
    }
    memSettings.set(key, value);
    return value;
  }

  async function getAllSettings() {
    if (backendId === 'desktop-file') {
      return (await desktopBridge.storage.getAllSettings?.()) || {};
    }
    if (backendId === 'capacitor-native') {
      return capReadSettingsMap();
    }
    if (backendId === 'indexeddb') {
      const db = await getDB();
      const tx = db.transaction('settings', 'readonly');
      const keys = await tx.store.getAllKeys();
      const out = {};
      for (const k of keys) {
        if (typeof k === 'string' && ALLOWED_SETTINGS_KEYS.has(k)) {
          out[k] = await tx.store.get(k);
        }
      }
      await tx.done;
      return out;
    }
    const out = {};
    for (const [k, v] of memSettings.entries()) {
      if (ALLOWED_SETTINGS_KEYS.has(k)) out[k] = v;
    }
    return out;
  }

  async function trimRolls(keep = 200) {
    if (backendId === 'desktop-file') {
      await desktopBridge.storage.trimRolls(keep);
      return;
    }
    if (backendId === 'capacitor-native') {
      await enqueueCap(`store:${STORES.rolls}`, async () => {
        const mapObj = await capReadStoreMap(STORES.rolls);
        const rows = Object.values(mapObj).sort((a, b) => (b.at || 0) - (a.at || 0));
        if (rows.length <= keep) return;
        const kept = {};
        for (const r of rows.slice(0, keep)) kept[r.id] = r;
        await capWriteStoreMap(STORES.rolls, kept);
      });
      return;
    }
    if (backendId === 'indexeddb') {
      const db = await getDB();
      const tx = db.transaction(STORES.rolls, 'readwrite');
      const excess = (await tx.store.count()) - keep;
      if (excess > 0) {
        const doomed = await tx.store.index('at').getAllKeys(null, excess);
        await Promise.all(doomed.map((k) => tx.store.delete(k)));
      }
      await tx.done;
      return;
    }
    const map = memStores.get(STORES.rolls);
    if (!map || map.size <= keep) return;
    const sorted = Array.from(map.values()).sort((a, b) => (b.at || 0) - (a.at || 0));
    map.clear();
    for (const r of sorted.slice(0, keep)) map.set(r.id, r);
  }

  async function storageEstimate() {
    if (backendId === 'desktop-file') {
      try {
        const res = await desktopBridge.storage.getUsage();
        return { usage: Number(res?.usage) || 0, quota: null, ratio: 0 };
      } catch {
        return null;
      }
    }
    if (backendId === 'capacitor-native') {
      let usage = utf8ByteLength(JSON.stringify(await capReadSettingsMap()));
      for (const store of KEYED) {
        const mapObj = await capReadStoreMap(store);
        usage += utf8ByteLength(JSON.stringify(mapObj));
        if (BLOB_STORES.has(store)) {
          for (const row of Object.values(mapObj)) {
            usage += Number(row?.blobRef?.size || row?.size || 0);
          }
        }
      }
      return { usage, quota: null, ratio: 0 };
    }
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      return { usage, quota, ratio: quota ? usage / quota : 0 };
    } catch {
      return null;
    }
  }

  async function requestPersistence() {
    if (backendId === 'desktop-file' || backendId === 'capacitor-native') return true;
    if (typeof navigator === 'undefined' || !navigator.storage?.persist || !navigator.permissions) {
      return false;
    }
    try {
      if (await navigator.storage.persisted()) return true;
      const etat = await navigator.permissions.query({ name: 'persistent-storage' });
      if (etat.state !== 'granted') return false;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }

  async function getStorageInfo() {
    if (backendId === 'desktop-file') {
      let location = null;
      try {
        const info = await desktopBridge.storage.getInfo?.();
        location = info?.dataDir || info?.storePath || null;
      } catch {
        location = null;
      }
      return {
        id: 'desktop-file',
        label: 'Stockage applicatif PC dédié (disque local)',
        detail:
          'Tes fiches, journaux, PDF, musiques et réglages sont enregistrés localement sur ton ordinateur, indépendamment de tout navigateur.',
        isNativeIsolated: true,
        location,
      };
    }
    if (backendId === 'capacitor-native') {
      return {
        id: 'capacitor-native',
        label: 'Stockage natif Android privé (Capacitor)',
        detail:
          'Tes fiches, journaux, PDF, musiques et réglages sont enregistrés localement dans l’espace privé de l’application sur ton appareil.',
        isNativeIsolated: true,
        location: 'Espace privé Android (DATA/omni-grimoire)',
      };
    }
    if (backendId === 'indexeddb') {
      return {
        id: 'indexeddb',
        label: 'Base locale dédiée sur l’appareil (IndexedDB)',
        detail:
          'Tes fiches, journaux, PDF, musiques et réglages sont enregistrés localement sur ton appareil. Pense à exporter régulièrement une sauvegarde JSON.',
        isNativeIsolated: false,
        location: null,
      };
    }
    return {
      id: 'memory',
      label: 'Mémoire temporaire (repli de secours)',
      detail:
        'Le stockage persistant est indisponible sur cet environnement : exporte tes données en JSON avant de fermer.',
      isNativeIsolated: false,
      location: null,
    };
  }

  async function exportBackup({ includeFiles = true } = {}) {
    const dump = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      schemaVersion: BACKUP_VERSION,
      application: APP_NAME,
      exportedAt: new Date().toISOString(),
      data: {},
    };

    for (const store of KEYED) {
      const rows = await getAll(store);
      dump.data[store] = await Promise.all(
        rows.map(async (row) => {
          const hasBinary =
            (typeof Blob !== 'undefined' && row.blob instanceof Blob) || Boolean(row.blobRef?.file);
          if (hasBinary) {
            const { blob: _b, blobRef: _r, ...rest } = row;
            if (!includeFiles) {
              return { ...rest, blobOmitted: true };
            }
            const resolved = await getBlob(store, row);
            if (!resolved) {
              return { ...rest, blobOmitted: true };
            }
            return { ...rest, blob: await blobToDataURL(resolved), blobEncoded: true };
          }
          const { blobRef: _r, ...rest } = row;
          return rest;
        })
      );
    }

    const rawSettings = await getAllSettings();
    const cleanSettings = {};
    for (const k of ALLOWED_SETTINGS_KEYS) {
      if (rawSettings[k] !== undefined) cleanSettings[k] = rawSettings[k];
    }
    if (Object.keys(cleanSettings).length > 0) {
      dump.settings = cleanSettings;
    }

    return dump;
  }

  async function importBackup(dump, { merge = true } = {}) {
    const { dump: validated, summary } = validateBackup(dump);
    const counts = {};

    if (!merge) {
      for (const store of KEYED) {
        await clearStore(store);
      }
    }

    for (const store of KEYED) {
      const rows = validated.data?.[store];
      if (!Array.isArray(rows)) {
        counts[store] = 0;
        continue;
      }
      const restored = [];
      for (const row of rows) {
        if (row.blobOmitted) continue;
        if (row.blobEncoded && typeof row.blob === 'string') {
          const cleanRow = { ...row, blob: dataURLToBlob(row.blob) };
          delete cleanRow.blobEncoded;
          delete cleanRow.blobRef;
          restored.push(cleanRow);
        } else {
          const cleanRow = { ...row };
          delete cleanRow.blobRef;
          restored.push(cleanRow);
        }
      }
      if (restored.length) {
        await putMany(store, restored);
      }
      counts[store] = restored.length;
    }

    let settingsRestored = false;
    if (validated.settings && isPlainObject(validated.settings)) {
      for (const [key, val] of Object.entries(validated.settings)) {
        if (ALLOWED_SETTINGS_KEYS.has(key) && val !== undefined) {
          await setSetting(key, val);
          settingsRestored = true;
        }
      }
    }

    return {
      counts,
      skipped: summary.omittedFiles,
      settingsRestored,
    };
  }

  async function wipeAll() {
    persistedBlobKeyByRowId.clear();
    soundBlobCache.clear();
    if (backendId === 'desktop-file') {
      await desktopBridge.storage.wipeAll();
    } else if (backendId === 'capacitor-native') {
      for (const store of KEYED) {
        await clearStore(store);
      }
      await enqueueCap('settings', async () => {
        if (hasCapPrefs) {
          await pluginsCap.Preferences.remove({ key: SETTINGS_STORE_KEY }).catch(() => {});
        }
        if (hasCapFs) {
          await pluginsCap.Filesystem.deleteFile({
            path: `${CAP_BASE_DIR}/settings.json`,
            directory: 'DATA',
          }).catch(() => {});
        }
      });
    } else if (backendId === 'indexeddb') {
      for (const store of KEYED) await clearStore(store);
      await (await getDB()).clear('settings');
    } else {
      for (const store of KEYED) memStores.get(store)?.clear();
      memSettings.clear();
    }

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('omni-grimoire:theme');
      }
    } catch {
      /* stockage local indisponible */
    }
  }

  async function exportBackupJsonToDevice(dump, filename) {
    const jsonText = JSON.stringify(dump);
    const bytes = utf8ByteLength(jsonText);

    if (isDesktop && desktopBridge.backup?.exportJson) {
      const res = await desktopBridge.backup.exportJson(jsonText, filename);
      return {
        ok: Boolean(res?.ok),
        canceled: Boolean(res?.canceled),
        location: res?.location || null,
        bytes,
      };
    }

    if (isCapacitor) {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
        try {
          const file = new File([jsonText], filename, { type: 'application/json' });
          if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: filename });
            return { ok: true, canceled: false, location: filename, bytes };
          }
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return { ok: false, canceled: true, location: null, bytes: 0 };
          }
        }
      }

      if (hasCapFs) {
        const exportPath = `${CAP_BASE_DIR}/${filename}`;
        try {
          const res = await pluginsCap.Filesystem.writeFile({
            path: exportPath,
            data: jsonText,
            directory: 'DOCUMENTS',
            encoding: 'utf8',
            recursive: true,
          });
          return { ok: true, canceled: false, location: res?.uri || `Documents/${exportPath}`, bytes };
        } catch {
          const res = await pluginsCap.Filesystem.writeFile({
            path: exportPath,
            data: jsonText,
            directory: 'DATA',
            encoding: 'utf8',
            recursive: true,
          });
          return { ok: true, canceled: false, location: res?.uri || `DATA/${exportPath}`, bytes };
        }
      }
    }

    const blob = new Blob([jsonText], { type: 'application/json' });
    downloadBlob(blob, filename);
    return { ok: true, canceled: false, location: filename, bytes: blob.size };
  }

  async function pickBackupJsonFromDevice() {
    if (isDesktop && desktopBridge.backup?.importJson) {
      const res = await desktopBridge.backup.importJson();
      if (!res || res.canceled || !res.ok) return null;
      return { text: res.content, location: res.location || null };
    }

    const [file] = await pickFiles({ accept: 'application/json,.json' });
    if (!file) return null;
    if (typeof file.size === 'number' && file.size > MAX_BACKUP_BYTES) {
      throw new Error('Ce fichier dépasse la taille maximale autorisée.');
    }
    return { text: await file.text(), location: file.name || null };
  }

  return {
    backendId,
    getDB,
    getAll,
    getOne,
    getBlob,
    getCachedBlob,
    put,
    putMany,
    remove,
    clearStore,
    getSetting,
    setSetting,
    getAllSettings,
    trimRolls,
    storageEstimate,
    requestPersistence,
    getStorageInfo,
    exportBackup,
    importBackup,
    wipeAll,
    exportBackupJsonToDevice,
    pickBackupJsonFromDevice,
  };
}

const defaultManager = createStorageManager();

export const getDB = () => defaultManager.getDB();
export const getAll = (store) => defaultManager.getAll(store);
export const getOne = (store, id) => defaultManager.getOne(store, id);
export const getBlob = (store, row) => defaultManager.getBlob(store, row);
export const getCachedBlob = (store, id) => defaultManager.getCachedBlob(store, id);
export const put = (store, value) => defaultManager.put(store, value);
export const putMany = (store, values) => defaultManager.putMany(store, values);
export const remove = (store, id) => defaultManager.remove(store, id);
export const clearStore = (store) => defaultManager.clearStore(store);
export const getSetting = (key, fallback = null) => defaultManager.getSetting(key, fallback);
export const setSetting = (key, value) => defaultManager.setSetting(key, value);
export const getAllSettings = () => defaultManager.getAllSettings();
export const trimRolls = (keep = 200) => defaultManager.trimRolls(keep);
export const storageEstimate = () => defaultManager.storageEstimate();
export const requestPersistence = () => defaultManager.requestPersistence();
export const getStorageInfo = () => defaultManager.getStorageInfo();
export const exportBackup = (opts) => defaultManager.exportBackup(opts);
export const importBackup = (dump, opts) => defaultManager.importBackup(dump, opts);
export const wipeAll = () => defaultManager.wipeAll();
export const exportBackupJsonToDevice = (dump, filename) =>
  defaultManager.exportBackupJsonToDevice(dump, filename);
export const pickBackupJsonFromDevice = () => defaultManager.pickBackupJsonFromDevice();
