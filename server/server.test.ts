// Server und Speicher mit dem erfundenen Demo-Stammbaum in einem Wegwerf-Ordner.

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { erstelleApp } from './app.ts';
import { sicherungFaellig } from './einstellungen.ts';
import { zuBehalten } from './speicher.ts';
import { erstelleZip } from './zip.ts';

const demoText = await readFile(new URL('../demo/demo-stammbaum.json', import.meta.url), 'utf8');

let ordner: string;
let app: ReturnType<typeof erstelleApp>;

beforeEach(async () => {
  ordner = await mkdtemp(join(tmpdir(), 'familarium-'));
  await writeFile(join(ordner, 'stammbaum.json'), demoText);
  app = erstelleApp({ daten: ordner, medien: ordner, sicherungen: join(ordner, 'sicherungen') });
});

afterEach(async () => {
  await rm(ordner, { recursive: true, force: true });
});

const HOST = { host: '127.0.0.1:4800' };

async function laden() {
  const antwort = await app.request('/api/stammbaum', { headers: HOST });
  return (await antwort.json()) as { version: string; daten: { persons: { id: string }[] } };
}

function speichern(body: unknown) {
  return app.request('/api/stammbaum', {
    method: 'PUT',
    headers: { ...HOST, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Server', () => {
  it('liefert den Stammbaum mit Version aus', async () => {
    const { version, daten } = await laden();
    expect(version).toMatch(/^[0-9a-f]{16}$/);
    expect(daten.persons.length).toBeGreaterThan(50);
  });

  it('lehnt Anfragen ab, die nicht von diesem Rechner kommen', async () => {
    const antwort = await app.request('/api/stammbaum', { headers: { host: 'boese.example:4800' } });
    expect(antwort.status).toBe(403);
  });

  it('verbietet dem Browser bei jeder Antwort Verbindungen nach außen', async () => {
    for (const [pfad, host] of [['/api/stammbaum', HOST.host], ['/gibt-es-nicht', HOST.host], ['/api/stammbaum', 'fremd.example']] as const) {
      const regeln = (await app.request(pfad, { headers: { host } })).headers.get('content-security-policy') ?? '';
      expect(regeln).toContain("default-src 'none'");
      expect(regeln).toContain("connect-src 'self'");
      expect(regeln).not.toMatch(/https?:|\*|unsafe/);
    }
  });

  it('speichert, legt eine Sicherung an und zählt die Änderung', async () => {
    const { version, daten } = await laden();
    const mitOrt = daten as typeof daten & { places: unknown[] };
    mitOrt.places.push({ id: 'ort-neu', historicalName: 'Musterdorf' });
    const antwort = await speichern({ version, daten: mitOrt });
    expect(antwort.status).toBe(200);
    const neu = (await antwort.json()) as { version: string };
    expect(neu.version).not.toBe(version);
    expect(await readdir(join(ordner, 'sicherungen'))).toHaveLength(1);

    const status = (await (await app.request('/api/status', { headers: HOST })).json()) as { aenderungenSeitSicherung: number };
    expect(status.aenderungenSeitSicherung).toBe(1);
  });

  it('verweigert das Speichern, wenn die Datei inzwischen geändert wurde', async () => {
    const { version, daten } = await laden();
    await writeFile(join(ordner, 'stammbaum.json'), demoText.replace('"schemaVersion": 1', '"schemaVersion":1'));
    const antwort = await speichern({ version, daten });
    expect(antwort.status).toBe(409);
    expect(await readFile(join(ordner, 'stammbaum.json'), 'utf8')).not.toBe(demoText);
  });

  it('verweigert ungültige Daten und kaputte Verweise', async () => {
    const { version, daten } = await laden();
    expect((await speichern({ version, daten: { ...daten, persons: 'kaputt' } })).status).toBe(422);
    expect((await speichern({ version, daten: { ...daten, probandId: 'gibt-es-nicht' } })).status).toBe(422);
  });

  it('verlangt JSON beim Speichern', async () => {
    const antwort = await app.request('/api/stammbaum', { method: 'PUT', headers: { ...HOST, 'content-type': 'text/plain' }, body: '{}' });
    expect(antwort.status).toBe(415);
  });

  it('liefert Kacheln und ihre Beschreibung, aber keine Pfade nach außen', async () => {
    const kacheln = join(ordner, 'abgeleitet', 'kacheln', 'foto');
    await mkdir(join(kacheln, '0'), { recursive: true });
    await writeFile(join(kacheln, 'info.json'), '{"breite":10,"hoehe":10,"kachel":512,"stufen":1}');
    await writeFile(join(kacheln, '0', '0_0.jpg'), 'jpg');
    expect((await app.request('/medien/kacheln/foto/info.json', { headers: HOST })).status).toBe(200);
    const kachel = await app.request('/medien/kacheln/foto/0/0_0.jpg', { headers: HOST });
    expect(kachel.status).toBe(200);
    expect(kachel.headers.get('content-type')).toBe('image/jpeg');
    expect((await app.request('/medien/kacheln/foto/0/..%2F..%2Finfo.json', { headers: HOST })).status).toBe(404);
    expect((await app.request('/medien/kacheln/..%2F/0/0_0.jpg', { headers: HOST })).status).toBe(404);
  });

  it('liefert nur verkleinerte Medien und keine Pfade nach außen', async () => {
    expect((await app.request('/medien/..%2Fstammbaum.json', { headers: HOST })).status).toBe(404);
    expect((await app.request('/medien/fehlt.jpg', { headers: HOST })).status).toBe(404);
  });
});

describe('Sicherungen', () => {
  it('behält die letzten 50 und je Tag die letzte', () => {
    const namen: string[] = [];
    for (let tag = 1; tag <= 9; tag++) {
      for (let stunde = 10; stunde < 20; stunde++) namen.push(`stammbaum-2026-01-0${tag}_${stunde}-00-00-000.json`);
    }
    const behalten = zuBehalten(namen);
    // 50 jüngste (Tage 5–9) plus je die letzte der Tage 1–4.
    expect(behalten.size).toBe(54);
    expect(behalten.has('stammbaum-2026-01-01_19-00-00-000.json')).toBe(true);
    expect(behalten.has('stammbaum-2026-01-01_18-00-00-000.json')).toBe(false);
  });

  it('erinnert nach 30 Tagen oder mehr als 50 Änderungen', () => {
    const jetzt = new Date('2026-03-01T12:00:00');
    expect(sicherungFaellig({ letzteSicherung: '2026-02-20T12:00:00', aenderungenSeitSicherung: 3 }, jetzt)).toBe(false);
    expect(sicherungFaellig({ letzteSicherung: '2026-01-20T12:00:00', aenderungenSeitSicherung: 0 }, jetzt)).toBe(true);
    expect(sicherungFaellig({ letzteSicherung: '2026-02-20T12:00:00', aenderungenSeitSicherung: 51 }, jetzt)).toBe(true);
    expect(sicherungFaellig({ letzteSicherung: null, aenderungenSeitSicherung: 0 }, jetzt)).toBe(false);
  });
});

/** Liest ein ZIP über das Inhaltsverzeichnis am Ende zurück und prüft jede Prüfsumme. */
function leseZip(zip: Buffer): Map<string, string> {
  const ende = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const anzahl = zip.readUInt16LE(ende + 10);
  let stelle = zip.readUInt32LE(ende + 16);
  const dateien = new Map<string, string>();
  for (let i = 0; i < anzahl; i++) {
    expect(zip.readUInt32LE(stelle)).toBe(0x02014b50);
    const methode = zip.readUInt16LE(stelle + 10);
    const pruefsumme = zip.readUInt32LE(stelle + 16);
    const gepackt = zip.readUInt32LE(stelle + 20);
    const namensLaenge = zip.readUInt16LE(stelle + 28);
    const kopf = zip.readUInt32LE(stelle + 42);
    const name = zip.toString('utf8', stelle + 46, stelle + 46 + namensLaenge);
    const start = kopf + 30 + zip.readUInt16LE(kopf + 26) + zip.readUInt16LE(kopf + 28);
    const roh = zip.subarray(start, start + gepackt);
    const inhalt = methode === 8 ? inflateRawSync(roh) : roh;
    expect(crc32(inhalt)).toBe(pruefsumme);
    dateien.set(name, inhalt.toString('utf8'));
    stelle += 46 + namensLaenge + zip.readUInt16LE(stelle + 30) + zip.readUInt16LE(stelle + 32);
  }
  return dateien;
}

describe('Sicherung auf die externe Festplatte', () => {
  it('packt Dateien mit Umlauten im Namen, Bilder ungepackt', () => {
    const zip = erstelleZip([
      { name: 'private/daten/notiz-über.txt', inhalt: Buffer.from('Musterdorf '.repeat(100)), geaendert: new Date('2026-03-01T12:00:00') },
      { name: 'private/medien/foto.jpg', inhalt: Buffer.from('kein echtes Bild'), geaendert: new Date('2026-03-01T12:00:00') },
    ]);
    const dateien = leseZip(zip);
    expect(dateien.get('private/daten/notiz-über.txt')).toBe('Musterdorf '.repeat(100));
    expect(dateien.get('private/medien/foto.jpg')).toBe('kein echtes Bild');
    expect(zip.length).toBeLessThan(400);
  });

  it('liefert das Sicherungspaket ohne die abgeleiteten Bilder', async () => {
    await mkdir(join(ordner, 'medien', 'abgeleitet'), { recursive: true });
    await writeFile(join(ordner, 'medien', 'foto.jpg'), 'original');
    await writeFile(join(ordner, 'medien', 'abgeleitet', 'klein.jpg'), 'klein');
    const mitPaket = erstelleApp({ daten: ordner, medien: join(ordner, 'medien'), sicherungen: join(ordner, 'sicherungen'), privat: ordner });
    const antwort = await mitPaket.request('/api/sicherungspaket', { headers: HOST });
    expect(antwort.status).toBe(200);
    expect(antwort.headers.get('content-disposition')).toMatch(/^attachment; filename="familarium-sicherung-\d{4}-\d{2}-\d{2}\.zip"$/);
    const dateien = leseZip(Buffer.from(await antwort.arrayBuffer()));
    expect(dateien.get('private/stammbaum.json')).toBe(demoText);
    expect(dateien.get('private/medien/foto.jpg')).toBe('original');
    expect([...dateien.keys()].some((name) => name.includes('abgeleitet'))).toBe(false);
    // Ohne Ordner `private` gibt es kein Paket.
    expect((await app.request('/api/sicherungspaket', { headers: HOST })).status).toBe(404);
  });

  it('„Sicherung erledigt" setzt Datum und Zähler zurück', async () => {
    const { version, daten } = await laden();
    await speichern({ version, daten: { ...daten, persons: [...daten.persons] } });
    await writeFile(join(ordner, 'einstellungen.json'), '{"letzteSicherung":null,"aenderungenSeitSicherung":7}');
    const ohneJson = await app.request('/api/sicherung/erledigt', { method: 'POST', headers: { ...HOST, 'content-type': 'text/plain' } });
    expect(ohneJson.status).toBe(415);
    const antwort = await app.request('/api/sicherung/erledigt', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{}' });
    const status = (await antwort.json()) as { letzteSicherung: string; aenderungenSeitSicherung: number; sicherungFaellig: boolean };
    expect(status.aenderungenSeitSicherung).toBe(0);
    expect(status.sicherungFaellig).toBe(false);
    expect(Date.now() - new Date(status.letzteSicherung).getTime()).toBeLessThan(60_000);
  });

  it('legt die Verknüpfung über die mitgegebene Funktion an und meldet Fehler', async () => {
    const anlegen = (verknuepfung: () => Promise<string>) =>
      erstelleApp({ daten: ordner, medien: ordner, sicherungen: ordner, verknuepfung }).request('/api/verknuepfung', {
        method: 'POST',
        headers: { ...HOST, 'content-type': 'application/json' },
        body: '{}',
      });
    expect(await (await anlegen(async () => 'Familarium.lnk')).json()).toEqual({ pfad: 'Familarium.lnk' });
    const fehler = await anlegen(async () => Promise.reject(new Error('geht nicht')));
    expect(fehler.status).toBe(500);
    expect(await fehler.json()).toEqual({ fehler: ['geht nicht'] });
  });

  it('legt ohne diese Funktion keine Verknüpfung an', async () => {
    const antwort = await app.request('/api/verknuepfung', { method: 'POST', headers: { ...HOST, 'content-type': 'application/json' }, body: '{}' });
    expect(antwort.status).toBe(501);
  });
});
