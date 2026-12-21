const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/search.js');

const segs = [
  { t: 0, text: "Bonjour à tous, c'est l'Été !" },
  { t: 5, text: 'On parle du XIXe SIÈCLE et' },
  { t: 12, text: 'de la révolution   industrielle.' },
  { t: 3725, text: 'Fin : l’été revient, été encore.' },
];
const idx = S.buildIndex(segs);
const hl = (r) => r.marks.map(([a, b]) => segs[r.seg].text.slice(a, b)).join(' | ');

test('casse et accents ignorés, surlignage sur le texte d’origine', () => {
  const r = S.search(idx, 'ete');
  assert.deepEqual(r.map((x) => x.t), [0, 3725]);
  assert.deepEqual(r.map(hl), ['Été', 'été | été']);
  assert.deepEqual(S.search(idx, 'SIECLE').map(hl), ['SIÈCLE']);
});

test('expression à cheval sur deux segments', () => {
  const r = S.search(idx, 'siècle et de la');
  assert.equal(r.length, 1);
  assert.equal(r[0].t, 5);
  assert.equal(hl(r[0]), 'SIÈCLE et');
});

test('espaces multiples et apostrophes typographiques', () => {
  assert.equal(S.search(idx, 'révolution industrielle').length, 1);
  assert.equal(hl(S.search(idx, "l'ete revient")[0]), 'l’été revient');
});

test('requête vide ou absente', () => {
  assert.deepEqual(S.search(idx, '   '), []);
  assert.deepEqual(S.search(null, 'x'), []);
  assert.deepEqual(S.search(idx, 'introuvable'), []);
});

test('format des temps', () => {
  assert.equal(S.formatTime(5), '0:05');
  assert.equal(S.formatTime(3725), '1:02:05');
  assert.equal(S.toSeconds('1:02:05'), 3725);
});

test('lecture d’une vraie réponse get_panel', () => {
  const segs = S.parseTranscript(require('./fixture-panel.json'));
  assert.ok(segs.length > 20);
  assert.ok(segs.every((s) => Number.isFinite(s.t) && s.text));
  const r = S.search(S.buildIndex(segs), 'STRANGERS to love');
  assert.equal(r[0].t, 18);
});

test('premier passage : celui en cours de lecture, sinon le suivant', () => {
  const index = S.buildIndex([{ t: 0, text: 'mer' }, { t: 10, text: 'ciel' }, { t: 20, text: 'mer' }, { t: 30, text: 'vent' }]);
  const results = S.search(index, 'mer'); // passages à 0 s et 20 s
  assert.equal(S.firstFrom(index, results, 5), 0); // encore dans le passage à 0 s
  assert.equal(S.firstFrom(index, results, 10), 1);
  assert.equal(S.firstFrom(index, results, 25), 1);
  assert.equal(S.firstFrom(index, results, 35), 2); // plus rien après : égal au nombre de passages
});

test('langue parlée : piste audio écoutée, sinon sous-titres automatiques', () => {
  const tracks = [{ languageCode: 'fr' }, { languageCode: 'en', kind: 'asr' }];
  assert.equal(S.spokenLanguage('und', tracks), 'en');
  assert.equal(S.spokenLanguage('fr.3', tracks), 'fr'); // doublage français écouté
  assert.equal(S.spokenLanguage('en-US.4', tracks), 'en-US');
  assert.equal(S.spokenLanguage(undefined, [{ languageCode: 'fr' }]), undefined);
  assert.equal(S.spokenLanguage(undefined, undefined), undefined);
});

test('caractères invisibles de YouTube ignorés', () => {
  const index = S.buildIndex([{ t: 0, text: '\u200bnous allons jouer\u200b \u200b\u200b \u200best\u200b' }]);
  const [r] = S.search(index, 'jouer est');
  assert.ok(r);
  assert.equal(S.search(index, 'allons jouer').length, 1);
});

test('extrait long : il commence près du mot trouvé', () => {
  const text = 'Look Celia, we have to follow our passions and you are freaked out by my robot hand';
  const start = text.indexOf('robot');
  const from = S.snippetStart(text, start);
  assert.ok(from > 0 && start - from <= 40);
  assert.equal(text[from - 1], ' '); // coupe entre deux mots
  assert.equal(S.snippetStart(text, 12), 0); // mot déjà visible : rien à couper
  assert.equal(S.snippetStart('あ'.repeat(90), 80), 50); // langue sans espaces
});

test('transcription copiée : titre, lien, puis une ligne par phrase', () => {
  const text = S.transcriptText('Titre', 'abc', [{ t: 0, text: '\u200bBonjour\u200b  à tous' }, { t: 65, text: 'fin' }]);
  assert.equal(text, 'Titre\nhttps://youtu.be/abc\n\n0:00 Bonjour à tous\n1:05 fin\n');
});

test('lien vers un passage', () => {
  assert.equal(S.momentUrl('abc', 65.4), 'https://youtu.be/abc?t=65');
});

test('un seul passage par phrase, toutes les occurrences surlignées', () => {
  const [r, ...rest] = S.search(S.buildIndex([{ t: 3, text: 'you know, you and you' }]), 'you');
  assert.equal(rest.length, 0);
  assert.deepEqual(r.marks, [[0, 3], [10, 13], [18, 21]]);
});

test('ligatures : « coeur » trouve « cœur »', () => {
  const index = S.buildIndex([{ t: 0, text: 'au cœur du sujet, straße' }]);
  assert.deepEqual(S.search(index, 'coeur')[0].marks, [[3, 7]]);
  assert.deepEqual(S.search(index, 'œu')[0].marks, [[4, 6]]);
  assert.deepEqual(S.search(index, 's')[0].marks, [[11, 12], [18, 19], [22, 23]]); // ß ne compte qu'une fois
});

test('passages proches : mots écorchés, découpés autrement ou dans le désordre', () => {
  const texts = ['les guardiens de la tour', 'on a testé chat GPT hier', "I don't know", 'la machine a changé', 'toute une révolution', 'le chat dort'];
  const index = S.buildIndex(texts.map((text, i) => ({ t: i * 10, text })));
  const near = (q) => S.near(index, q).map((r) => [r.t, r.marks.map(([a, b]) => texts[r.seg].slice(a, b)).join(' | ')]);
  assert.deepEqual(near('gardiens'), [[0, 'guardiens']]);
  assert.deepEqual(near('ChatGPT'), [[10, 'chat GPT']]);
  assert.deepEqual(near('dont'), [[20, "don't"]]);
  assert.deepEqual(near('tour gardiens'), [[0, 'guardiens | tour']]);
  assert.deepEqual(near('révolution machine'), [[30, 'machine']]); // à cheval sur deux phrases
  assert.deepEqual(near('char'), []); // trop court pour deviner
  assert.deepEqual(near('zzzqqq'), []);
  assert.deepEqual(near('...'), []);
  assert.deepEqual(S.near(null, 'x'), []);
});
