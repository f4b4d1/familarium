// Vorschläge aus der Recherche bestätigen oder verwerfen, geprüft mit dem erfundenen Demo-Stammbaum.
// Der Demo-Stammbaum enthält einen vorgeschlagenen Vater des Stammvaters (aus Forschungsfrage rq-001).

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { findBrokenReferences } from '../../domain/dataset.ts';
import { Dataset } from '../../domain/schema.ts';
import { AenderungsFehler, vorschlagEntscheiden } from '../bearbeiten/aenderungen.ts';
import { erstelleModell } from '../modell.ts';
import { findeLuecken } from './luecken.ts';
import { findeVorschlaege, type Vorschlag } from './vorschlaege.ts';

const basis = Dataset.parse(demo);
const m = erstelleModell(basis);
const vorschlaege = findeVorschlaege(m);
const stammvater = m.lineage.progenitorId;
const neuePerson = vorschlaege.find((vorschlag) => vorschlag.personId)!;

const entscheide = (vorschlag: Vorschlag, entscheidung: 'accepted' | 'rejected') => {
  const d = vorschlagEntscheiden(basis, { personId: vorschlag.personId, claimIds: vorschlag.zeilen.map((zeile) => zeile.claimId) }, entscheidung);
  expect(Dataset.safeParse(d).success).toBe(true);
  expect(findBrokenReferences(d)).toEqual([]);
  return d;
};

describe('Vorschläge finden', () => {
  it('fasst eine neue Person mit allen ihren vorgeschlagenen Angaben zusammen', () => {
    expect(neuePerson.titel).toMatch(/^Neue Person: .+ – Vater von /);
    expect(neuePerson.personIds).toContain(stammvater);
    expect(neuePerson.frageIds).toEqual(['rq-001']);
    expect(neuePerson.quellen.length).toBeGreaterThan(0);
    expect(neuePerson.zeilen.some((zeile) => zeile.text.startsWith('Tod: '))).toBe(true);
    expect(neuePerson.zeilen.some((zeile) => zeile.text.includes(`ist Kind von`))).toBe(true);
    expect(neuePerson.zeilen.every((zeile) => zeile.sicherheit === 'vermutet')).toBe(true);
  });

  it('nennt jede vorgeschlagene Angabe genau einmal', () => {
    const ids = vorschlaege.flatMap((vorschlag) => vorschlag.zeilen.map((zeile) => zeile.claimId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(vorschlaege.map((vorschlag) => vorschlag.id)).size).toBe(vorschlaege.length);
  });

  it('schlägt für unbestätigte Personen keine Lücken vor', () => {
    expect(findeLuecken(m).some((luecke) => luecke.personIds.includes(neuePerson.personId!))).toBe(false);
  });
});

describe('Vorschläge entscheiden', () => {
  it('übernimmt die neue Person: sie wird Elternteil und Ahne', () => {
    const d = entscheide(neuePerson, 'accepted');
    const nachher = erstelleModell(d);
    expect(nachher.index.person(neuePerson.personId!)!.status).toBe('accepted');
    expect(nachher.kekule.has(neuePerson.personId!)).toBe(true);
    expect(nachher.parentsOf(stammvater).father ?? nachher.parentsOf(stammvater).mother).toBe(neuePerson.personId);
    expect(findeVorschlaege(nachher).map((vorschlag) => vorschlag.id)).not.toContain(neuePerson.id);
  });

  it('verwirft die neue Person: sie verschwindet aus Listen und Stammbaum, bleibt aber gespeichert', () => {
    const d = entscheide(neuePerson, 'rejected');
    const nachher = erstelleModell(d);
    expect(d.persons.find((person) => person.id === neuePerson.personId)!.status).toBe('rejected');
    expect(nachher.allePersonen().map((person) => person.id)).not.toContain(neuePerson.personId);
    expect(nachher.index.parentLinksOf(stammvater)).toEqual([]);
    expect(findeVorschlaege(nachher).map((vorschlag) => vorschlag.id)).not.toContain(neuePerson.id);
  });

  it('entscheidet nicht zweimal über denselben Vorschlag', () => {
    const d = entscheide(neuePerson, 'accepted');
    expect(() => vorschlagEntscheiden(d, { claimIds: [neuePerson.zeilen[0]!.claimId] }, 'rejected')).toThrow(AenderungsFehler);
    expect(() => vorschlagEntscheiden(d, { personId: neuePerson.personId, claimIds: [] }, 'rejected')).toThrow(AenderungsFehler);
  });
});
