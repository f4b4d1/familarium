// Baut die Oberfläche für `npm start`, aber nur, wenn sich seit dem letzten Mal etwas geändert hat.
// Der Stand (Prüfsumme aller Dateien, aus denen sie entsteht) liegt in dist/.stand. Vite leert dist vor jedem Bauen:
// Bricht das Bauen ab, fehlt der Stand, und der nächste Start baut neu.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const STAND = 'dist/.stand';
/** package-lock.json gehört dazu: Neue Versionen der Zusatzpakete ändern die Oberfläche ebenfalls. */
const EINZELN = ['index.html', 'package-lock.json', 'tsconfig.json', 'vite.config.ts'];

function pruefsumme() {
  const quellen = readdirSync('src', { recursive: true, withFileTypes: true })
    .filter((eintrag) => eintrag.isFile() && !eintrag.name.includes('.test.'))
    .map((eintrag) => `${eintrag.parentPath}/${eintrag.name}`.replaceAll('\\', '/'));
  const summe = createHash('sha256');
  for (const datei of [...EINZELN, ...quellen].sort()) summe.update(`${datei}\0`).update(readFileSync(datei)).update('\0');
  return summe.digest('hex');
}

const stand = pruefsumme();
const fertig = existsSync('dist/index.html') && existsSync(STAND) && readFileSync(STAND, 'utf8') === stand;
if (!fertig) {
  console.log('Die Oberfläche wird neu gebaut …');
  const { build } = await import('vite');
  await build({ logLevel: 'warn' });
  writeFileSync(STAND, stand);
}
