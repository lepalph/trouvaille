# Reprendre Trouvaille

Ce document s'adresse à la personne, ou à l'agent, qui reprend le code. Le [README](README.fr.md) couvre l'installation et l'usage.

## État au 21 décembre 2026 (v0.2.0)

L'extension fonctionne sur youtube.com dans Chrome et les navigateurs Chromium, et dans Firefox (essayée dans la version 162). Elle est installée à la main, en mode développeur, par une première vague de testeurs.

Ce qui marche :
- un raccourci (⌥F sur Mac, Alt+Maj+F ailleurs) ou un clic sur l'icône ouvre une barre de recherche posée sur le lecteur ;
- la recherche ignore la casse et les accents, et trouve les expressions à cheval sur deux segments du transcript ;
- sans résultat exact, elle propose les passages proches (faute, mot coupé, mots dans le désordre) ;
- elle marche dans les onglets YouTube ouverts avant l'installation, et sur les adresses `/live/ID` ;
- Entrée et Maj+Entrée parcourent les passages à partir de la position de lecture, et un clic sur un extrait y saute ;
- la recherche porte sur la langue parlée, ou sur celle du doublage écouté, et un menu permet d'en changer ;
- on copie la transcription entière, ou un lien `youtu.be/…?t=` vers un passage ;
- une loupe dans les contrôles du lecteur ouvre la recherche ;
- les passages sont marqués en jaune sur la barre de progression ;
- la barre suit les changements de vidéo, que YouTube fait sans recharger la page ;
- l'interface est en français ou en anglais, selon la langue du navigateur.

Ce qui n'a pas été vérifié : le fonctionnement avec un compte YouTube connecté (les tests tournent déconnectés), le comportement dans un vrai Opera, et le vrai YouTube sous Windows (la CI y essaie l'extension sur une fausse page).

## Organisation du code

```
manifest.json         MV3 : deux content scripts, un service worker, la commande _execute_action
src/search.js         fonctions pures : lecture de la réponse YouTube, index, recherche, format des temps
src/trouvaille.js     barre (Shadow DOM), chargement du transcript, navigation, repères sur la timeline
src/bridge.js         monde isolé : reçoit le message de l'extension et le relaie à la page
src/background.js     service worker : clic ou raccourci → message à l'onglet ; à l'installation, équipe les onglets déjà ouverts
_locales/             nom et description de l'extension (fr, en)
icons/                logo (SVG source et PNG)
scripts/zip.mjs       paquets Chrome et Firefox
test/search.test.js   tests unitaires (node:test)
test/install.mjs      installation et mise à jour avec un onglet YouTube déjà ouvert
test/hors-ligne.mjs   l'extension sur une fausse page YouTube, sans réseau ; lancé par la CI sous Windows
test/e2e.mjs          test de bout en bout : extension chargée dans Chromium, sur le vrai YouTube
```

Le chemin d'un appui sur ⌥F : la commande `_execute_action` déclenche `chrome.action.onClicked` (`src/background.js`). Le service worker envoie `'toggle'` à l'onglet, `src/bridge.js` le reçoit et émet l'événement `trouvaille:toggle` sur `window`, et `src/trouvaille.js:505` ouvre ou ferme la barre.

## Choix techniques et pourquoi

### Le transcript vient de `get_panel`, pas des sous-titres

C'est le point le plus fragile du projet, et celui qui a coûté le plus de temps.

- La voie classique, les URL `/api/timedtext` listées dans `captionTracks`, renvoie un 200 avec un corps vide. Même l'URL signée par le lecteur (avec le jeton `pot`) revient vide sous Playwright.
- `/youtubei/v1/get_transcript` renvoie 400 `FAILED_PRECONDITION`.
- Ce qui marche, c'est la requête du panneau « Afficher la transcription » : un POST sur `/youtubei/v1/get_panel` avec `{ context: ytcfg.get('INNERTUBE_CONTEXT'), panelId: 'PAmodern_transcript_view', params }`.

