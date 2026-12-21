// Fonctions pures : lecture de la réponse YouTube, index et recherche.
// Chargé tel quel dans la page (content script) et dans les tests Node.
var TrouvailleSearch = (() => {
  // "1:02:03" → 3723
  const toSeconds = (ts) =>
    typeof ts === 'string' && /^\d+(:\d+)*$/.test(ts)
      ? ts.split(':').reduce((acc, n) => acc * 60 + Number(n), 0)
      : NaN;

  // Réponse de /youtubei/v1/get_panel (panneau « Transcription ») → [{ t, text }]
  function parseTranscript(json) {
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      const m = o.macroMarkersPanelItemViewModel;
      if (m) {
        const item = m.item?.timelineItemViewModel;
        const text = (item?.contentItems || [])
          .map((c) => c.transcriptSegmentViewModel?.simpleText)
          .filter(Boolean)
          .join(' ')
          .trim();
        const t = m.onTap?.innertubeCommand?.watchEndpoint?.startTimeSeconds ?? toSeconds(item?.timestamp);
        if (text && Number.isFinite(t)) out.push({ t, text });
        return;
      }
      for (const k in o) walk(o[k]);
    })(json);
    return out;
  }

  const WORD = /[\p{L}\p{N}]+/gu;
  const LIGATURES = { œ: 'oe', æ: 'ae', ß: 'ss' };

  // Un caractère d'origine → sa forme repliée (sans accents ni caractères invisibles, minuscules, apostrophes et espaces unifiés).
  const fold = (ch) => {
    const f = ch.normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase().replace(/[’‘ʼ`´]/g, "'").replace(/[œæß]/g, (c) => LIGATURES[c]);
    return /^\s+$/.test(f) ? ' ' : f;
  };
  const foldQuery = (q) => [...q].map(fold).join('').replace(/\s+/g, ' ').trim();

  // Texte complet replié + correspondance de chaque caractère replié vers (segment, position d'origine).
  function buildIndex(segments) {
    let norm = '';
    const seg = [], off = [], len = [];
    const push = (s, i, o, l, f) => {
      for (const c of f) {
        if (c === ' ' && (norm === '' || norm.endsWith(' '))) continue;
        norm += c; seg.push(i); off.push(o); len.push(l);
      }
    };
    segments.forEach((s, i) => {
      if (i) push(s, i - 1, segments[i - 1].text.length, 0, ' '); // séparateur entre segments
      let o = 0;
      for (const ch of s.text) { push(s, i, o, ch.length, fold(ch)); o += ch.length; }
    });
    return { segments, norm, seg, off, len };
  }

  // Correspondances [début, fin[ dans le texte replié → [{ seg, t, marks: [[start, end]] }], un seul passage par segment.
  function passages(index, hits) {
    const out = [];
    for (const [from, to] of hits) {
      const s = index.seg[from], last = to - 1;
      const { t, text } = index.segments[s];
      // Correspondance à cheval sur deux segments : on surligne jusqu'à la fin du premier.
      const mark = [index.off[from], index.seg[last] === s ? index.off[last] + index.len[last] : text.length];
      const prev = out.at(-1);
      if (prev?.seg !== s) out.push({ seg: s, t, marks: [mark] });
      else if (mark[0] >= prev.marks.at(-1)[1]) prev.marks.push(mark);
    }
    return out;
  }

  function search(index, query) {
    const q = foldQuery(query || '');
    const hits = [];
    if (!q || !index) return hits;
    for (let i = index.norm.indexOf(q); i !== -1; i = index.norm.indexOf(q, i + q.length)) hits.push([i, i + q.length]);
    return passages(index, hits);
  }

  // Nombre de lettres à changer, ajouter ou retirer pour passer de a à b.
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
      row = next;
    }
    return row[b.length];
  }

  // Une lettre d'écart à partir de 5 lettres, deux à partir de 8 : en dessous, presque tout se ressemble.
  function close(q, word) {
    if (q === word || (q.length > 2 && word.includes(q))) return true;
    const max = q.length < 5 ? 0 : q.length < 8 ? 1 : 2;
    return max > 0 && Math.abs(q.length - word.length) <= max && distance(q, word) <= max;
  }

  // Quand rien ne correspond exactement : les sous-titres automatiques coupent et écorchent les mots.
  function near(index, query) {
    const wanted = foldQuery(query || '').match(WORD);
    if (!wanted || !index) return [];
    const words = (index.words ??= [...index.norm.matchAll(WORD)].map((m) => ({ w: m[0], i: m.index, end: m.index + m[0].length })));

    // Mêmes lettres, découpées autrement : « chatgpt » et « chat GPT », « dont » et « don't ».
    const solid = wanted.join('');
    const hits = [];
    if (solid.length > 3)
      words.forEach((first, k) => {
        let joined = '', j = k;
        while (j < words.length && joined.length < solid.length && solid.startsWith(joined)) joined += words[j++].w;
        if (joined.startsWith(solid)) hits.push([first.i, words[j - 1].end]);
      });
    if (hits.length) return passages(index, hits);

    // Sinon tous les mots, dans n'importe quel ordre, dans un segment ou à cheval sur le suivant.
    const vocabulary = [...new Set(words.map((x) => x.w))];
    const forms = wanted.map((q) => new Set(vocabulary.filter((w) => close(q, w))));
    if (forms.some((f) => !f.size)) return [];
    const found = index.segments.map(() => []);
    for (const x of words) if (forms.some((f) => f.has(x.w))) found[index.seg[x.i]].push(x);
    const complete = (list) => forms.every((f) => list.some((x) => f.has(x.w)));
    found.forEach((here, s) => {
      const after = found[s + 1] ?? [];
      if (complete(here) || (here.length && !complete(after) && complete([...here, ...after]))) hits.push(...here.map((x) => [x.i, x.end]));
    });
    return passages(index, hits);
  }

  // Premier passage pas encore terminé à l'instant `now` (results.length s'il n'y en a plus).
  function firstFrom(index, results, now) {
    const i = results.findIndex((r) => (index.segments[r.seg + 1]?.t ?? Infinity) > now);
    return i < 0 ? results.length : i;
  }

  // Langue entendue : celle de la piste audio (« fr.3 », « und » si la vidéo n'en a qu'une), sinon celle des sous-titres automatiques.
  const spokenLanguage = (audioId, tracks) =>
    audioId && !audioId.startsWith('und') ? audioId.split('.')[0] : tracks?.find((t) => t.kind === 'asr')?.languageCode;

  // La liste coupe les extraits à deux lignes : on en saute le début quand le mot trouvé serait caché.
  function snippetStart(text, start) {
    if (start <= 40) return 0;
    const space = text.indexOf(' ', start - 40);
    return space !== -1 && space < start ? space + 1 : start - 30;
  }

  const formatTime = (t) => {
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
    const pad = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  };

  const momentUrl = (id, t) => `https://youtu.be/${id}?t=${Math.floor(t)}`;

  function transcriptText(title, id, segments) {
    const clean = (s) => s.replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
    return [title, `https://youtu.be/${id}`, '', ...segments.map((s) => `${formatTime(s.t)} ${clean(s.text)}`), ''].join('\n');
  }

  return { parseTranscript, buildIndex, search, near, firstFrom, spokenLanguage, snippetStart, formatTime, toSeconds, momentUrl, transcriptText };
})();

if (typeof module === 'object' && module.exports) module.exports = TrouvailleSearch;
