// Start der App: `npm start` baut die Oberfläche und ruft dieses Skript auf.
// Optionen: --port 4800, --ohne-browser (öffnet kein Browserfenster), --ohne-oberflaeche (nur die Schnittstelle, zum Entwickeln).

import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { erstelleApp } from './app.ts';

const wurzel = fileURLToPath(new URL('..', import.meta.url));
process.chdir(wurzel);

const argumente = process.argv.slice(2);
const portIndex = argumente.indexOf('--port');
const port = portIndex >= 0 ? Number(argumente[portIndex + 1]) : 4800;

const app = erstelleApp({
  daten: 'private/daten',
  medien: 'private/medien',
  sicherungen: 'private/sicherungen',
  oberflaeche: argumente.includes('--ohne-oberflaeche') ? undefined : 'dist',
  privat: 'private',
  startskript: 'Familarium starten.cmd',
});

serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  const adresse = `http://127.0.0.1:${port}/`;
  console.log(`Familarium läuft: ${adresse}`);
  console.log('Beenden mit Strg+C oder durch Schließen dieses Fensters.');
  if (!argumente.includes('--ohne-browser')) {
    const befehl = process.platform === 'win32' ? `start "" "${adresse}"` : process.platform === 'darwin' ? `open ${adresse}` : `xdg-open ${adresse}`;
    exec(befehl);
  }
});
