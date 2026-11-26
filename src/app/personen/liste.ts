// Personenliste: filtern und sortieren (ohne Oberfläche, damit es sich testen lässt).

import { normalizeSearch, type Kurzinfo } from '../modell.ts';

export type Gruppe = 'alle' | 'blutlinie' | 'eingeheiratet' | 'ahnen';
export type Sortierung = 'name' | 'geburt' | 'generation' | 'ahnennummer';

export interface Filter {
  suche: string;
  gruppe: Gruppe;
  /** Generation als Zahl, `null` = alle. */
  generation: number | null;
}

export function filtere(personen: readonly Kurzinfo[], filter: Filter): Kurzinfo[] {
  // Jedes Suchwort muss vorkommen, in Namen, Orten oder Lebensdaten (z. B. „anna 1683").
  const woerter = normalizeSearch(filter.suche).split(/\s+/).filter(Boolean);
  return personen.filter((person) => {
    if (filter.gruppe === 'ahnen' && person.kekule.length === 0) return false;
    if (filter.gruppe === 'blutlinie' && !person.blood) return false;
    if (filter.gruppe === 'eingeheiratet' && person.blood) return false;
    if (filter.generation !== null && person.generation !== filter.generation) return false;
    if (woerter.length === 0) return true;
    const text = `${person.searchText} ${normalizeSearch(`${person.born ?? ''} ${person.died ?? ''}`)}`;
    return woerter.every((wort) => text.includes(wort));
  });
}

const unbekanntZuletzt = (a: number | undefined, b: number | undefined) =>
  (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY) || 0;

export function sortiere(personen: readonly Kurzinfo[], nach: Sortierung): Kurzinfo[] {
  const byName = (a: Kurzinfo, b: Kurzinfo) => a.surname.localeCompare(b.surname, 'de') || a.given.localeCompare(b.given, 'de');
  const vergleich: Record<Sortierung, (a: Kurzinfo, b: Kurzinfo) => number> = {
    name: byName,
    geburt: (a, b) => (a.birthKey === b.birthKey ? 0 : a.birthKey < b.birthKey ? -1 : 1) || byName(a, b),
    generation: (a, b) => unbekanntZuletzt(a.generation, b.generation) || (a.birthKey < b.birthKey ? -1 : a.birthKey > b.birthKey ? 1 : 0) || byName(a, b),
    ahnennummer: (a, b) => unbekanntZuletzt(a.kekule[0], b.kekule[0]) || byName(a, b),
  };
  return [...personen].sort(vergleich[nach]);
}
