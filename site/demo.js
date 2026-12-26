// La démonstration utilise le vrai moteur de l'extension (src/search.js, copié au déploiement).
const $ = (id) => document.getElementById(id);
const S = TrouvailleSearch;
const el = (n, c, x) => { const e = document.createElement(n); if (c) e.className = c; if (x) e.textContent = x; return e; };

// Vidéo inventée : phrases et minutages écrits pour la démonstration.
const DUREE = 24 * 60 + 18;
const LIGNES = [
  ['0:12', 'On part de rien : de la farine et de l’eau.'],
  ['0:19', 'Un bocal propre, une cuillère, et c’est tout.'],
  ['3:41', 'Le premier jour, il ne se passe rien. C’est normal.'],
  ['3:46', 'Vous mélangez, vous couvrez, vous oubliez le bocal.'],
  ['7:30', 'Le troisième jour, ça sent un peu l’aigre.'],
  ['7:35', 'Ne jetez rien : le levain est en train de se faire.'],
  ['10:02', 'Je remets une cuillère de farine, et j’attends.'],
  ['14:28', 'Là, vous soulevez le couvercle.'],
  ['14:32', 'Si ça sent la pomme, votre levain est prêt.'],
  ['14:37', 'Si ça sent le vernis, il a faim : redonnez-lui de la farine.'],
  ['18:20', 'Il double en quatre heures ? Vous pouvez faire du pain.'],
  ['21:05', 'Au frigo, un levain tient une semaine sans vous.'],
].map(([t, text]) => ({ t: S.toSeconds(t), text: text.replace(/ ([:?!])/g, '\u00a0$1') }));
const index = S.buildIndex(LIGNES);

let temps = S.toSeconds('14:32'), resultats = [], courant = -1, minuteur;

const surligne = (cible, texte, marques) => {
  let k = 0;
  for (const [a, b] of marques) { cible.append(texte.slice(k, a), el('mark', '', texte.slice(a, b))); k = b; }
  cible.append(texte.slice(k));
};
function affiche() {
  const i = LIGNES.findLastIndex((l) => l.t <= temps && temps < l.t + 5), st = $('soustitre');
  st.textContent = '';
  if (i >= 0) { const b = el('span', 'bande'); surligne(b, LIGNES[i].text, resultats.find((r) => r.seg === i)?.marks ?? []); st.append(b); }
  $('temps').textContent = S.formatTime(temps);
  $('tete').value = temps; $('tete').setAttribute('aria-valuetext', S.formatTime(temps));
}
function pause() { clearInterval(minuteur); minuteur = 0; $('lire').setAttribute('aria-pressed', false); $('lire').setAttribute('aria-label', 'Lire'); }
function va(n) {
  pause(); courant = n; temps = resultats[n].t;
  const L = $('liste');
  L.querySelectorAll('.passage').forEach((b, k) => {
    b.setAttribute('aria-current', k === n);
    if (k === n && (b.offsetTop - L.offsetTop < L.scrollTop || b.offsetTop - L.offsetTop + b.offsetHeight > L.scrollTop + L.clientHeight)) L.scrollTop = b.offsetTop - L.offsetTop - 8;
  });
  $('compte').textContent = `${n + 1}/${resultats.length}`;
  affiche();
}
function cherche(depart) {
  const q = $('q').value.trim(), L = $('liste');
  L.textContent = ''; L.scrollTop = 0;
  resultats = S.search(index, q);
  const proches = !resultats.length && q;
  if (proches) resultats = S.near(index, q);
  if (proches && resultats.length) L.append(el('p', 'message', `Pas de passage exact pour « ${q} ». Passages proches :`));
  resultats.forEach((r, n) => {
    const b = el('button', 'passage'), x = el('span');
    surligne(x, LIGNES[r.seg].text, r.marks);
    b.append(el('span', 'num', S.formatTime(r.t)), x); b.onclick = () => va(n); L.append(b);
  });
  $('piste').querySelectorAll('i').forEach((i) => i.remove());
  for (const r of resultats) { const i = el('i'); i.style.left = `calc(.575rem + (100% - 1.15rem) * ${r.t / DUREE})`; $('piste').prepend(i); }
  $('avant').disabled = $('apres').disabled = !resultats.length;
  if (resultats.length) return va(depart ?? 0);
  $('compte').textContent = '';
  L.append(el('p', 'message', q ? `Aucun passage ne contient « ${q} ». Essayez « farine », « pomme » ou « pain ».` : 'Tapez un mot, « farine » ou « pomme » par exemple.'));
  affiche();
}
const pas = (d) => resultats.length && va((courant + d + resultats.length) % resultats.length);

$('q').oninput = () => cherche();
$('q').onkeydown = (e) => {
  const d = { ArrowDown: 1, ArrowUp: -1, Enter: e.shiftKey ? -1 : 1 }[e.key];
  if (d && !e.isComposing) { e.preventDefault(); pas(d); }
};
$('avant').onclick = () => pas(-1);
$('apres').onclick = () => pas(1);
$('tete').max = DUREE; $('duree').textContent = S.formatTime(DUREE);
$('tete').oninput = (e) => { temps = +e.target.value; affiche(); };
$('lire').onclick = () => {
  if (minuteur) return pause();
  $('lire').setAttribute('aria-pressed', true); $('lire').setAttribute('aria-label', 'Pause');
  minuteur = setInterval(() => { if (temps >= DUREE) return pause(); temps++; affiche(); }, 1000);
};
$('essais').onclick = (e) => { if (e.target.tagName === 'BUTTON') { $('q').value = e.target.textContent; cherche(); } };

// Copie : le bouton le dit, puis reprend son texte.
async function copie(bouton, texte, dit) {
  const avant = (bouton.dataset.nom ??= bouton.textContent);
  try { await navigator.clipboard.writeText(texte); bouton.textContent = dit; } catch { bouton.textContent = 'Copie impossible'; }
  $('copie').textContent = bouton.textContent;
  setTimeout(() => (bouton.textContent = avant), 2000);
}
$('copier').onclick = () => copie($('copier'), ['Mon levain, du premier au septième jour', '', ...LIGNES.map((l) => `${S.formatTime(l.t)} ${l.text}`), ''].join('\n'), 'Transcription copiée');
$('adresses').onclick = (e) => { const a = e.target.dataset.copie; if (a) copie(e.target, a, `${a} copié`); };

// Choix de l'ordinateur : change les étapes, le raccourci et le nom du bouton.
function systeme(os) {
  document.documentElement.dataset.os = os;
  for (const b of $('os').children) b.setAttribute('aria-pressed', b.dataset.choix === os);
}
$('os').onclick = (e) => e.target.dataset.choix && systeme(e.target.dataset.choix);
systeme(OS);
$('mobile').hidden = !/Android|iPhone|iPad/.test(navigator.userAgent);

cherche(1);
