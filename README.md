# Omni-Grimoire — Compagnon JDR (v1.1.0)

Compagnon tout-en-un pour le jeu de rôle solo et multi-joueurs, **100 % hors ligne et sans aucun appel réseau**, décliné à partir d'un socle unique sur trois cibles :
- **Application mobile & tablette Android** (encapsulée avec Capacitor — `com.omnisysteme.grimoire`, prête pour Google Play) ;
- **Application fenêtrée autonome Windows** (`desktop/`, exécutable `Omni-Grimoire.exe` + raccourci Bureau `.lnk`) ;
- **Application web progressive (PWA)** installable sans passer par un store.

Pour le détail complet des cibles Android, PC autonome et de la checklist Google Play, consulte **[`MULTI-TARGET-PREP.md`](MULTI-TARGET-PREP.md)**.

**→ [Version Web / PWA](https://ferrusdantioch.github.io/omni-grimoire/)**

## Démarrer

**Sur PC Windows (fenêtre autonome) : double-clique sur [`Lancer Omni-Grimoire.cmd`](Lancer%20Omni-Grimoire.cmd).** Il lance directement `Omni-Grimoire.exe` s'il est compilé, ou prépare et démarre l'enveloppe Electron autonome (tes données restent enregistrées localement dans `%APPDATA%\Omni-Grimoire\data\`, indépendamment de tout navigateur).

En ligne de commande (Windows PowerShell : utilise `npm.cmd`) :

```powershell
npm.cmd install
npm.cmd run web:prepare
npm.cmd run desktop:install
npm.cmd run desktop:start
```

| Commande | Effet |
| --- | --- |
| `npm.cmd run web:prepare` | Compile `dist/` (base `/`) et prépare `www/` avec uniquement les fichiers d'exécution |
| `npm.cmd run cap:sync` | Prépare `www/`, synchronise `android/` et régénère les icônes adaptatives Violet Nuit |
| `npm.cmd run desktop:install` | Installe les dépendances Electron isolées dans `desktop/` |
| `npm.cmd run desktop:start` | Prépare `www/` et ouvre la fenêtre PC autonome Electron |
| `npm.cmd run desktop:build` | Génère `icon.ico` et compile `desktop/dist/Omni-Grimoire-win32-x64/Omni-Grimoire.exe` |
| `npm.cmd run desktop:shortcut` | Crée le raccourci `Omni-Grimoire.lnk` sur ton Bureau Windows |
| `npm.cmd run desktop:smoke` | Exécute le smoke test Electron (isolation, 0 requête externe, persistance disque) |
| `npm.cmd start` | Compile puis sert la version PWA sur http://localhost:4173 |
| `npm.cmd run dev` | Serveur de développement Vite sur http://localhost:5173 |
| `npm.cmd run build` | Build de production dans `dist/` (manifeste + service worker + `licences-tierces.txt`) |
| `npm.cmd run serve` | Sert `dist/` sans recompiler |
| `npm.cmd test` | Lance `test-core.mjs`, `storage.test.mjs`, `desktop-store.test.mjs` et `verifier-statique.mjs` |
| `node tests/smoke.mjs` | Test Playwright sur `dist/` servi sous `/omni-grimoire/` (hors ligne, CSP, accessibilité, contraste Parchemin) |
| `npm.cmd run licences` | Régénère `public/licences-tierces.txt` à partir de `package-lock.json` et `POLICES-OFL.txt` |
| `npm.cmd run icons` | Régénère les icônes PNG Violet Nuit de la PWA |

### À propos d'un double-clic sur `index.html`

Ouvrir directement le fichier source `index.html` via `file://` affiche une page blanche (c'est le fichier source JSX non compilé avant passage par Vite). Pour lancer l'application en local sur PC, utilise [`Lancer Omni-Grimoire.cmd`](Lancer%20Omni-Grimoire.cmd), `Omni-Grimoire.exe`, ou `npm.cmd start`.

### Déploiement Web / PWA et intégration continue

- Chaque `push` sur `main` déclenche `.github/workflows/deploy.yml` : installation,
  tests, build et publication sur GitHub Pages. Le build de déploiement reçoit la
  variable `GITHUB_PAGES` avec le nom du dépôt, ce qui bascule `base`, `start_url`
  et `scope` sur `/<dépôt>/` ; sans cette variable (donc en local), tout reste à la
  racine et `Lancer Omni-Grimoire.cmd` continue de fonctionner.
- Les `pull_request` et les branches `fix/**`, `feat/**`, `claude/**` déclenchent
  `.github/workflows/ci.yml` : `npm ci`, `npm test`, `npm run build`, vérification
  que `public/licences-tierces.txt` est à jour (`git diff --exit-code`) et tests
  Playwright (`node tests/smoke.mjs`).

## Fonctionnalités

### Fiches de personnage
Structure entièrement libre : tu nommes toi-même chaque **catégorie**
(« Caractéristiques », « Magie », « Contacts »…) et chaque **champ**. Cinq types
de champ : nombre, texte court, texte long, liste déroulante, case à cocher.
Catégories et champs s'ajoutent, se renomment, se réordonnent et se suppriment à
la volée. Trois modèles de départ (vierge, aventurier d20, héros narratif) ne
sont que des points de départ — rien n'est figé.

Sauvegarde automatique dans le stockage local dédié de ta cible (disque `%APPDATA%\Omni-Grimoire\data\` sur PC autonome, stockage privé Capacitor sur Android, ou IndexedDB dédiée en Web/PWA), 600 ms après la dernière frappe, et immédiate à la fermeture de la fiche.

**Dupliquer, partager** — le bouton de copie de l'éditeur duplique la fiche
(« Aldric (copie) ») et l'ouvre aussitôt. L'export au format **Fiche Omni-Grimoire**
produit un petit fichier `.json` à envoyer au MJ ou à un autre joueur, qui le
réimporte avec le bouton **Importer** de l'onglet Fiches. Une fiche importée
reçoit toujours de nouveaux identifiants : elle n'écrase jamais une fiche
existante, et son contenu est vérifié champ par champ.

### Lanceur de dés, lié aux fiches
Bouton flottant présent sur **tous** les onglets, affichant le dernier résultat.
Le panneau propose d4 à d100 avec compteur, une expression libre
(`2d6+3`, `4d6kh3`, `2d20kl1`…), des raccourcis avantage / désavantage, une
animation de lancer et l'historique des derniers jets (les 200 plus récents sont
conservés, les 25 plus récents s'affichent, rejouables d'un tap). Un réglage
permet d'activer ou de couper les **vibrations** dans les Réglages.

**Modificateurs de personnage** — quand une fiche est ouverte, elle devient la
fiche active : ses champs numériques marqués « utilisable comme modificateur »
apparaissent en pastilles dans le panneau. Tu en sélectionnes un ou plusieurs, tu
peux ajouter un bonus manuel temporaire, et le résultat est détaillé :

```
1d20 (19) + 3 (Force) = 22
```

Deux modes de calcul par champ : **valeur brute** (le nombre est ajouté tel quel)
ou **modificateur d20** (`(valeur − 10) / 2`, arrondi vers le bas — Force 16 → +3).

Chaque champ modificateur porte aussi, **directement dans la fiche**, un petit
bouton dé : un tap lance `1d20 + modificateur` et affiche le détail du jet en
notification, sans ouvrir le panneau.

### Journal d'aventure
Éditeur markdown avec barre d'insertion et aperçu rendu. Les séances se
regroupent par chapitre, portent une date (en heure locale) et peuvent être liées
à des personnages. Recherche plein texte, compteur de mots, export d'une séance
ou du journal entier.

Le bouton dé de la barre d'insertion propose les derniers jets du lanceur ; un
tap insère le jet choisi à l'emplacement du curseur, sur sa propre ligne :

```
**Jet (Aldric, Force)** : 1d20 (17) + 3 (Force) = **20**
```

### Tracker de combat
Onglet **Combat** : prépare des rencontres à l'avance ou monte-les à table.
Chaque combattant porte nom, initiative, bonus d'initiative, points de vie (avec
jauge) et une note libre pour les états (« empoisonné », « à terre »…).
**L'initiative est tirée automatiquement** (`1d20 + bonus`) à l'ajout d'un
combattant, et le bouton **Initiative** la retire pour tout le monde (avec
confirmation si le combat a déjà commencé). Les combattants se trient par
initiative décroissante, puis par bonus ; **Commencer** / **Tour suivant** font avancer le
tour et incrémentent le round à chaque boucle. Boutons −1 / +1 / −5 / +5 sur
les PV (bornés de 0 au maximum), réinitialisation complète en un clic, et
import direct **depuis les fiches** : bonus d'initiative et PV sont détectés
d'après les noms de champs (« Initiative », « Points de vie », « PV maximum »… ;
à défaut d'« Initiative », le modificateur de Dextérité ou d'Agilité). À 0
PV, le combattant apparaît barré. Terminer un combat demande confirmation et le
retire de la liste.

### Visionneuse PDF
pdf.js intégré : navigation par page (clavier inclus), zoom, ajustement à la
largeur, glisser-déposer pour se déplacer. **Zoom à deux doigts** sur écran
tactile, et par pincement du pavé tactile ou Ctrl + molette sur ordinateur : le
point visé reste sous les doigts. Aux très forts zooms, la finesse du rendu est
plafonnée (16 millions de pixels) pour que la page ne reste jamais blanche sur
téléphone. Le **mode battlemap** passe en plein
écran avec une grille superposée dont la taille des cases et l'opacité sont
réglables. Les documents importés sont stockés localement et la dernière page
consultée est mémorisée.

### Lecteur de musique
Import de fichiers audio locaux (mp3, ogg, wav, m4a, flac, opus), playlists,
lecture aléatoire et répétition. L'élément audio vit au-dessus des vues : **la
lecture continue quand tu changes d'onglet ou que l'onglet passe en arrière-plan**,
et l'API Media Session expose les commandes sur l'écran de verrouillage. Une
barre de lecture compacte reste visible partout dans l'application, avec la
progression temporelle isolée dans `PlayerTimeContext` pour éviter les re-rendus
inutiles du reste de l'interface.

### Soundboard d'ambiances
Troisième onglet de la section Musique : importe des effets sonores ou des
ambiances (mp3, ogg, wav…) et déclenche-les d'un tap sur des pastilles.
Chaque pastille a son bouton lecture/stop, un mode **boucle** (pluie, feu de
camp…), un renommage et une suppression ; un volume global dédié est mémorisé.
Plusieurs ambiances peuvent jouer en même temps, indépendamment du lecteur de
musique. Comme la musique, **elles continuent quand tu changes d'onglet** : une
pastille dans la barre du haut indique combien jouent et les arrête d'un tap.

### Export
Modale de confirmation avec choix du format :

- **PDF** — mise en page dessinée à la main via jsPDF : titre, filets, grille de
  champs sur deux colonnes pour les fiches ; titres, listes, citations et pied de
  page numéroté pour le journal.
- **Texte** — `.txt` structuré, lisible et modifiable partout.
- **Fiche Omni-Grimoire** (fiches uniquement) — `.json` réimportable dans Omni-Grimoire.

Les réglages proposent en plus deux sauvegardes en JSON, et leur restauration :

- **légère** — fiches, journal, combats, playlists et historique de dés, sans
  les PDF ni les fichiers audio : quelques Ko, à faire souvent ;
- **complète** — tout, PDF, musiques et ambiances compris (encodés en
  data-URL) : le fichier peut être volumineux.

## Architecture et stockage multi-cibles

```
android/                     projet Android Capacitor (com.omnisysteme.grimoire, SDK 24/36)
desktop/                     enveloppe Electron isolée (fenêtre PC autonome, .exe, .lnk)
public/
├── theme-init.js            application du thème avant le premier rendu (anti-flash)
└── licences-tierces.txt     textes de licence des paquets tiers et polices embarquées
scripts/
├── prepare-web.mjs          prépare www/ avec uniquement les fichiers d'exécution
├── sync-android-icons.mjs   génère les icônes adaptatives Violet Nuit et couleurs Android
└── web-assets.mjs           filtre strict des actifs runtime de dist/ vers www/
src/
├── main.jsx                 point d'entrée, désactivation SW en natif, sinon PWA
├── App.jsx                  navigation, mise en page, pont menu desktop
├── assets/                  polices locales Oxanium, Literata et JetBrains Mono (.woff2)
├── lib/
│   ├── platform.js          détection desktop/Capacitor natif et désactivation SW
│   ├── db.js                stockage multi-cibles (Electron / Capacitor / IndexedDB) et sauvegarde JSON stricte
│   ├── dice.js              analyse d'expressions + tirage cryptographique
│   ├── markdown.js          rendu markdown sûr (échappement avant transformation)
│   ├── exporters.js         PDF (jsPDF), texte et fiche .json
│   ├── characterFile.js     duplication, export et import d'une fiche seule
│   ├── templates.js         modèles de fiches, fabriques de champs
│   ├── utils.js             dates, tailles, fichiers, aides diverses
│   └── usePwa.js            invite d'installation PWA (masquée en natif), mise à jour manuelle
├── state/
│   ├── AppContext.jsx       données + CRUD + thème + vibrations + notifications
│   ├── DiceContext.jsx      jets, historique, modificateurs actifs
│   ├── PlayerContext.jsx    lecteur audio global + PlayerTimeContext + Media Session
│   └── AmbianceContext.jsx  ambiances du soundboard, jouées sur tous les onglets
├── components/              Icon, Modal, ExportModal, DiceWidget,
│                            CharacterEditor, MiniPlayer, Soundboard, Toasts
├── views/                   Personnages, Journal, Combat, Documents, Musique,
│                            Réglages (avec « Sauvegarde locale », raccourci Bureau PC et « À propos »)
└── styles/                  design system Omni-système, polices et marges edge-to-edge
tests/
├── storage.test.mjs         tests unitaires multi-cibles, Capacitor, Electron et validation JSON
├── desktop-store.test.mjs   tests de persistance atomique disque et raccourci .lnk
├── verifier-statique.mjs    garde-fous Android 24/36, edge-to-edge, isolation desktop, charte
└── smoke.mjs                suite Playwright sur dist/ (hors ligne, CSP, contraste, a11y)
```

Les données sont réparties en 8 magasins (`characters`, `journal`, `documents`, `tracks`, `playlists`, `rolls`, `encounters`, `sounds`) plus `settings` :
- **PC autonome (Electron)** : écriture atomique dans `%APPDATA%\Omni-Grimoire\data\omni-grimoire-store.json` + binaires dans `blobs/`.
- **Android (Capacitor)** : `@capacitor/preferences` pour les réglages et `@capacitor/filesystem` (`DATA/omni-grimoire/`) pour les magasins et binaires.
- **Web / PWA** : base locale `IndexedDB` (`grimoire-jdr`).

## Sécurité, hors-ligne et vie privée

- `manifest.webmanifest` : `display: standalone`, thème `#14111d`, icônes 192/512 + maskable, raccourcis « Lancer 1d20 » et « Journal ».
- Service worker Workbox (`registerType: prompt`, `injectRegister: null`, `workbox.cacheId: 'omni-grimoire'`) : actif uniquement en Web/PWA, automatiquement désactivé et purgé sous Electron et Capacitor natif.
- **CSP stricte** dans `index.html` (`default-src 'none'`, `script-src 'self'`, `font-src 'self'`, `connect-src 'self'`) : aucun appel réseau externe, aucun script inline, validation stricte des sauvegardes JSON avant restauration.

## Responsive et accessibilité

Conception mobile d'abord. Barre d'onglets en bas sous 900 px, rail latéral
au-delà ; **zones tactiles de 44 px minimum** sur tous les boutons (y compris les
boutons compacts), un seul `<h1>` visible, contour de focus clavier visible,
respect du réglage système « réduire les animations », réglage dédié pour couper
les **vibrations** dans Réglages, et marges de sécurité (encoches) prises en
compte. Trois thèmes : **Omni-système** (par défaut, « Violet Nuit » aux couleurs
de l'Omni-Système), **Grimoire** (thème sombre doré alternatif) et **Parchemin**
(clair, contraste vérifié >= 4,5:1).

## Vérifications effectuées

- `npm test` (`scripts/test-core.mjs`) : tests unitaires sur l'analyse
  d'expressions, les bornes de tirage, `kh`/`kl`, les modificateurs (y compris
  champs vides/`null`), la détection des critiques, le rendu markdown (liens avec
  `__`, neutralisation du HTML et des liens `javascript:`), la sauvegarde différée
  des éditeurs, la date locale de `createJournalEntry()` et l'affichage des dates
  quel que soit le fuseau horaire, la ligne de jet insérée dans le journal, le
  rejet des URL `https://` à l'import de sauvegarde, la regex PV de `CombatView`
  (qui ignore `Survie`), et la duplication / l'import de fiches.
- `node tests/smoke.mjs` : vérifications Playwright automatisées sur `dist/`
  servi sous `/omni-grimoire/` en viewport mobile `390×844` (0 erreur console,
  0 `pageerror`, 0 violation CSP, 0 requête externe, un seul `<h1>` visible, pas
  de débordement horizontal, Service Worker actif et rechargement hors ligne,
  accès hors ligne à `licences-tierces.txt`, contraste du bouton primaire en
  thème Parchemin >= 4,5:1, présence du réglage « Vibrations » et du bloc
  « À propos » complet).

---

## Licence, auteur et contact

- **Auteur** : **Ferrus Dantioch** (application conçue et développée par Ferrus Dantioch, avec l'assistance de l'intelligence artificielle ; les idées, règles, univers, logos et textes de l'Omni-système restent la propriété de Ferrus Dantioch)
- **Contact officiel** : **`omni-systeme.choking513@passmail.net`**
- **Licence** : **© 2026 Ferrus Dantioch — Creative Commons Attribution - Pas
  d'Utilisation Commerciale - Pas de Modification 4.0 International (`CC BY-NC-ND 4.0`)**
  ([résumé de la licence en français](https://creativecommons.org/licenses/by-nc-nd/4.0/deed.fr))

En français, cette licence signifie que :
- tu es autorisé à partager et copier l'application à l'identique, à condition de
  citer son auteur (**Ferrus Dantioch**) ;
- toute utilisation commerciale est interdite ;
- toute modification, transformation ou œuvre dérivée est interdite sans
  autorisation préalable.

Le logiciel est fourni « en l'état », sans aucune garantie. Texte complet dans
le fichier [LICENSE](LICENSE) : le texte officiel en anglais, suivi de la
traduction française officielle publiée par Creative Commons.

Les bibliothèques tierces embarquées dans l'application restent soumises à leurs
propres licences. Leurs textes de licence sont rassemblés dans
[`public/licences-tierces.txt`](public/licences-tierces.txt), précaché pour le
hors-ligne, lié dans « À propos » et régénéré automatiquement avant chaque build
(`npm run licences`, script `scripts/licences-tierces.mjs`).
