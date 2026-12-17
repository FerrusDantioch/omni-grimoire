# Guide multi-cibles — Omni-Grimoire (Web/PWA, Android Capacitor & PC autonome)

© 2026 Ferrus Dantioch — Licence **Creative Commons Attribution - Pas d'Utilisation Commerciale - Pas de Modification 4.0 International (`CC BY-NC-ND 4.0`)** : tu peux partager librement le code et cette documentation en citant son auteur, sans usage commercial ni modification sans autorisation (texte complet dans [`LICENSE`](./LICENSE)). Les idées, règles, univers, logos et textes de l'Omni-système restent la propriété exclusive de Ferrus Dantioch (application réalisée avec l'assistance de l'intelligence artificielle).  
Polices `Oxanium`, `Literata` et `JetBrains Mono` embarquées hors ligne sous licence **SIL Open Font License 1.1** ([`POLICES-OFL.txt`](./POLICES-OFL.txt)).  
Contact officiel : `omni-systeme.choking513@passmail.net`

---

## 1. Architecture à socle unique et indépendance vis-à-vis des navigateurs

Omni-Grimoire repose sur un **socle applicatif unique** (React 18 + Vite, polices `.woff2` locales, `pdfjs-dist` et `jspdf` embarqués hors ligne) décliné sur **trois cibles** :

1. **Web / PWA** (`dist/`, `manifest.webmanifest`, Service Worker Workbox).
2. **Application mobile & tablette Android (`android/`)** encapsulée avec **Capacitor 7** (`com.omnisysteme.grimoire`) en vue d'une publication sur Google Play Store.
3. **Application fenêtrée autonome Windows (`desktop/`)** encapsulée avec **Electron** (`Omni-Grimoire.exe`).

