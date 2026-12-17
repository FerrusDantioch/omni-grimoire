import { useEffect, useState } from 'react';
import { useApp } from './state/AppContext.jsx';
import { useDice } from './state/DiceContext.jsx';
import { usePlayer } from './state/PlayerContext.jsx';
import { useAmbiance } from './state/AmbianceContext.jsx';
import { useInstallPrompt, useMiseAJour } from './lib/usePwa.js';
import { estDesktop } from './lib/platform.js';
import CharactersView from './views/CharactersView.jsx';
import JournalView from './views/JournalView.jsx';
import CombatView from './views/CombatView.jsx';
import PdfView from './views/PdfView.jsx';
import MusicView from './views/MusicView.jsx';
import SettingsView from './views/SettingsView.jsx';
import DiceWidget from './components/DiceWidget.jsx';
import MiniPlayer from './components/MiniPlayer.jsx';
import Toasts from './components/Toasts.jsx';
import Icon from './components/Icon.jsx';

const TABS = [
  { id: 'characters', label: 'Fiches', icon: 'users' },
  { id: 'journal', label: 'Journal', icon: 'book' },
  { id: 'combat', label: 'Combat', icon: 'swords' },
  { id: 'documents', label: 'Documents', icon: 'file' },
  { id: 'music', label: 'Musique', icon: 'music' },
  { id: 'settings', label: 'Réglages', icon: 'settings' },
];

