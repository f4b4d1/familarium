// Anzeige-Modell der App: bereitet einen Datenbestand für Stammbaum, Listen und Steckbrief auf.
// Wird bei jeder Änderung des Datenbestands neu erzeugt (in App.tsx per useMemo).

import {
  acceptedEventClaims,
  birthSurname,
  displayName,
  formatName,
  indexDataset,
  preferredClaim,
  preferredEventClaim,
  type DatasetIndex,
} from '../domain/dataset.ts';
import { formatFuzzyDate, sortKey } from '../domain/dates.ts';
import { computeGenerations, formatGeneration } from '../domain/generations.ts';
import { computeKekuleNumbers } from '../domain/kekule.ts';
import { protectionOf } from '../domain/protection.ts';
import type { Dataset, EventClaim, FuzzyDate, ImageRegion, Lineage, Media, Partnership, Place, Source } from '../domain/schema.ts';

export interface Kurzinfo {
  id: string;
  sex: 'm' | 'f' | 'u';
  name: string;
  given: string;
  surname: string;
  birthSurname?: string;
  born?: string;
  died?: string;
  /** Kurzform für kleine Kästchen: „* um 1560  † vor 1611". */
  years: string;
  occupation?: string;
  generation?: number;
  generationLabel?: string;
  kekule: number[];
  /** Blutlinie: Nachkomme des Stammvaters oder einer seiner Vorfahren (sonst eingeheiratet oder nur erwähnt). */
  blood: boolean;
  /** Alle Namensformen und Orte, für die Suche aufbereitet (klein, ohne Umlaute). */
  searchText: string;
  protected: boolean;
  mentioned: boolean;
  suggested: boolean;
  needsReview: boolean;
  birthKey: number;
}

export interface Kind {
  id: string;
  kind: string;
  suggested: boolean;
}

export interface Modell {
  dataset: Dataset;
  index: DatasetIndex;
  lineage: Lineage;
  probandId: string | null;
  generations: Map<string, number>;
  kekule: Map<string, number[]>;
  /** Nachkommen des Stammvaters (über Kinder erreichbar), ohne Eingeheiratete. */
  descendants: Set<string>;
  kurz(id: string): Kurzinfo;
  place(id?: string): Place | undefined;
  placeName(id?: string): string | undefined;
  source(id: string): Source | undefined;
  claimText(claim: EventClaim | undefined): string | undefined;
  marriageClaim(partnership: Partnership): EventClaim | undefined;
  marriageText(partnership: Partnership): string | undefined;
  /** Kurzform für den Baum: „⚭ 5.2.1611 Musterdorf". */
  marriageShort(partnership: Partnership): string;
  isDivorced(partnership: Partnership): boolean;
  partnershipsSorted(personId: string): Partnership[];
  childrenOf(partnership: Partnership): Kind[];
  parentsOf(personId: string): { father?: string; mother?: string; partnership?: Partnership };
  /** Alle Personen außer verworfenen Vorschlägen, nach Namen sortiert. */
  allePersonen(): Kurzinfo[];
  /** Ob die Person im Stammbaum vorkommt (als Nachkomme, als Partner eines Nachkommen oder als Vorfahr des Stammvaters). */
  imBaum(id: string): boolean;
  /** Foto des Originals dieses Stammes, falls vorhanden. */
  originalMedium?: Media;
  /**
   * Kästchen der Person im Original: die Fundstellen ihrer Namen (meist eines, bei doppelt gezeichneten Personen
   * mehrere). Vermerke an Linien oder in Info-Kästchen zählen nicht dazu.
   */
  regionen(id: string): ImageRegion[];
}

