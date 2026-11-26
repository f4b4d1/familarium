// Server und Speicher mit dem erfundenen Demo-Stammbaum in einem Wegwerf-Ordner.

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { erstelleApp } from './app.ts';
import { sicherungFaellig } from './einstellungen.ts';
import { zuBehalten } from './speicher.ts';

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