`params` est un petit protobuf en base64 qu'on construit à partir de l'identifiant de la vidéo (`src/trouvaille.js:72`) : `aa 09 <len> 0a 0b <videoId> 18 01`. On ne dépend donc pas de `ytInitialData`, qui n'est plus à jour après une navigation interne.

La réponse contient des `macroMarkersPanelItemViewModel` : texte dans `transcriptSegmentViewModel.simpleText`, temps dans `onTap.innertubeCommand.watchEndpoint.startTimeSeconds` (`src/search.js:11`). Ce temps est à la seconde, d'où un saut au début de la phrase et pas au mot exact. Testé jusqu'à une vidéo de 3 h 10 (1 444 segments, transcript complet en une requête).

La requête part avec `credentials: 'omit'`. Elle est donc anonyme, et se comporte pareil que l'utilisateur soit connecté ou non.

**Si l'extension casse**, regardez d'abord la réponse de `get_panel` dans l'onglet Réseau, en ouvrant le panneau de transcription de YouTube à la main. La structure, le `panelId` ou le format de `params` ont probablement changé.

### La langue se choisit par `hl`

`get_panel` renvoie la piste de sous-titres qui correspond à `context.client.hl`, donc à la langue de l'interface par défaut. Une vidéo anglaise sous-titrée en français était ainsi cherchée en français, pas dans ce qui est dit. `loadSegments` (`src/trouvaille.js`) remplace `hl` par la langue entendue : celle de la piste audio (`getAudioTrack().getLanguageInfo()`, par exemple `fr.3` pour un doublage, `und` s'il n'y en a qu'une), sinon celle des sous-titres automatiques (`kind: 'asr'`). Le menu liste les pistes de `captionTracks`. Pour une langue que `hl` ne connaît pas (kurde, espéranto), YouTube répond 400 et la barre le dit.

Les champs 2, 4, 5 et 6 du protobuf ne changent rien à la langue.

Quand le doublage change en cours de lecture, `followAudio` recharge la transcription, sauf si une langue a été choisie dans le menu.

### Un passage par phrase, et les passages proches

`search` regroupe les occurrences d'un même segment : elles partagent le même temps, et Entrée semblait ne rien faire. `near` ne sert que si `search` ne trouve rien. Elle essaie d'abord les mêmes lettres découpées autrement, puis tous les mots dans n'importe quel ordre, avec une lettre d'écart à partir de 5 lettres et deux à partir de 8.

### Onglets déjà ouverts à l'installation

Chrome n'ajoute pas les content scripts à une page déjà chargée. `onInstalled` les injecte avec `chrome.scripting`, qui n'ajoute aucun avertissement à l'installation. Une page en cours de chargement les reçoit deux fois : `bridge.js` garde donc un seul relais, sinon la barre se refermait aussitôt ouverte. Firefox équipe les onglets lui-même, et son paquet ne demande pas cette permission.

### Le script tourne dans le monde de la page

`src/search.js` et `src/trouvaille.js` sont déclarés avec `"world": "MAIN"`. Ils ont ainsi accès à `ytcfg` (contexte Innertube) et à l'API du lecteur (`movie_player.seekTo`, `getPlayerResponse`, `getDuration`). En contrepartie, `chrome.*` n'y existe pas : c'est pour ça que `bridge.js` tourne dans le monde isolé, et que les textes de l'interface sont dans un petit dictionnaire au lieu de `chrome.i18n`.

### Pas d'`innerHTML`

YouTube impose Trusted Types : toute affectation d'`innerHTML` lève une exception. Le DOM est construit avec `createElement`, à travers le petit utilitaire `h()` (`src/trouvaille.js:140`), et le CSS passe par `adoptedStyleSheets`.

### La barre est dans `#movie_player`, isolée

Elle est ajoutée dans le lecteur pour rester visible en plein écran, et enfermée dans un Shadow DOM pour que le CSS de YouTube ne la touche pas. Le lecteur écoute les touches (k, f, m, flèches) et les clics. Comme l'événement sort du Shadow DOM avec l'hôte pour cible, YouTube ne voit pas qu'on tape dans un champ. Les événements clavier et souris sont donc arrêtés sur l'hôte (`ensureUI`, `src/trouvaille.js:217`). Le test de bout en bout vérifie que taper « kfm j l » ne met ni pause, ni plein écran, ni sourdine.

