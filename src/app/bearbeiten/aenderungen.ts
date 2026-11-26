// Änderungen am Datenbestand aus den Formularen der App. Jede Funktion liefert einen neuen Datenbestand
// (der alte bleibt unverändert, das braucht „Rückgängig").
//
// Regeln:
// - Angaben aus dem Original bleiben wörtlich (ADR 0004): Sie lassen sich nicht ändern oder löschen, nur
//   verwerfen, wiederherstellen oder bevorzugen. Korrigiert wird über eine eigene, bevorzugte Angabe.
// - Jede neue Angabe hat eine Quelle (ADR 0002). Vorausgewählt ist „Familienwissen" (Q42).
// - Neue Kennungen beginnen mit „app-", damit erkennbar bleibt, was in der App entstanden ist.

import type {
  Citation,
  ClaimStatus,
  Confidence,
  Dataset,
  EventClaim,
  FuzzyDate,
  NameClaim,
  Parentage,
  Partnership,
  PartnershipEventType,
  Person,
  PersonEventType,
  Sex,
  Source,
  SourceKind,
} from '../../domain/schema.ts';

export type QuellenWahl =
  | { art: 'familienwissen' }
  | { art: 'vorhanden'; sourceId: string }
  | { art: 'neu'; kind: SourceKind; title: string; url?: string };

export interface Beleg {
  quelle: QuellenWahl;
  /** Genaue Stelle in der Quelle, z. B. „Taufbuch 1850, S. 12, Nr. 3". */
  fundstelle?: string;
  confidence: Confidence;
  note?: string;
}

export interface AngabeEingabe extends Beleg {
  date?: FuzzyDate;
  /** Ortsname wie eingetippt; ein unbekannter Ort wird neu angelegt. */
  ort?: string;
  value?: string;
  cause?: string;
  /** Diese Angabe gilt, wenn es mehrere zum selben Ereignis gibt. */
  bevorzugt?: boolean;
}

export interface NamenEingabe extends Beleg {
  type: NameClaim['type'];
  given?: string;
  surname?: string;
  callName?: string;
}

export interface NeuePerson {
  given?: string;
  surname?: string;
  /** Geburtsname, falls er vom heutigen Nachnamen abweicht (z. B. bei Eingeheirateten). */
  birthSurname?: string;
  sex: Sex;
}

export type Ziel = { person: string } | { partnerschaft: string };

export class AenderungsFehler extends Error {}

// ── Hilfen ────────────────────────────────────────────────────────────────────

const klon = (d: Dataset): Dataset => structuredClone(d);
const leer = (text: string | undefined) => (text?.trim() ? text.trim() : undefined);

/** Nächste freie Kennungen mit diesem Anfang, z. B. app-c-0007, app-c-0008. */
function neueIds(d: Dataset, anfang: string, anzahl: number): string[] {
  let hoechste = 0;
  const muster = new RegExp(`"${anfang}(\\d+)"`, 'g');
  for (const treffer of JSON.stringify(d).matchAll(muster)) hoechste = Math.max(hoechste, Number(treffer[1]));
  return Array.from({ length: anzahl }, (_, i) => `${anfang}${String(hoechste + 1 + i).padStart(4, '0')}`);
}

const neueId = (d: Dataset, anfang: string) => neueIds(d, anfang, 1)[0]!;

/** Datum als „2026-11-27“, nach der Uhr des Rechners (nicht UTC: kurz nach Mitternacht wäre es sonst noch gestern). */
function isoDatum(heute: Date): string {
  const zwei = (zahl: number) => String(zahl).padStart(2, '0');
  return `${heute.getFullYear()}-${zwei(heute.getMonth() + 1)}-${zwei(heute.getDate())}`;
}

function datumDeutsch(heute: Date): string {
  return heute.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });
}

