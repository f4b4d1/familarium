// Statistiken über den Datenbestand: Kennzahlen und Bestenlisten (ohne Oberfläche, damit es sich testen lässt).
// Gezählt werden nur übernommene Personen und Kinder; Vorschläge aus der Recherche erst nach dem Bestätigen.

import { acceptedEventClaims, preferredEventClaim } from '../../domain/dataset.ts';
import { approximateYear, formatFuzzyDate } from '../../domain/dates.ts';
import { formatGeneration } from '../../domain/generations.ts';
import type { FuzzyDate, Partnership, Person } from '../../domain/schema.ts';
import type { Modell } from '../modell.ts';

/** So viele Einträge zeigt eine Bestenliste höchstens. */
export const PLAETZE = 5;

/** Länge der Zeitabschnitte im Diagramm der Geburten. */
const ABSCHNITT_JAHRE = 50;
/** Ab diesem Alter gilt jemand als erwachsen (für den zweiten Durchschnitt beim Lebensalter). */
const ERWACHSEN = 18;

/** Grenzen, ab denen ein Wert als auffällig gilt (meist ein Lese- oder Eingabefehler). */
const GRENZEN = { heiratMindestens: 14, lebensalterHoechstens: 105, vaterHoechstens: 75, mutterHoechstens: 52 };

export interface Alter {
  jahre: number;
  /** Mindestens ein Datum ist nicht taggenau: Das Alter kann um ein Jahr (oder mehr) abweichen. */
  ungefaehr: boolean;
}

/** Ein Platz in einer Bestenliste: eine oder zwei Personen (bei Ehen) und der Wert dazu. */
export interface Platz {
  personen: string[];
  wert: number;
  text: string;
  /** Zusatz in kleiner Schrift, z. B. „1611–1683". */
  hinweis?: string;
  /** Der Wert ist kaum möglich (z. B. Heirat mit 9 Jahren): Daten oder Lesung prüfen. */
  auffaellig?: boolean;
}

export interface Bestenliste {
  id: string;
  titel: string;
  erklaerung: string;
  plaetze: Platz[];
  /** Wie viele weitere denselben Wert haben wie der letzte gezeigte Platz. */
  weitere: number;
  /** Kaum mögliche Werte: Sie stehen nicht in der Liste, sondern darunter zum Nachprüfen. */
  zuPruefen: Platz[];
}

export interface Haeufigkeit {
  wert: string;
  anzahl: number;
}

export interface Haeufigste {
  eintraege: Haeufigkeit[];
  /** Verschiedene Werte, die nicht gezeigt werden. */
  weitere: number;
}

/** Eine Säule in einem Diagramm. */
export interface Saeule {
  /** Beschriftung unter der Säule, z. B. „1850". */
  kurz: string;
  /** Ausgeschrieben, z. B. „1850 bis 1899". */
  lang: string;
  anzahl: number;
}

export interface Statistik {
  personen: number;
  maenner: number;
  frauen: number;
  geschlechtUnbekannt: number;
  blutlinie: number;
  eingeheiratet: number;
  vorschlaege: number;
  ehen: number;
  /** Verbindungen, bei denen keine Ehe belegt ist. */
  weitereVerbindungen: number;
  generationen: { erste: string; letzte: string; anzahl: number } | null;
  ahnen: number;
  orte: number;
  quellen: number;
  zeitspanne: { von: number; bis: number } | null;
  durchschnittsalter: number | null;
  /** Durchschnitt nur derer, die erwachsen wurden; viele Kinder starben früher jung. */
  durchschnittsalterErwachsene: number | null;
  /** Wie viele Lebensalter in den Durchschnitt eingehen. */
  mitLebensalter: number;
  durchschnittKinderJePaar: number | null;
  bestenlisten: Bestenliste[];
  vornamenMaenner: Haeufigste;
  vornamenFrauen: Haeufigste;
  /** Geburtsnamen der Eingeheirateten; der Name des Stammes selbst würde alles andere verdecken. */
  familiennamen: Haeufigste;
  orteHaeufig: Haeufigste;
  berufe: Haeufigste;
  geburten: Saeule[];
  lebensalter: Saeule[];
  jeGeneration: Saeule[];
}

/**
 * Alter zwischen zwei unscharfen Daten in vollen Jahren. `undefined`, wenn ein Datum nur „vor …" oder „nach …"
 * sagt oder das Ergebnis unmöglich wäre (Tod vor Geburt).
 */
