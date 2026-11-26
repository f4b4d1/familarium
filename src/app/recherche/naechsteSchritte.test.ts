// Portal-Links und Archivanfrage nach erfolgloser Suche, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { preferredEventClaim } from '../../domain/dataset.ts';
import { latestBirthYear } from '../../domain/protection.ts';
import { Dataset, type ResearchQuestion } from '../../domain/schema.ts';
import { erstelleModell } from '../modell.ts';
import { archivanfrage, portalLinks } from './naechsteSchritte.ts';

const m = erstelleModell(Dataset.parse(demo));
const personen = m.allePersonen().filter((person) => !person.mentioned);
const geburtsort = (id: string) => preferredEventClaim(m.index.person(id)!, 'birth')?.placeId;
const alt = personen.find((person) => !person.protected && (latestBirthYear(m.index, person.id) ?? 9999) < 1800 && geburtsort(person.id))!;
const jung = personen.find((person) => !person.protected && (latestBirthYear(m.index, person.id) ?? 0) >= 1880)!;
const geschuetzt = personen.find((person) => person.protected)!;
const frage = (personId: string): ResearchQuestion => ({
  id: 'q-test',
  question: 'Wer waren die Eltern?',
  personIds: [personId],
  origin: 'manual',
  status: 'unsuccessful',
  createdAt: '2026-11-27',
  attempts: [
    { id: 'sv-a', date: '2026-11-27', portal: 'Kirchenbuch Musterdorf', query: 'Taufen', result: 'nothing' },
    { id: 'sv-b', date: '2026-11-27', portal: 'Kirchenbuch Musterdorf', query: 'Trauungen', result: 'nothing' },
  ],
});

describe('Portal-Links', () => {
  it('füllt die Suche bei FamilySearch mit Name und Geburtsjahr ± 5', () => {
    const fs = new URL(portalLinks(m, alt.id).find((link) => link.name === 'FamilySearch')!.url);
    const jahr = latestBirthYear(m.index, alt.id)!;
    expect(fs.searchParams.get('q.surname')).toBe(alt.birthSurname ?? alt.surname);
    expect(fs.searchParams.get('q.birthLikeDate.from')).toBe(String(jahr - 5));
    expect(fs.searchParams.get('q.birthLikeDate.to')).toBe(String(jahr + 5));
  });

  it('bietet Matricula nur mit bekanntem Geburtsort an', () => {
    expect(portalLinks(m, alt.id).map((link) => link.name)).toContain('Matricula');
    const ohneOrt = personen.find((person) => !person.protected && !geburtsort(person.id));
    if (ohneOrt) expect(portalLinks(m, ohneOrt.id).map((link) => link.name)).not.toContain('Matricula');
  });

  it('gibt für geschützte Personen keine Links und keine Anfrage', () => {
    expect(portalLinks(m, geschuetzt.id)).toEqual([]);
    expect(archivanfrage(m, frage(geschuetzt.id), geschuetzt.id)).toBeUndefined();
  });
});

describe('Archivanfrage', () => {
  it('nennt Person, Frage und bisherige Suchorte (jeden einmal)', () => {
    const { text } = archivanfrage(m, frage(alt.id), alt.id)!;
    expect(text).toContain(`Betreff: Anfrage zu ${alt.name}`);
    expect(text).toContain('Meine Frage: Wer waren die Eltern?');
    expect(text).toContain('gesucht in: Kirchenbuch Musterdorf.');
    expect(text).toContain('[Dein Name]');
  });

  it('empfiehlt vor 1874 das Kirchenbuch, danach das Standesamt', () => {
    expect(archivanfrage(m, frage(alt.id), alt.id)!.empfaenger).toMatch(/^Kirchenbuch/);
    expect(archivanfrage(m, frage(jung.id), jung.id)!.empfaenger).toMatch(/^Standesamt/);
  });
});