function quelleAufloesen(d: Dataset, wahl: QuellenWahl, heute: Date): Source {
  if (wahl.art === 'vorhanden') {
    const quelle = d.sources.find((source) => source.id === wahl.sourceId);
    if (!quelle) throw new AenderungsFehler('Die gewählte Quelle gibt es nicht mehr.');
    return quelle;
  }
  if (wahl.art === 'familienwissen') {
    const vorhanden = d.sources.find((source) => source.kind === 'family-knowledge');
    if (vorhanden) return vorhanden;
  }
  const titel = wahl.art === 'neu' ? leer(wahl.title) : 'Familienwissen';
  if (!titel) throw new AenderungsFehler('Bitte der neuen Quelle einen Titel geben.');
  const quelle: Source = {
    id: neueId(d, 'app-src-'),
    kind: wahl.art === 'neu' ? wahl.kind : 'family-knowledge',
    title: titel,
    ...(wahl.art === 'neu' && leer(wahl.url) ? { url: leer(wahl.url) } : {}),
    enteredAt: isoDatum(heute),
  };
  d.sources.push(quelle);
  return quelle;
}

/** Gemeinsame Felder einer neuen Angabe. Bei Familienwissen ist das Eintragsdatum die Fundstelle. */
function belegFelder(d: Dataset, beleg: Beleg, heute: Date) {
  const quelle = quelleAufloesen(d, beleg.quelle, heute);
  const location = leer(beleg.fundstelle) ?? (quelle.kind === 'family-knowledge' ? `Eintrag vom ${datumDeutsch(heute)}` : undefined);
  const citation: Citation = { sourceId: quelle.id, ...(location ? { location } : {}) };
  return {
    citation,
    confidence: beleg.confidence,
    status: 'accepted' as ClaimStatus,
    ...(leer(beleg.note) ? { note: leer(beleg.note) } : {}),
  };
}

function ortAufloesen(d: Dataset, name: string | undefined): string | undefined {
  const text = leer(name);
  if (!text) return undefined;
  const klein = text.toLowerCase();
  const vorhanden = d.places.find(
    (place) => place.historicalName.toLowerCase() === klein || place.modernName?.toLowerCase() === klein,
  );
  if (vorhanden) return vorhanden.id;
  const id = neueId(d, 'app-ort-');
  d.places.push({ id, historicalName: text });
  return id;
}

function person(d: Dataset, id: string): Person {
  const gefunden = d.persons.find((candidate) => candidate.id === id);
  if (!gefunden) throw new AenderungsFehler(`Die Person ${id} gibt es nicht.`);
  return gefunden;
}

function partnerschaft(d: Dataset, id: string): Partnership {
  const gefunden = d.partnerships.find((candidate) => candidate.id === id);
  if (!gefunden) throw new AenderungsFehler(`Die Partnerschaft ${id} gibt es nicht.`);
  return gefunden;
}

type Angabe = EventClaim | NameClaim | Parentage;

interface Fundort {
  angabe: Angabe;
  /** Die Liste, in der die Angabe steht (Namen, Angaben eines Ereignisses, Kinder einer Partnerschaft). */
  liste: Angabe[];
  /** Entfernen, wenn die Liste leer wird (Ereignis ohne Angaben). */
  aufraeumen?: () => void;
  art: 'name' | 'ereignis' | 'kind';
}

function findeAngabe(d: Dataset, claimId: string): Fundort {
  for (const p of d.persons) {
    const name = p.names.find((claim) => claim.id === claimId);
    if (name) return { angabe: name, liste: p.names, art: 'name' };
    for (const event of p.events) {
      const claim = event.claims.find((candidate) => candidate.id === claimId);
      if (claim) return { angabe: claim, liste: event.claims, art: 'ereignis', aufraeumen: () => p.events.splice(p.events.indexOf(event), 1) };
    }
  }
  for (const pa of d.partnerships) {
    for (const event of pa.events) {
      const claim = event.claims.find((candidate) => candidate.id === claimId);
      if (claim) return { angabe: claim, liste: event.claims, art: 'ereignis', aufraeumen: () => pa.events.splice(pa.events.indexOf(event), 1) };
    }
    const kind = pa.children.find((candidate) => candidate.id === claimId);
    if (kind) return { angabe: kind, liste: pa.children, art: 'kind' };
  }
  throw new AenderungsFehler('Diese Angabe gibt es nicht mehr.');
}

