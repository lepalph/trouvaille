// L'extension chargée dans Chromium sur une fausse page YouTube, sans réseau : c'est le test que la CI lance sous Windows.
// Usage : npm run hors-ligne   (EXT=dossier pour essayer un paquet déjà extrait)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ext = resolve(process.env.EXT ?? join(import.meta.dirname, '..'));
const panel = readFileSync(join(import.meta.dirname, 'fixture-panel.json'), 'utf8');
const html = `<!doctype html><title>Fausse vidéo</title>
<div id="movie_player" tabindex="-1"><video></video><div class="ytp-progress-bar"></div>
<div class="ytp-right-controls"><button class="ytp-subtitles-button"></button></div></div>
<script>
  let now = 0;
  Object.assign(document.getElementById('movie_player'), {
    seekTo: (t) => { now = t; }, getCurrentTime: () => now, getDuration: () => 213,
    getPlayerResponse: () => ({ videoDetails: { videoId: 'dQw4w9WgXcQ', title: 'Fausse vidéo' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: 'en', kind: 'asr' }] } } }),
  });
</script>`;

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'trouvaille-')), {
  channel: 'chromium',
  locale: 'fr-FR',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
try {
  await ctx.route('**/*', (route) => {
    const { pathname, hostname } = new URL(route.request().url());
    if (hostname !== 'www.youtube.com') return route.abort();
    if (pathname === '/watch')
      // Comme YouTube : toute affectation d'innerHTML lève une exception.
      return route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': "require-trusted-types-for 'script'" }, body: html });
    if (pathname === '/youtubei/v1/get_panel') return route.fulfill({ contentType: 'application/json', body: panel });
    return route.fulfill({ status: 404 });
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
  const page = ctx.pages()[0];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  const [command] = await sw.evaluate(() => chrome.commands.getAll());
  assert.equal(command.shortcut, process.platform === 'darwin' ? '⌥F' : 'Alt+Shift+F');
  console.log('✔ raccourci', command.shortcut);

  await page.locator('#trouvaille-button').waitFor({ state: 'attached' });
  const toggle = () =>
    sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.sendMessage(tab.id, 'toggle');
    });
  const bar = page.locator('#trouvaille');
  await toggle();
  await bar.locator('input').fill('STRANGERS');
  await bar.locator('.item').first().waitFor();
  assert.equal(await bar.locator('.item mark').first().textContent(), 'strangers');
  console.log('✔ la barre s’ouvre et trouve le mot');

  await bar.locator('input').press('Enter');
  assert.equal(await page.evaluate(() => document.getElementById('movie_player').getCurrentTime()), 18);
  assert.ok(await page.locator('#trouvaille-markers > div').count());
  console.log('✔ Entrée saute au passage, repères posés');

  await bar.locator('input').fill('strengers');
  await bar.locator('.status', { hasText: 'Passages proches' }).waitFor();
  console.log('✔ mot mal orthographié : passages proches');

  await toggle();
  await bar.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('✔ la barre se ferme, aucune erreur');
} finally {
  await ctx.close();
}
