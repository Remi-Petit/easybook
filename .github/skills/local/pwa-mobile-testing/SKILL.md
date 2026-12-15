---
name: pwa-mobile-testing
description: Tester le PWA easybook sur Android (émulateur ou téléphone réel) avec les MCP Argent et agent-device : lecture d'écran, clics, installation, service worker et mode hors ligne. Utiliser pour vérifier l'interface mobile, l'installation PWA, les caches et la lecture hors connexion, ou diagnostiquer un échec de test dans Chrome Android.
---

# Tester le PWA easybook sur mobile

## Quand l'utiliser

- Vérifier le rendu mobile du PWA easybook dans Chrome Android.
- Tester l'installation (bouton « Install easybook ») et le mode hors ligne.
- Reproduire un bug d'interface ou de service worker sur un écran mobile.
- Ne pas l'utiliser pour les tests unitaires (Vitest) ni pour le navigateur desktop : ici il s'agit du PWA dans Chrome Android.

## Outils Branchés

Deux MCP déclarés dans `.vscode/mcp.json` :

| Serveur | Rôle | Pourquoi |
|---|---|---|
| **Argent** (`argent mcp`) | pilote principal | `describe` lit le DOM de Chrome (`source: android-devtools`), `screenshot`, `gesture-tap/swipe`, `await-ui-element`, `launch-app`, `open-url`, et outils CDP (`debugger-*`, `network-*`) |
| **agent-device** (`agent-device mcp`) | assertions et rejeu | sessions, refs `@eN`, diffs après action (`press --settle`), `is`, `wait text`, `find text ... exists` |

mobile-mcp n'est pas configuré pour ce projet : il ne sait pas lire le DOM ni le service worker, et son `DeviceServer` verrouille `UiAutomation` (voir Pièges). Ne pas l'installer ni le lancer avant Argent ou agent-device.

Les deux serveurs sont lancés via `npx` (Node.js et npm requis, rien à installer globalement). Si une configuration MCP utilisateur définit les mêmes noms, celle du projet prend le dessus. Il faut `adb` dans le PATH et `ANDROID_HOME` défini pour le SDK Android.

## Préparer l'appareil

### Émulateur (recommandé)

- AVD : `easybook-pwa` (Pixel 7, image `system-images;android-36;google_apis_playstore;x86_64`, **Chrome 133**).
  - Image Android 14 = Chrome 113 : `:popover-open` n'existe pas et `Toasts.svelte` casse l'hydratation. Ne pas redescendre sous Chrome 114.
- Lancer : `emulator -avd easybook-pwa -gpu auto -no-boot-anim` (ou n'importe quel AVD Android 16 avec Chrome ≥ 114).
- Appareil : récupérer le serial avec `adb devices` (souvent `emulator-5554` pour un émulateur). La suite note `<serial>` cet identifiant.
- Tunnel vers le serveur : `adb -s <serial> reverse tcp:5200 tcp:5200`.
- Origin : `http://localhost:5200`, port publié par `docker-compose.yml` (localhost est un contexte sûr : service worker OK). `10.0.2.2:5200` est **insecure context**, pas de service worker.

### Téléphone réel

- Débogage USB activé et autorisé (`adb devices` → `device`). Sur MIUI, activer aussi « Installer via USB » (installation de l'APK helper d'agent-device).
- Même tunnel `adb -s <serial> reverse tcp:5200 tcp:5200` puis `http://localhost:5200`.
- Si un ancien `com.mobilenext.mobilecli.DeviceServer` tourne : `adb -s <serial> shell pkill -f com.mobilenext.mobilecli.DeviceServer`.

Prérequis côté serveur : `docker compose up -d` (port 5200 par défaut, cf. `docker-compose.yml`). Vérification : `curl http://localhost:5200/api/health` → `{"status":"ok"}`.

## Déroulé d'un test

1. **Lire l'écran** avec Argent : `list-devices`, puis `describe` avec le serial renvoyé par `adb devices` (`<serial>`). Vérifier le titre (`Home · easybook`), les éléments, l'absence d'erreur.
2. **Agir** avec Argent (`gesture-tap` en coordonnées normalisées `[0,1]`, `gesture-swipe`, `keyboard`) ou agent-device (`open`, `press @eN --settle`, `fill`, `wait text`).
3. **Vérifier** : `await-ui-element` (Argent) ou `is` / `wait text` / `find text ... exists` (agent-device). Un screenshot seul n'est pas une preuve.
4. **Captures** : Argent `screenshot` renvoie (ou accepte) un chemin de fichier ; agent-device renvoie un chemin dans son dossier de travail temporaire.

### Suivre l'écran dans VS Code

Pour observer l'appareil sans sa fenêtre d'émulateur, utiliser l'extension Caspian Emulator (`CaspianTools.caspian-emulator`) et sa commande `Caspian: Show Emulator Screen` (choisir le serial dans la liste si elle s'affiche). L'écran s'ouvre dans un onglet `Screen: <serial>` à côté de l'éditeur et se rafraîchit par `adb exec-out screencap` (environ 1 à 3 images/s sans scrcpy, suffisant pour suivre les actions d'Argent et d'agent-device). Elle n'utilise pas `UiAutomation`, donc elle ne gêne pas les MCP. Pour un flux plus fluide, scrcpy peut être installé, mais Caspian l'ouvre alors dans sa propre fenêtre. Si l'onglet `Screen: ...` n'apparaît pas, vérifier `androidSdkPath` dans les réglages `caspian.*` et que `adb` est accessible depuis VS Code.

