// Tests de la persistance disque desktop et du raccourci Bureau Windows (.lnk).
// Lancement : node --test tests/desktop-store.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const {
  createDesktopStore,
  resolveDataDir,
} = require(path.join(RACINE, 'desktop', 'storage-store.js'));
const {
  SHORTCUT_FILENAME,
  APP_USER_MODEL_ID,
  resolveShortcutSpec,
  createWindowsShortcutWithPowerShell,
  readWindowsShortcut,
} = require(path.join(RACINE, 'desktop', 'shortcut-helper.js'));

test('desktop/storage-store.js persiste de façon atomique sur disque (stores, settings, blobs)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-store-'));
  try {
    const store1 = createDesktopStore(tmpDir);
    assert.equal(store1.put('characters', { id: 'c1', name: 'Aldric', sections: [] }), true);
    assert.equal(store1.put('inconnu', { id: 'x' }), false);
    assert.equal(store1.setSetting('theme', 'omni-systeme'), true);

    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const ref = store1.putBlob('documents', 'd1', bytes, 'application/pdf');
    assert.match(ref.file, /^[a-f0-9]{40}\.bin$/);
    assert.equal(ref.size, 5);
    assert.deepEqual(store1.readBlob(ref.file), bytes);

    assert.equal(store1.put('documents', { id: 'd1', name: 'Carte', blobRef: ref }), true);
    assert.ok(fs.existsSync(store1.storePath), 'omni-grimoire-store.json doit exister');

    // Aucun fichier .tmp résiduel après écriture atomique
    assert.equal(
      fs.readdirSync(tmpDir).some((f) => f.endsWith('.tmp')),
      false,
      'Aucun fichier .tmp résiduel'
    );
    assert.equal(
      fs.readdirSync(store1.blobsDir).some((f) => f.endsWith('.tmp')),
      false,
      'Aucun fichier .tmp résiduel dans blobs/'
    );

    // Rechargement depuis le disque
    const store2 = createDesktopStore(tmpDir);
    assert.equal(store2.getOne('characters', 'c1')?.name, 'Aldric');
    assert.equal(store2.getSetting('theme'), 'omni-systeme');
    assert.deepEqual(store2.readBlob(ref.file), bytes);

    // Rejet anti-traversal sur readBlob/deleteBlob
    assert.throws(() => store2.readBlob('../omni-grimoire-store.json'), /invalide/);
    assert.throws(() => store2.deleteBlob('not-a-hash.bin'), /invalide/);

    // trimRolls
    store2.putMany(
      'rolls',
      Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, at: 100 + i, expression: '1d20', total: i, terms: [] }))
    );
    store2.trimRolls(2);
    assert.equal(store2.getAll('rolls').length, 2);

    // window-state.json
    store2.saveWindowState({ width: 1200, height: 800, x: 40, y: 60 });
    assert.deepEqual(store2.getWindowState(), { width: 1200, height: 800, x: 40, y: 60 });

    // remove supprime aussi le blob associé
    store2.remove('documents', 'd1');
    assert.equal(store2.readBlob(ref.file), null);
    assert.ok(store2.getUsage().usage > 0);

    store2.wipeAll();
    assert.equal(store2.getAll('characters').length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('desktop/storage-store.js isole un fichier JSON corrompu sans planter', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-corrupt-'));
  try {
    const storePath = path.join(tmpDir, 'omni-grimoire-store.json');
    fs.writeFileSync(storePath, '{corrompu!!!', 'utf8');

    const store = createDesktopStore(tmpDir);
    assert.deepEqual(store.getAll('characters'), []);
    const files = fs.readdirSync(tmpDir);
    assert.ok(files.some((name) => name.startsWith('omni-grimoire-store.json.corrupt-')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('desktop/storage-store.js garde un storePath indépendant du répertoire courant et supporte OMNI_GRIMOIRE_DATA_DIR', () => {
  const fixedDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-cwd-'));
  const otherCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-other-'));
  const initialCwd = process.cwd();
  const prevEnv = process.env.OMNI_GRIMOIRE_DATA_DIR;
  try {
    process.chdir(otherCwd);
    const store = createDesktopStore(fixedDataDir);
    assert.equal(store.storePath, path.join(fixedDataDir, 'omni-grimoire-store.json'));
    store.setSetting('theme', 'omni-systeme');
    assert.ok(fs.existsSync(store.storePath));

    process.env.OMNI_GRIMOIRE_DATA_DIR = fixedDataDir;
    assert.equal(resolveDataDir(otherCwd), path.resolve(fixedDataDir));
    delete process.env.OMNI_GRIMOIRE_DATA_DIR;
    assert.equal(resolveDataDir(otherCwd), path.join(otherCwd, 'Omni-Grimoire', 'data'));
  } finally {
    process.chdir(initialCwd);
    if (prevEnv === undefined) delete process.env.OMNI_GRIMOIRE_DATA_DIR;
    else process.env.OMNI_GRIMOIRE_DATA_DIR = prevEnv;
    fs.rmSync(fixedDataDir, { recursive: true, force: true });
    fs.rmSync(otherCwd, { recursive: true, force: true });
  }
});

test('desktop/shortcut-helper.js résout proprement la cible et crée un raccourci Windows .lnk valide en dossier temporaire', () => {
  assert.equal(SHORTCUT_FILENAME, 'Omni-Grimoire.lnk');
  assert.equal(APP_USER_MODEL_ID, 'com.omnisysteme.grimoire');

  const desktopRoot = path.join(RACINE, 'desktop');
  const spec = resolveShortcutSpec({ desktopRoot });
  assert.ok(spec.targetPath.length > 0);
  assert.ok(fs.existsSync(spec.workingDirectory));

  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-moved-'));
  const fakeExe = path.join(fakeDir, 'Omni-Grimoire.exe');
  fs.writeFileSync(fakeExe, '', 'utf8');
  try {
    const packagedSpec = resolveShortcutSpec({
      desktopRoot,
      isPackaged: true,
      execPath: fakeExe,
    });
    assert.equal(packagedSpec.mode, 'packaged');
    assert.equal(packagedSpec.targetPath, fakeExe);
    assert.equal(packagedSpec.workingDirectory, fakeDir);
  } finally {
    fs.rmSync(fakeDir, { recursive: true, force: true });
  }

  if (process.platform === 'win32') {
    const tmpShortcutRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-grimoire-lnk-'));
    const accentedSubDir = path.join(tmpShortcutRoot, 'Bureau-été');
    try {
      const created = createWindowsShortcutWithPowerShell(spec, { desktopDir: accentedSubDir });
      const expectedPath = path.join(accentedSubDir, SHORTCUT_FILENAME);
      assert.equal(created.ok, true);
      assert.equal(created.shortcutPath, expectedPath);
      assert.ok(fs.existsSync(expectedPath));

      const inspected = readWindowsShortcut(expectedPath);
      assert.equal(inspected.targetPath.toLowerCase(), spec.targetPath.toLowerCase());
      assert.equal(inspected.workingDirectory.toLowerCase(), spec.workingDirectory.toLowerCase());
      assert.ok(inspected.iconLocation.toLowerCase().includes('icon.ico') || inspected.iconLocation.length > 0);
      assert.ok(inspected.description.includes('Omni-Grimoire'));
    } finally {
      fs.rmSync(tmpShortcutRoot, { recursive: true, force: true });
    }
  }
});
