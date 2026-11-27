// Ergebnis einer Recherche eintragen, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../demo/demo-stammbaum.json';
import { findBrokenReferences, indexDataset } from '../../src/domain/dataset.ts';
import { isProtected } from '../../src/domain/protection.ts';
import { Dataset } from '../../src/domain/schema.ts';
import { erstelleModell } from '../../src/app/modell.ts';
import { findeVorschlaege } from '../../src/app/recherche/vorschlaege.ts';
import { ergebnisEintragen, ErgebnisFehler, type Ergebnis } from './ergebnis.ts';

const heute = new Date(2026, 10, 27);

/** Demo-Bestand mit einer vorgemerkten Frage zu einer verstorbenen Person (p-071, † 1916). */
function basis(): Dataset {
  const d = Dataset.parse(structuredClone(demo));
  const frage = d.researchQuestions.find((candidate) => candidate.id === 'rq-003')!;
  frage.status = 'queued';
  return d;
}

const elternGefunden: Ergebnis = {
  frageId: 'rq-003',
  status: 'answered',
  notiz: 'Eltern im Taufeintrag genannt.',
  quellen: { kb: { kind: 'church-record', title: 'Kirchenbuch Musterdorf, Taufen 1880–1900 (Demo)', url: 'https://example.org/kb' } },
  versuche: [
    { portal: 'Ortsfamilienbuch (Demo)', query: 'Haferkamp Karl', result: 'nothing' },
    { portal: 'Kirchenbuch Musterdorf (Demo)', query: 'Taufen 1889', url: 'https://example.org/kb/1889', result: 'found', note: 'Taufe Nr. 12' },
  ],
  personen: [
    { ref: 'vater', sex: 'm', given: 'Heinrich', surname: 'Haferkamp', quelle: 'kb', fundstelle: 'Taufen 1889, Nr. 12', confidence: 'probable' },
    { ref: 'mutter', sex: 'f', given: 'Anna', surname: 'Lüders', quelle: 'kb', fundstelle: 'Taufen 1889, Nr. 12', confidence: 'probable' },
  ],
  partnerschaften: [{ ref: 'ehe', partner: ['vater', 'mutter'], kind: 'marriage' }],
  kinder: [{ partnerschaft: 'ehe', kind: 'p-071', art: 'biological', quelle: 'kb', fundstelle: 'Taufen 1889, Nr. 12', confidence: 'probable' }],
  angaben: [
    { ziel: 'p-071', typ: 'baptism', datum: '12.5.1889', ort: 'Musterdorf', quelle: 'kb', fundstelle: 'Taufen 1889, Nr. 12', confidence: 'proven', wortlaut: 'Carl Wilhelm' },
    { ziel: 'vater', typ: 'occupation', wert: 'Tagelöhner', quelle: 'kb', confidence: 'probable' },
  ],
};

describe('Ergebnis eintragen', () => {
  it('trägt Funde nur als Vorschläge ein, mit Frage, Quelle und Suchversuchen', () => {
    const alt = basis();
    const { daten, bericht } = ergebnisEintragen(alt, elternGefunden, heute);
    expect(Dataset.safeParse(daten).success).toBe(true);
    expect(findBrokenReferences(daten)).toEqual([]);
    expect(bericht.length).toBeGreaterThan(0);

    const neue = daten.persons.filter((p) => !alt.persons.some((vorher) => vorher.id === p.id));
    expect(neue).toHaveLength(2);
    expect(neue.every((p) => p.status === 'suggested' && p.id.startsWith('app-p-'))).toBe(true);

    const vorschlaege = findeVorschlaege(erstelleModell(daten)).filter((v) => v.frageIds.includes('rq-003'));
    expect(vorschlaege.filter((v) => v.personId)).toHaveLength(2);
    expect(vorschlaege.some((v) => v.zeilen.some((z) => z.text.startsWith('Taufe')))).toBe(true);
    expect(vorschlaege.flatMap((v) => v.quellen)).toContain('Kirchenbuch Musterdorf, Taufen 1880–1900 (Demo)');

    const frage = daten.researchQuestions.find((candidate) => candidate.id === 'rq-003')!;
    expect(frage.status).toBe('answered');
    expect(frage.attempts).toHaveLength(3);
    expect(frage.attempts.at(-1)).toMatchObject({ date: '2026-11-27', result: 'found', url: 'https://example.org/kb/1889' });
    expect(frage.note).toContain('Taufeintrag');

    // Der alte Bestand bleibt unverändert.
    expect(alt.persons).toHaveLength(Dataset.parse(demo).persons.length);
  });

  it('legt eine Quelle nicht doppelt an', () => {
    const erste = ergebnisEintragen(basis(), { ...elternGefunden, status: 'in-progress' }, heute).daten;
    const zweite = ergebnisEintragen(erste, { frageId: 'rq-003', quellen: elternGefunden.quellen, angaben: [elternGefunden.angaben![0]!] }, heute).daten;
    expect(zweite.sources.length).toBe(erste.sources.length);
  });

  it('verweigert Fragen zu geschützten Personen', () => {
    const d = basis();
    const index = indexDataset(d);
    const geschuetzt = d.persons.find((p) => isProtected(index, p.id, heute))!;
    const frage = d.researchQuestions.find((candidate) => candidate.id === 'rq-003')!;
    frage.personIds = [geschuetzt.id];
    expect(() => ergebnisEintragen(d, { frageId: 'rq-003', versuche: [{ portal: 'X', query: 'Y', result: 'nothing' }] }, heute)).toThrow(/geschützt/);
  });

  it('verweigert Angaben zu einer geschützten Person, auch wenn die Frage frei ist', () => {
    const d = basis();
    const index = indexDataset(d);
    const geschuetzt = d.persons.find((p) => isProtected(index, p.id, heute))!;
    const ergebnis: Ergebnis = { ...elternGefunden, angaben: [{ ...elternGefunden.angaben![0]!, ziel: geschuetzt.id }] };
    expect(() => ergebnisEintragen(d, ergebnis, heute)).toThrow(/geschützt/);
  });

  it('verweigert Fragen, die nicht für Claude vorgemerkt sind', () => {
    expect(() => ergebnisEintragen(Dataset.parse(demo), { ...elternGefunden }, heute)).toThrow(ErgebnisFehler);
  });

  it('verweigert das Original als Quelle eines Fundes', () => {
    const ergebnis: Ergebnis = { frageId: 'rq-003', angaben: [{ ziel: 'p-071', typ: 'burial', ort: 'Musterdorf', quelle: 'src-001', confidence: 'assumed' }] };
    expect(() => ergebnisEintragen(basis(), ergebnis, heute)).toThrow(/Original/);
  });

  it('meldet unbekannte Verweise und unverständliche Daten', () => {
    expect(() => ergebnisEintragen(basis(), { ...elternGefunden, kinder: [{ ...elternGefunden.kinder![0]!, partnerschaft: 'gibtsnicht' }] }, heute)).toThrow(/gibtsnicht/);
    expect(() =>
      ergebnisEintragen(basis(), { ...elternGefunden, angaben: [{ ...elternGefunden.angaben![0]!, datum: 'irgendwann' }] }, heute),
    ).toThrow(/nicht verständlich/);
  });
});
