// Änderungen aus den Formularen, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { findBrokenReferences } from '../../domain/dataset.ts';
import { Dataset } from '../../domain/schema.ts';
import {
  AenderungsFehler,
  angabeAendern,
  angabeBevorzugen,
  angabeHinzufuegen,
  angabeLoeschen,
  angabeStatus,
  darfLoeschen,
  elternEintragen,
  geschlechtSetzen,
  kindEntfernen,
  kindHinzufuegen,
  nameHinzufuegen,
  partnerschaftAnlegen,
  personAnlegen,
  personLoeschen,
  type Beleg,
} from './aenderungen.ts';

const basis = Dataset.parse(demo);
const heute = new Date('2026-11-26T12:00:00');
const familienwissen: Beleg = { quelle: { art: 'familienwissen' }, confidence: 'probable' };
const jahr = (year: number) => ({ kind: 'exact' as const, date: { year } });

/** Jeder Zwischenstand muss gültig sein, so wie der Server ihn prüft. */
function gueltig(d: Dataset): Dataset {
  expect(Dataset.safeParse(d).success).toBe(true);
  expect(findBrokenReferences(d)).toEqual([]);
  return d;
}

const p001 = () => basis.persons.find((p) => p.id === 'p-001')!;

describe('Angaben', () => {
  it('fügt eine Angabe mit Familienwissen und neuem Ort hinzu, ohne das Original zu verändern', () => {
    const d = gueltig(angabeHinzufuegen(basis, { person: 'p-001' }, 'occupation', { ...familienwissen, value: 'Müller', ort: 'Musterdorf' }, heute));
    const beruf = d.persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'occupation')!.claims.at(-1)!;
    expect(beruf).toMatchObject({ value: 'Müller', confidence: 'probable', citation: { sourceId: 'src-005', location: 'Eintrag vom 26.11.2026' } });
    expect(d.places.find((place) => place.id === beruf.placeId)?.historicalName).toBe('Musterdorf');
    expect(basis.persons.find((p) => p.id === 'p-001')!.events.some((e) => e.type === 'occupation' && e.claims.some((c) => c.value === 'Müller'))).toBe(false);
  });

  it('findet vorhandene Orte wieder, statt sie doppelt anzulegen', () => {
    const ort = basis.places[0]!;
    const d = angabeHinzufuegen(basis, { person: 'p-001' }, 'residence', { ...familienwissen, ort: ort.historicalName.toUpperCase() }, heute);
    expect(d.places).toHaveLength(basis.places.length);
  });

  it('legt eine neue Quelle an und bevorzugt die eigene Angabe vor der aus dem Original', () => {
    const d = gueltig(
      angabeHinzufuegen(
        basis,
        { person: 'p-001' },
        'birth',
        { quelle: { art: 'neu', kind: 'church-record', title: 'Taufbuch Musterdorf' }, fundstelle: 'S. 12', confidence: 'proven', date: jahr(1601), bevorzugt: true },
        heute,
      ),
    );
    const geburt = d.persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'birth')!;
    expect(geburt.claims).toHaveLength(2);
    expect(geburt.claims.filter((c) => c.preferred).map((c) => c.date)).toEqual([jahr(1601)]);
    expect(d.sources.at(-1)).toMatchObject({ kind: 'church-record', title: 'Taufbuch Musterdorf' });
  });

  it('ändert und löscht nur eigene Angaben, Angaben aus dem Original nur verwerfen', () => {
    const original = p001().events.find((e) => e.type === 'birth')!.claims[0]!.id;
    expect(() => angabeAendern(basis, original, { ...familienwissen, date: jahr(1600) }, heute)).toThrow(AenderungsFehler);
    expect(() => angabeLoeschen(basis, original)).toThrow(AenderungsFehler);

    const verworfen = gueltig(angabeStatus(basis, original, 'rejected'));
    expect(verworfen.persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'birth')!.claims[0]!.status).toBe('rejected');
    expect(angabeStatus(verworfen, original, 'accepted').persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'birth')!.claims[0]!.status).toBe('accepted');

    let d = angabeHinzufuegen(basis, { person: 'p-001' }, 'note', { ...familienwissen, value: 'erster Text' }, heute);
    const eigene = d.persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'note')!.claims.at(-1)!.id;
    d = gueltig(angabeAendern(d, eigene, { ...familienwissen, value: 'zweiter Text', confidence: 'assumed' }, heute));
    expect(d.persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'note')!.claims.at(-1)).toMatchObject({ value: 'zweiter Text', confidence: 'assumed' });
    const vorher = basis.persons.find((p) => p.id === 'p-001')!.events.length;
    d = gueltig(angabeLoeschen(d, eigene));
    expect(d.persons.find((p) => p.id === 'p-001')!.events.length).toBe(vorher);
  });

  it('bevorzugt genau eine Angabe', () => {
    let d = angabeHinzufuegen(basis, { person: 'p-001' }, 'birth', { ...familienwissen, date: jahr(1601), bevorzugt: true }, heute);
    const original = p001().events.find((e) => e.type === 'birth')!.claims[0]!.id;
    d = gueltig(angabeBevorzugen(d, original));
    const claims = d.persons.find((p) => p.id === 'p-001')!.events.find((e) => e.type === 'birth')!.claims;
    expect(claims.filter((c) => c.preferred).map((c) => c.id)).toEqual([original]);
  });

  it('trägt eine Heirat bei einer Partnerschaft ein', () => {
    const pa = basis.partnerships.find((candidate) => !candidate.events.some((e) => e.type === 'divorce'))!;
    const d = gueltig(angabeHinzufuegen(basis, { partnerschaft: pa.id }, 'divorce', { ...familienwissen, date: jahr(1700) }, heute));
    expect(d.partnerships.find((candidate) => candidate.id === pa.id)!.events.some((e) => e.type === 'divorce')).toBe(true);
  });
});

