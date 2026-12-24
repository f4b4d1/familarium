// Statistiken mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { Dataset, type FuzzyDate } from '../../domain/schema.ts';
import { erstelleModell } from '../modell.ts';
import { alterText, alterZwischen, berechneStatistik, PLAETZE } from './statistik.ts';

const m = erstelleModell(Dataset.parse(demo));
const s = berechneStatistik(m);
const genau = (year: number, month?: number, day?: number): FuzzyDate => ({ kind: 'exact', date: { year, month, day } });

describe('Alter zwischen zwei Daten', () => {
  it('rechnet taggenau, wenn beide Daten taggenau sind', () => {
    expect(alterZwischen(genau(1700, 5, 10), genau(1770, 5, 9))).toEqual({ jahre: 69, ungefaehr: false });
    expect(alterZwischen(genau(1700, 5, 10), genau(1770, 5, 10))).toEqual({ jahre: 70, ungefaehr: false });
  });

  it('rechnet sonst ungefähr mit Jahren', () => {
    expect(alterZwischen({ kind: 'about', date: { year: 1700 } }, genau(1765, 3, 1))).toEqual({ jahre: 65, ungefaehr: true });
    expect(alterText({ jahre: 65, ungefaehr: true })).toBe('ca. 65 Jahre');
  });

  it('lässt „vor", „nach" und unmögliche Reihenfolgen weg', () => {
    expect(alterZwischen({ kind: 'before', date: { year: 1700 } }, genau(1760))).toBeUndefined();
    expect(alterZwischen(genau(1700), { kind: 'after', date: { year: 1760 } })).toBeUndefined();
    expect(alterZwischen(genau(1760), genau(1700))).toBeUndefined();
  });
});

describe('Statistik', () => {
  it('zählt übernommene Personen, getrennt nach Geschlecht und Herkunft', () => {
    const uebernommen = m.dataset.persons.filter((person) => person.status === 'accepted').length;
    expect(s.personen).toBe(uebernommen);
    expect(s.blutlinie + s.eingeheiratet).toBe(s.personen);
    expect(s.maenner + s.frauen).toBeLessThanOrEqual(s.personen);
  });

  it('zählt Ehen und Verbindungen ohne belegte Heirat zusammen als alle Verbindungen', () => {
    expect(s.ehen).toBeGreaterThan(0);
    expect(s.ehen + s.weitereVerbindungen).toBeLessThanOrEqual(m.dataset.partnerships.length);
  });

  it('sortiert jede Bestenliste richtig und kürzt sie', () => {
    for (const liste of s.bestenlisten) {
      expect(liste.plaetze.length).toBeLessThanOrEqual(PLAETZE);
      const werte = liste.plaetze.map((platz) => platz.wert);
      const aufsteigend = ['heiratsalter', 'frueheste'].includes(liste.id);
      expect(werte).toEqual([...werte].sort((a, b) => (aufsteigend ? a - b : b - a)));
      for (const platz of liste.plaetze) for (const id of platz.personen) expect(m.index.person(id)).toBeDefined();
    }
  });

  it('hat Lebensalter für den Durchschnitt und die Ältesten', () => {
    expect(s.mitLebensalter).toBeGreaterThan(0);
    expect(s.bestenlisten.find((liste) => liste.id === 'aeltester')!.plaetze.length).toBeGreaterThan(0);
  });

  it('zählt Diagramme lückenlos und in der richtigen Reihenfolge', () => {
    const jahre = s.geburten.map((saeule) => Number(saeule.kurz));
    expect(jahre).toEqual(jahre.map((_, i) => jahre[0]! + i * 50));
    expect(s.lebensalter[0]!.lang).toBe('0 bis 9 Jahre');
    expect(s.lebensalter.reduce((summe, saeule) => summe + saeule.anzahl, 0)).toBe(s.mitLebensalter);
    expect(s.jeGeneration.reduce((summe, saeule) => summe + saeule.anzahl, 0)).toBeLessThanOrEqual(s.personen);
  });

  it('kommt mit einem Stammbaum ohne Lebensdaten zurecht', () => {
    const leer = erstelle((daten) => daten.persons.forEach((person) => (person.events = [])));
    expect(leer.lebensalter).toEqual([]);
    expect(leer.geburten).toEqual([]);
    expect(leer.durchschnittsalter).toBeNull();
    expect(leer.durchschnittsalterErwachsene).toBeNull();
  });
});

/** Statistik über eine veränderte Kopie des Demo-Stammbaums. */
function erstelle(aendern: (daten: Dataset) => void) {
  const daten = Dataset.parse(structuredClone(demo));
  aendern(daten);
  return berechneStatistik(erstelleModell(daten));
}

