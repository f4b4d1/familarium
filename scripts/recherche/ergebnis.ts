// Ergebnis einer Recherche-Runde in den Datenbestand übernehmen (Befehl /recherche, Schritt 5).
//
// Claude schreibt pro Forschungsfrage eine Ergebnis-Datei (Format: `Ergebnis` unten). Diese Funktion trägt sie ein:
// - Suchversuche kommen in die Frage, auch erfolglose.
// - Alles Gefundene wird Vorschlag (`status: 'suggested'`, mit `researchQuestionId`). Der Nutzer bestätigt es in der
//   App unter Recherche → „Zu bestätigen". Nichts wird ohne ihn übernommen.
// - Schutzregel (ADR 0003): Betrifft die Frage oder eine Angabe eine geschützte Person, wird nichts eingetragen.
// - Neue Kennungen beginnen mit „app-", wie bei Einträgen aus der App.

import { indexDataset } from '../../src/domain/dataset.ts';
import { deuteDatum } from '../../src/domain/datumseingabe.ts';
import { isProtected } from '../../src/domain/protection.ts';
import type {
  Citation,
  Confidence,
  Dataset,
  EventClaim,
  FuzzyDate,
  NameClaim,
  Parentage,
  Partnership,
  PartnershipEventType,
  PersonEventType,
  ResearchQuestion,
  SearchAttempt,
  Sex,
  SourceKind,
} from '../../src/domain/schema.ts';

/** Kennung einer neuen Sache in der Ergebnis-Datei, z. B. „vater"; wird beim Eintragen durch eine app-Kennung ersetzt. */
type Verweis = string;

export interface ErgebnisQuelle {
  kind: SourceKind;
  title: string;
  url?: string;
  author?: string;
  note?: string;
}

/** Gemeinsame Belegfelder jeder vorgeschlagenen Angabe. */
export interface ErgebnisBeleg {
  /** Verweis auf `quellen` oder Kennung einer vorhandenen Quelle. */
  quelle: string;
  /** Genaue Stelle, z. B. „Taufen 1880, S. 12, Nr. 3" oder die Datensatz-Adresse. */
  fundstelle?: string;
  confidence: Confidence;
  /** Text genau wie in der Quelle. */
  wortlaut?: string;
  notiz?: string;
}

export interface ErgebnisPerson extends ErgebnisBeleg {
  ref: Verweis;
  sex: Sex;
  given?: string;
  surname?: string;
}

export interface ErgebnisPartnerschaft {
  ref: Verweis;
  /** Personen-Kennung oder Verweis auf `personen`; `null` = unbekannt. */
  partner: [string | null, string | null];
  kind: Partnership['kind'];
}

export interface ErgebnisKind extends ErgebnisBeleg {
  /** Verweis auf `partnerschaften` oder Kennung einer vorhandenen Partnerschaft. */
  partnerschaft: string;
  /** Personen-Kennung oder Verweis auf `personen`. */
  kind: string;
  art: Parentage['kind'];
}

export interface ErgebnisAngabe extends ErgebnisBeleg {
  /** Person oder Partnerschaft: vorhandene Kennung oder Verweis. */
  ziel: string;
  typ: PersonEventType | PartnershipEventType;
  /** Datum wie in der App eingetippt („5.10.1880", „um 1850", „vor 1611", „zwischen 1700 und 1710"). */
  datum?: string;
  ort?: string;
  wert?: string;
  ursache?: string;
}

export interface ErgebnisName extends ErgebnisBeleg {
  person: string;
  type: NameClaim['type'];
  given?: string;
  surname?: string;
}

export interface ErgebnisVersuch {
  portal: string;
  query: string;
  url?: string;
  result: SearchAttempt['result'];
  note?: string;
  /** Tag der Suche, Standard heute. */
  date?: string;
}

export interface Ergebnis {
  frageId: string;
  /** Neuer Stand der Frage; ohne Angabe bleibt er. */
  status?: Extract<ResearchQuestion['status'], 'in-progress' | 'answered' | 'unsuccessful'>;
  /** Wird an die Notiz der Frage angehängt. */
  notiz?: string;
  versuche?: ErgebnisVersuch[];
  quellen?: Record<Verweis, ErgebnisQuelle>;
  personen?: ErgebnisPerson[];
  partnerschaften?: ErgebnisPartnerschaft[];
  kinder?: ErgebnisKind[];
  angaben?: ErgebnisAngabe[];
  namen?: ErgebnisName[];
}

