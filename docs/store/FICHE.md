# Fiches des magasins d'extensions

## Chrome Web Store

À copier dans le [tableau de bord développeur](https://chrome.google.com/webstore/devconsole). Nom et résumé viennent de `_locales/`.

1. Créer le compte développeur (frais d'inscription uniques).
2. « Nouvel élément », puis envoyer `trouvaille.zip` (`npm run zip`).
3. Remplir la fiche et l'onglet Confidentialité avec les textes ci-dessous.
4. Visibilité : « Public ». En « Non répertorié », la recherche du store ne la montre pas.
5. Envoyer pour examen.

Catégorie : Outils. Langues : français et anglais. Icône : `icons/icon-128.png`. Captures (1280×800) : `capture-fr.png` et `capture-en.png`.

## Firefox (addons.mozilla.org)

Même description, avec `trouvaille-firefox.zip`. Créer un compte sur le [Developer Hub](https://addons.mozilla.org/developers/), puis « Submit a New Add-on » et « On this site ». Firefox 140 ou plus récent. Le code est livré tel quel, sans étape de compilation.

## Description en français

Trouvaille cherche un mot dans ce qui est dit dans une vidéo YouTube et vous emmène au moment où il est prononcé.

Ouvrez une vidéo, appuyez sur ⌥F (Alt+Maj+F sous Windows et Linux) ou cliquez sur la loupe du lecteur, puis tapez un mot. Les passages trouvés s'affichent avec leur minutage et sont marqués en jaune sur la barre de progression. Entrée va au passage suivant à partir de l'endroit où vous en êtes, Maj+Entrée revient au précédent.

Vous pouvez aussi :
- copier toute la transcription avec ses minutages, pour vos notes ;
- copier un lien qui démarre au passage trouvé ;
- chercher dans une autre langue de sous-titres.

La recherche ignore les majuscules et les accents. Si les sous-titres automatiques ont mal écrit un nom, elle propose les passages proches. Par défaut, elle porte sur la langue parlée dans la vidéo, ou sur celle du doublage que vous écoutez.

La vidéo doit avoir une transcription, ce qui est le cas de la plupart grâce aux sous-titres automatiques.

Aucune donnée n'est collectée. Le code est libre : https://github.com/lepalph/trouvaille

Trouvaille est un projet indépendant, sans lien avec YouTube ni Google.

## Description en anglais

Trouvaille searches what is said in a YouTube video and takes you to the moment it's said.

Open a video, press ⌥F (Alt+Shift+F on Windows and Linux) or click the magnifier in the player, then type a word. Matches are listed with their timestamps and marked in yellow on the progress bar. Enter goes to the next match from where you are in the video, Shift+Enter to the previous one.

You can also:
- copy the whole transcript with its timestamps, for your notes;
- copy a link that starts at the passage you found;
- search another subtitle language.

Search ignores case and accents. If auto-generated captions misspelled a name, it offers close matches. By default it covers the language spoken in the video, or the dubbed track you are listening to.

The video needs a transcript. Most have one, thanks to auto-generated captions.

No data is collected. The code is open source: https://github.com/lepalph/trouvaille

Trouvaille is an independent project, not affiliated with YouTube or Google.

## Onglet Confidentialité (en anglais, pour l'examinateur)

- Single purpose: search the transcript of the YouTube video being watched and jump to the matching moment.
- Host access (`https://www.youtube.com/*`, content scripts and host permission): needed to show the search bar in the YouTube player, read the video's transcript and move the playback position.
- `scripting`: used once, when the extension is installed or updated, to add the same packaged scripts to YouTube tabs that are already open. Without it, users would have to reload them. The Firefox package does not request it.
- Clipboard: written only when the user clicks a copy button.
- Remote code: no. All code is in the package.
- Data usage: no box to tick, nothing is collected.
- Privacy policy: https://github.com/lepalph/trouvaille/blob/main/PRIVACY.md

## Crédit des captures

Tears of Steel, (CC) Blender Foundation, [mango.blender.org](https://mango.blender.org), licence CC BY 3.0.