describe('Namen und Geschlecht', () => {
  it('fügt einen Namen hinzu und schützt den letzten gültigen Namen', () => {
    const d = gueltig(nameHinzufuegen(basis, 'p-001', { ...familienwissen, type: 'variant', surname: 'Haverkamp' }, heute));
    expect(d.persons.find((p) => p.id === 'p-001')!.names).toHaveLength(2);
    expect(() => angabeStatus(basis, p001().names[0]!.id, 'rejected')).toThrow(AenderungsFehler);
    expect(() => nameHinzufuegen(basis, 'p-001', { ...familienwissen, type: 'variant' }, heute)).toThrow(AenderungsFehler);
  });

  it('setzt das Geschlecht', () => {
    expect(geschlechtSetzen(basis, 'p-001', 'u').persons.find((p) => p.id === 'p-001')!.sex).toBe('u');
  });
});

describe('Personen und Verwandtschaft', () => {
  it('legt eine Person mit Geburtsname an, verheiratet sie und gibt dem Paar ein Kind', () => {
    const frau = personAnlegen(basis, { given: 'Erika', surname: 'Haferkamp', birthSurname: 'Muster', sex: 'f' }, familienwissen, heute);
    gueltig(frau.daten);
    const erika = frau.daten.persons.find((p) => p.id === frau.id)!;
    expect(erika.names.map((n) => [n.type, n.surname])).toEqual([
      ['birth', 'Muster'],
      ['current', 'Haferkamp'],
    ]);
    expect(new Set(erika.names.map((n) => n.id)).size).toBe(2);

    const ehe = partnerschaftAnlegen(frau.daten, 'p-087', frau.id);
    const kind = personAnlegen(ehe.daten, { given: 'Lena', surname: 'Haferkamp', sex: 'f' }, familienwissen, heute);
    const d = gueltig(kindHinzufuegen(kind.daten, ehe.id, kind.id, 'biological', familienwissen, heute));
    expect(d.partnerships.find((pa) => pa.id === ehe.id)!.children.map((c) => c.childId)).toEqual([kind.id]);
    expect(() => kindHinzufuegen(d, ehe.id, kind.id, 'biological', familienwissen, heute)).toThrow(AenderungsFehler);
    expect(() => partnerschaftAnlegen(d, 'p-087', frau.id)).toThrow(AenderungsFehler);
  });

  it('verhindert zweite leibliche Eltern, erlaubt aber Stiefkinder', () => {
    const kind = basis.partnerships.find((pa) => pa.children.length > 0)!.children[0]!.childId;
    const neu = personAnlegen(basis, { given: 'Otto', surname: 'Muster', sex: 'm' }, familienwissen, heute);
    const ehe = partnerschaftAnlegen(neu.daten, neu.id, null, 'union');
    expect(() => kindHinzufuegen(ehe.daten, ehe.id, kind, 'biological', familienwissen, heute)).toThrow(AenderungsFehler);
    gueltig(kindHinzufuegen(ehe.daten, ehe.id, kind, 'step', familienwissen, heute));
  });

  it('trägt Eltern ein und verwendet ein vorhandenes Paar wieder', () => {
    const vater = personAnlegen(basis, { given: 'Karl', surname: 'Muster', sex: 'm' }, familienwissen, heute);
    const mutter = personAnlegen(vater.daten, { given: 'Grete', surname: 'Muster', sex: 'f' }, familienwissen, heute);
    const kind1 = personAnlegen(mutter.daten, { given: 'Hans', surname: 'Muster', sex: 'm' }, familienwissen, heute);
    const kind2 = personAnlegen(kind1.daten, { given: 'Paul', surname: 'Muster', sex: 'm' }, familienwissen, heute);
    let d = elternEintragen(kind2.daten, kind1.id, vater.id, mutter.id, 'biological', familienwissen, heute);
    d = gueltig(elternEintragen(d, kind2.id, vater.id, mutter.id, 'biological', familienwissen, heute));
    const paare = d.partnerships.filter((pa) => pa.partners.includes(vater.id));
    expect(paare).toHaveLength(1);
    expect(paare[0]!.children.map((c) => c.childId)).toEqual([kind1.id, kind2.id]);
  });

  it('nimmt Kinder aus der Familie: eigene werden gelöscht, aus dem Original verworfen', () => {
    const pa = basis.partnerships.find((candidate) => candidate.children.some((c) => c.citation.sourceId === 'src-001'))!;
    const kind = pa.children.find((c) => c.citation.sourceId === 'src-001')!.childId;
    const d = gueltig(kindEntfernen(basis, pa.id, kind));
    expect(d.partnerships.find((candidate) => candidate.id === pa.id)!.children.find((c) => c.childId === kind)!.status).toBe('rejected');
  });

  it('löscht nur in der App angelegte Personen und räumt die Verweise auf', () => {
    expect(darfLoeschen(basis, 'p-001')).toBe(false);
    expect(() => personLoeschen(basis, 'p-001')).toThrow(AenderungsFehler);
    const neu = personAnlegen(basis, { given: 'Otto', surname: 'Muster', sex: 'm' }, familienwissen, heute);
    const ehe = partnerschaftAnlegen(neu.daten, 'p-087', neu.id);
    expect(darfLoeschen(ehe.daten, neu.id)).toBe(true);
    const d = gueltig(personLoeschen(ehe.daten, neu.id));
    expect(d.persons.some((p) => p.id === neu.id)).toBe(false);
    expect(d.partnerships.some((pa) => pa.id === ehe.id)).toBe(false);
  });
});