### Navigation interne de YouTube

YouTube change de vidéo sans recharger la page. On écoute `yt-navigate-finish` et `yt-page-data-updated` (`src/trouvaille.js:511`), mais l'URL n'est pas toujours à jour au premier événement. Par sécurité, `run()` recharge aussi le transcript si l'identifiant de la vidéo a changé depuis le dernier chargement.

### Le lecteur est déplacé au démarrage

Environ une seconde après le chargement, YouTube déplace `#movie_player` de `#player-api` vers `#container`, puis lui donne le focus quand la lecture démarre. La barre survit, mais perdait le curseur : `attach` le lui rend, avec un second essai 300 ms plus tard.

### Paquet Firefox

`scripts/zip.mjs` change seulement le manifeste : pas de permission `scripting`, `background.scripts` au lieu de `service_worker`, identifiant, version minimale 140 et `data_collection_permissions: none`, exigé par Mozilla. `web-ext lint` ne donne qu'un avertissement, sur Firefox pour Android.

### Raccourci

`_execute_action` plutôt qu'une commande personnalisée : un seul écouteur sert au clic sur l'icône et au raccourci. Alt+F ouvre le menu du navigateur sous Windows et Linux, d'où Alt+Maj+F hors Mac.

### Safari abandonné

Le code est une WebExtension standard. Pour Safari, il faudrait Xcode complet pour la conversion, et un compte Apple Developer (99 $/an) pour la diffuser à des testeurs. Abandonné tant que l'idée n'est pas validée sur Chrome.

## Tests

```sh
npm install
npx playwright install chromium
npm test                 # 15 tests unitaires de la recherche
npm run hors-ligne       # l'extension dans Chromium, sans réseau (EXT=dossier pour un paquet extrait)
SHOTS=1 npm run e2e      # installation, puis 20 étapes sur le vrai YouTube, captures dans test/shots/
HEADED=1 npm run e2e     # même test, navigateur visible
```

Pièges du test de bout en bout :
- le bandeau cookies européen bloque la page : on pose le cookie `SOCS=CAI` avant de charger ;
- un faux événement `yt-navigate` ne change pas vraiment de vidéo : pour tester la navigation interne, on clique sur une suggestion (`#secondary a[href*="/watch?v="]`) ;
- une pub peut précéder la vidéo : `openVideo` attend sa fin et clique sur « Passer » ;
- le test dépend du réseau et de YouTube. Un échec peut donc venir d'un changement côté YouTube, et c'est précisément ce qu'on veut détecter.

`test/fixture-panel.json` est une vraie réponse de `get_panel` (Rick Astley, « Never Gonna Give You Up »). Le test unitaire de lecture s'appuie dessus.

## Site

La page de présentation est dans `site/`, en ligne sur https://trouvaille-kohl.vercel.app (projet Vercel `trouvaille`). `npm run site` la redéploie. Sa démonstration utilise `src/search.js`, copié au moment du déploiement. Le bouton pointe vers le dernier `trouvaille.zip` des Releases ; seul le numéro de version, en bas de `site/index.html`, est à changer à la main.

## Publier une version

1. Monter `version` dans `manifest.json` et `package.json`.
2. `npm run zip` produit `trouvaille.zip` et `trouvaille-firefox.zip` (sans le PNG 512, réservé au README).
3. `gh release create vX.Y.Z trouvaille.zip trouvaille-firefox.zip` : le README renvoie vers la dernière Release.

## Suite possible

Par ordre d'intérêt, d'après ce qu'on sait aujourd'hui :

1. Recueillir les retours des testeurs, en particulier sur les comptes connectés et sur Windows.
2. Chrome Web Store et Firefox Add-ons, en public : textes et captures prêts dans `docs/store/FICHE.md`, il reste à créer les comptes et à envoyer les paquets.