const liste = (statistik: typeof s, id: string) => statistik.bestenlisten.find((eintrag) => eintrag.id === id)!;

/** Setzt das Datum einer Angabe zu Geburt, Tod oder Heirat, die es schon gibt. */
function setze(ereignisse: { type: string; claims: { date?: FuzzyDate }[] }[], typ: string, datum: FuzzyDate) {
  for (const claim of ereignisse.find((ereignis) => ereignis.type === typ)!.claims) claim.date = datum;
}

describe('Bestenlisten', () => {
  // Eine Person mit zwei datierten Ehen und bekannter Geburt.
  const zweimal = m.dataset.persons.find(
    (person) => m.kurz(person.id).born && m.index.partnershipsOf(person.id).filter((p) => m.marriageClaim(p)?.date).length > 1,
  )!;
  const ehenVon = (daten: Dataset) => daten.partnerships.filter((p) => p.partners.includes(zweimal.id));

  it('nennt jede Person bei „Am jüngsten geheiratet" nur einmal, mit der früheren Heirat', () => {
    const statistik = erstelle((daten) => {
      setze(daten.persons.find((person) => person.id === zweimal.id)!.events, 'birth', genau(1600));
      ehenVon(daten).forEach((ehe, i) => setze(ehe.events, 'marriage', genau(1615 + i)));
    });
    const treffer = liste(statistik, 'heiratsalter').plaetze.filter((platz) => platz.personen[0] === zweimal.id);
    expect(treffer.map((platz) => platz.wert)).toEqual([15]);
  });

  it('stellt kaum mögliche Werte getrennt zum Nachprüfen und lässt sie aus dem Durchschnitt', () => {
    const statistik = erstelle((daten) => {
      const person = daten.persons.find((kandidat) => kandidat.id === zweimal.id)!;
      setze(person.events, 'birth', genau(1500));
      setze(person.events, 'death', genau(1700));
      ehenVon(daten).forEach((ehe) => setze(ehe.events, 'marriage', genau(1509)));
    });
    for (const id of ['heiratsalter', 'aeltester']) {
      expect(liste(statistik, id).plaetze.some((platz) => platz.personen[0] === zweimal.id)).toBe(false);
      expect(liste(statistik, id).zuPruefen.map((platz) => platz.personen[0])).toContain(zweimal.id);
    }
    expect(statistik.lebensalter.at(-1)!.kurz.length).toBeLessThan(3);
  });

  it('zählt Stiefkinder weder bei den Kindern noch beim Alter der Eltern', () => {
    const erster = liste(s, 'kinder').plaetze[0]!;
    const id = erster.personen[0]!;
    const ohne = erstelle((daten) => {
      for (const p of daten.partnerships) if (p.partners.includes(id)) p.children.forEach((kind) => (kind.kind = 'step'));
    });
    for (const name of ['kinder', 'vater', 'mutter']) expect(liste(ohne, name).plaetze.some((platz) => platz.personen[0] === id)).toBe(false);
  });

  it('sagt, wie viele weitere den letzten Platz teilen', () => {
    const { plaetze, weitere } = liste(s, 'kinder');
    const zahlen = m.dataset.persons.map((person) => {
      const kinder = m.index.partnershipsOf(person.id).flatMap((p) => m.childrenOf(p));
      return new Set(kinder.filter((k) => !k.suggested && !['step', 'foster'].includes(k.kind)).map((k) => k.id)).size;
    });
    const letzter = plaetze.at(-1)!.wert;
    expect(plaetze[0]!.wert).toBe(Math.max(...zahlen));
    expect(plaetze.filter((platz) => platz.wert === letzter).length + weitere).toBe(zahlen.filter((n) => n === letzter).length);
  });
});

describe('Häufigste', () => {
  it('zählt bei den Familien nur Eingeheiratete', () => {
    const stammname = m.kurz(m.lineage.progenitorId).surname;
    const imStamm = m.dataset.persons.filter((person) => m.kurz(person.id).blood && m.kurz(person.id).surname === stammname).length;
    expect(imStamm).toBeGreaterThan(10);
    expect(s.familiennamen.eintraege.find((eintrag) => eintrag.wert === stammname)?.anzahl ?? 0).toBeLessThan(imStamm);
  });

  it('nennt, wie viele Werte nicht gezeigt werden', () => {
    const namen = new Set(
      m.dataset.persons.filter((p) => p.status === 'accepted' && p.sex === 'm').map((p) => m.kurz(p.id).given).filter((g) => g !== 'N. N.').flatMap((g) => g.split(/\s+/)),
    );
    expect(s.vornamenMaenner.eintraege.length + s.vornamenMaenner.weitere).toBe(namen.size);
  });
});