export function istAusOriginal(d: Dataset, angabe: { citation: Citation }): boolean {
  return d.sources.find((source) => source.id === angabe.citation.sourceId)?.kind === 'original';
}

function nichtOriginal(d: Dataset, angabe: Angabe) {
  if (istAusOriginal(d, angabe)) {
    throw new AenderungsFehler('Angaben aus dem Original bleiben wörtlich. Bitte eine eigene Angabe anlegen und bevorzugen.');
  }
}

function setzeBevorzugt(liste: Angabe[], angabe: Angabe) {
  for (const andere of liste) delete andere.preferred;
  angabe.preferred = true;
}

// ── Angaben zu Ereignissen ────────────────────────────────────────────────────

export function angabeHinzufuegen(
  alt: Dataset,
  ziel: Ziel,
  typ: PersonEventType | PartnershipEventType,
  eingabe: AngabeEingabe,
  heute = new Date(),
): Dataset {
  const d = klon(alt);
  const ereignisse = 'person' in ziel ? person(d, ziel.person).events : partnerschaft(d, ziel.partnerschaft).events;
  let ereignis = ereignisse.find((event) => event.type === typ);
  if (!ereignis) {
    ereignis = { id: neueId(d, 'app-e-'), type: typ, claims: [] } as (typeof ereignisse)[number];
    (ereignisse as { id: string; type: string; claims: EventClaim[] }[]).push(ereignis);
  }
  const placeId = ortAufloesen(d, eingabe.ort);
  const angabe: EventClaim = {
    id: neueId(d, 'app-c-'),
    ...belegFelder(d, eingabe, heute),
    ...(eingabe.date ? { date: eingabe.date } : {}),
    ...(placeId ? { placeId } : {}),
    ...(leer(eingabe.value) ? { value: leer(eingabe.value) } : {}),
    ...(leer(eingabe.cause) ? { cause: leer(eingabe.cause) } : {}),
  };
  ereignis.claims.push(angabe);
  if (eingabe.bevorzugt) setzeBevorzugt(ereignis.claims, angabe);
  return d;
}

export function angabeAendern(alt: Dataset, claimId: string, eingabe: AngabeEingabe, heute = new Date()): Dataset {
  const d = klon(alt);
  const fund = findeAngabe(d, claimId);
  if (fund.art !== 'ereignis') throw new AenderungsFehler('Das ist keine Angabe zu einem Ereignis.');
  nichtOriginal(d, fund.angabe);
  const angabe = fund.angabe as EventClaim;
  for (const feld of ['date', 'placeId', 'value', 'cause', 'note', 'citation', 'confidence'] as const) delete angabe[feld];
  Object.assign(angabe, belegFelder(d, eingabe, heute), {
    ...(eingabe.date ? { date: eingabe.date } : {}),
    ...(leer(eingabe.value) ? { value: leer(eingabe.value) } : {}),
    ...(leer(eingabe.cause) ? { cause: leer(eingabe.cause) } : {}),
  });
  const ort = ortAufloesen(d, eingabe.ort);
  if (ort) angabe.placeId = ort;
  if (eingabe.bevorzugt) setzeBevorzugt(fund.liste, angabe);
  else delete angabe.preferred;
  return d;
}

