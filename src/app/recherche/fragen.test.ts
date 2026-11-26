// Forschungsfragen und Suchversuche, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { findBrokenReferences } from '../../domain/dataset.ts';
import { Dataset } from '../../domain/schema.ts';
import {
  AenderungsFehler,
  darfFrageLoeschen,
  frageAendern,
  frageAnlegen,
  frageLoeschen,
  frageStatusSetzen,
  suchversuchHinzufuegen,
  suchversuchLoeschen,
} from '../bearbeiten/aenderungen.ts';
import { erstelleModell } from '../modell.ts';
import { findeLuecken } from './luecken.ts';

const basis = Dataset.parse(demo);
const heute = new Date('2026-11-26T12:00:00');
const m = erstelleModell(basis);
const frei = m.allePersonen().find((person) => !person.protected && !person.mentioned)!.id;
const geschuetzt = m.allePersonen().find((person) => person.protected)!.id;

/** Jeder Zwischenstand muss gültig sein, so wie der Server ihn prüft. */
function gueltig(d: Dataset): Dataset {
  expect(Dataset.safeParse(d).success).toBe(true);
  expect(findBrokenReferences(d)).toEqual([]);
  return d;
}

const neueFrage = (personIds: string[], d = basis) => {
  const { daten, id } = frageAnlegen(d, { question: 'Wer?', personIds }, heute);
  return { daten: gueltig(daten), id, frage: () => daten.researchQuestions.find((candidate) => candidate.id === id)! };
};

describe('Forschungsfragen anlegen', () => {
  it('macht aus einer Lücke eine vorgemerkte Frage; die Lücke wird nicht mehr vorgeschlagen', () => {
    const luecke = findeLuecken(m).find((candidate) => !candidate.geschuetzt)!;
    const { daten, id } = frageAnlegen(basis, { question: luecke.frage, personIds: luecke.personIds, gapId: luecke.id }, heute);
    expect(gueltig(daten).researchQuestions.find((frage) => frage.id === id)).toMatchObject({
      origin: 'gap',
      gapId: luecke.id,
      status: 'queued',
      createdAt: '2026-11-26',
      attempts: [],
    });
    expect(findeLuecken(erstelleModell(daten)).map((candidate) => candidate.id)).not.toContain(luecke.id);
    expect(() => frageAnlegen(daten, { question: luecke.frage, personIds: luecke.personIds, gapId: luecke.id }, heute)).toThrow(AenderungsFehler);
    expect(basis.researchQuestions).toHaveLength(demo.researchQuestions.length);
  });

  it('lässt Fragen zu geschützten Personen offen, statt sie für Claude vorzumerken', () => {
    expect(neueFrage([frei]).frage().status).toBe('queued');
    expect(neueFrage([frei, geschuetzt]).frage().status).toBe('open');
  });

  it('legt eigene Fragen an, auch ohne Person, und verlangt einen Text', () => {
    const { daten } = frageAnlegen(basis, { question: '  Wo lag die Mühle in Musterdorf?  ', personIds: [], note: ' ' }, heute);
    expect(daten.researchQuestions.at(-1)).toMatchObject({ question: 'Wo lag die Mühle in Musterdorf?', origin: 'manual', status: 'queued' });
    expect(daten.researchQuestions.at(-1)).not.toHaveProperty('gapId');
    expect(daten.researchQuestions.at(-1)).not.toHaveProperty('note');
    expect(() => frageAnlegen(basis, { question: ' ', personIds: [] }, heute)).toThrow(AenderungsFehler);
    expect(() => frageAnlegen(basis, { question: 'Wer?', personIds: ['gibt-es-nicht'] }, heute)).toThrow(AenderungsFehler);
  });

  it('nimmt als Datum den Tag nach der Uhr des Rechners, auch kurz nach Mitternacht', () => {
    const { daten } = frageAnlegen(basis, { question: 'Wer?', personIds: [] }, new Date(2026, 10, 27, 0, 30));
    expect(daten.researchQuestions.at(-1)!.createdAt).toBe('2026-11-27');
  });
});