export function alterZwischen(von: FuzzyDate, bis: FuzzyDate): Alter | undefined {
  if (['before', 'after'].includes(von.kind) || ['before', 'after'].includes(bis.kind)) return undefined;
  if (von.kind === 'exact' && bis.kind === 'exact' && von.date.day && bis.date.day && von.date.month && bis.date.month) {
    const a = von.date;
    const b = bis.date;
    const vorGeburtstag = b.month! < a.month! || (b.month === a.month && b.day! < a.day!);
    const jahre = b.year - a.year - (vorGeburtstag ? 1 : 0);
    return jahre < 0 ? undefined : { jahre, ungefaehr: false };
  }
  const jahre = approximateYear(bis) - approximateYear(von);
  return jahre < 0 ? undefined : { jahre, ungefaehr: true };
}

export function alterText(alter: Alter): string {
  const jahre = `${alter.jahre} ${alter.jahre === 1 ? 'Jahr' : 'Jahre'}`;
  return alter.ungefaehr ? `ca. ${jahre}` : jahre;
}

function geburt(person: Person): FuzzyDate | undefined {
  return (preferredEventClaim(person, 'birth') ?? preferredEventClaim(person, 'baptism'))?.date;
}

function tod(person: Person): FuzzyDate | undefined {
  return (preferredEventClaim(person, 'death') ?? preferredEventClaim(person, 'burial'))?.date;
}

/** Baut eine Bestenliste: die ersten Plätze, bei gleichem Wert nach Name; kaum mögliche Werte getrennt. */
function bestenliste(m: Modell, kopf: Pick<Bestenliste, 'id' | 'titel' | 'erklaerung'>, alle: Platz[], absteigend = true): Bestenliste {
  const name = (platz: Platz) => m.kurz(platz.personen[0]!).name;
  const sortiert = [...alle].sort((a, b) => (absteigend ? b.wert - a.wert : a.wert - b.wert) || name(a).localeCompare(name(b), 'de'));
  const glaubhaft = sortiert.filter((platz) => !platz.auffaellig);
  const plaetze = glaubhaft.slice(0, PLAETZE);
  const letzter = plaetze.at(-1)?.wert;
  return {
    ...kopf,
    plaetze,
    weitere: glaubhaft.slice(PLAETZE).filter((platz) => platz.wert === letzter).length,
    zuPruefen: sortiert.filter((platz) => platz.auffaellig),
  };
}

/** Behält je Person nur den besten Platz (z. B. bei mehreren Ehen die jüngste Heirat). */
function jePerson(plaetze: Platz[], besser: (a: Platz, b: Platz) => boolean): Platz[] {
  const beste = new Map<string, Platz>();
  for (const platz of plaetze) {
    const bisher = beste.get(platz.personen[0]!);
    if (!bisher || besser(platz, bisher)) beste.set(platz.personen[0]!, platz);
  }
  return [...beste.values()];
}

/** Die häufigsten Werte. Was nur einmal vorkommt, fällt weg, solange es genug häufigere gibt. */
function zaehle(werte: Iterable<string>, hoechstens = 8): Haeufigste {
  const zaehler = new Map<string, number>();
  for (const wert of werte) zaehler.set(wert, (zaehler.get(wert) ?? 0) + 1);
  const alle = [...zaehler].map(([wert, anzahl]) => ({ wert, anzahl })).sort((a, b) => b.anzahl - a.anzahl || a.wert.localeCompare(b.wert, 'de'));
  const mehrfach = alle.filter((eintrag) => eintrag.anzahl > 1);
  const eintraege = (mehrfach.length >= 3 ? mehrfach : alle).slice(0, hoechstens);
  return { eintraege, weitere: alle.length - eintraege.length };
}

/** Zählt Zahlen in gleich breite Abschnitte (ab dem kleinsten Wert oder ab `ab`); leere bleiben als 0 sichtbar. */
function abschnitte(werte: number[], breite: number, text: (von: number) => Pick<Saeule, 'kurz' | 'lang'>, ab = Infinity): Saeule[] {
  if (werte.length === 0) return [];
  const nummern = werte.map((wert) => Math.floor(wert / breite));
  const erste = Math.min(...nummern, Math.floor(ab / breite));
  return Array.from({ length: Math.max(...nummern) - erste + 1 }, (_, i) => ({
    ...text((erste + i) * breite),
    anzahl: nummern.filter((nummer) => nummer === erste + i).length,
  }));
}

