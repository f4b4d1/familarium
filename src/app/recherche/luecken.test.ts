// Lücken im Datenbestand, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { Dataset } from '../../domain/schema.ts';
import { angabeHinzufuegen } from '../bearbeiten/aenderungen.ts';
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
    expect(new Set(stufen)).toEqual(new Set([1, 2]));
  });

  it('zählt zur Ahnenlinie nur Lücken, an denen ein Ahne beteiligt ist', () => {
    const ahnenlinie = luecken.filter((luecke) => luecke.stufe === 1);
    for (const luecke of ahnenlinie) {
      const beteiligt = luecke.art === 'partner' || luecke.art === 'heirat' ? m.dataset.partnerships.find((pa) => luecke.id.endsWith(pa.id))! : null;
      const ahne = luecke.personIds.some((id) => m.kekule.has(id)) || !!beteiligt?.children.some((kind) => m.kekule.has(kind.childId));
      expect(ahne).toBe(true);
    }
  });

  it('fragt nach den Eltern des Stammvaters erst in Stufe 4, solange kein Vorschlag offen ist', () => {
    const stammvater = m.lineage.progenitorId;
    // Im Demo-Stammbaum ist ein Vater vorgeschlagen; solange darüber nicht entschieden ist, fehlt nichts.
    expect(luecken.map((luecke) => luecke.id)).not.toContain(`eltern:${stammvater}`);
    const verworfen = structuredClone(basis);
    for (const pa of verworfen.partnerships) {
      for (const kind of pa.children) if (kind.childId === stammvater && kind.status === 'suggested') kind.status = 'rejected';
    }
    const ohne = findeLuecken(erstelleModell(verworfen));
    expect(ohne.find((luecke) => luecke.id === `eltern:${stammvater}`)?.stufe).toBe(4);
    expect(ohne.at(-1)!.stufe).toBe(4);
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