export default function App() {
  const { ready, theme, changeTheme, lastDarkTheme, activeCharacter, toast } = useApp();
  const { roll, setPanelOpen } = useDice();
  const { current } = usePlayer();
  const { playingCount: ambiances, stopAll: stopAmbiances } = useAmbiance();
  const { canInstall, installed, promptInstall } = useInstallPrompt();
  const miseAJour = useMiseAJour();

  const [tab, setTab] = useState('characters');
  const [openCharacter, setOpenCharacter] = useState(null);
  const [openEntry, setOpenEntry] = useState(null);
  const [openCombat, setOpenCombat] = useState(null);
  const [openDoc, setOpenDoc] = useState(null);
  const [desktopCommand, setDesktopCommand] = useState(null);

  /* Actions provenant du menu natif Windows (Electron). */
  useEffect(() => {
    if (!estDesktop() || !window.omniDesktop) return undefined;
    const bridge = window.omniDesktop;
    const offExport = bridge.onExportBackup?.((includeFiles) => {
      setTab('settings');
      setDesktopCommand({ type: 'export', includeFiles: Boolean(includeFiles), nonce: Date.now() });
    });
    const offImport = bridge.onImportBackup?.(() => {
      setTab('settings');
      setDesktopCommand({ type: 'import', nonce: Date.now() });
    });
    const offAbout = bridge.onOpenAbout?.(() => {
      setTab('settings');
      setDesktopCommand({ type: 'about', nonce: Date.now() });
    });
    const offShortcut = bridge.onCreateShortcut?.(async () => {
      try {
        const res = await bridge.createDesktopShortcut();
        toast(`Raccourci Bureau créé : ${res?.shortcutPath || 'Omni-Grimoire.lnk'}`, 'ok', 4200);
      } catch (err) {
        toast(err?.message || 'Impossible de créer le raccourci sur le Bureau.', 'err', 4200);
      }
    });
    return () => {
      offExport?.();
      offImport?.();
      offAbout?.();
      offShortcut?.();
    };
  }, [toast]);

  /* Raccourcis du manifeste : ?tab=journal, ?roll=1d20 */
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get('tab');
    if (wanted && TABS.some((t) => t.id === wanted)) setTab(wanted);
    const expr = params.get('roll');
    if (expr) {
      roll(expr);
      setPanelOpen(true);
    }
    if (wanted || expr) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /* Reserve la place de la barre de lecture sous le contenu. */
  useEffect(() => {
    document.documentElement.style.setProperty('--mini-h', current ? '54px' : '0px');
  }, [current]);

  const documentOpen = tab === 'documents' && openDoc;

  if (!ready) {
    return (
      <div className="boot">
        <div className="boot__mark" aria-hidden="true">
          <Icon name="dice" size={40} />
        </div>
        <p className="small muted">Ouverture d’Omni-Grimoire…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <span className="topbar__brand">
          <Icon name="dice" size={20} style={{ color: 'var(--accent)' }} />
          <span className="topbar__title">Omni-Grimoire</span>
        </span>

        {activeCharacter && (
          <button
            type="button"
            className="chip topbar__active"
            onClick={() => {
              setTab('characters');
              setOpenCharacter(activeCharacter.id);
            }}
            title="Fiche liée au lanceur de dés"
          >
            <Icon name="users" size={13} />
            {activeCharacter.name}
          </button>
        )}

        <span className="topbar__spacer" />

        {/* Les ambiances continuent sur tous les onglets : on montre qu'elles
            jouent, et on peut les couper d'ici sans revenir a la Musique. */}
        {ambiances > 0 && (
          <button
            type="button"
            className="chip topbar__ambiance"
            onClick={stopAmbiances}
            aria-label={`Arrêter les ambiances (${ambiances} en cours)`}
            title="Arrêter les ambiances"
          >
            <Icon name="volume" size={14} />
            {ambiances}
            <Icon name="x" size={13} />
          </button>
        )}

        {/* Nouvelle version prete : elle ne s'installe qu'apres ce clic. */}
        {miseAJour.prete && (
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={miseAJour.mettreAJour}
            disabled={miseAJour.enCours}
            title="Une nouvelle version d’Omni-Grimoire est prête"
            aria-label="Une nouvelle version d’Omni-Grimoire est prête : mettre à jour"
          >
            <Icon name="download" />
            <span>Mettre à jour</span>
          </button>
        )}

        {canInstall && !installed && (
          <button type="button" className="btn btn--sm btn--primary" onClick={promptInstall}>
            <Icon name="download" />
            <span className="hide-xs">Installer</span>
          </button>
        )}

        {/* Bascule rapide clair / sombre : les deux thèmes sombres (Grimoire et
            Omni-système) passent au clair ; le clair revient au dernier thème sombre utilisé. */}
        <button
          type="button"
          className="btn btn--ghost btn--icon"
          onClick={() => changeTheme(theme === 'parchemin' ? (lastDarkTheme || 'omni-systeme') : 'parchemin')}
          aria-label={theme === 'parchemin' ? 'Passer au thème sombre' : 'Passer au thème clair'}
        >
          <Icon name={theme === 'parchemin' ? 'moon' : 'sun'} />
        </button>
      </header>

      <div className="shell">
        <nav className="rail" aria-label="Sections de l’application">
          <span className="rail__label">Table de jeu</span>
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} />
              {t.label}
            </button>
          ))}
        </nav>

        <main className={`content${documentOpen ? ' content--flush' : ''}`}>
          <div className={documentOpen ? '' : 'content__inner'}>
            {tab === 'characters' && <CharactersView openId={openCharacter} setOpenId={setOpenCharacter} />}
            {tab === 'journal' && <JournalView openId={openEntry} setOpenId={setOpenEntry} />}
            {tab === 'combat' && <CombatView openId={openCombat} setOpenId={setOpenCombat} />}
            {tab === 'documents' && <PdfView openId={openDoc} setOpenId={setOpenDoc} />}
            {tab === 'music' && <MusicView />}
            {tab === 'settings' && (
              <SettingsView
                desktopCommand={desktopCommand}
                onDesktopCommandHandled={() => setDesktopCommand(null)}
              />
            )}
          </div>
        </main>
      </div>

      <MiniPlayer onOpen={() => setTab('music')} />

      <nav className="tabbar" aria-label="Sections de l’application">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </nav>

      <DiceWidget />
      <Toasts />
    </div>
  );
}