/** Löscht eine eigene Angabe (Ereignis, Name oder Kind-Zuordnung). */
export function angabeLoeschen(alt: Dataset, claimId: string): Dataset {
  const d = klon(alt);
  const fund = findeAngabe(d, claimId);
  nichtOriginal(d, fund.angabe);
  if (fund.art === 'name' && fund.liste.length === 1) throw new AenderungsFehler('Eine Person braucht mindestens einen Namen.');
  fund.liste.splice(fund.liste.indexOf(fund.angabe), 1);
  if (fund.liste.length === 0) fund.aufraeumen?.();
  return d;
}

/** Verwirft eine Angabe (bleibt sichtbar als „verworfen") oder holt sie zurück. Geht auch bei Angaben aus dem Original. */
export function angabeStatus(alt: Dataset, claimId: string, status: 'accepted' | 'rejected'): Dataset {
  const d = klon(alt);
  const fund = findeAngabe(d, claimId);
  if (fund.art === 'name' && status === 'rejected' && fund.liste.filter((name) => name.status === 'accepted').length <= 1) {
    throw new AenderungsFehler('Eine Person braucht mindestens einen gültigen Namen.');
  }
  fund.angabe.status = status;
  if (status === 'rejected') delete fund.angabe.preferred;
  return d;
}

/** Macht eine Angabe zur bevorzugten unter mehreren zum selben Ereignis (oder unter den Namen). */
export function angabeBevorzugen(alt: Dataset, claimId: string): Dataset {
  const d = klon(alt);
  const fund = findeAngabe(d, claimId);
  fund.angabe.status = 'accepted';
  setzeBevorzugt(fund.liste, fund.angabe);
  return d;
}

// ── Namen und Geschlecht ──────────────────────────────────────────────────────

function namensFelder(eingabe: NamenEingabe) {
  const felder = {
    type: eingabe.type,
    ...(leer(eingabe.given) ? { given: leer(eingabe.given) } : {}),
    ...(leer(eingabe.surname) ? { surname: leer(eingabe.surname) } : {}),
    ...(leer(eingabe.callName) ? { callName: leer(eingabe.callName) } : {}),
  };
  if (!felder.given && !felder.surname) throw new AenderungsFehler('Bitte Vornamen oder Nachnamen eintragen.');
  return felder;
}

export function nameHinzufuegen(alt: Dataset, personId: string, eingabe: NamenEingabe, heute = new Date()): Dataset {
  const d = klon(alt);
  const p = person(d, personId);
  p.names.push({ id: neueId(d, 'app-c-'), ...belegFelder(d, eingabe, heute), ...namensFelder(eingabe) });
  return d;
}

export function nameAendern(alt: Dataset, claimId: string, eingabe: NamenEingabe, heute = new Date()): Dataset {
  const d = klon(alt);
  const fund = findeAngabe(d, claimId);
  if (fund.art !== 'name') throw new AenderungsFehler('Das ist kein Name.');
  nichtOriginal(d, fund.angabe);
  const name = fund.angabe as NameClaim;
  for (const feld of ['given', 'surname', 'callName', 'note', 'citation', 'confidence'] as const) delete name[feld];
  Object.assign(name, belegFelder(d, eingabe, heute), namensFelder(eingabe));
  return d;
}

export function geschlechtSetzen(alt: Dataset, personId: string, sex: Sex): Dataset {
  const d = klon(alt);
  person(d, personId).sex = sex;
  return d;
}

// ── Personen und Verwandtschaft ───────────────────────────────────────────────

export function personAnlegen(alt: Dataset, neu: NeuePerson, beleg: Beleg, heute = new Date()): { daten: Dataset; id: string } {
  const d = klon(alt);
  const given = leer(neu.given);
  const surname = leer(neu.surname);
  const birthSurname = leer(neu.birthSurname);
  if (!given && !surname && !birthSurname) throw new AenderungsFehler('Bitte mindestens einen Namen eintragen.');
  const felder = belegFelder(d, beleg, heute);
  const id = neueId(d, 'app-p-');
  const [geburtsId, heuteId] = neueIds(d, 'app-c-', 2);
  const name = (claimId: string, type: NameClaim['type'], nachname: string | undefined): NameClaim => ({
    id: claimId,
    ...felder,
    type,
    ...(given ? { given } : {}),
    ...(nachname ? { surname: nachname } : {}),
  });
  const names = [name(geburtsId!, 'birth', birthSurname ?? surname)];
  if (birthSurname && surname && birthSurname !== surname) names.push(name(heuteId!, 'current', surname));
  d.persons.push({ id, sex: neu.sex, names, events: [], mentioned: false, status: 'accepted' });
  return { daten: d, id };
}

