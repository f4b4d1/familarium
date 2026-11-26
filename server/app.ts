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

export interface Ordner {
  /** private/daten: stammbaum.json und einstellungen.json */
  daten: string;
  /** private/medien: Bilder; ausgeliefert werden nur die verkleinerten aus `abgeleitet/`. */
  medien: string;
  /** private/sicherungen */
  sicherungen: string;
  /** Gebaute Oberfläche (dist), relativ zum Arbeitsverzeichnis; fehlt beim Entwickeln. */
  oberflaeche?: string;
}

const ERLAUBTE_HOSTS = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const BILDNAME = /^[\w-]+$/;
const DATEINAME = /^[\w-]+(\.[\w-]+)*\.(jpe?g|png|webp)$/i;

export function erstelleApp(ordner: Ordner) {
  const ort: Speicherort = { datei: join(ordner.daten, 'stammbaum.json'), sicherungen: ordner.sicherungen };
  const einstellungsdatei = join(ordner.daten, 'einstellungen.json');
  const app = new Hono();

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

  app.get('/api/status', async (c) => {
    const einstellungen = await ladeEinstellungen(einstellungsdatei);
    return c.json({ ...einstellungen, sicherungFaellig: sicherungFaellig(einstellungen) });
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
