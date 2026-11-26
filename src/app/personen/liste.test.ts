// Personenliste mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { Dataset } from '../../domain/schema.ts';
import { erstelleModell } from '../modell.ts';
import { filtere, sortiere, type Filter } from './liste.ts';

const m = erstelleModell(Dataset.parse(demo));
const alle = m.allePersonen();
const ohneFilter: Filter = { suche: '', gruppe: 'alle', generation: null };

describe('Personenliste', () => {
  it('zeigt ohne Filter alle Personen', () => {
    expect(filtere(alle, ohneFilter)).toHaveLength(m.dataset.persons.length);
  });

  it('findet Namen auch ohne Umlaute und in beliebiger Groß-/Kleinschreibung', () => {
    const treffer = filtere(alle, { ...ohneFilter, suche: 'LUDERS' });
    expect(treffer.length).toBeGreaterThan(0);
    expect(treffer.every((person) => person.searchText.includes('luders'))).toBe(true);
  });

  it('verlangt jedes Suchwort, auch Orte und Jahre', () => {
    const person = alle.find((candidate) => candidate.born?.match(/\d{4}/) && candidate.searchText.includes('eschenbruck'))!;
    const jahr = person.born!.match(/\d{4}/)![0];
    const treffer = filtere(alle, { ...ohneFilter, suche: `${person.given.split(' ')[0]} eschenbrück ${jahr}` });
    expect(treffer.map((candidate) => candidate.id)).toContain(person.id);
    expect(filtere(alle, { ...ohneFilter, suche: `${person.given} gibtesnicht` })).toHaveLength(0);
  });

  it('trennt Blutlinie und Eingeheiratete vollständig', () => {
    const blut = filtere(alle, { ...ohneFilter, gruppe: 'blutlinie' });
    const ein = filtere(alle, { ...ohneFilter, gruppe: 'eingeheiratet' });
    expect(blut.length + ein.length).toBe(alle.length);
    expect(blut.every((person) => m.descendants.has(person.id) || (person.generation ?? 1) < 1)).toBe(true);
  });

  it('zeigt als Ahnen genau die Personen mit Ahnennummer, sortiert ab dem Probanden', () => {
    const ahnen = sortiere(filtere(alle, { ...ohneFilter, gruppe: 'ahnen' }), 'ahnennummer');
    expect(ahnen).toHaveLength(m.kekule.size);
    expect(ahnen[0]!.id).toBe(m.probandId);
    const nummern = ahnen.map((person) => person.kekule[0]!);
    expect(nummern).toEqual([...nummern].sort((a, b) => a - b));
  });

  it('filtert nach Generation und sortiert Unbekanntes ans Ende', () => {
    const zweite = filtere(alle, { ...ohneFilter, generation: 2 });
    expect(zweite.length).toBeGreaterThan(0);
    expect(zweite.every((person) => person.generation === 2)).toBe(true);
    const nachGeburt = sortiere(alle, 'geburt');
    const ersteOhne = nachGeburt.findIndex((person) => person.birthKey === Number.POSITIVE_INFINITY);
    if (ersteOhne >= 0) expect(nachGeburt.slice(ersteOhne).every((person) => person.birthKey === Number.POSITIVE_INFINITY)).toBe(true);
  });
});
