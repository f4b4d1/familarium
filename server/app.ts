// Der lokale Server der App: liefert den Stammbaum aus, speichert Änderungen und zeigt die Oberfläche an.
// Er ist nur auf diesem Rechner erreichbar (127.0.0.1) und nimmt nur Anfragen an, die sich als
// „localhost" ausweisen. Das verhindert, dass fremde Webseiten im Browser auf die Daten zugreifen.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { findBrokenReferences } from '../src/domain/dataset.ts';
import { Dataset } from '../src/domain/schema.ts';
import { aendereEinstellungen, ladeEinstellungen, sicherungFaellig } from './einstellungen.ts';
import { Konflikt, lade, speichere, type Speicherort } from './speicher.ts';
import { erstelleZip, sammleDateien } from './zip.ts';

export interface Ordner {
  /** private/daten: stammbaum.json und einstellungen.json */
  daten: string;
  /** private/medien: Bilder; ausgeliefert werden nur die verkleinerten aus `abgeleitet/`. */
  medien: string;
  /** private/sicherungen */
  sicherungen: string;
  /** Gebaute Oberfläche (dist), relativ zum Arbeitsverzeichnis; fehlt beim Entwickeln. */
  oberflaeche?: string;
  /** Der ganze Ordner `private`, Inhalt des Sicherungspakets; ohne ihn gibt es kein Paket. */
  privat?: string;
  /** Legt die Desktop-Verknüpfung an und liefert ihren Pfad (main.ts); fehlt außerhalb von Windows. */
  verknuepfung?: () => Promise<string>;
}

/** Nur aus diesem Ordner kommt nichts ins Sicherungspaket: Er lässt sich mit `npm run medien` neu erzeugen. */
const NICHT_SICHERN = ['medien/abgeleitet'];

const ERLAUBTE_HOSTS = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

/**
 * Regeln für den Browser: Die Seite darf nur mit diesem Server sprechen und nichts von außen laden. Selbst eingeschleuster
 * Code könnte so keine Daten an fremde Adressen schicken. Links zu Portalen öffnen sich weiterhin per Klick.
 */
const SCHUTZKOPFZEILEN = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const BILDNAME = /^[\w-]+$/;
const DATEINAME = /^[\w-]+(\.[\w-]+)*\.(jpe?g|png|webp)$/i;