L'ensemble conserve **100 % des fonctionnalités** d'Omni-Grimoire (fiches à structure libre, dés liés aux caractéristiques, journal de session/campagne markdown, tracker de combat, visionneuse PDF et mode battlemap avec grille, lecteur de musique et soundboard d'ambiances, export PDF/TXT/JSON), avec la charte graphique **Omni-système « Violet Nuit »** (`#14111d` / `#a777ff`, polices `Oxanium`, `Literata`, `JetBrains Mono`), le tutoiement et un fonctionnement **100 % hors ligne sans aucun appel réseau**.

### Indépendance totale vis-à-vis des navigateurs grand public

- **Zéro dépendance à Chrome, Brave, Edge ou Firefox** : vider le cache, l'historique, les cookies ou les données d'un navigateur sur PC ou Android n'efface aucune fiche, aucun journal, aucun PDF, aucune battlemap, aucune piste audio ni aucun réglage des applications natives.
- **Couche de stockage multi-cibles (`src/lib/db.js`)** sur 8 magasins (`characters`, `journal`, `documents`, `tracks`, `playlists`, `rolls`, `encounters`, `sounds`) + `settings`, avec séparation stricte entre métadonnées JSON et binaires lourds (PDF/audio) :
  - **PC autonome Windows (`desktop/storage-store.js`)** : écriture atomique sur disque (fichier temporaire puis renommage) dans `%APPDATA%\Omni-Grimoire\data\omni-grimoire-store.json` et binaires dans `%APPDATA%\Omni-Grimoire\data\blobs\` (géométrie de fenêtre dans `window-state.json`). Cet emplacement est **indépendant du dossier de lancement** (même si tu déplaces `Omni-Grimoire.exe`), et reste surchargeable via `OMNI_GRIMOIRE_DATA_DIR`.
  - **Mobile & tablette Android (`android/`)** : stockage natif privé via `@capacitor/preferences` (`omni-grimoire:settings`) et `@capacitor/filesystem` sous `directory: 'DATA'` (`omni-grimoire/stores/<store>.json` en UTF-8 et `omni-grimoire/blobs/<store>__<hash>.bin` en base64, chargés paresseusement à la demande).
  - **Repli Web / PWA** : base dédiée `IndexedDB` (`grimoire-jdr`, version `2`).
- **Désactivation automatique du Service Worker en contexte natif (`src/lib/platform.js`, `src/main.jsx`, `src/lib/usePwa.js`)** : sous Electron (`estDesktop()`) et sous Capacitor natif (`estCapacitorNatif()`), `registerSW` n'est pas appelé, tout éventuel Service Worker existant est désinscrit et les caches `omni-grimoire*` / `workbox*` sont purgés.
- **Sauvegarde locale JSON et validation stricte (`format: "grimoire-backup"`, `version: 1`)** :
  - Sauvegarde légère (fiches, journal, combats, playlists, historique de dés et réglages) ou complète (incluant PDF, battlemaps et audio encodés en data-URL) pour archiver ou transférer tes campagnes entre PC et mobile/tablette.
  - Validation stricte avant import (`validateBackup`) : contrôle de format, d'application (`Omni-Grimoire`), de version, rejet des clés de pollution de prototype (`__proto__`, `constructor`, `prototype`), rejet des URL réseau (`https://`, `http://`, `javascript:`), contrôle de chaque magasin et des `settings`, suivi d'une **modale de confirmation** (choix **Fusionner** ou **Remplacer tout** avec décompte exact des éléments qui seront écrasés).
- **Isolation mobile / PC** : les dépendances Electron vivent exclusivement dans `desktop/package.json`. La racine `package.json` ne contient que Capacitor (zéro Electron dans le paquet Android).

> **Rappel Windows PowerShell** : si l'exécution de scripts `.ps1` est restreinte sur ton PC, utilise `npm.cmd` et `npx.cmd` à la place de `npm` et `npx`.

---

## 2. Cible mobile & tablette Android (Capacitor — prêt pour Google Play)

### Prérequis pour compiler l'`.aab`
- **Java JDK 17 ou 21** (`JAVA_HOME` configuré). Si tu utilises le JDK intégré d'Android Studio (JBR), configure `JAVA_HOME` avant de lancer Gradle :
  ```powershell
  $env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
  $env:Path = "$env:JAVA_HOME\bin;$env:Path"
  ```
- **Android Studio** + **Android SDK** (`ANDROID_HOME` configuré, typiquement `%LOCALAPPDATA%\Android\Sdk`).

### Commandes utiles (depuis la racine d'`omni-grimoire`)

```powershell
# 1. Compiler dist/ (base /) et copier uniquement les fichiers d'exécution dans www/
npm.cmd run web:prepare

# 2. Préparer www/, synchroniser android/ et régénérer les icônes adaptatives Violet Nuit
npm.cmd run cap:sync

# 3. Copier uniquement les actifs web vers android/ sans resynchroniser les plugins
npm.cmd run cap:copy

# 4. Vérifier l'état de l'environnement Capacitor / Android
npm.cmd run cap:doctor

# 5. Ouvrir le projet android/ dans Android Studio
npm.cmd run cap:open:android
```

Pour générer un **Android App Bundle (`.aab`)** en ligne de commande une fois `JAVA_HOME` et le SDK Android configurés :

```powershell
Set-Location android
.\gradlew.bat bundleRelease
```

Le bundle généré se trouve dans `android\app\build\outputs\bundle\release\app-release.aab`.

### Ce qui est déjà configuré dans le projet Android
- Identifiant de package : `com.omnisysteme.grimoire` (`capacitor.config.json`, `android/app/build.gradle`, `strings.xml`).
- Versionnement actuel : **`versionCode 110`**, **`versionName "1.1.0"`** (`android/app/build.gradle`).
- SDK Android : `minSdkVersion = 24`, `compileSdkVersion = 36`, `targetSdkVersion = 36` (`android/variables.gradle` et `android/app/build.gradle`).
- Sécurité réseau : `android:usesCleartextTraffic="false"` et **aucune permission `INTERNET`** dans `android/app/src/main/AndroidManifest.xml` (application 100 % hors ligne).
- Affichage *edge-to-edge* Android 15/16 (API 35/36) : `MainActivity.java` (`WindowCompat.getInsetsController`, `ViewCompat.setOnApplyWindowInsetsListener` gérant `systemBars()`, `displayCutout()` et `ime()`), `styles.xml` (`windowBackground`, `statusBarColor`, `navigationBarColor`, `windowLightStatusBar = false`), `capacitor.config.json` (`"adjustMarginsForEdgeToEdge": "disable"`), `android:windowSoftInputMode="adjustResize"` et feuilles CSS utilisant `env(safe-area-inset-*, 0px)` avec barres opaques.
- Manifeste & icônes : `manifest.webmanifest` (`display: "standalone"`, `theme_color` et `background_color` `#14111d`), icônes PNG `192×192` et `512×512` (normales + maskable), icônes adaptatives Android générées par `scripts/sync-android-icons.mjs`.
- Le dossier `www/` ne reçoit strictement que les fichiers nécessaires à l'exécution (sans `sw.js`, `workbox-*.js`, `desktop/`, `tests/`, `android/`, `src/`, `scripts/` ni `node_modules/`).

---

## 3. Cible PC autonome (Electron) et raccourci Bureau Windows

### Commandes utiles (depuis la racine d'`omni-grimoire`)

```powershell
# Installer les dépendances desktop (dans desktop/ uniquement)
npm.cmd run desktop:install

# Préparer www/ et lancer la fenêtre autonome en développement
npm.cmd run desktop:start

# Vérifier le lancement autonome, l'isolation, le verrouillage réseau et l'écriture atomique (smoke test)
npm.cmd run desktop:smoke

# Générer l'icône .ico et construire l'exécutable Windows autonome dans desktop/dist/
npm.cmd run desktop:build

# Créer le raccourci « Omni-Grimoire.lnk » sur le Bureau Windows
npm.cmd run desktop:shortcut
```

Tu peux ensuite lancer directement l'application sur Windows via :
- `desktop\dist\Omni-Grimoire-win32-x64\Omni-Grimoire.exe` (version autonome compilée) ;
- `desktop\lancer-omni-grimoire.cmd` (lance l'`.exe` s'il est compilé, sinon l'enveloppe Electron locale) ;
- ou `Lancer Omni-Grimoire.cmd` à la racine du projet.

### Raccourci sur le Bureau Windows
Tu disposes de deux façons de créer le raccourci `Omni-Grimoire.lnk` sur ton Bureau (avec l'icône Omni-système `.ico` et un répertoire de travail propre) :
1. **En 1 clic depuis l'application PC** :
   - depuis **Réglages → Sauvegarde locale et données** (bouton **Créer un raccourci Bureau**, automatiquement masqué hors version desktop) ;
   - ou depuis le menu natif **Fichier → Créer un raccourci sur le Bureau**.
2. **En ligne de commande** (depuis la racine d'`omni-grimoire`) :
   ```powershell
   npm.cmd run desktop:shortcut
   ```
   (Ou `npm.cmd --prefix desktop run shortcut`.) Le script pointe en priorité vers `desktop\dist\Omni-Grimoire-win32-x64\Omni-Grimoire.exe` s'il est présent, sinon vers Electron local ou `desktop\lancer-omni-grimoire.cmd`.

### Isolation et sécurité PC (`desktop/main.js`)
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `webviewTag: false`.
- Protocole local privilégié `app://omni-grimoire/` servant uniquement les fichiers compilés locaux (zéro serveur HTTP, zéro socket TCP).
- Verrouillage réseau strict via `webRequest.onBeforeRequest` : toute requête `http:`/`https:`/`ws:`/`wss:`/`ftp:`/`file:` est bloquée. Seuls les liens explicites (licence `CC BY-NC-ND 4.0`, site Omni-système et `mailto:omni-systeme.choking513@passmail.net`) s'ouvrent dans le navigateur système après clic.

### Emplacement des données PC
- Dossier par défaut : `%APPDATA%\Omni-Grimoire\data\`
- Fichier principal : `%APPDATA%\Omni-Grimoire\data\omni-grimoire-store.json`
- Binaires (PDF, battlemaps, audio) : `%APPDATA%\Omni-Grimoire\data\blobs\`
- Surcharge optionnelle (mode portable ou tests) : définis `OMNI_GRIMOIRE_DATA_DIR` avant le lancement.

---

## 4. Suite de tests et vérifications

```powershell
# Tests unitaires cœur + stockage multi-cibles + persistance atomique/.lnk + contrôles statiques (24/36/36, edge-to-edge)
npm.cmd test

# Contrôles statiques multi-cibles uniquement
npm.cmd run test:statique

# Smoke test Electron (isolation, thème Violet Nuit, 0 SW, persistance fiche, 0 requête externe)
npm.cmd run desktop:smoke
```

---

## 5. Checklist Google Play Store

- [ ] **Identifiant & versionnement** : conserver `applicationId "com.omnisysteme.grimoire"` et incrémenter `versionCode` (actuellement **`110`** / **`"1.1.0"`**) dans `android/app/build.gradle` avant chaque publication.
- [ ] **Signature & Play App Signing** : générer un keystore de production hors du dépôt Git (`keytool -genkey -v ...`, les fichiers `*.jks` et `*.keystore` sont ignorés par `.gitignore`), conserver une sauvegarde sûre du keystore et de ses mots de passe, configurer `signingConfigs.release` localement, activer **Play App Signing** dans Google Play Console et signer `android\app\build\outputs\bundle\release\app-release.aab`.
- [ ] **SDK cible & manifeste** : vérifier `minSdkVersion = 24`, `compileSdkVersion = 36`, `targetSdkVersion = 36`, `android:usesCleartextTraffic="false"`, l'absence totale de permission `INTERNET`, et l'affichage bord à bord (`MainActivity.java` + `safe-area-inset-*`).
- [ ] **Visuels de la fiche Play Store (charte Omni-système `#14111d` / `#a777ff`)** :
  - Icône haute résolution **512×512** PNG 32 bits (`assets/store-icon-512.png`, fond plein `#14111d` sans coins arrondis artificiels).
  - Bannière de présentation (**Feature Graphic**) **1024×500** PNG 24 bits sans transparence (`assets/store-feature-1024x500.png`).
  - Captures d'écran **téléphone** et **tablette** montrant les fiches libres, le lanceur de dés, le journal, la visionneuse PDF/battlemap et le lecteur audio.
- [ ] **Fiche Store en français (tutoiement cohérent)** : titre « Omni-Grimoire », description courte (80 car. max), description complète mettant en avant le compagnon JDR tout-en-un 100 % hors ligne, sans compte, sans publicité et sans connexion réseau.
- [ ] **Sécurité des données (Data Safety)** : déclarer **aucune collecte de données personnelles** et **zéro appel réseau** (aucune permission `INTERNET` ; toutes les données restent enregistrées localement sur l'appareil).
- [ ] **Politique de confidentialité** : publier une page accessible par URL confirmant le fonctionnement 100 % local et hors ligne, l'absence de collecte ou partage de données et le contact `omni-systeme.choking513@passmail.net`.
- [ ] **Test interne avant production** : déployer d'abord sur la piste **Test interne** de Google Play Console pour valider sur téléphone et tablette réels le stockage privé (`Preferences` + `Filesystem`), le chargement des PDF/battlemaps et pistes audio, le clavier virtuel (*edge-to-edge*), le mode avion complet et l'export/import JSON.