/** Neue Partnerschaft einer Person, mit vorhandenem oder unbekanntem Partner. */
export function partnerschaftAnlegen(
  alt: Dataset,
  personId: string,
  partnerId: string | null,
  kind: Partnership['kind'] = 'marriage',
): { daten: Dataset; id: string } {
  const d = klon(alt);
  person(d, personId);
  if (partnerId) {
    person(d, partnerId);
    if (partnerId === personId) throw new AenderungsFehler('Eine Person kann nicht mit sich selbst verheiratet sein.');
    const doppelt = d.partnerships.some((pa) => pa.partners.includes(personId) && pa.partners.includes(partnerId));
    if (doppelt) throw new AenderungsFehler('Diese beiden sind schon als Paar eingetragen.');
  }
  const id = neueId(d, 'app-pa-');
  d.partnerships.push({ id, partners: [personId, partnerId], kind, events: [], children: [] });
  return { daten: d, id };
}

export function kindHinzufuegen(
  alt: Dataset,
  partnershipId: string,
  childId: string,
  kind: Parentage['kind'],
  beleg: Beleg,
  heute = new Date(),
): Dataset {
  const d = klon(alt);
  const pa = partnerschaft(d, partnershipId);
  person(d, childId);
  if (pa.partners.includes(childId)) throw new AenderungsFehler('Ein Elternteil kann nicht zugleich Kind sein.');
  const vorhanden = pa.children.find((child) => child.childId === childId);
  if (vorhanden?.status === 'accepted') throw new AenderungsFehler('Das Kind ist hier schon eingetragen.');
  if (vorhanden) {
    vorhanden.status = 'accepted';
    return d;
  }
  if (kind === 'biological' || kind === 'unknown') {
    const andereEltern = d.partnerships.some(
      (andere) => andere.id !== pa.id && andere.children.some((c) => c.childId === childId && c.status === 'accepted' && (c.kind === 'biological' || c.kind === 'unknown')),
    );
    if (andereEltern) throw new AenderungsFehler('Die Person hat schon leibliche Eltern. Ist sie vielleicht Stief-, Adoptiv- oder Pflegekind?');
  }
  pa.children.push({ id: neueId(d, 'app-c-'), ...belegFelder(d, beleg, heute), childId, kind });
  return d;
}

/** Nimmt ein Kind aus einer Partnerschaft: eigene Zuordnung wird gelöscht, eine aus dem Original verworfen. */
export function kindEntfernen(alt: Dataset, partnershipId: string, childId: string): Dataset {
  const d = klon(alt);
  const pa = partnerschaft(d, partnershipId);
  const zuordnung = pa.children.find((child) => child.childId === childId && child.status !== 'rejected');
  if (!zuordnung) throw new AenderungsFehler('Das Kind ist hier nicht eingetragen.');
  if (istAusOriginal(d, zuordnung)) zuordnung.status = 'rejected';
  else pa.children.splice(pa.children.indexOf(zuordnung), 1);
  return d;
}