export function erstelleApp(ordner: Ordner) {
  const ort: Speicherort = { datei: join(ordner.daten, 'stammbaum.json'), sicherungen: ordner.sicherungen };
  const einstellungsdatei = join(ordner.daten, 'einstellungen.json');
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    for (const [name, wert] of Object.entries(SCHUTZKOPFZEILEN)) c.header(name, wert);
  });

  app.use('*', async (c, next) => {
    if (!ERLAUBTE_HOSTS.test(c.req.header('host') ?? '')) return c.text('Nur auf diesem Rechner erreichbar.', 403);
    await next();
  });

  app.get('/api/stammbaum', async (c) => {
    const { text, version } = await lade(ort);
    c.header('Cache-Control', 'no-store');
    return c.body(`{"version":"${version}","daten":${text}}`, 200, { 'Content-Type': 'application/json; charset=utf-8' });
  });

  app.get('/api/version', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ version: (await lade(ort)).version });
  });

  app.put('/api/stammbaum', async (c) => {
    // Nur JSON annehmen: Fremde Seiten können so keinen einfachen Formular-Versand schicken.
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ fehler: ['Nur JSON erlaubt.'] }, 415);
    const body = (await c.req.json()) as { version?: unknown; daten?: unknown };
    if (typeof body.version !== 'string') return c.json({ fehler: ['Version fehlt.'] }, 400);

    const geprueft = Dataset.safeParse(body.daten);
    if (!geprueft.success) {
      return c.json({ fehler: geprueft.error.issues.slice(0, 20).map((issue) => `${issue.path.join('.')}: ${issue.message}`) }, 422);
    }
    const kaputt = findBrokenReferences(geprueft.data);
    if (kaputt.length > 0) return c.json({ fehler: kaputt.slice(0, 20) }, 422);

    try {
      const version = await speichere(ort, `${JSON.stringify(geprueft.data, null, 1)}\n`, body.version);
      if (version !== body.version) {
        await aendereEinstellungen(einstellungsdatei, (e) => ({ ...e, aenderungenSeitSicherung: e.aenderungenSeitSicherung + 1 }));
      }
      return c.json({ version });
    } catch (fehler) {
      if (fehler instanceof Konflikt) return c.json({ fehler: [fehler.message], version: fehler.aktuelleVersion }, 409);
      throw fehler;
    }
  });

  const status = async () => {
    const einstellungen = await ladeEinstellungen(einstellungsdatei);
    return { ...einstellungen, sicherungFaellig: sicherungFaellig(einstellungen) };
  };

  app.get('/api/status', async (c) => c.json(await status()));

  // Der Nutzer hat das Paket auf die externe Festplatte kopiert: Datum merken, Zähler zurücksetzen.
  app.post('/api/sicherung/erledigt', async (c) => {
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ fehler: ['Nur JSON erlaubt.'] }, 415);
    await aendereEinstellungen(einstellungsdatei, () => ({ letzteSicherung: new Date().toISOString(), aenderungenSeitSicherung: 0 }));
    return c.json(await status());
  });

  // Alles aus `private` als ZIP zum Herunterladen, Pfade im Archiv beginnen mit `private/`.
  app.get('/api/sicherungspaket', async (c) => {
    if (!ordner.privat) return c.notFound();
    const zip = erstelleZip(await sammleDateien(ordner.privat, 'private', NICHT_SICHERN));
    const tag = new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT in Ortszeit
    return c.body(new Uint8Array(zip), 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="familarium-sicherung-${tag}.zip"`,
      'Cache-Control': 'no-store',
    });
  });

  // Verknüpfung „Familarium“ auf dem Desktop, die `Familarium starten.cmd` aufruft (nur Windows).
  app.post('/api/verknuepfung', async (c) => {
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ fehler: ['Nur JSON erlaubt.'] }, 415);
    if (!ordner.verknuepfung) return c.json({ fehler: ['Die Verknüpfung gibt es nur unter Windows.'] }, 501);
    try {
      return c.json({ pfad: await ordner.verknuepfung() });
    } catch (problem) {
      return c.json({ fehler: [problem instanceof Error ? problem.message : String(problem)] }, 500);
    }
  });

  // Kacheln der Original-Fotos (erzeugt von `npm run medien`): /medien/kacheln/<Bild>/<Stufe>/<Spalte>_<Zeile>.jpg
  app.get('/medien/kacheln/:bild/info.json', async (c) => {
    const bild = c.req.param('bild');
    if (!BILDNAME.test(bild)) return c.notFound();
    try {
      const inhalt = await readFile(join(ordner.medien, 'abgeleitet', 'kacheln', bild, 'info.json'), 'utf8');
      return c.body(inhalt, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    } catch {
      return c.notFound();
    }
  });

  app.get('/medien/kacheln/:bild/:stufe/:datei', async (c) => {
    const { bild, stufe, datei } = c.req.param();
    if (!BILDNAME.test(bild) || !/^\d{1,2}$/.test(stufe) || !/^\d{1,3}_\d{1,3}\.jpg$/.test(datei)) return c.notFound();
    try {
      const inhalt = await readFile(join(ordner.medien, 'abgeleitet', 'kacheln', bild, stufe, datei));
      return c.body(inhalt, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' });
    } catch {
      return c.notFound();
    }
  });

  app.get('/medien/:datei', async (c) => {
    const datei = c.req.param('datei');
    if (!DATEINAME.test(datei)) return c.notFound();
    try {
      const inhalt = await readFile(join(ordner.medien, 'abgeleitet', datei));
      const typ = datei.toLowerCase().endsWith('.png') ? 'image/png' : datei.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      return c.body(inhalt, 200, { 'Content-Type': typ, 'Cache-Control': 'max-age=3600' });
    } catch {
      return c.notFound();
    }
  });

  if (ordner.oberflaeche) {
    app.use('/*', serveStatic({ root: ordner.oberflaeche }));
    app.get('*', serveStatic({ path: `${ordner.oberflaeche}/index.html` }));
  }

  return app;
}
