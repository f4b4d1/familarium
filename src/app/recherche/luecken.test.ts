// Lücken und Forschungsfragen, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { findBrokenReferences } from '../../domain/dataset.ts';
import { Dataset } from '../../domain/schema.ts';
import { AenderungsFehler, angabeHinzufuegen, frageAnlegen } from '../bearbeiten/aenderungen.ts';
import { erstelleModell } from '../modell.ts';
import { findeLuecken } from './luecken.ts';

const basis = Dataset.parse(demo);
const heute = new Date('2026-11-26T12:00:00');
const m = erstelleModell(basis);
const luecken = findeLuecken(m);

describe('Lücken', () => {
  it('findet Lücken mit eindeutiger Kennung', () => {
    expect(luecken.length).toBeGreaterThan(0);
    expect(new Set(luecken.map((luecke) => luecke.id)).size).toBe(luecken.length);
  });

  it('sortiert nach Stufe: erst die Ahnenlinie, zuletzt vor dem Stammvater', () => {
    const stufen = luecken.map((luecke) => luecke.stufe);
    expect(stufen).toEqual([...stufen].sort((a, b) => a - b));
    expect(new Set(stufen)).toEqual(new Set([1, 2, 4]));
  });

  it('zählt zur Ahnenlinie nur Lücken, an denen ein Ahne beteiligt ist', () => {
    const ahnenlinie = luecken.filter((luecke) => luecke.stufe === 1);
    for (const luecke of ahnenlinie) {
      const beteiligt = luecke.art === 'partner' || luecke.art === 'heirat' ? m.dataset.partnerships.find((pa) => luecke.id.endsWith(pa.id))! : null;
      const ahne = luecke.personIds.some((id) => m.kekule.has(id)) || !!beteiligt?.children.some((kind) => m.kekule.has(kind.childId));
      expect(ahne).toBe(true);
    }
  });

  it('fragt nach den Eltern des Stammvaters erst in Stufe 4', () => {
    const stammvater = m.lineage.progenitorId;
    const luecke = luecken.find((candidate) => candidate.id === `eltern:${stammvater}`);
    if (luecke) expect(luecke.stufe).toBe(4);
    expect(luecken.filter((candidate) => candidate.stufe === 4).every((candidate) => candidate.personIds.every((id) => id === stammvater || (m.generations.get(id) ?? 1) < 1))).toBe(true);
  });

  it('nennt bei geschützten Personen keinen fehlenden Tod und kennzeichnet ihre Lücken', () => {
    for (const luecke of luecken) {
      const geschuetzt = luecke.personIds.some((id) => m.kurz(id).protected);
      expect(luecke.geschuetzt).toBe(geschuetzt);
      if (luecke.art === 'tod') expect(geschuetzt).toBe(false);
    }
  });

  it('übergeht nur erwähnte Personen', () => {
    expect(luecken.every((luecke) => luecke.personIds.every((id) => !m.kurz(id).mentioned))).toBe(true);
  });

  it('verschwindet, sobald sie gefüllt ist', () => {
    const luecke = luecken.find((candidate) => candidate.art === 'geburt')!;
    const d = angabeHinzufuegen(
      basis,
      { person: luecke.personIds[0]! },
      'birth',
      { quelle: { art: 'familienwissen' }, confidence: 'probable', date: { kind: 'about', date: { year: 1700 } } },
      heute,
    );
    expect(findeLuecken(erstelleModell(d)).map((candidate) => candidate.id)).not.toContain(luecke.id);
  });
});

describe('Forschungsfragen', () => {
  it('legt eine Frage zu einer Lücke an; die Lücke wird nicht mehr vorgeschlagen', () => {
    const luecke = luecken.find((candidate) => !candidate.geschuetzt)!;
    const { daten, id } = frageAnlegen(basis, { question: luecke.frage, personIds: luecke.personIds, gapId: luecke.id, status: 'queued' }, heute);
    expect(Dataset.safeParse(daten).success).toBe(true);
    expect(findBrokenReferences(daten)).toEqual([]);
    expect(daten.researchQuestions.find((frage) => frage.id === id)).toMatchObject({
      origin: 'gap',
      gapId: luecke.id,
      status: 'queued',
      createdAt: '2026-11-26',
      attempts: [],
    });
    expect(findeLuecken(erstelleModell(daten)).map((candidate) => candidate.id)).not.toContain(luecke.id);
    expect(() => frageAnlegen(daten, { question: luecke.frage, personIds: luecke.personIds, gapId: luecke.id, status: 'queued' }, heute)).toThrow(
      AenderungsFehler,
    );
    expect(basis.researchQuestions).toHaveLength(demo.researchQuestions.length);
  });

  it('nimmt als Datum den Tag nach der Uhr des Rechners, auch kurz nach Mitternacht', () => {
    const { daten } = frageAnlegen(basis, { question: 'Wer?', personIds: [], status: 'open' }, new Date(2026, 10, 27, 0, 30));
    expect(daten.researchQuestions.at(-1)!.createdAt).toBe('2026-11-27');
  });

  it('legt eigene Fragen an, auch ohne Person, und verlangt einen Text', () => {
    const { daten } = frageAnlegen(basis, { question: '  Wo lag die Mühle in Musterdorf?  ', personIds: [], status: 'open' }, heute);
    expect(daten.researchQuestions.at(-1)).toMatchObject({ question: 'Wo lag die Mühle in Musterdorf?', origin: 'manual', status: 'open' });
    expect(daten.researchQuestions.at(-1)).not.toHaveProperty('gapId');
    expect(() => frageAnlegen(basis, { question: ' ', personIds: [], status: 'open' }, heute)).toThrow(AenderungsFehler);
    expect(() => frageAnlegen(basis, { question: 'Wer?', personIds: ['gibt-es-nicht'], status: 'open' }, heute)).toThrow(AenderungsFehler);
  });
});
