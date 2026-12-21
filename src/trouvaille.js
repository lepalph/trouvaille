// Barre de recherche dans le transcript, injectée dans le lecteur YouTube (monde de la page).
// Pas d'innerHTML : YouTube impose Trusted Types, tout le DOM est construit à la main.
(() => {
  if (window.__trouvaille) return;
  window.__trouvaille = true;

  const S = window.TrouvailleSearch;
  const MAX_ITEMS = 300; // au-delà, la liste ne sert plus ; le compteur et Entrée couvrent tout
  const MARK = '#ffd60a';
  const T = {
    fr: {
      open: 'Chercher dans ce qui est dit',
      copy: 'Copier la transcription',
      copied: 'Transcription copiée',
      copyLink: 'Copier le lien vers ce passage',
      linkCopied: 'Lien copié',
      copyFailed: 'Copie impossible',
      language: 'Langue de la transcription',
      spoken: (l) => `${l} (langue parlée)`,
      defaultLanguage: 'Langue par défaut',
      noLanguage: 'YouTube ne fournit pas la transcription dans cette langue. Choisissez-en une autre.',
      placeholder: 'Rechercher dans la vidéo',
      loading: 'Lecture de la transcription…',
      none: "Cette vidéo n'a pas de transcription.",
      error: 'Impossible de charger la transcription. Vérifiez votre connexion puis réessayez.',
      retry: 'Réessayer',
      empty: (q) => `Aucun passage ne contient « ${q} ».`,
      near: (q) => `Pas de passage exact pour « ${q} ». Passages proches :`,
      hint: 'Tapez un mot puis Entrée pour aller au passage suivant.',
      more: (n) => `${n} premiers passages affichés. Entrée parcourt tous les autres.`,
      prev: 'Passage précédent (Maj+Entrée)',
      next: 'Passage suivant (Entrée)',
      close: 'Fermer (Échap)',
      count: (n) => `${n} passage${n > 1 ? 's' : ''}`,
    },
    en: {
      open: 'Search what is said',
      copy: 'Copy transcript',
      copied: 'Transcript copied',
      copyLink: 'Copy link to this passage',
      linkCopied: 'Link copied',
      copyFailed: "Couldn't copy",
      language: 'Transcript language',
      spoken: (l) => `${l} (spoken)`,
      defaultLanguage: 'Default language',
      noLanguage: "YouTube doesn't provide the transcript in this language. Pick another one.",
      placeholder: 'Search this video',
      loading: 'Loading transcript…',
      none: 'This video has no transcript.',
      error: "Couldn't load the transcript. Check your connection and try again.",
      retry: 'Try again',
      empty: (q) => `No passage contains “${q}”.`,
      near: (q) => `No exact match for “${q}”. Close matches:`,
      hint: 'Type a word, then press Enter to jump to the next passage.',
      more: (n) => `Showing the first ${n} passages. Enter goes through all of them.`,
      prev: 'Previous passage (Shift+Enter)',
      next: 'Next passage (Enter)',
      close: 'Close (Esc)',
      count: (n) => `${n} passage${n > 1 ? 's' : ''}`,
    },
  }[navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en'];

  const player = () => document.getElementById('movie_player');
  // Les directs et leurs rediffusions gardent l'adresse /live/ID, avec le même lecteur.
  const videoId = () =>
    location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : location.pathname.match(/^\/live\/([\w-]+)/)?.[1] ?? null;

  // ---------- Transcript ----------
  const cache = new Map(); // videoId|langue choisie|langue parlée → Promise<segments>

  // Paramètre du panneau « Transcription » : protobuf { 149: { 1: videoId, 3: 1 } } en base64.
  const panelParams = (id) => {
    const inner = [0x0a, id.length, ...[...id].map((c) => c.charCodeAt(0)), 0x18, 1];
    return btoa(String.fromCharCode(0xaa, 0x09, inner.length, ...inner));
  };

  class NoTranscript extends Error {}

  class NoLanguage extends Error {}

  // Réponse du lecteur, seulement si elle concerne bien cette vidéo (elle a parfois un temps de retard).
  const response = (id) => {
    const pr = player()?.getPlayerResponse?.();
    return pr?.videoDetails?.videoId === id ? pr : null;
  };
  const captionTracks = (id) => response(id)?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const spokenIn = (id) => {
    const audio = player()?.getAudioTrack?.()?.getLanguageInfo?.();
    return response(id) ? S.spokenLanguage(audio?.getId?.() ?? audio?.id, captionTracks(id)) : undefined;
  };

  // YouTube choisit la piste selon `hl`, la langue de l'interface par défaut.
  async function fetchSegments(id, hl) {
    const ctx = window.ytcfg?.get?.('INNERTUBE_CONTEXT');
    const r = await fetch('/youtubei/v1/get_panel?prettyPrint=false', {
      method: 'POST',
      credentials: 'omit', // requête anonyme, identique connecté ou non
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        context: ctx && hl ? { ...ctx, client: { ...ctx.client, hl } } : ctx,
        panelId: 'PAmodern_transcript_view',
        params: panelParams(id),
      }),
    });
    if (hl && r.status === 400) return []; // langue que YouTube ne connaît pas (le kurde, par exemple)
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return S.parseTranscript(await r.json());
  }

  // lang vide : la langue parlée. Sans elle, une vidéo anglaise serait cherchée dans ses sous-titres français.
  async function loadSegments(id, lang, spoken) {
    const pr = response(id);
    if (pr && !pr.captions) throw new NoTranscript();
    if (lang) {
      const segs = await fetchSegments(id, lang);
      if (!segs.length) throw new NoLanguage();
      return segs;
    }
    let segs = await fetchSegments(id, spoken);
    if (!segs.length && spoken) segs = await fetchSegments(id);
    if (!segs.length) throw new NoTranscript();
    return segs;
  }

  function load(id, lang, spoken) {
    const key = [id, lang, spoken].join('|');
    if (!cache.has(key)) {
      const p = loadSegments(id, lang, spoken);
      p.catch((e) => { if (!(e instanceof NoTranscript || e instanceof NoLanguage)) cache.delete(key); }); // une erreur réseau peut être retentée
      cache.set(key, p);
    }
    return cache.get(key);
  }

  // ---------- État ----------
  let ui = null;
  let st = { id: null, lang: '', spoken: undefined, index: null, results: [], cur: -1 };

  // ---------- DOM ----------
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    el.append(...kids);
    return el;
  }
  const ICON = {
    close: 'M6 6l12 12M18 6L6 18',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2',
    search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM15.3 15.3L20.5 20.5M7.5 9.2h6M7.5 12h3.5',
  };
  function icon(d) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }

  const CSS = `
    :host { all: initial; position: absolute; top: 12px; right: 12px; bottom: 64px; z-index: 70;
      width: min(380px, calc(100% - 24px)); display: flex; flex-direction: column; pointer-events: none;
      font: 400 13px/1.45 Roboto, Arial, sans-serif; color: #f1f1f1; -webkit-font-smoothing: antialiased; }
    :host([hidden]) { display: none; }
    .panel { pointer-events: auto; display: flex; flex-direction: column; min-height: 0; max-height: 100%;
      background: rgb(28 28 28 / .94); border-radius: 12px; box-shadow: 0 8px 24px rgb(0 0 0 / .45); overflow: hidden; }
    .bar { display: flex; align-items: center; gap: 2px; padding: 4px 4px 4px 14px; }
    input { flex: 1; min-width: 0; height: 36px; padding: 0; border: 0; outline: 0; background: none;
      color: inherit; font: inherit; font-size: 14px; caret-color: #f03; }
    input::placeholder { color: #aaa; }
    input::selection, .text::selection { background: rgb(62 166 255 / .45); }
    .count { color: #aaa; font-variant-numeric: tabular-nums; padding: 0 6px; white-space: nowrap; }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    .btn { width: 36px; height: 36px; flex: none; display: grid; place-items: center; border-radius: 50%; }
    .btn svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .btn:hover { background: rgb(255 255 255 / .1); }
    .btn:disabled { opacity: .38; cursor: default; background: none; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
    .body { min-height: 0; display: flex; flex-direction: column; border-top: 1px solid rgb(255 255 255 / .1); }
    .body:empty { display: none; }
    .list { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px;
      scrollbar-width: thin; scrollbar-color: rgb(255 255 255 / .3) transparent; }
    .list:empty { display: none; }
    .row { display: flex; align-items: center; border-radius: 8px; overflow: hidden; }
    .row:hover { background: rgb(255 255 255 / .08); }
    .row:has([aria-current="true"]) { background: rgb(255 255 255 / .14); box-shadow: inset 2px 0 0 #f03; }
    .item { display: flex; flex: 1; min-width: 0; gap: 12px; padding: 8px 4px 8px 10px; border-radius: 8px; }
    .link { opacity: 0; color: #ccc; }
    .row:hover .link, .row:has([aria-current="true"]) .link, .link:focus-visible { opacity: 1; }
    @media (hover: none) { .link { opacity: 1; } }
    .link svg { width: 18px; height: 18px; }
    .time { flex: none; min-width: 4.5ch; color: #aaa; font-variant-numeric: tabular-nums; }
    .text { min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-wrap: pretty; }
    mark { background: ${MARK}; color: #0f0f0f; border-radius: 2px; padding: 0 1px; }
    .foot { display: flex; align-items: center; gap: 4px; padding: 4px 4px 4px 10px; border-top: 1px solid rgb(255 255 255 / .1); }
    .foot[hidden], select[hidden] { display: none; }
    select { flex: 0 1 auto; min-width: 0; height: 36px; border: 0; border-radius: 8px; background: none; color: #ccc;
      color-scheme: dark; font: inherit; cursor: pointer; text-overflow: ellipsis; }
    select:hover { color: #f1f1f1; }
    select:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
    option { background: #282828; color: #f1f1f1; }
    .copy { flex: none; margin-left: auto; padding: 0 10px; height: 36px; border-radius: 8px; font-weight: 500; }
    .copy:hover { background: rgb(255 255 255 / .1); }
    .copy:disabled { opacity: .38; cursor: default; background: none; }
    .live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .status { margin: 0; padding: 10px 14px 12px; color: #aaa; text-wrap: pretty; overflow-wrap: anywhere; }
    .status:has(+ .list) { padding-bottom: 2px; }
    .status button { margin-left: 6px; color: #f1f1f1; font-weight: 500; text-decoration: underline; text-underline-offset: 3px; }
  `;

  function ensureUI() {
    if (ui?.host.isConnected) return ui;
    const pl = player();
    if (!pl) return null;
    const host = h('div', { id: 'trouvaille', hidden: '' });
    // Le lecteur réagit aux touches (k, f, flèches…) et aux clics : rien ne sort de la barre.
    for (const ev of ['keydown', 'keyup', 'keypress', 'click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'contextmenu'])
      host.addEventListener(ev, (e) => e.stopPropagation());
    const shadow = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];

    const input = h('input', { type: 'text', placeholder: T.placeholder, 'aria-label': T.placeholder, spellcheck: 'false', autocomplete: 'off' });
    const count = h('span', { class: 'count', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const prev = h('button', { class: 'btn', title: T.prev, 'aria-label': T.prev, onclick: () => go(-1) }, icon('M6 15l6-6 6 6'));
    const next = h('button', { class: 'btn', title: T.next, 'aria-label': T.next, onclick: () => go(1) }, icon('M6 9l6 6 6-6'));
    const close = h('button', { class: 'btn', title: T.close, 'aria-label': T.close, onclick: hide }, icon(ICON.close));
    const list = h('div', { class: 'list' });
    const body = h('div', { class: 'body' });
    const lang = h('select', { 'aria-label': T.language, title: T.language, onchange: () => { reset(st.id, lang.value); refresh(); } });
    const copy = h('button', { class: 'copy', onclick: copyTranscript }, T.copy);
    const foot = h('div', { class: 'foot', hidden: '' }, lang, copy);
    const live = h('span', { class: 'live', role: 'status' });

    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        go(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hide();
      }
    });

    shadow.append(h('div', { class: 'panel', role: 'search' }, h('div', { class: 'bar' }, input, count, prev, next, close), body, foot, live));
    pl.append(host);
    ui = { host, shadow, input, count, prev, next, list, body, lang, copy, foot, live };
    return ui;
  }

  function status(text, action) {
    const kids = [text];
    if (action) kids.push(h('button', { onclick: action.fn }, action.label));
    return h('p', { class: 'status', role: 'status' }, ...kids);
  }

  // ---------- Comportement ----------
  function show() {
    if (!videoId() || !ensureUI()) return;
    ui.host.hidden = false;
    ui.input.focus();
    ui.input.select();
    addButton()?.setAttribute('aria-expanded', 'true');
    if (!followAudio()) refresh();
  }

  function hide() {
    if (!ui) return;
    ui.host.hidden = true;
    addButton()?.setAttribute('aria-expanded', 'false');
    markers(false);
    player()?.focus(); // rend les raccourcis clavier au lecteur
  }

  // Rien de la vidéo ou de la langue précédente ne doit rester pendant le chargement, ni après s'il échoue.
  function reset(id, lang) {
    st = { id, lang, spoken: spokenIn(id), index: null, results: [], cur: -1 };
    ui.body.replaceChildren();
    ui.copy.disabled = true;
    updateCount();
    markers(false);
  }

  // Doublage changé en cours de lecture : la transcription suit ce qu'on entend, sauf langue choisie dans le menu.
  function followAudio() {
    const spoken = st.id && st.id === videoId() && !st.lang && spokenIn(st.id);
    if (!spoken || spoken === st.spoken) return false;
    reset(st.id, '');
    ui.foot.hidden = true;
    refresh();
    return true;
  }

  function refresh() {
    const id = videoId();
    if (id !== st.id) {
      reset(id, '');
      ui.foot.hidden = true;
    }
    if (st.index) return run();
    const { lang, spoken } = st;
    const stale = () => st.id !== id || st.lang !== lang || st.spoken !== spoken;
    const timer = setTimeout(() => !stale() && !st.index && ui.body.replaceChildren(status(T.loading)), 300);
    load(id, lang, spoken)
      .then((segs) => {
        if (stale()) return;
        st.index = S.buildIndex(segs);
        if (ui.foot.hidden) languages(id);
        ui.foot.hidden = ui.copy.disabled = false;
        run();
      })
      .catch((e) => {
        if (stale()) return;
        ui.body.replaceChildren(
          e instanceof NoTranscript ? status(T.none)
          : e instanceof NoLanguage ? status(T.noLanguage)
          : status(T.error, { label: T.retry, fn: refresh }),
        );
        updateCount();
      })
      .finally(() => clearTimeout(timer));
  }

  // Menu des langues de sous-titres ; la langue parlée, choisie d'office, est en tête.
  function languages(id) {
    const names = new Intl.DisplayNames([navigator.language], { type: 'language' });
    const name = (code) => {
      const n = names.of(code);
      return n[0].toLocaleUpperCase() + n.slice(1);
    };
    const { spoken } = st;
    const others = [...new Set(captionTracks(id).map((t) => t.languageCode))]
      .filter((code) => code !== spoken)
      .map((code) => [code, name(code)])
      .sort((a, b) => a[1].localeCompare(b[1]));
    const first = h('option', { value: '' }, spoken ? T.spoken(name(spoken)) : T.defaultLanguage);
    ui.lang.replaceChildren(first, ...others.map(([code, label]) => h('option', { value: code }, label)));
    ui.lang.hidden = !others.length;
  }

  async function copyText(text, done) {
    let message = done;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      message = T.copyFailed;
    }
    ui.live.textContent = message; // annoncé aux lecteurs d'écran
    setTimeout(() => { ui.live.textContent = ''; }, 2000);
    return message;
  }

  async function copyTranscript() {
    const title = response(st.id)?.videoDetails.title ?? document.title;
    ui.copy.textContent = await copyText(S.transcriptText(title, st.id, st.index.segments), T.copied);
    setTimeout(() => { ui.copy.textContent = T.copy; }, 2000);
  }

  async function copyLink(btn, t) {
    const message = await copyText(S.momentUrl(st.id, t), T.linkCopied);
    btn.title = message;
    btn.replaceChildren(icon(message === T.linkCopied ? ICON.check : ICON.close));
    setTimeout(() => {
      btn.title = T.copyLink;
      btn.replaceChildren(icon(ICON.link));
    }, 2000);
  }

  function run() {
    if (videoId() !== st.id) return refresh();
    if (!st.index) return;
    const q = ui.input.value.trim();
    st.results = S.search(st.index, q);
    const exact = st.results.length > 0;
    if (!exact) st.results = S.near(st.index, q);
    st.cur = -1;
    const kids = [];
    if (!q) kids.push(status(T.hint));
    else if (!st.results.length) kids.push(status(T.empty(q)));
    else {
      ui.list.replaceChildren(...st.results.slice(0, MAX_ITEMS).map(item));
      ui.list.scrollTop = 0;
      if (!exact) kids.push(status(T.near(q)));
      kids.push(ui.list);
      if (st.results.length > MAX_ITEMS) kids.push(status(T.more(MAX_ITEMS)));
    }
    ui.body.replaceChildren(...kids);
    updateCount();
    markers(true);
  }

  function item(r, i) {
    const text = st.index.segments[r.seg].text;
    const from = S.snippetStart(text, r.marks[0][0]);
    const excerpt = [from ? '…' : ''];
    let pos = from;
    for (const [start, end] of r.marks) {
      excerpt.push(text.slice(pos, start), h('mark', {}, text.slice(start, end)));
      pos = end;
    }
    excerpt.push(text.slice(pos));
    const link = h('button', { class: 'btn link', title: T.copyLink, 'aria-label': `${T.copyLink} (${S.formatTime(r.t)})`, onclick: () => copyLink(link, r.t) }, icon(ICON.link));
    const passage = h(
      'button',
      { class: 'item', onclick: () => select(i) },
      h('span', { class: 'time' }, S.formatTime(r.t)),
      h('span', { class: 'text' }, ...excerpt),
    );
    return h('div', { class: 'row' }, passage, link);
  }

  function go(delta) {
    const n = st.results.length;
    if (!n) return;
    if (st.cur >= 0) return select((st.cur + delta + n) % n);
    // Premier appui : on part de la position de lecture, pas du début de la vidéo.
    const now = player()?.getCurrentTime?.() ?? document.querySelector('#movie_player video').currentTime;
    const first = S.firstFrom(st.index, st.results, now);
    select((delta > 0 ? first : first - 1 + n) % n);
  }

  function select(i) {
    st.cur = i;
    const t = st.results[i].t;
    const pl = player();
    if (pl?.seekTo) pl.seekTo(t, true);
    else document.querySelector('video').currentTime = t;
    ui.list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    const el = ui.list.children[i]?.firstChild;
    if (el) {
      el.setAttribute('aria-current', 'true');
      el.scrollIntoView({ block: 'nearest' });
    }
    updateCount();
    markers(true);
  }

  function updateCount() {
    const n = st.results.length;
    const q = ui.input.value.trim();
    ui.count.textContent = !st.index || !q ? '' : n ? `${st.cur < 0 ? '–' : st.cur + 1}/${n}` : '0';
    ui.count.title = n ? T.count(n) : '';
    ui.prev.disabled = ui.next.disabled = !n;
  }

  // Moment signature : chaque passage trouvé devient un repère sur la barre de progression.
  function markers(on) {
    document.getElementById('trouvaille-markers')?.remove();
    const bar = document.querySelector('#movie_player .ytp-progress-bar');
    const dur = player()?.getDuration?.() || document.querySelector('#movie_player video')?.duration;
    if (!on || !bar || !dur || !st.results.length) return;
    const box = document.createElement('div');
    box.id = 'trouvaille-markers';
    box.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:40';
    st.results.forEach((r, i) => {
      const m = document.createElement('div');
      const cur = i === st.cur;
      m.style.cssText = `position:absolute;top:${cur ? -2 : 0}px;bottom:${cur ? -2 : 0}px;width:${cur ? 4 : 3}px;` +
        `left:calc(${Math.min(100, (r.t / dur) * 100)}% - 1px);border-radius:1px;background:${cur ? '#fff' : MARK}`;
      box.append(m);
    });
    bar.append(box);
  }

  // ---------- Bouton dans les contrôles du lecteur ----------
  function addButton() {
    const found = document.getElementById('trouvaille-button');
    if (found) return found;
    const captions = document.querySelector('#movie_player .ytp-right-controls .ytp-subtitles-button');
    if (!captions) return null;
    const svg = icon(ICON.search);
    svg.style.cssText = 'width:24px;height:24px;padding:0;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round';
    const btn = h('button', { id: 'trouvaille-button', class: 'ytp-button', title: T.open, 'aria-label': T.open, 'aria-expanded': 'false', onclick: () => (ui && !ui.host.hidden ? hide() : show()) }, svg);
    btn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center';
    captions.before(btn);
    return btn;
  }
  // Les contrôles peuvent exister déjà, ou arriver avec la vidéo ; ces événements ne remontent pas, d'où la capture.
  // Peu après le chargement, YouTube déplace son lecteur dans la page puis lui donne le focus : une barre déjà ouverte
  // perdrait le curseur, et la suite de la frappe partirait dans les raccourcis du lecteur.
  let home = null;
  function attach() {
    addButton();
    const moved = home && home !== player()?.parentNode;
    home = player()?.parentNode;
    if (!ui || ui.host.hidden) return;
    followAudio();
    if (!moved) return;
    const refocus = () => [document.body, player()].includes(document.activeElement) && !ui.host.hidden && ui.input.focus();
    refocus();
    setTimeout(refocus, 300); // le focus de YouTube arrive environ 60 ms après
  }
  attach();
  for (const ev of ['loadstart', 'loadedmetadata', 'playing']) document.addEventListener(ev, attach, true);

  // ---------- Déclencheurs ----------
  addEventListener('trouvaille:toggle', () => {
    if (ui && !ui.host.hidden && ui.shadow.activeElement === ui.input) hide();
    else show();
  });

  // YouTube change de vidéo sans recharger la page ; l'URL n'est pas toujours à jour au premier événement.
  for (const ev of ['yt-navigate-finish', 'yt-page-data-updated'])
    document.addEventListener(ev, () => {
      attach();
      if (!ui || ui.host.hidden || videoId() === st.id) return; // émis aussi sans changement de vidéo
      if (videoId()) refresh();
      else hide();
    });
})();