describe('Forschungsfragen bearbeiten', () => {
  it('ändert Text, Personen und Notiz; eine geschützte Person holt die Frage von Claude zurück', () => {
    const { daten, id } = neueFrage([frei]);
    const geaendert = gueltig(frageAendern(daten, id, { question: 'Wann?', personIds: [frei, geschuetzt], note: 'laut Tante' }, heute));
    expect(geaendert.researchQuestions.find((frage) => frage.id === id)).toMatchObject({
      question: 'Wann?',
      personIds: [frei, geschuetzt],
      note: 'laut Tante',
      status: 'open',
    });
    const ohneNotiz = frageAendern(geaendert, id, { question: 'Wann?', personIds: [], note: '' }, heute);
    expect(ohneNotiz.researchQuestions.find((frage) => frage.id === id)).not.toHaveProperty('note');
  });

  it('setzt den Status, aber nie „vorgemerkt“ oder „in Arbeit“ bei geschützten Personen', () => {
    const { daten, id } = neueFrage([geschuetzt]);
    expect(frageStatusSetzen(daten, id, 'answered', heute).researchQuestions.find((frage) => frage.id === id)!.status).toBe('answered');
    expect(() => frageStatusSetzen(daten, id, 'queued', heute)).toThrow(AenderungsFehler);
    expect(() => frageStatusSetzen(daten, id, 'in-progress', heute)).toThrow(AenderungsFehler);
  });

  it('löscht eine Frage, aber nicht, wenn Angaben aus ihr stammen', () => {
    const { daten, id } = neueFrage([frei]);
    expect(gueltig(frageLoeschen(daten, id)).researchQuestions.map((frage) => frage.id)).not.toContain(id);
    expect(darfFrageLoeschen(basis, 'rq-001')).toBe(false);
    expect(() => frageLoeschen(basis, 'rq-001')).toThrow(AenderungsFehler);
  });
});

describe('Suchversuche', () => {
  it('trägt einen Suchversuch ein und löscht ihn wieder', () => {
    const { daten, id } = neueFrage([frei]);
    const mit = gueltig(
      suchversuchHinzufuegen(daten, id, { portal: ' Kirchenbuch Musterdorf ', query: 'Lüders 1700–1720', result: 'nothing', url: '', note: 'Lücke 1712' }, heute),
    );
    const versuch = mit.researchQuestions.find((frage) => frage.id === id)!.attempts[0]!;
    expect(versuch).toMatchObject({ date: '2026-11-26', portal: 'Kirchenbuch Musterdorf', query: 'Lüders 1700–1720', result: 'nothing', note: 'Lücke 1712' });
    expect(versuch).not.toHaveProperty('url');
    expect(versuch.id).toMatch(/^app-sv-\d{4}$/);
    expect(mit.researchQuestions.find((frage) => frage.id === id)!.attempts).toHaveLength(1);
    expect(suchversuchLoeschen(mit, id, versuch.id).researchQuestions.find((frage) => frage.id === id)!.attempts).toEqual([]);
  });

  it('verlangt Ort und Suchbegriffe und ein gültiges Datum', () => {
    const { daten, id } = neueFrage([frei]);
    expect(() => suchversuchHinzufuegen(daten, id, { portal: '', query: 'x', result: 'nothing' }, heute)).toThrow(AenderungsFehler);
    expect(() => suchversuchHinzufuegen(daten, id, { portal: 'x', query: ' ', result: 'nothing' }, heute)).toThrow(AenderungsFehler);
    expect(() => suchversuchHinzufuegen(daten, id, { portal: 'x', query: 'y', result: 'nothing', date: '27.11.2026' }, heute)).toThrow(AenderungsFehler);
    expect(suchversuchHinzufuegen(daten, id, { portal: 'x', query: 'y', result: 'found', date: '2026-11-01' }, heute).researchQuestions.find((frage) => frage.id === id)!.attempts[0]!.date).toBe('2026-11-01');
  });
});
