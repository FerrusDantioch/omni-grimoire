import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../state/AppContext.jsx';
import * as db from '../lib/db.js';
import { estContexteNatif, estDesktop } from '../lib/platform.js';
import { formatBytes, formatDateTime } from '../lib/utils.js';
import { useInstallPrompt, useOnline } from '../lib/usePwa.js';
import Icon from '../components/Icon.jsx';
import Modal, { ConfirmDialog } from '../components/Modal.jsx';

// Thèmes proposés : l'identifiant correspond à un bloc [data-theme="..."] de
// styles/global.css.
const THEMES = [
  { id: 'omni-systeme', label: 'Omni-système' },
  { id: 'grimoire', label: 'Grimoire' },
  { id: 'parchemin', label: 'Parchemin' },
];

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.1.0';

const STORE_LABELS = {
  characters: 'Fiches',
  journal: 'Séances',
  documents: 'Documents PDF',
  tracks: 'Pistes audio',
  playlists: 'Playlists',
  rolls: 'Jets de dés',
  encounters: 'Combats',
  sounds: 'Ambiances',
};

function Row({ icon, title, description, children }) {
  return (
    <div className="setting-row">
      <span className="setting-row__icon" aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <div className="setting-row__body">
        <strong>{title}</strong>
        {description && <span className="small muted">{description}</span>}
      </div>
      <div className="setting-row__action">{children}</div>
    </div>
  );
}