### Exemple : se connecter et voir le catalogue

- `open-url http://localhost:5200` → page de connexion.
- Cliquer sur `admin@easybook.local` (bouton de connexion rapide, visible en mode dev, à coordonnée `@(0.5, 0.7)` sur Pixel 7).
- Attendre `Home · easybook` ; le texte doit indiquer `11 books · in books/, live` (ou le nombre réel). **Si `0 books` s'affiche alors que `/api/books` renvoie des livres, penser à la compatibilité Chrome (`:popover-open`) avant de chercher côté serveur.**

### Exemple : mode hors ligne

1. Sur `/library`, `Book actions` → `Download for offline` sur un livre. Confirmer `Available offline` et le toast.
2. **Vrai hors ligne** (retirer `adb reverse` ne suffit pas : Chrome garde ses connexions keep-alive à travers l'ancien tunnel) :
   ```bash
   adb -s <serial> shell cmd connectivity airplane-mode enable
   adb -s <serial> shell am force-stop com.android.chrome
   ```
   puis relancer Chrome (`launch-app com.android.chrome` + `open-url http://localhost:5200`). Les caches du service worker persistent.
3. Vérifier : accueil « Offline — local reading available », `navigator.onLine === false`, `fetch('/api/health')` rejette. Ouvrir le livre téléchargé : chapitres servis, `Next` → chapitre 2.
4. Vérifier un livre non téléchargé : redirection vers `/offline`, message « Offline: only downloaded books can be opened. » et « N positions waiting ».
5. Retour en ligne : `adb -s <serial> shell cmd connectivity airplane-mode disable`, `adb -s <serial> reverse tcp:5200 tcp:5200`, recharger. L'indicateur de positions en attente doit disparaître.

### Inspecter les caches sans MCP dédié (CDP)

```bash
adb -s <serial> forward tcp:9222 localabstract:chrome_devtools_remote
```

Puis `GET http://127.0.0.1:9222/json` pour lister les onglets ; se connecter au `webSocketDebuggerUrl` et évaluer en `Runtime.evaluate` :

```js
(async () => {
  const keys = await caches.keys();
  const out = {};
  for (const k of keys) out[k] = (await (await caches.open(k)).keys()).length;
  return { keys: out, controller: !!navigator.serviceWorker.controller, online: navigator.onLine };
})()
```

Caches attendus : `easybook-shell-*`, `easybook-pages`, `easybook-media`, `easybook-offline` (livre téléchargé : fiche, page, `__data.json`, chapitres, `/__easybook/offline-index`).

## Pièges connus

- **`UiAutomation` est unique.** mobile-mcp lance `com.mobilenext.mobilecli.DeviceServer` (idle 30 min) qui la garde ; `uiautomator dump` est tué et agent-device/Argent échouent alors. Tuer le DeviceServer ou lancer mobile-mcp en dernier.
- **agent-device sur Android** installe `agent-device-android-snapshot-helper-0.22.4.apk` : sur MIUI, autoriser « Installer via USB ». Il a besoin d'`adb` dans le PATH (`ANDROID_HOME` seul ne suffit pas pour `devices`).
- **`adb reverse --remove` ne coupe pas le réseau réellement** : les connexions déjà ouvertes par Chrome continuent. Utiliser le mode avion + `force-stop` de Chrome.
- **Versions de Chrome** : `:popover-open` (Toasts) exige Chrome ≥ 114. L'image Android 14 Google Play fournit Chrome 113.
- **EPUB de test** : créer les entrées ZIP avec des séparateurs `/` (certains outils, dont `ZipFile.CreateFromDirectory` sous Windows, mettent des `\` et rendent le livre « Unreadable book : META-INF/container.xml missing or invalid »). Les fichiers de test peuvent être placés dans `books/` (un EPUB de 3 chapitres convient).
- **Argent + `open-url`** ouvre un nouvel onglet à chaque fois ; après plusieurs essais, fermer les onglets (Chrome) pour ne pas confondre la cible décrite.
- **Coordonnées** : Argent exprime les clics en fractions `[0,1]` de l'écran ; agent-device en pixels (via `@eN`, ne pas recopier les coordonnées).