const durchschnitt = (werte: number[]) => (werte.length > 0 ? werte.reduce((a, b) => a + b, 0) / werte.length : null);

const anzahlText = (n: number, einzahl: string, mehrzahl: string) => `${n} ${n === 1 ? einzahl : mehrzahl}`;

export function berechneStatistik(m: Modell): Statistik {
  const personen = m.dataset.persons.filter((person) => person.status === 'accepted');
  const gezaehlt = new Set(personen.map((person) => person.id));
  const kurz = personen.map((person) => m.kurz(person.id));
  // Partnerschaften, in denen mindestens ein Partner zählt (sonst gehören sie zu verworfenen Vorschlägen).
  const partnerschaften = m.dataset.partnerships.filter((p) => p.partners.some((id) => !!id && gezaehlt.has(id)));
  // Stief- und Pflegekinder zählen nicht als eigene Kinder; beim Alter der Eltern zählen auch adoptierte nicht.
  const kinderVon = (partnerschaft: Partnership, nurLeibliche = false) =>
    m
      .childrenOf(partnerschaft)
      .filter((kind) => !kind.suggested && gezaehlt.has(kind.id) && ['biological', 'unknown', ...(nurLeibliche ? [] : ['adopted'])].includes(kind.kind))
      .map((kind) => kind.id);

  const lebensdaten = (id: string) => m.kurz(id).years || undefined;

  // ── Lebensalter ──
  const lebensalter = new Map<string, Alter>();
  for (const person of personen) {
    const g = geburt(person);
    const t = tod(person);
    const alter = g && t ? alterZwischen(g, t) : undefined;
    if (alter) lebensalter.set(person.id, alter);
  }

  // ── Kinder und Ehen je Person ──
  const kinder = new Map<string, Set<string>>();
  const ehenJePerson = new Map<string, number>();
  for (const partnerschaft of partnerschaften) {
    const ids = kinderVon(partnerschaft);
    for (const partner of partnerschaft.partners) {
      if (!partner || !gezaehlt.has(partner)) continue;
      const menge = kinder.get(partner) ?? new Set<string>();
      for (const id of ids) menge.add(id);
      kinder.set(partner, menge);
      if (partnerschaft.kind === 'marriage') ehenJePerson.set(partner, (ehenJePerson.get(partner) ?? 0) + 1);
    }
  }

  // ── Ehedauer, Heiratsalter, Alter der Eltern ──
  const ehedauer: Platz[] = [];
  const heiratsalter: Platz[] = [];
  for (const partnerschaft of partnerschaften) {
    const heirat = m.marriageClaim(partnerschaft)?.date;
    if (!heirat) continue;
    for (const partner of partnerschaft.partners) {
      const person = partner && gezaehlt.has(partner) ? m.index.person(partner) : undefined;
      const g = person && geburt(person);
      const alter = g ? alterZwischen(g, heirat) : undefined;
      if (!person || !alter) continue;
      heiratsalter.push({
        personen: [person.id],
        wert: alter.jahre,
        text: alterText(alter),
        hinweis: m.marriageShort(partnerschaft),
        auffaellig: alter.jahre < GRENZEN.heiratMindestens,
      });
    }
    const [a, b] = partnerschaft.partners;
    if (!a || !b) continue;
    const scheidung = partnerschaft.events.find((event) => event.type === 'divorce')?.claims.find((claim) => claim.status === 'accepted')?.date;
    const tode = [a, b].map((id) => {
      const person = m.index.person(id);
      return person ? tod(person) : undefined;
    });
    // Ende der Ehe: Scheidung, sonst der Tod des zuerst Verstorbenen (beide Tode müssen bekannt sein).
    const enden = scheidung ? [scheidung] : tode.every(Boolean) ? (tode as FuzzyDate[]) : [];
    const dauern = enden.map((ende) => alterZwischen(heirat, ende)).filter((alter): alter is Alter => !!alter);
    if (dauern.length === 0 || dauern.length !== enden.length) continue;
    const kuerzeste = dauern.reduce((x, y) => (y.jahre < x.jahre ? y : x));
    ehedauer.push({ personen: [a, b], wert: kuerzeste.jahre, text: alterText(kuerzeste), hinweis: m.marriageShort(partnerschaft) });
  }

  const elternalter: { vater: Platz[]; mutter: Platz[] } = { vater: [], mutter: [] };
  for (const partnerschaft of partnerschaften) {
    for (const partner of partnerschaft.partners) {
      const person = partner && gezaehlt.has(partner) ? m.index.person(partner) : undefined;
      const g = person && geburt(person);
      if (!person || !g || person.sex === 'u') continue;
      let bestes: { alter: Alter; kind: string } | undefined;
      for (const kindId of kinderVon(partnerschaft, true)) {
        const kindGeburt = geburt(m.index.person(kindId)!);
        const alter = kindGeburt ? alterZwischen(g, kindGeburt) : undefined;
        if (alter && (!bestes || alter.jahre > bestes.alter.jahre)) bestes = { alter, kind: kindId };
      }
      if (!bestes) continue;
      const liste = person.sex === 'm' ? elternalter.vater : elternalter.mutter;
      const grenze = person.sex === 'm' ? GRENZEN.vaterHoechstens : GRENZEN.mutterHoechstens;
      liste.push({
        personen: [person.id],
        wert: bestes.alter.jahre,
        text: alterText(bestes.alter),
        hinweis: `bei Geburt von ${m.kurz(bestes.kind).given}`,
        auffaellig: bestes.alter.jahre > grenze,
      });
    }
  }

  const geburtsjahre = personen.map(geburt).filter((d): d is FuzzyDate => !!d && d.kind !== 'before' && d.kind !== 'after').map(approximateYear);
  const todesjahre = personen.map(tod).filter((d): d is FuzzyDate => !!d && d.kind !== 'before' && d.kind !== 'after').map(approximateYear);
  const alleJahre = [...geburtsjahre, ...todesjahre];
  // Unmöglich hohe Alter sind Lesefehler und würden den Durchschnitt verfälschen.
  const alterWerte = [...lebensalter.values()].map((alter) => alter.jahre).filter((jahre) => jahre <= GRENZEN.lebensalterHoechstens);
  const ehen = partnerschaften.filter((p) => p.kind === 'marriage');
  const generationen = [...new Set(kurz.map((k) => k.generation).filter((g): g is number => g !== undefined))].sort((a, b) => a - b);

  const aelter = (a: Platz, b: Platz) => a.wert > b.wert;
  const alterDerEltern = 'Alter bei der Geburt des jüngsten eigenen Kindes.';
  const bestenlisten: Bestenliste[] = [
    bestenliste(
      m,
      { id: 'kinder', titel: 'Meiste Kinder', erklaerung: 'Aus allen Ehen und Partnerschaften, ohne Stief- und Pflegekinder.' },
      [...kinder]
        .filter(([, menge]) => menge.size > 0)
        .map(([id, menge]) => ({ personen: [id], wert: menge.size, text: anzahlText(menge.size, 'Kind', 'Kinder'), hinweis: lebensdaten(id) })),
    ),
    bestenliste(
      m,
      { id: 'aeltester', titel: 'Am ältesten geworden', erklaerung: '„ca.“ steht dabei, wenn ein Datum nicht taggenau ist.' },
      [...lebensalter].map(([id, alter]) => ({
        personen: [id],
        wert: alter.jahre,
        text: alterText(alter),
        hinweis: lebensdaten(id),
        auffaellig: alter.jahre > GRENZEN.lebensalterHoechstens,
      })),
    ),
    bestenliste(m, { id: 'ehedauer', titel: 'Längste Ehe', erklaerung: 'Bis zum Tod des zuerst Verstorbenen oder bis zur Scheidung.' }, ehedauer),
    bestenliste(
      m,
      { id: 'heiratsalter', titel: 'Am jüngsten geheiratet', erklaerung: 'Alter am Tag der Hochzeit.' },
      jePerson(heiratsalter, (a, b) => a.wert < b.wert),
      false,
    ),
    bestenliste(m, { id: 'vater', titel: 'Ältester Vater', erklaerung: alterDerEltern }, jePerson(elternalter.vater, aelter)),
    bestenliste(m, { id: 'mutter', titel: 'Älteste Mutter', erklaerung: alterDerEltern }, jePerson(elternalter.mutter, aelter)),
    bestenliste(
      m,
      { id: 'ehen', titel: 'Meiste Ehen', erklaerung: 'Personen, die mehr als einmal verheiratet waren.' },
      [...ehenJePerson].filter(([, n]) => n > 1).map(([id, n]) => ({ personen: [id], wert: n, text: anzahlText(n, 'Ehe', 'Ehen'), hinweis: lebensdaten(id) })),
    ),
    bestenliste(
      m,
      { id: 'frueheste', titel: 'Früheste Geburten', erklaerung: 'Die ältesten Geburts- oder Taufdaten.' },
      personen.flatMap((person) => {
        const claim = preferredEventClaim(person, 'birth') ?? preferredEventClaim(person, 'baptism');
        if (!claim?.date) return [];
        return [{ personen: [person.id], wert: m.kurz(person.id).birthKey, text: formatFuzzyDate(claim.date), hinweis: m.placeName(claim.placeId) }];
      }),
      false,
    ),
  ];
  const erwachsen = durchschnitt(alterWerte.filter((jahre) => jahre >= ERWACHSEN));
  const kinderJePaar = durchschnitt(partnerschaften.map((p) => kinderVon(p).length));

  return {
    personen: personen.length,
    maenner: personen.filter((p) => p.sex === 'm').length,
    frauen: personen.filter((p) => p.sex === 'f').length,
    geschlechtUnbekannt: personen.filter((p) => p.sex === 'u').length,
    blutlinie: kurz.filter((k) => k.blood).length,
    eingeheiratet: kurz.filter((k) => !k.blood).length,
    vorschlaege: m.dataset.persons.filter((p) => p.status === 'suggested').length,
    ehen: ehen.length,
    weitereVerbindungen: partnerschaften.length - ehen.length,
    generationen:
      generationen.length > 0
        ? { erste: formatGeneration(generationen[0]!), letzte: formatGeneration(generationen.at(-1)!), anzahl: generationen.length }
        : null,
    ahnen: [...m.kekule.keys()].filter((id) => gezaehlt.has(id)).length,
    orte: m.dataset.places.length,
    quellen: m.dataset.sources.length,
    zeitspanne: alleJahre.length > 0 ? { von: Math.min(...alleJahre), bis: Math.max(...alleJahre) } : null,
    durchschnittsalter: alterWerte.length > 0 ? Math.round(durchschnitt(alterWerte)!) : null,
    durchschnittsalterErwachsene: erwachsen === null ? null : Math.round(erwachsen),
    mitLebensalter: alterWerte.length,
    durchschnittKinderJePaar: kinderJePaar === null ? null : Math.round(kinderJePaar * 10) / 10,
    bestenlisten,
    vornamenMaenner: zaehle(kurz.filter((k) => k.sex === 'm' && k.given !== 'N. N.').flatMap((k) => k.given.split(/\s+/))),
    vornamenFrauen: zaehle(kurz.filter((k) => k.sex === 'f' && k.given !== 'N. N.').flatMap((k) => k.given.split(/\s+/))),
    familiennamen: zaehle(kurz.filter((k) => !k.blood).map((k) => k.birthSurname ?? k.surname).filter(Boolean)),
    orteHaeufig: zaehle(
      personen.flatMap((person) => {
        // Jeder Ort einmal je Person, damit viele Angaben zum selben Leben nicht doppelt zählen.
        const orte = new Set(person.events.flatMap((event) => event.claims.filter((c) => c.status === 'accepted').map((c) => m.placeName(c.placeId))));
        return [...orte].filter((ort): ort is string => !!ort);
      }),
    ),
    berufe: zaehle(personen.flatMap((person) => [...new Set(acceptedEventClaims(person, 'occupation').map((c) => c.value).filter((v): v is string => !!v))])),
    geburten: abschnitte(geburtsjahre, ABSCHNITT_JAHRE, (von) => ({ kurz: String(von), lang: `${von} bis ${von + ABSCHNITT_JAHRE - 1}` })),
    lebensalter: abschnitte(alterWerte, 10, (von) => ({ kurz: String(von), lang: `${von} bis ${von + 9} Jahre` }), 0),
    jeGeneration: abschnitte(kurz.map((k) => k.generation).filter((g): g is number => g !== undefined), 1, (g) => ({
      kurz: g >= 1 ? formatGeneration(g) : 'vor I',
      lang: `Generation ${formatGeneration(g)}`,
    })),
  };
}
