/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ALLOWED_STORES = new Set([
  'characters',
  'journal',
  'documents',
  'tracks',
  'playlists',
  'rolls',
  'encounters',
  'sounds',
]);

const MAX_BLOB_BYTES = 250 * 1024 * 1024;
const SAFE_BLOB_NAME_RE = /^[a-f0-9]{40}\.bin$/;
let tmpSeq = 0;

function resolveDataDir(appDataBase) {
  const raw = process.env.OMNI_GRIMOIRE_DATA_DIR && process.env.OMNI_GRIMOIRE_DATA_DIR.trim();
  if (raw) {
    return path.resolve(raw);
  }
  const base = appDataBase || process.env.APPDATA || os.homedir();
  return path.join(base, 'Omni-Grimoire', 'data');
}

function renameWithRetry(tmpPath, targetPath) {
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY')) {
        // Petite attente synchrone rare sous Windows si un antivirus scanne le fichier .tmp
        const until = Date.now() + 15 * (attempt + 1);
        while (Date.now() < until) {
          /* spin court */
        }
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function writeBufferAtomic(filePath, bufferOrText, encoding) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  tmpSeq = (tmpSeq + 1) % 1000000;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${tmpSeq}.tmp`;
  try {
    if (encoding) {
      fs.writeFileSync(tmpPath, bufferOrText, encoding);
    } else {
      fs.writeFileSync(tmpPath, bufferOrText);
    }
    renameWithRetry(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

function writeJsonAtomic(filePath, data) {
  writeBufferAtomic(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function emptyStoresMap() {
  const map = {};
  for (const name of ALLOWED_STORES) {
    map[name] = {};
  }
  return map;
}

function normalizeStores(rawStores) {
  const clean = emptyStoresMap();
  if (!rawStores || typeof rawStores !== 'object' || Array.isArray(rawStores)) {
    return clean;
  }
  for (const store of ALLOWED_STORES) {
    const entries = rawStores[store];
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
    for (const [id, row] of Object.entries(entries)) {
      if (row && typeof row === 'object' && typeof row.id === 'string' && row.id) {
        clean[store][id] = row;
      }
    }
  }
  return clean;
}

function normalizeSettings(rawSettings) {
  const clean = {};
  if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
    return clean;
  }
  for (const [k, v] of Object.entries(rawSettings)) {
    if (typeof k === 'string' && k && v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

function createDesktopStore(dataDir) {
  const resolvedDir = path.resolve(dataDir);
  const storePath = path.join(resolvedDir, 'omni-grimoire-store.json');
  const windowStatePath = path.join(resolvedDir, 'window-state.json');
  const blobsDir = path.join(resolvedDir, 'blobs');

  function readStoreFile() {
    if (!fs.existsSync(storePath)) {
      return { stores: emptyStoresMap(), settings: {} };
    }
    try {
      const raw = fs.readFileSync(storePath, 'utf8');
      if (!raw.trim()) {
        return { stores: emptyStoresMap(), settings: {} };
      }
      const parsed = JSON.parse(raw);
      return {
        stores: normalizeStores(parsed?.stores),
        settings: normalizeSettings(parsed?.settings),
      };
    } catch {
      const backupPath = `${storePath}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(storePath, backupPath);
      } catch {
        /* Ne bloque pas le démarrage si la sauvegarde du fichier corrompu échoue. */
      }
      return { stores: emptyStoresMap(), settings: {} };
    }
  }

  let state = readStoreFile();

  function persist() {
    writeJsonAtomic(storePath, {
      app: 'omni-grimoire',
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      stores: state.stores,
      settings: state.settings,
    });
  }

  function assertSafeBlobFilename(file) {
    if (typeof file !== 'string' || path.basename(file) !== file || !SAFE_BLOB_NAME_RE.test(file)) {
      throw new Error('Nom de fichier binaire invalide.');
    }
    return path.join(blobsDir, file);
  }

  function deleteBlob(file) {
    if (!file) return false;
    const abs = assertSafeBlobFilename(file);
    if (fs.existsSync(abs)) {
      fs.unlinkSync(abs);
      return true;
    }
    return false;
  }

  function putBlob(store, id, bytes, mime = 'application/octet-stream') {
    if (!ALLOWED_STORES.has(store)) {
      throw new Error(`Magasin inconnu : ${store}`);
    }
    if (typeof id !== 'string' || !id) {
      throw new Error('Identifiant binaire invalide.');
    }
    const buf = Buffer.isBuffer(bytes)
      ? bytes
      : bytes instanceof Uint8Array
        ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : Buffer.from(bytes || []);

    if (buf.byteLength > MAX_BLOB_BYTES) {
      throw new Error('Le fichier binaire dépasse la taille maximale autorisée (250 Mo).');
    }

    const hash = crypto.createHash('sha256').update(`${store}:${id}`).digest('hex').slice(0, 40);
    const file = `${hash}.bin`;
    const abs = path.join(blobsDir, file);
    writeBufferAtomic(abs, buf);

    return {
      file,
      mime: typeof mime === 'string' && mime ? mime : 'application/octet-stream',
      size: buf.byteLength,
    };
  }

  function readBlob(file) {
    const abs = assertSafeBlobFilename(file);
    if (!fs.existsSync(abs)) {
      return null;
    }
    return new Uint8Array(fs.readFileSync(abs));
  }

  function getAll(store) {
    if (!ALLOWED_STORES.has(store)) return [];
    return Object.values(state.stores[store]);
  }

  function getOne(store, id) {
    if (!ALLOWED_STORES.has(store) || typeof id !== 'string') return undefined;
    return state.stores[store][id];
  }

  function put(store, row) {
    if (!ALLOWED_STORES.has(store)) return false;
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id) return false;
    state.stores[store][row.id] = row;
    persist();
    return true;
  }

  function putMany(store, rows) {
    if (!ALLOWED_STORES.has(store) || !Array.isArray(rows)) return false;
    for (const row of rows) {
      if (row && typeof row === 'object' && typeof row.id === 'string' && row.id) {
        state.stores[store][row.id] = row;
      }
    }
    persist();
    return true;
  }

  function remove(store, id) {
    if (!ALLOWED_STORES.has(store) || typeof id !== 'string') return false;
    const existing = state.stores[store][id];
    if (existing?.blobRef?.file) {
      try {
        deleteBlob(existing.blobRef.file);
      } catch {
        /* ignore */
      }
    }
    delete state.stores[store][id];
    persist();
    return true;
  }

  function clearStore(store) {
    if (!ALLOWED_STORES.has(store)) return false;
    for (const row of Object.values(state.stores[store])) {
      if (row?.blobRef?.file) {
        try {
          deleteBlob(row.blobRef.file);
        } catch {
          /* ignore */
        }
      }
    }
    state.stores[store] = {};
    persist();
    return true;
  }

  function getSetting(key) {
    if (typeof key !== 'string' || !key) return undefined;
    return state.settings[key];
  }

  function setSetting(key, value) {
    if (typeof key !== 'string' || !key) return false;
    if (value === undefined) {
      delete state.settings[key];
    } else {
      state.settings[key] = value;
    }
    persist();
    return true;
  }

  function getAllSettings() {
    return { ...state.settings };
  }

  function trimRolls(keep = 200) {
    const rows = Object.values(state.stores.rolls).sort((a, b) => (b.at || 0) - (a.at || 0));
    if (rows.length <= keep) return false;
    const kept = {};
    for (const r of rows.slice(0, keep)) {
      kept[r.id] = r;
    }
    state.stores.rolls = kept;
    persist();
    return true;
  }

  function getUsage() {
    let usage = 0;
    if (fs.existsSync(storePath)) {
      usage += fs.statSync(storePath).size;
    }
    if (fs.existsSync(blobsDir)) {
      for (const name of fs.readdirSync(blobsDir)) {
        const abs = path.join(blobsDir, name);
        try {
          const st = fs.statSync(abs);
          if (st.isFile()) usage += st.size;
        } catch {
          /* ignore */
        }
      }
    }
    return { usage };
  }

  function wipeAll() {
    state = { stores: emptyStoresMap(), settings: {} };
    if (fs.existsSync(blobsDir)) {
      for (const name of fs.readdirSync(blobsDir)) {
        try {
          fs.unlinkSync(path.join(blobsDir, name));
        } catch {
          /* ignore */
        }
      }
    }
    persist();
    return true;
  }

  function getWindowState() {
    if (!fs.existsSync(windowStatePath)) {
      return null;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(windowStatePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object') {
        return null;
      }
      const width = Number(parsed.width);
      const height = Number(parsed.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 380 || height < 560) {
        return null;
      }
      const bounds = { width: Math.round(width), height: Math.round(height) };
      if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
        bounds.x = Math.round(parsed.x);
        bounds.y = Math.round(parsed.y);
      }
      return bounds;
    } catch {
      return null;
    }
  }

  function saveWindowState(bounds) {
    if (!bounds || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) {
      return;
    }
    try {
      writeJsonAtomic(windowStatePath, {
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
        x: Number.isFinite(bounds.x) ? Math.round(bounds.x) : undefined,
        y: Number.isFinite(bounds.y) ? Math.round(bounds.y) : undefined,
      });
    } catch {
      /* Sauvegarde de géométrie optionnelle. */
    }
  }

  return {
    dataDir: resolvedDir,
    storePath,
    blobsDir,
    getAll,
    getOne,
    put,
    putMany,
    remove,
    clearStore,
    getSetting,
    setSetting,
    getAllSettings,
    trimRolls,
    putBlob,
    readBlob,
    deleteBlob,
    getUsage,
    wipeAll,
    getWindowState,
    saveWindowState,
  };
}

module.exports = {
  ALLOWED_STORES,
  MAX_BLOB_BYTES,
  resolveDataDir,
  createDesktopStore,
};
