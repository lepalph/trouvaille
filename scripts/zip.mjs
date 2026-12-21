// Construit trouvaille.zip (Chrome, Edge, Opera) et trouvaille-firefox.zip, dont seul le manifeste diffère.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const files = ['manifest.json', 'src', '_locales', 'icons', 'README.md', 'README.fr.md'];
const zip = (cwd, out) => {
  rmSync(out, { force: true });
  execFileSync('zip', ['-qr', out, ...files, '-x', 'icons/icon-512.png', '*.DS_Store'], { cwd });
};

const root = join(import.meta.dirname, '..');
zip(root, join(root, 'trouvaille.zip'));

const dir = mkdtempSync(join(tmpdir(), 'trouvaille-firefox-'));
for (const f of files) cpSync(join(root, f), join(dir, f), { recursive: true });
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
manifest.background = { scripts: [manifest.background.service_worker] };
// Firefox équipe lui-même les onglets déjà ouverts (voir src/background.js).
delete manifest.permissions;
delete manifest.host_permissions;
manifest.browser_specific_settings = {
  gecko: { id: 'trouvaille@lepalph.github.io', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
};
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
zip(dir, join(root, 'trouvaille-firefox.zip'));
rmSync(dir, { recursive: true });