export function erstelleModell(dataset: Dataset): Modell {
  const index = indexDataset(dataset);
  const lineage = dataset.lineages[0];
  if (!lineage) throw new Error('Der Datenbestand hat keinen Stamm.');
  const generations = computeGenerations(index, lineage.id);
  const kekule = dataset.probandId ? computeKekuleNumbers(index, dataset.probandId) : new Map<string, number[]>();
  const places = new Map(dataset.places.map((place) => [place.id, place]));
  const sources = new Map(dataset.sources.map((source) => [source.id, source]));

  const descendants = new Set<string>([lineage.progenitorId]);
  const queue = [lineage.progenitorId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const partnership of index.partnershipsOf(id)) {
      for (const child of partnership.children) {
        if (child.status !== 'rejected' && !descendants.has(child.childId)) {
          descendants.add(child.childId);
          queue.push(child.childId);
        }
      }
    }
  }

  const placeName = (id?: string) => (id ? places.get(id)?.historicalName : undefined);

  const claimText = (claim: EventClaim | undefined): string | undefined => {
    if (!claim) return undefined;
    const parts = [claim.date ? formatFuzzyDate(claim.date) : undefined, placeName(claim.placeId)].filter(Boolean);
    return parts.length > 0 ? parts.join(' in ') : claim.verbatim ? '?' : undefined;
  };

  const cache = new Map<string, Kurzinfo>();
  const kurz = (id: string): Kurzinfo => {
    const cached = cache.get(id);
    if (cached) return cached;
    const person = index.person(id);
    if (!person) throw new Error(`Unbekannte Person ${id}`);
    const name = displayName(person);
    const birth = preferredEventClaim(person, 'birth') ?? preferredEventClaim(person, 'baptism');
    const death = preferredEventClaim(person, 'death') ?? preferredEventClaim(person, 'burial');
    const occupation =
      acceptedEventClaims(person, 'occupation')[0] ?? preferredClaim(person.events.find((e) => e.type === 'occupation')?.claims ?? []);
    const generation = generations.get(id);
    const allClaims = [...person.names, ...person.events.flatMap((event) => event.claims)];
    const result: Kurzinfo = {
      id,
      sex: person.sex,
      name: formatName(name),
      given: name.given ?? 'N. N.',
      surname: name.surname ?? '',
      birthSurname: birthSurname(person),
      born: claimText(birth),
      died: death ? (claimText(death) ?? 'verstorben') : undefined,
      years: [birth?.date ? `* ${yearText(birth.date)}` : '', death?.date ? `† ${yearText(death.date)}` : '']
        .filter(Boolean)
        .join('  '),
      occupation: occupation?.value,
      generation,
      generationLabel: generation === undefined ? undefined : formatGeneration(generation),
      kekule: kekule.get(id) ?? [],
      blood: descendants.has(id) || (generation !== undefined && generation < 1),
      searchText: normalizeSearch(
        [
          ...person.names.flatMap((n) => [n.given, n.surname, n.callName]),
          ...person.events.flatMap((event) => event.claims.map((claim) => placeName(claim.placeId))),
        ]
          .filter(Boolean)
          .join(' '),
      ),
      protected: protectionOf(index, id).protected,
      mentioned: person.mentioned,
      suggested: person.status === 'suggested',
      needsReview: allClaims.some((claim) => claim.needsReview),
      birthKey: birth?.date ? sortKey(birth.date) : Number.POSITIVE_INFINITY,
    };
    cache.set(id, result);
    return result;
  };

  const marriageClaim = (partnership: Partnership) => {
    const event = partnership.events.find((candidate) => candidate.type === 'marriage');
    return event ? preferredClaim(event.claims) : undefined;
  };

  const originalSource = lineage.originalSourceId ? sources.get(lineage.originalSourceId) : undefined;
  const originalMedium = dataset.media.find((media) => media.id === originalSource?.mediaId);
  const regionen = new Map<string, ImageRegion[]>();
  for (const person of dataset.persons) {
    const seen = new Set<string>();
    const list: ImageRegion[] = [];
    for (const claim of person.names) {
      const region = claim.citation.region;
      if (!region || region.mediaId !== originalMedium?.id) continue;
      const key = `${region.x}|${region.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(region);
    }
    if (list.length > 0) regionen.set(person.id, list);
  }

  const modell: Modell = {
    originalMedium,
    regionen: (id) => regionen.get(id) ?? [],
    dataset,
    index,
    lineage,
    probandId: dataset.probandId,
    generations,
    kekule,
    descendants,
    kurz,
    place: (id) => (id ? places.get(id) : undefined),
    placeName,
    source: (id) => sources.get(id),
    claimText,
    marriageClaim,
    /** „⚭ 3.2.1636 in Musterdorf", soweit bekannt. */
    marriageText(partnership) {
      const claim = marriageClaim(partnership);
      if (!claim) return undefined;
      const text = claimText(claim);
      return text ? `⚭ ${text}` : '⚭';
    },
    marriageShort(partnership) {
      const claim = marriageClaim(partnership);
      const parts = [claim?.date ? formatFuzzyDate(claim.date) : undefined, placeName(claim?.placeId)].filter(Boolean);
      return ['⚭', ...parts].join(' ');
    },
    isDivorced: (partnership) => partnership.events.some((event) => event.type === 'divorce'),
    partnershipsSorted(personId) {
      return [...index.partnershipsOf(personId)].sort((a, b) => {
        const da = marriageClaim(a)?.date;
        const db = marriageClaim(b)?.date;
        return (da ? sortKey(da) : Infinity) - (db ? sortKey(db) : Infinity);
      });
    },
    childrenOf(partnership) {
      return partnership.children
        .filter((child) => child.status !== 'rejected')
        .map((child) => ({ id: child.childId, kind: child.kind, suggested: child.status === 'suggested' }))
        .sort((a, b) => kurz(a.id).birthKey - kurz(b.id).birthKey);
    },
    parentsOf(personId) {
      const link = index.parentLinksOf(personId)[0];
      if (!link) return {};
      const [a, b] = link.partnership.partners;
      const aIsMother = (a && index.person(a)?.sex === 'f') || (b && index.person(b)?.sex === 'm');
      return {
        father: (aIsMother ? b : a) ?? undefined,
        mother: (aIsMother ? a : b) ?? undefined,
        partnership: link.partnership,
      };
    },
    imBaum: (id) =>
      descendants.has(id) ||
      (generations.get(id) ?? 1) < 1 ||
      index.partnershipsOf(id).some((partnership) => partnership.partners.some((partner) => !!partner && descendants.has(partner))),
    allePersonen: () => dataset.persons.filter((person) => person.status !== 'rejected').map((person) => kurz(person.id)).sort((a, b) => a.name.localeCompare(b.name, 'de')),
  };
  return modell;
}

/** Für die Suche: klein, ohne Akzente und Umlaut-Punkte, ß als ss („Lüders" findet man mit „luders"). */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/ß/g, 'ss');
}

/** Nur das Jahr eines unscharfen Datums, mit „um", „vor", „nach". */
export function yearText(date: FuzzyDate): string {
  switch (date.kind) {
    case 'exact':
      return String(date.date.year);
    case 'about':
      return `um ${date.date.year}`;
    case 'before':
      return `vor ${date.date.year}`;
    case 'after':
      return `nach ${date.date.year}`;
    case 'between':
      return `${date.from.year}–${date.to.year}`;
  }
}

export const EVENT_LABEL: Record<string, string> = {
  birth: 'Geburt',
  baptism: 'Taufe',
  death: 'Tod',
  burial: 'Begräbnis',
  occupation: 'Beruf / Amt',
  residence: 'Wohnort',
  emigration: 'Auswanderung',
  military: 'Militär',
  note: 'Notiz',
  marriage: 'Heirat',
  divorce: 'Scheidung',
  engagement: 'Verlobung',
  separation: 'Trennung',
};

export const CONFIDENCE_LABEL: Record<string, string> = {
  proven: 'belegt',
  probable: 'wahrscheinlich',
  assumed: 'vermutet',
  unknown: 'unbekannt',
};

export const KIND_LABEL: Record<string, string | undefined> = {
  adopted: 'adoptiert',
  step: 'Stiefkind',
  foster: 'Pflegekind',
};

/** Römische Ordnungszahl für „I. Ehe", „II. Ehe". */
export function ordinal(n: number): string {
  return ['I', 'II', 'III', 'IV', 'V'][n - 1] ?? String(n);
}