export class ErgebnisFehler extends Error {}

const PERSONEN_EREIGNISSE: readonly string[] = ['birth', 'baptism', 'death', 'burial', 'occupation', 'residence', 'emigration', 'military', 'note'];
const EHE_EREIGNISSE: readonly string[] = ['marriage', 'engagement', 'divorce', 'separation'];

const leer = (text: string | undefined) => (text?.trim() ? text.trim() : undefined);

export function isoDatum(heute: Date): string {
  const zwei = (zahl: number) => String(zahl).padStart(2, '0');
  return `${heute.getFullYear()}-${zwei(heute.getMonth() + 1)}-${zwei(heute.getDate())}`;
}

/** Vergibt fortlaufende Kennungen je Anfang, ab der höchsten schon vergebenen. */
export function kennungsGeber(d: Dataset) {
  const text = JSON.stringify(d);
  const stand = new Map<string, number>();
  return (anfang: string) => {
    if (!stand.has(anfang)) {
      let hoechste = 0;
      for (const treffer of text.matchAll(new RegExp(`"${anfang}(\\d+)"`, 'g'))) hoechste = Math.max(hoechste, Number(treffer[1]));
      stand.set(anfang, hoechste);
    }
    const naechste = stand.get(anfang)! + 1;
    stand.set(anfang, naechste);
    return `${anfang}${String(naechste).padStart(4, '0')}`;
  };
}

export interface Eintragung {
  daten: Dataset;
  /** Was eingetragen wurde, in Sätzen für den Nutzer. */
  bericht: string[];
}