/** Trägt Eltern ein; eine vorhandene Partnerschaft genau dieser beiden wird wiederverwendet. */
export function elternEintragen(
  alt: Dataset,
  childId: string,
  vaterId: string | null,
  mutterId: string | null,
  kind: Parentage['kind'],
  beleg: Beleg,
  heute = new Date(),
): Dataset {
  if (!vaterId && !mutterId) throw new AenderungsFehler('Bitte mindestens einen Elternteil wählen.');
  let d = alt;
  let pa = d.partnerships.find(
    (candidate) =>
      vaterId && mutterId && candidate.partners.includes(vaterId) && candidate.partners.includes(mutterId),
  );
  if (!pa) {
    const anlegen = partnerschaftAnlegen(d, (vaterId ?? mutterId)!, vaterId && mutterId ? mutterId : null, vaterId && mutterId ? 'marriage' : 'unknown');
    d = anlegen.daten;
    pa = d.partnerships.find((candidate) => candidate.id === anlegen.id)!;
  }
  return kindHinzufuegen(d, pa.id, childId, kind, beleg, heute);
}

/** Ob eine Person ganz gelöscht werden darf: nur in der App angelegte, ohne Angaben aus dem Original. */
export function darfLoeschen(d: Dataset, personId: string): boolean {
  const p = d.persons.find((candidate) => candidate.id === personId);
  if (!p || d.probandId === personId) return false;
  if (d.lineages.some((lineage) => lineage.progenitorId === personId) || d.lines.some((line) => line.founderId === personId)) return false;
  const angaben = [...p.names, ...p.events.flatMap((event) => event.claims)];
  const alsKind = d.partnerships.flatMap((pa) => pa.children.filter((child) => child.childId === personId));
  return ![...angaben, ...alsKind].some((angabe) => istAusOriginal(d, angabe));
}

export function personLoeschen(alt: Dataset, personId: string): Dataset {
  if (!darfLoeschen(alt, personId)) throw new AenderungsFehler('Diese Person stammt aus dem Original oder ist ein Bezugspunkt und bleibt erhalten.');
  const d = klon(alt);
  d.persons = d.persons.filter((p) => p.id !== personId);
  for (const pa of d.partnerships) {
    pa.partners = pa.partners.map((id) => (id === personId ? null : id)) as Partnership['partners'];
    pa.children = pa.children.filter((child) => child.childId !== personId);
  }
  // Partnerschaften ohne Paar und ohne Kinder haben keinen Sinn mehr.
  d.partnerships = d.partnerships.filter((pa) => pa.children.length > 0 || pa.partners.filter(Boolean).length === 2);
  for (const question of d.researchQuestions) question.personIds = question.personIds.filter((id) => id !== personId);
  return d;
}

// ── Recherche ─────────────────────────────────────────────────────────────────

export interface NeueFrage {
  question: string;
  personIds: string[];
  /** Kennung der Lücke, aus der die Frage entsteht; fehlt bei selbst gestellten Fragen. */
  gapId?: string;
  /**
   * Für Claude vormerken (`queued`) oder offen lassen (`open`). Fragen zu geschützten Personen bleiben offen,
   * denn Claude recherchiert sie nicht extern (ADR 0003).
   */
  status: 'open' | 'queued';
}

export function frageAnlegen(alt: Dataset, neu: NeueFrage, heute = new Date()): { daten: Dataset; id: string } {
  const question = leer(neu.question);
  if (!question) throw new AenderungsFehler('Bitte die Frage eingeben.');
  const d = klon(alt);
  for (const personId of neu.personIds) person(d, personId);
  if (neu.gapId && d.researchQuestions.some((frage) => frage.gapId === neu.gapId)) {
    throw new AenderungsFehler('Zu dieser Lücke gibt es schon eine Frage.');
  }
  const id = neueId(d, 'app-q-');
  d.researchQuestions.push({
    id,
    question,
    personIds: [...new Set(neu.personIds)],
    origin: neu.gapId ? 'gap' : 'manual',
    ...(neu.gapId ? { gapId: neu.gapId } : {}),
    status: neu.status,
    createdAt: isoDatum(heute),
    attempts: [],
  });
  return { daten: d, id };
}
