// Der eigentliche Server der App. Gestartet wird er nur von main.ts, mit begrenztem Dateizugriff:
// Lesen nur im Projektordner, Schreiben nur in private/daten und private/sicherungen, keine anderen Programme.
// Was mehr Rechte braucht (Browser öffnen, Verknüpfung anlegen), erledigt main.ts auf festgelegte Nachrichten hin.

import { serve } from '@hono/node-server';
import { erstelleApp } from './app.ts';
import type { Antwort, Auftrag } from './main.ts';

const { port, mitOberflaeche } = JSON.parse(process.argv[2] ?? '{}') as { port?: number; mitOberflaeche?: boolean };

if (!process.send || !process.permission || process.permission.has('child')) {
  console.error('Bitte „node server/main.ts“ verwenden: Nur so läuft der Server mit begrenztem Dateizugriff.');
  process.exit(1);
}
const sende = (auftrag: Auftrag) => process.send!(auftrag);
// Endet main.ts, soll auch der Server nicht weiterlaufen.
process.on('disconnect', () => process.exit());

function verknuepfung(): Promise<string> {
  return new Promise((fertig, fehler) => {
    process.once('message', (antwort: Antwort) => ('pfad' in antwort ? fertig(antwort.pfad) : fehler(new Error(antwort.fehler))));
    sende('verknuepfung');
  });
}

const app = erstelleApp({
  daten: 'private/daten',
  medien: 'private/medien',
  sicherungen: 'private/sicherungen',
  oberflaeche: mitOberflaeche ? 'dist' : undefined,
  privat: 'private',
  verknuepfung: process.platform === 'win32' ? verknuepfung : undefined,
});

serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`Familarium läuft: http://127.0.0.1:${port}/`);
  console.log('Beenden mit Strg+C oder durch Schließen dieses Fensters.');
  sende('bereit');
});