/** Trägt ein Ergebnis ein. Wirft `ErgebnisFehler`, wenn etwas nicht stimmt; dann ist nichts verändert. */
export function ergebnisEintragen(alt: Dataset, e: Ergebnis, heute = new Date()): Eintragung {
  const d = structuredClone(alt);
  const neueId = kennungsGeber(d);
  const bericht: string[] = [];
  const index = indexDataset(alt);

  const frage = d.researchQuestions.find((candidate) => candidate.id === e.frageId);
  if (!frage) throw new ErgebnisFehler(`Die Forschungsfrage ${e.frageId} gibt es nicht.`);
  if (!['queued', 'in-progress'].includes(frage.status)) {
    throw new ErgebnisFehler(`Die Frage ${e.frageId} ist nicht für Claude vorgemerkt (Stand: ${frage.status}).`);
  }
  const geschuetzt = (id: string) => isProtected(index, id, heute);
  if (frage.personIds.some(geschuetzt)) {
    throw new ErgebnisFehler(`Die Frage ${e.frageId} betrifft eine geschützte Person (ADR 0003). Nichts eingetragen.`);
  }

  // Quellen
  const quellen = new Map<string, string>();
  for (const [ref, q] of Object.entries(e.quellen ?? {})) {
    const titel = leer(q.title);
    if (!titel) throw new ErgebnisFehler(`Quelle „${ref}" hat keinen Titel.`);
    const url = leer(q.url);
    const vorhanden = d.sources.find((source) => source.title === titel && (source.url ?? undefined) === url);
    if (vorhanden) {
      quellen.set(ref, vorhanden.id);
      continue;
    }
    const id = neueId('app-src-');
    d.sources.push({
      id,
      kind: q.kind,
      title: titel,
      ...(url ? { url } : {}),
      ...(leer(q.author) ? { author: leer(q.author) } : {}),
      ...(leer(q.note) ? { note: leer(q.note) } : {}),
      enteredBy: 'Claude (Recherche)',
      enteredAt: isoDatum(heute),
    });
    quellen.set(ref, id);
    bericht.push(`Neue Quelle: ${titel}`);
  }

  const beleg = (b: ErgebnisBeleg, wo: string) => {
    const sourceId = quellen.get(b.quelle) ?? (d.sources.some((source) => source.id === b.quelle) ? b.quelle : undefined);
    if (!sourceId) throw new ErgebnisFehler(`${wo}: Die Quelle „${b.quelle}" gibt es nicht.`);
    if (d.sources.find((source) => source.id === sourceId)!.kind === 'original') {
      throw new ErgebnisFehler(`${wo}: Funde aus der Recherche dürfen nicht das Original als Quelle haben.`);
    }
    const citation: Citation = { sourceId, ...(leer(b.fundstelle) ? { location: leer(b.fundstelle) } : {}) };
    return {
      citation,
      confidence: b.confidence,
      status: 'suggested' as const,
      researchQuestionId: e.frageId,
      ...(leer(b.wortlaut) ? { verbatim: leer(b.wortlaut) } : {}),
      ...(leer(b.notiz) ? { note: leer(b.notiz) } : {}),
    };
  };

  // Neue Personen (Vorschläge)
  const personen = new Map<string, string>();
  for (const p of e.personen ?? []) {
    if (personen.has(p.ref)) throw new ErgebnisFehler(`Person „${p.ref}" steht doppelt im Ergebnis.`);
    const given = leer(p.given);
    const surname = leer(p.surname);
    if (!given && !surname) throw new ErgebnisFehler(`Person „${p.ref}" hat keinen Namen.`);
    const id = neueId('app-p-');
    d.persons.push({
      id,
      sex: p.sex,
      names: [{ id: neueId('app-c-'), ...beleg(p, `Person „${p.ref}"`), type: 'birth', ...(given ? { given } : {}), ...(surname ? { surname } : {}) }],
      events: [],
      mentioned: false,
      status: 'suggested',
    });
    personen.set(p.ref, id);
    bericht.push(`Neue Person (Vorschlag): ${[given, surname].filter(Boolean).join(' ')}`);
  }

  /** Vorhandene Person, die etwas vorgeschlagen bekommt: muss bestätigt und darf nicht geschützt sein. */
  const vorhandenePerson = (id: string, wo: string) => {
    const p = d.persons.find((candidate) => candidate.id === id);
    if (!p) throw new ErgebnisFehler(`${wo}: Die Person „${id}" gibt es nicht.`);
    if (p.status === 'rejected') throw new ErgebnisFehler(`${wo}: Die Person „${id}" wurde verworfen.`);
    if (geschuetzt(id)) throw new ErgebnisFehler(`${wo}: Die Person „${id}" ist geschützt (ADR 0003).`);
    return p;
  };
  const personAus = (wert: string, wo: string) => {
    const neu = personen.get(wert);
    if (neu) return d.persons.find((candidate) => candidate.id === neu)!;
    return vorhandenePerson(wert, wo);
  };

  // Partnerschaften
  const partnerschaften = new Map<string, string>();
  for (const pa of e.partnerschaften ?? []) {
    const wo = `Partnerschaft „${pa.ref}"`;
    const partner = pa.partner.map((wert) => (wert === null ? null : personAus(wert, wo).id)) as [string | null, string | null];
    if (partner[0] === null && partner[1] === null) throw new ErgebnisFehler(`${wo}: Mindestens ein Partner muss bekannt sein.`);
    const id = neueId('app-pa-');
    d.partnerships.push({ id, partners: partner, kind: pa.kind, events: [], children: [] });
    partnerschaften.set(pa.ref, id);
  }
  const partnerschaftAus = (wert: string, wo: string) => {
    const id = partnerschaften.get(wert) ?? wert;
    const pa = d.partnerships.find((candidate) => candidate.id === id);
    if (!pa) throw new ErgebnisFehler(`${wo}: Die Partnerschaft „${wert}" gibt es nicht.`);
    const neuePersonen = new Set(personen.values());
    for (const partner of pa.partners) if (partner && !neuePersonen.has(partner)) vorhandenePerson(partner, wo);
    return pa;
  };

  // Kinder (Elternschaften)
  for (const k of e.kinder ?? []) {
    const wo = `Kind „${k.kind}"`;
    const pa = partnerschaftAus(k.partnerschaft, wo);
    const kind = personAus(k.kind, wo);
    if (pa.children.some((parentage) => parentage.childId === kind.id && parentage.status !== 'rejected')) {
      throw new ErgebnisFehler(`${wo}: steht in dieser Partnerschaft schon als Kind.`);
    }
    pa.children.push({ id: neueId('app-c-'), ...beleg(k, wo), childId: kind.id, kind: k.art });
    bericht.push(`Elternschaft (Vorschlag): ${kind.id} ist Kind in ${pa.id}`);
  }

  // Angaben zu Ereignissen
  for (const a of e.angaben ?? []) {
    const wo = `Angabe ${a.typ} zu „${a.ziel}"`;
    const istEhe = partnerschaften.has(a.ziel) || d.partnerships.some((pa) => pa.id === a.ziel);
    if (istEhe ? !EHE_EREIGNISSE.includes(a.typ) : !PERSONEN_EREIGNISSE.includes(a.typ)) {
      throw new ErgebnisFehler(`${wo}: Diese Art passt nicht zu ${istEhe ? 'einer Partnerschaft' : 'einer Person'}.`);
    }
    const ereignisse: { id: string; type: string; claims: EventClaim[] }[] = istEhe
      ? partnerschaftAus(a.ziel, wo).events
      : personAus(a.ziel, wo).events;
    let date: FuzzyDate | undefined;
    if (leer(a.datum)) {
      const deutung = deuteDatum(a.datum!);
      if (!deutung.ok) throw new ErgebnisFehler(`${wo}: ${deutung.fehler}`);
      date = deutung.date;
    }
    const placeId = ortAufloesen(a.ort);
    const claim: EventClaim = {
      id: neueId('app-c-'),
      ...beleg(a, wo),
      ...(date ? { date } : {}),
      ...(placeId ? { placeId } : {}),
      ...(leer(a.wert) ? { value: leer(a.wert) } : {}),
      ...(leer(a.ursache) ? { cause: leer(a.ursache) } : {}),
    };
    if (!date && !placeId && !claim.value && !claim.verbatim) throw new ErgebnisFehler(`${wo}: Die Angabe ist leer.`);
    let ereignis = ereignisse.find((event) => event.type === a.typ);
    if (!ereignis) {
      ereignis = { id: neueId('app-e-'), type: a.typ, claims: [] };
      ereignisse.push(ereignis);
    }
    ereignis.claims.push(claim);
    bericht.push(`Angabe (Vorschlag): ${a.typ} zu ${a.ziel}${a.datum ? `, ${a.datum}` : ''}${a.ort ? `, ${a.ort}` : ''}${a.wert ? `, ${a.wert}` : ''}`);
  }

  // Weitere Namen
  for (const n of e.namen ?? []) {
    const wo = `Name zu „${n.person}"`;
    const given = leer(n.given);
    const surname = leer(n.surname);
    if (!given && !surname) throw new ErgebnisFehler(`${wo}: Der Name ist leer.`);
    personAus(n.person, wo).names.push({ id: neueId('app-c-'), ...beleg(n, wo), type: n.type, ...(given ? { given } : {}), ...(surname ? { surname } : {}) });
    bericht.push(`Name (Vorschlag) zu ${n.person}: ${[given, surname].filter(Boolean).join(' ')}`);
  }

  // Suchversuche
  for (const v of e.versuche ?? []) {
    const portal = leer(v.portal);
    const query = leer(v.query);
    if (!portal || !query) throw new ErgebnisFehler('Jeder Suchversuch braucht Portal und Suchbegriff.');
    const date = leer(v.date) ?? isoDatum(heute);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ErgebnisFehler(`Suchversuch „${portal}": Datum bitte als 2026-11-27.`);
    frage.attempts.push({
      id: neueId('app-sv-'),
      date,
      portal,
      query,
      ...(leer(v.url) ? { url: leer(v.url) } : {}),
      result: v.result,
      ...(leer(v.note) ? { note: leer(v.note) } : {}),
    });
  }
  if (e.versuche?.length) bericht.push(`${e.versuche.length} Suchversuch(e) protokolliert`);

  if (leer(e.notiz)) frage.note = [frage.note, leer(e.notiz)].filter(Boolean).join('\n\n');
  if (e.status) {
    frage.status = e.status;
    bericht.push(`Stand der Frage: ${e.status}`);
  }
  return { daten: d, bericht };

  function ortAufloesen(name: string | undefined): string | undefined {
    const text = leer(name);
    if (!text) return undefined;
    const klein = text.toLowerCase();
    const vorhanden = d.places.find((place) => place.historicalName.toLowerCase() === klein || place.modernName?.toLowerCase() === klein);
    if (vorhanden) return vorhanden.id;
    const id = neueId('app-ort-');
    d.places.push({ id, historicalName: text });
    bericht.push(`Neuer Ort: ${text}`);
    return id;
  }
}
