// Installation puis mise à jour de l'extension alors qu'un onglet YouTube est déjà ouvert : elle doit marcher sans recharger.
// Deux cas : la page chargée (Chrome n'y ajoute rien de lui-même) et la page en chargement (les scripts arrivent deux fois).
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function run(label, loaded) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'trouvaille-')), {
    channel: 'chromium',
    headless: !process.env.HEADED,
    locale: 'fr-FR',
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--disable-blink-features=AutomationControlled'],
  });
  try {
    await ctx.addCookies([{ name: 'SOCS', value: 'CAI', domain: '.youtube.com', path: '/' }]);
    const page = ctx.pages()[0];
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: loaded ? 'load' : 'domcontentloaded' });
    await page.waitForSelector('.ytp-subtitles-button', { state: 'attached' });
    if (loaded) await page.waitForTimeout(5000);
    const cdp = await ctx.browser().newBrowserCDPSession();

    for (const name of ['installation', 'mise à jour']) {
      const worker = ctx.waitForEvent('serviceworker', { timeout: 15000 });
      await cdp.send('Extensions.loadUnpacked', { path: process.env.EXT ?? join(import.meta.dirname, '..') });
      const sw = await worker;
      await page.waitForSelector('#trouvaille-button', { state: 'attached', timeout: 10000 });
      await page.waitForTimeout(1000); // le temps qu'un éventuel second relais s'installe
      for (const visible of [true, false]) {
        await sw.evaluate(async () => {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          await chrome.tabs.sendMessage(tab.id, 'toggle');
        });
        await page.waitForTimeout(300);
        assert.equal(await page.locator('#trouvaille').isVisible(), visible, `barre ${visible ? 'fermée' : 'ouverte'} à tort`);
      }
      console.log(`✔ ${name}, ${label}`);
    }
  } catch (e) {
    process.exitCode = 1;
    console.log(`✖ ${label} :`, e.message.split('\n')[0]);
  } finally {
    await ctx.close();
  }
}

await Promise.all([run('onglet déjà chargé', true), run('onglet en chargement', false)]);
