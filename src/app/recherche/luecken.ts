// Lücken im Datenbestand finden und als Vorschläge für Forschungsfragen aufbereiten (ohne Oberfläche, testbar).
//
// Reihenfolge der Recherche (Planung):
//   Stufe 1: direkte Ahnenlinie, auch die Herkunft der eingeheirateten Ahninnen,
//   Stufe 2: übrige Lücken im Stammbaum,
//   Stufe 3: Lebensumstände (Beruf, Wohnort …) – nicht automatisch, solche Fragen stellt man von Hand,
//   Stufe 4: vor dem Stammvater.
// Eine Lücke verschwindet aus den Vorschlägen, sobald sie gefüllt ist oder eine Forschungsfrage zu ihr besteht.

import { preferredEventClaim } from '../../domain/dataset.ts';
import type { Partnership } from '../../domain/schema.ts';
import type { Modell } from '../modell.ts';

export type LueckenArt = 'eltern' | 'partner' | 'geburt' | 'tod' | 'heirat';
export type Stufe = 1 | 2 | 4;

export interface Luecke {
  /** Feste Kennung, z. B. „eltern:p-001"; steht in der Forschungsfrage als `gapId`. */
  id: string;
  art: LueckenArt;
  stufe: Stufe;
  personIds: string[];
  frage: string;
  /** Mindestens eine beteiligte Person ist geschützt (ADR 0003): keine externe Recherche. */
  geschuetzt: boolean;
}

export const STUFEN: { stufe: Stufe; titel: string; text: string }[] = [
  { stufe: 1, titel: 'Direkte Ahnenlinie', text: 'Lücken bei deinen Ahnen, auch die Herkunft eingeheirateter Ahninnen.' },
  { stufe: 2, titel: 'Übrige Lücken', text: 'Lücken bei allen anderen Personen im Stammbaum.' },
  { stufe: 4, titel: 'Vor dem Stammvater', text: 'Vorfahren des Stammvaters und der Personen vor ihm.' },
];

const ART_REIHENFOLGE: LueckenArt[] = ['eltern', 'partner', 'geburt', 'tod', 'heirat'];

export function findeLuecken(m: Modell): Luecke[] {
  const { index, dataset } = m;
  const vorgemerkt = new Set(dataset.researchQuestions.map((question) => question.gapId).filter(Boolean));
  const luecken: (Luecke & { rang: number[] })[] = [];

  /** Personen, deren Lücken zählen: im Stammbaum, mit eigenem Kästchen, bestätigt (keine Vorschläge). */
  const zaehlt = (id: string) => {
    const person = index.person(id);
    return !!person && !person.mentioned && person.status === 'accepted' && (m.imBaum(id) || m.kekule.has(id));
  };
  const stufeVon = (id: string): Stufe => ((m.generations.get(id) ?? 1) < 1 ? 4 : m.kekule.has(id) ? 1 : 2);
  /** Sortierung innerhalb einer Stufe: Ahnen nach Ahnennummer, sonst nach Generation und Geburt. */
  const rangVon = (id: string): number[] => {
    const s = m.kurz(id);
    const generation = m.generations.get(id) ?? Number.POSITIVE_INFINITY;
    return [s.kekule[0] ?? Number.POSITIVE_INFINITY, stufeVon(id) === 4 ? -generation : generation, s.birthKey];
  };
  const name = (id: string) => m.kurz(id).name;
  const neu = (art: LueckenArt, schluessel: string, personIds: string[], stufe: Stufe, frage: string, rang: number[]) => {
    const id = `${art}:${schluessel}`;
    if (vorgemerkt.has(id)) return;
    const geschuetzt = personIds.some((personId) => m.kurz(personId).protected);
    luecken.push({ id, art, stufe, personIds, frage, geschuetzt, rang: [...rang, ART_REIHENFOLGE.indexOf(art)] });
  };

  for (const person of dataset.persons) {
    const id = person.id;
    if (!zaehlt(id)) continue;
    const stufe = stufeVon(id);
    const rang = rangVon(id);
    const s = m.kurz(id);

    // Beim Stammvater und bei allen vor ihm gehört die Frage nach den Eltern in Stufe 4.
    if (index.parentLinksOf(id).length === 0) {
      const elternStufe = id === m.lineage.progenitorId ? 4 : stufe;
      const frage = !s.blood && s.sex === 'f' ? `Woher stammte ${name(id)}, wer waren ihre Eltern?` : `Wer waren die Eltern von ${name(id)}?`;
      neu('eltern', id, [id], elternStufe, frage, rang);
    }
    const geburt = preferredEventClaim(person, 'birth') ?? preferredEventClaim(person, 'baptism');
    if (!geburt?.date) neu('geburt', id, [id], stufe, `Wann und wo wurde ${name(id)} geboren?`, rang);
    // Bei geschützten Personen kann ein fehlender Tod heißen, dass sie lebt: dann ist es keine Lücke.
    const tod = preferredEventClaim(person, 'death') ?? preferredEventClaim(person, 'burial');
    if (!tod?.date && !s.protected) neu('tod', id, [id], stufe, `Wann und wo ist ${name(id)} gestorben?`, rang);
  }

  for (const partnership of dataset.partnerships) {
    const bekannt = partnership.partners.filter((id): id is string => !!id && zaehlt(id));
    if (bekannt.length === 0) continue;
    const ahnenKinder = m.childrenOf(partnership).some((kind) => m.kekule.has(kind.id));
    const stufe: Stufe = bekannt.some((id) => stufeVon(id) === 4)
      ? 4
      : ahnenKinder || bekannt.every((id) => m.kekule.has(id))
        ? 1
        : 2;
    const rang = bekannt.map(rangVon).sort(vergleicheRang)[0]!;

    if (bekannt.length === 1 && partnership.partners.includes(null) && m.childrenOf(partnership).length > 0) {
      neu('partner', partnership.id, bekannt, stufe, partnerFrage(m, bekannt[0]!), rang);
    }
    if (bekannt.length === 2 && partnership.kind !== 'union' && !hatHeiratsdatum(m, partnership)) {
      neu('heirat', partnership.id, bekannt, stufe, `Wann und wo haben ${name(bekannt[0]!)} und ${name(bekannt[1]!)} geheiratet?`, rang);
    }
  }

  return luecken
    .sort((a, b) => a.stufe - b.stufe || vergleicheRang(a.rang, b.rang))
    .map(({ rang: _rang, ...luecke }) => luecke);
}

function partnerFrage(m: Modell, id: string): string {
  const s = m.kurz(id);
  const wer = s.sex === 'm' ? 'die Mutter' : s.sex === 'f' ? 'der Vater' : 'der andere Elternteil';
  return `Wer war ${wer} der Kinder von ${s.name}?`;
}

function hatHeiratsdatum(m: Modell, partnership: Partnership): boolean {
  return !!m.marriageClaim(partnership)?.date;
}

function vergleicheRang(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