export default function SettingsView({ desktopCommand = null, onDesktopCommandHandled = null }) {
  const {
    theme,
    changeTheme,
    vibration = true,
    changeVibration,
    characters,
    journal,
    documents,
    tracks,
    playlists,
    encounters,
    sounds,
    reloadAll,
    toast,
  } = useApp();
  const { canInstall, installed, promptInstall } = useInstallPrompt();
  const online = useOnline();
  const isDesktop = estDesktop();
  const isNative = estContexteNatif();

  const [usage, setUsage] = useState(null);
  const [storageInfo, setStorageInfo] = useState(null);
  const [persisted, setPersisted] = useState(null);
  const [busy, setBusy] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [pendingImport, setPendingImport] = useState(null);
  const [importMode, setImportMode] = useState('merge');
  const [licencesModal, setLicencesModal] = useState({ open: false, text: '' });

  const refreshUsage = useCallback(() => db.storageEstimate().then(setUsage), []);
  const refreshStorageInfo = useCallback(() => db.getStorageInfo().then(setStorageInfo), []);

  const refreshPersistence = useCallback(async () => {
    if (isNative) {
      setPersisted(true);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
      setPersisted(null);
      return;
    }
    try {
      setPersisted(await navigator.storage.persisted());
    } catch {
      setPersisted(null);
    }
  }, [isNative]);

  useEffect(() => {
    refreshUsage();
    refreshStorageInfo();
    refreshPersistence();
  }, [refreshUsage, refreshStorageInfo, refreshPersistence]);

  const requestPersist = async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    setBusy('persist');
    try {
      const granted = await navigator.storage.persist();
      setPersisted(granted);
      toast(
        granted
          ? 'Tes données sont maintenant protégées contre l’effacement automatique.'
          : 'La protection automatique n’a pas été accordée. Pense à exporter une sauvegarde JSON régulièrement.',
        granted ? 'ok' : 'info'
      );
    } catch {
      toast('Impossible de demander la protection du stockage.', 'err');
    } finally {
      setBusy('');
    }
  };

  /**
   * Sauvegarde complète (PDF et sons encodés dans le fichier, qui peut peser
   * des centaines de Mo) ou légère (fiches, journal, combats, playlists,
   * historique de dés : quelques Ko, idéale pour une sauvegarde régulière).
   */
  const exportBackup = useCallback(
    async (includeFiles) => {
      const kind = includeFiles ? 'export' : 'export-light';
      setBusy(kind);
      try {
        const dump = await db.exportBackup({ includeFiles });
        const stamp = new Date().toISOString().slice(0, 10);
        const filename = `omni-grimoire-sauvegarde${includeFiles ? '' : '-legere'}-${stamp}.json`;
        const res = await db.exportBackupJsonToDevice(dump, filename);
        if (res.canceled) {
          toast('Sauvegarde annulée.');
          return;
        }
        toast(
          `Sauvegarde ${includeFiles ? 'complète' : 'légère'} enregistrée (${formatBytes(res.bytes)}).`,
          'ok'
        );
      } catch (err) {
        console.error(err);
        toast(err?.message || 'La sauvegarde a échoué.', 'err');
      } finally {
        setBusy('');
      }
    },
    [toast]
  );

  const startImportBackup = useCallback(async () => {
    setBusy('import');
    try {
      const picked = await db.pickBackupJsonFromDevice();
      if (!picked) return;

      const { dump, summary } = db.validateBackup(picked.text);
      const existingByStore = {
        [db.STORES.characters]: characters,
        [db.STORES.journal]: journal,
        [db.STORES.documents]: documents,
        [db.STORES.tracks]: tracks,
        [db.STORES.playlists]: playlists,
        [db.STORES.encounters]: encounters,
        [db.STORES.sounds]: sounds,
        [db.STORES.rolls]: await db.getAll(db.STORES.rolls),
      };

      let mergeOverwriteCount = 0;
      let currentTotalCount = 0;
      for (const store of db.KEYED) {
        const currentRows = existingByStore[store] || [];
        currentTotalCount += currentRows.length;
        const incomingRows = dump.data?.[store] || [];
        if (incomingRows.length) {
          const existingIds = new Set(currentRows.map((r) => r.id));
          for (const row of incomingRows) {
            if (!row.blobOmitted && existingIds.has(row.id)) {
              mergeOverwriteCount += 1;
            }
          }
        }
      }

      setImportMode('merge');
      setPendingImport({
        dump,
        summary,
        mergeOverwriteCount,
        currentTotalCount,
      });
    } catch (err) {
      console.error(err);
      toast(err?.message || 'Fichier de sauvegarde invalide.', 'err', 4200);
    } finally {
      setBusy('');
    }
  }, [characters, journal, documents, tracks, playlists, encounters, sounds, toast]);

  const confirmImportBackup = async () => {
    if (!pendingImport) return;
    const { dump } = pendingImport;
    const merge = importMode === 'merge';
    setBusy('import');
    setPendingImport(null);
    try {
      const { counts, skipped } = await db.importBackup(dump, { merge });
      await reloadAll();
      await refreshUsage();
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      toast(
        skipped
          ? `${total} élément(s) restauré(s), ${skipped} fichier(s) média absent(s) d’une sauvegarde légère.`
          : `${total} élément(s) restauré(s).`,
        'ok',
        3600
      );
    } catch (err) {
      console.error(err);
      toast(err?.message || 'La restauration a échoué.', 'err', 4200);
    } finally {
      setBusy('');
    }
  };

  const createShortcut = async () => {
    if (!isDesktop || typeof window.omniDesktop?.createDesktopShortcut !== 'function') return;
    setBusy('shortcut');
    try {
      const res = await window.omniDesktop.createDesktopShortcut();
      toast(`Raccourci Bureau créé : ${res?.shortcutPath || 'Omni-Grimoire.lnk'}`, 'ok', 4200);
    } catch (err) {
      toast(err?.message || 'Impossible de créer le raccourci sur le Bureau.', 'err', 4200);
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    if (!desktopCommand) return;
    if (desktopCommand.type === 'export') {
      exportBackup(Boolean(desktopCommand.includeFiles));
    } else if (desktopCommand.type === 'import') {
      startImportBackup();
    } else if (desktopCommand.type === 'about') {
      document.getElementById('apropos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    onDesktopCommandHandled?.();
  }, [desktopCommand, exportBackup, startImportBackup, onDesktopCommandHandled]);

  const handleExternalLinkClick = (event, url) => {
    if (!isDesktop || typeof window.omniDesktop?.openExternal !== 'function') return;
    event.preventDefault();
    window.omniDesktop.openExternal(url).catch(() => {
      toast('Impossible d’ouvrir ce lien externe.', 'err');
    });
  };

  const handleLicencesClick = async (event, url) => {
    if (!isDesktop) return;
    event.preventDefault();
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Chargement impossible');
      const text = await res.text();
      setLicencesModal({ open: true, text });
    } catch {
      toast('Impossible d’afficher les licences tierces.', 'err');
    }
  };

  // Poids des fichiers stockés ; l'encodage en data-URL de la sauvegarde
  // complète y ajoute environ un tiers (d'où le facteur 1,37 affiché).
  const fileBytes = [...documents, ...tracks, ...sounds].reduce((sum, item) => sum + (item.size || 0), 0);

  const counts = [
    { label: 'Personnages', value: characters.length },
    { label: 'Séances', value: journal.length },
    { label: 'Documents', value: documents.length },
    { label: 'Pistes', value: tracks.length },
    { label: 'Playlists', value: playlists.length },
    { label: 'Combats', value: encounters.length },
    { label: 'Ambiances', value: sounds.length },
  ];

  const baseUrl = import.meta.env.BASE_URL;

  return (
    <>
      <div className="page-head">
        <h1>Réglages</h1>
      </div>

      <section className="card setting-group">
        <h2 className="setting-group__title">Apparence</h2>
        <Row
          icon={theme === 'parchemin' ? 'sun' : 'moon'}
          title="Thème"
          description="Violet Nuit Omni-système par défaut, sombre Grimoire pour le soir ou clair Parchemin pour le grand jour."
        >
          <div className="segmented segmented--inline theme-picker">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={theme === t.id ? 'is-on' : ''}
                aria-pressed={theme === t.id}
                onClick={() => changeTheme(t.id)}
              >
                {/* Aperçu : la pastille porte le data-theme du bouton, donc les
                    couleurs de ce thème-là, quel que soit le thème actif. */}
                <span className="theme-swatch" data-theme={t.id} aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
        </Row>
      </section>

      <section className="card setting-group">
        <h2 className="setting-group__title">Application</h2>
        <Row
          icon="dice"
          title="Vibrations lors des jets de dés"
          description="Fait vibrer l’appareil à chaque lancer de dés (si ton appareil le permet)."
        >
          <label className="setting-switch">
            <input
              type="checkbox"
              role="switch"
              aria-label="Vibrations lors des jets de dés"
              checked={Boolean(vibration)}
              onChange={(e) => changeVibration?.(e.target.checked)}
            />
            <span className="setting-switch__track" aria-hidden="true">
              <span className="setting-switch__thumb" />
            </span>
          </label>
        </Row>
        {!isNative && (
          <Row
            icon="download"
            title="Installer sur l’appareil"
            description={
              installed
                ? 'Déjà installée — elle s’ouvre comme une application.'
                : canInstall
                  ? 'Ajoute une icône et un lancement en plein écran.'
                  : 'Utilise l’option « Ajouter à l’écran d’accueil » si ton appareil la propose.'
            }
          >
            <button
              type="button"
              className="btn btn--sm btn--primary"
              onClick={promptInstall}
              disabled={!canInstall || installed}
            >
              {installed ? 'Installée' : 'Installer'}
            </button>
          </Row>
        )}
        <Row
          icon="info"
          title="Fonctionnement hors ligne"
          description={
            isNative
              ? '100 % hors ligne — aucune requête réseau, toutes tes données restent enregistrées localement sur ton appareil.'
              : online
                ? 'Connecté. Les fichiers de l’application sont en cache pour fonctionner sans réseau.'
                : 'Hors ligne — toutes les fonctions restent disponibles.'
          }
        >
          <span className={`chip chip--static${isNative || !online ? ' chip--on' : ''}`}>
            {isNative || !online ? 'Hors ligne' : 'En ligne'}
          </span>
        </Row>
      </section>

      <section className="card setting-group">
        <h2 className="setting-group__title">Sauvegarde locale et données</h2>

        <div className="stats-grid">
          {counts.map((c) => (
            <div key={c.label} className="stat">
              <strong>{c.value}</strong>
              <span className="small muted">{c.label}</span>
            </div>
          ))}
        </div>

        {storageInfo && (
          <Row
            icon="folder"
            title={storageInfo.label}
            description={
              <>
                <span>{storageInfo.detail}</span>
                {storageInfo.location && (
                  <>
                    <br />
                    <code className="storage-path">{storageInfo.location}</code>
                  </>
                )}
              </>
            }
          >
            {isDesktop && (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => window.omniDesktop?.openDataDir?.()}
              >
                <Icon name="folder" />
                Ouvrir le dossier
              </button>
            )}
          </Row>
        )}

        {isDesktop && (
          <Row
            icon="copy"
            title="Raccourci sur le Bureau"
            description="Crée le raccourci Omni-Grimoire.lnk sur ton Bureau Windows avec l’icône Omni-système."
          >
            <button
              type="button"
              className="btn btn--sm btn--primary"
              data-action="create-desktop-shortcut"
              onClick={createShortcut}
              disabled={Boolean(busy)}
            >
              <Icon name="copy" />
              {busy === 'shortcut' ? 'Création…' : 'Créer un raccourci Bureau'}
            </button>
          </Row>
        )}

        {usage && (
          <div className="storage">
            {usage.quota ? (
              <>
                <div className="storage__bar">
                  <span style={{ width: `${Math.min(100, Math.max(1, usage.ratio * 100))}%` }} />
                </div>
                <span className="small muted">
                  {formatBytes(usage.usage)} utilisés sur {formatBytes(usage.quota)} disponibles localement.
                </span>
              </>
            ) : (
              <span className="small muted">
                {formatBytes(usage.usage)} utilisés localement sur ton appareil.
              </span>
            )}
          </div>
        )}

        {!storageInfo?.isNativeIsolated && persisted !== null && (
          <Row
            icon="save"
            title="Persistance du stockage"
            description={
              persisted
                ? 'Tes données sont protégées contre l’effacement automatique en cas de manque d’espace.'
                : 'L’appareil peut libérer l’espace local en cas de saturation. Active cette protection pour l’éviter.'
            }
          >
            {persisted ? (
              <span className="chip chip--static chip--on">Protégées</span>
            ) : navigator.storage?.persist ? (
              <button
                type="button"
                className="btn btn--sm"
                onClick={requestPersist}
                disabled={Boolean(busy)}
              >
                {busy === 'persist' ? 'En cours…' : 'Protéger mes données'}
              </button>
            ) : (
              <span className="chip chip--static">Non protégées</span>
            )}
          </Row>
        )}

        <Row
          icon="save"
          title="Sauvegarde légère (JSON)"
          description="Fiches, journal, combats, playlists et historique de dés, sans les PDF ni les fichiers audio. Quelques Ko : idéale pour sauvegarder souvent ou transférer entre PC et mobile."
        >
          <button type="button" className="btn btn--sm" onClick={() => exportBackup(false)} disabled={Boolean(busy)}>
            <Icon name="download" />
            {busy === 'export-light' ? 'En cours…' : 'Exporter'}
          </button>
        </Row>

        <Row
          icon="save"
          title="Sauvegarde complète (JSON)"
          description={`Tout, y compris les PDF, musiques et ambiances${
            fileBytes ? ` (environ ${formatBytes(fileBytes * 1.37)})` : ''
          }. Peut être volumineuse.`}
        >
          <button type="button" className="btn btn--sm" onClick={() => exportBackup(true)} disabled={Boolean(busy)}>
            <Icon name="download" />
            {busy === 'export' ? 'En cours…' : 'Exporter'}
          </button>
        </Row>

        <Row
          icon="upload"
          title="Restaurer une sauvegarde JSON"
          description="Valide le schéma du fichier puis te laisse choisir entre fusionner ou remplacer tes données actuelles."
        >
          <button type="button" className="btn btn--sm" onClick={startImportBackup} disabled={Boolean(busy)}>
            <Icon name="upload" />
            {busy === 'import' ? 'En cours…' : 'Importer'}
          </button>
        </Row>

        <Row icon="trash" title="Tout effacer" description="Supprime définitivement l’ensemble de tes données locales.">
          <button type="button" className="btn btn--sm btn--danger" onClick={() => setConfirmWipe(true)}>
            Effacer
          </button>
        </Row>
      </section>

      <section className="card setting-group" id="apropos">
        <h2 className="setting-group__title">À propos</h2>

        <div className="about-hero">
          <img
            src={`${baseUrl}icons/logo-omni-systeme.webp`}
            alt="Logo Omni-Système"
            width="64"
            height="64"
            className="about-hero__logo"
          />
          <div className="about-hero__meta">
            <strong className="about-hero__name">Omni-Grimoire</strong>
            <span className="about-version">Version {APP_VERSION}</span>
          </div>
        </div>

        <div className="about-body">
          <p>
            Compagnon de jeu de rôle fonctionnant entièrement sur ton appareil. Aucune donnée n’est envoyée sur un
            serveur : fiches, journal, documents, musiques et réglages sont enregistrés localement sur ton appareil.
            Pense à exporter une sauvegarde JSON de temps en temps.
          </p>
          <p>
            Application réalisée par Ferrus Dantioch, avec l&apos;assistance de l&apos;intelligence artificielle. Les
            idées, règles, univers, logos et textes de l&apos;Omni-système restent la propriété de Ferrus Dantioch.
          </p>
          <p>
            <strong>Confidentialité et contact&nbsp;:</strong> aucune donnée personnelle n’est collectée ni transmise.
            Une idée, une remarque, un souci ? Tes retours sont les bienvenus :{' '}
            <a
              href="mailto:omni-systeme.choking513@passmail.net?subject=Retour%20sur%20Omni-Grimoire"
              onClick={(e) =>
                handleExternalLinkClick(
                  e,
                  'mailto:omni-systeme.choking513@passmail.net?subject=Retour%20sur%20Omni-Grimoire'
                )
              }
            >
              omni-systeme.choking513@passmail.net
            </a>
          </p>
          <p>
            © 2026 Ferrus Dantioch —{' '}
            <a
              href="https://creativecommons.org/licenses/by-nc-nd/4.0/deed.fr"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) =>
                handleExternalLinkClick(e, 'https://creativecommons.org/licenses/by-nc-nd/4.0/deed.fr')
              }
            >
              Creative Commons Attribution - Pas d’Utilisation Commerciale - Pas de Modification 4.0 International
              (CC BY-NC-ND 4.0)
            </a>{' '}
            : partage autorisé en citant Ferrus Dantioch, sans usage commercial et sans œuvre dérivée ou modifiée sans
            autorisation.
          </p>
          <div className="about-links">
            <a
              href="https://ferrusdantioch.github.io/omni-systeme/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm"
              onClick={(e) =>
                handleExternalLinkClick(e, 'https://ferrusdantioch.github.io/omni-systeme/')
              }
            >
              Découvrir l&apos;Omni-système
            </a>
            <a
              href={`${baseUrl}licences-tierces.txt`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--sm btn--ghost"
              onClick={(e) => handleLicencesClick(e, `${baseUrl}licences-tierces.txt`)}
            >
              Licences des bibliothèques tierces
            </a>
          </div>
          {!isNative && (
            <p className="note-installation">
              <strong>Installation Web sur Android&nbsp;:</strong> si l’installation directe n’est pas proposée parce
              qu’une autre application du même domaine est déjà installée, passe par l’application Android native ou
              utilise l’option «&nbsp;Créer un raccourci&nbsp;».
            </p>
          )}
        </div>
      </section>

      <Modal
        open={Boolean(pendingImport)}
        onClose={() => setPendingImport(null)}
        title="Confirmer la restauration JSON"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setPendingImport(null)}>
              Annuler
            </button>
            <button
              type="button"
              className={importMode === 'replace' ? 'btn btn--danger' : 'btn btn--primary'}
              onClick={confirmImportBackup}
            >
              {importMode === 'replace' ? 'Remplacer et restaurer' : 'Fusionner et restaurer'}
            </button>
          </>
        }
      >
        {pendingImport && (
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              Sauvegarde validée ({pendingImport.summary.total} élément(s)
              {pendingImport.summary.exportedAt
                ? `, exportée le ${formatDateTime(pendingImport.summary.exportedAt)}`
                : ''}
              ).
            </p>

            <div className="import-summary">
              {Object.entries(pendingImport.summary.counts)
                .filter(([, n]) => n > 0)
                .map(([store, n]) => (
                  <span key={store} className="chip chip--static">
                    {STORE_LABELS[store] || store} : {n}
                  </span>
                ))}
            </div>

            {pendingImport.summary.omittedFiles > 0 && (
              <p className="small muted" style={{ margin: 0 }}>
                Sauvegarde légère : {pendingImport.summary.omittedFiles} fichier(s) PDF/audio absent(s) du fichier
                seront ignorés (tes documents et pistes actuels ne seront pas effacés en mode fusion).
              </p>
            )}

            <div className="field" style={{ marginBottom: 0 }}>
              <span className="label">Mode de restauration</span>
              <div className="segmented" style={{ marginBottom: 8 }}>
                <button
                  type="button"
                  className={importMode === 'merge' ? 'is-on' : ''}
                  onClick={() => setImportMode('merge')}
                >
                  Fusionner
                </button>
                <button
                  type="button"
                  className={importMode === 'replace' ? 'is-on' : ''}
                  onClick={() => setImportMode('replace')}
                >
                  Remplacer tout
                </button>
              </div>
              <p className="small muted" style={{ margin: 0 }}>
                {importMode === 'replace'
                  ? `Attention : toutes tes données actuelles (${pendingImport.currentTotalCount} élément(s)) seront effacées avant la restauration.`
                  : pendingImport.mergeOverwriteCount > 0
                    ? `Attention : ${pendingImport.mergeOverwriteCount} élément(s) existant(s) portant le même identifiant seront écrasés.`
                    : 'Aucun élément existant ne sera écrasé : les données seront ajoutées à ta base locale.'}
              </p>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={licencesModal.open}
        onClose={() => setLicencesModal({ open: false, text: '' })}
        title="Licences des bibliothèques tierces"
        footer={
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setLicencesModal({ open: false, text: '' })}
          >
            Fermer
          </button>
        }
      >
        <pre className="licences-pre">{licencesModal.text}</pre>
      </Modal>

      <ConfirmDialog
        open={confirmWipe}
        title="Effacer toutes les données ?"
        message="Personnages, journal, documents, musiques et historique de dés seront définitivement supprimés. Exporte une sauvegarde avant si besoin."
        confirmLabel="Tout effacer"
        onConfirm={async () => {
          await db.wipeAll();
          window.location.reload();
        }}
        onClose={() => setConfirmWipe(false)}
      />
    </>
  );
}
