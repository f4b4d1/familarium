// Angaben aus einem Familiendokument (z. B. Ahnenpass, Urkunde, Familienbuch) an vorhandene Personen anfügen.
//
// Anders als bei der Recherche (scripts/recherche/ergebnis.ts) hat der Nutzer das Dokument selbst vorgelegt und die
// Übernahme ausdrücklich gewünscht. Deshalb werden die Angaben gleich übernommen (`status: 'accepted'`), nicht als
// Vorschlag. Regeln:
// - Nur an vorhandene, bestätigte Personen und Partnerschaften. Neue Personen legt dieses Werkzeug bewusst nicht an.
// - Jede Angabe trägt das Dokument als Quelle, die Fundstelle (Seite, Feld, Registernummer) und den Wortlaut.
// - Das Original ist als Quelle verboten; Angaben des Originals bleiben unverändert stehen (ADR 0004).
// - `bevorzugt: true` macht die Angabe zur bevorzugten ihres Ereignisses (bzw. unter den Namen). So wird eine
//   abweichende Angabe des Originals korrigiert, ohne sie zu löschen.
// - Eine Angabe mit gleicher Quelle, Fundstelle und gleichem Wortlaut wird nicht doppelt angefügt. Ein zweiter Lauf
//   derselben Datei ändert also nichts.

import { deuteDatum } from '../../src/domain/datumseingabe.ts';
import type {
  Citation,
  Confidence,
  Dataset,
  EventClaim,
  FuzzyDate,
  NameClaim,
  PartnershipEventType,
  PersonEventType,
  SourceKind,
} from '../../src/domain/schema.ts';
import { isoDatum, kennungsGeber } from '../recherche/ergebnis.ts';

export interface DokumentQuelle {
  kind: Exclude<SourceKind, 'original'>;
  title: string;
  author?: string;
  created?: string;
  note?: string;
}

/** Belegfelder jeder Angabe aus dem Dokument. */
export interface DokumentBeleg {
  /** Genaue Stelle, z. B. „S. 16, Nr. 2, Geburt; Pfarramt Musterdorf, Reg.-Nr. 37". */
  fundstelle?: string;
  confidence: Confidence;
  /** Text genau wie im Dokument. */
  wortlaut?: string;
  /** Weitere mögliche Lesarten bei unklarer Schrift. */
  lesarten?: string[];
  /** Die Lesung ist unsicher und soll am Dokument geprüft werden. */
  lesungPruefen?: boolean;
  notiz?: string;
  /** Diese Angabe wird die bevorzugte ihres Ereignisses bzw. unter den Namen der Person. */
  bevorzugt?: boolean;
}

export interface DokumentAngabe extends DokumentBeleg {
  /** Kennung einer vorhandenen Person oder Partnerschaft. */
  ziel: string;
  typ: PersonEventType | PartnershipEventType;
  /** Datum wie in der App eingetippt („5.10.1880", „um 1850", „1931"). */
  datum?: string;
  /** Kennung oder Name eines Ortes; ein unbekannter Name wird als neuer Ort angelegt. */
  ort?: string;
  wert?: string;
}

export interface DokumentName extends DokumentBeleg {
  person: string;
  type: NameClaim['type'];
  given?: string;
  surname?: string;
  callName?: string;
}

export interface DokumentEintrag {
  quelle: DokumentQuelle;
  angaben?: DokumentAngabe[];
  namen?: DokumentName[];
}

export class DokumentFehler extends Error {}

const PERSONEN_EREIGNISSE: readonly string[] = ['birth', 'baptism', 'death', 'burial', 'occupation', 'residence', 'emigration', 'military', 'note'];
const EHE_EREIGNISSE: readonly string[] = ['marriage', 'engagement', 'divorce', 'separation'];

const leer = (text: string | undefined) => (text?.trim() ? text.trim() : undefined);

/** Trägt die Angaben eines Dokuments ein. Wirft `DokumentFehler`, wenn etwas nicht stimmt; dann ist nichts verändert. */
export function dokumentEintragen(alt: Dataset, e: DokumentEintrag, heute = new Date()): { daten: Dataset; bericht: string[] } {
  const d = structuredClone(alt);
  const neueId = kennungsGeber(d);
  const bericht: string[] = [];
  let uebersprungen = 0;

  // Quelle: vorhandene mit gleichem Titel wiederverwenden, sonst neu anlegen.
  const titel = leer(e.quelle.title);
  if (!titel) throw new DokumentFehler('Die Quelle hat keinen Titel.');
  if ((e.quelle.kind as string) === 'original') throw new DokumentFehler('Das Original ist als Quelle eines Dokuments nicht erlaubt.');
  let quelle = d.sources.find((source) => source.title === titel);
  if (quelle && quelle.kind === 'original') throw new DokumentFehler('Das Original ist als Quelle eines Dokuments nicht erlaubt.');
  if (!quelle) {
    quelle = {
      id: neueId('app-src-'),
      kind: e.quelle.kind,
      title: titel,
      ...(leer(e.quelle.author) ? { author: leer(e.quelle.author) } : {}),
      ...(leer(e.quelle.created) ? { created: leer(e.quelle.created) } : {}),
      ...(leer(e.quelle.note) ? { note: leer(e.quelle.note) } : {}),
      enteredBy: 'Claude (Dokument)',
      enteredAt: isoDatum(heute),
    };
    d.sources.push(quelle);
    bericht.push(`Neue Quelle: ${titel}`);
  }
  const sourceId = quelle.id;

  const beleg = (b: DokumentBeleg) => {
    const citation: Citation = { sourceId, ...(leer(b.fundstelle) ? { location: leer(b.fundstelle) } : {}) };
    const lesarten = (b.lesarten ?? []).map((text) => text.trim()).filter(Boolean);
    return {
      citation,
      confidence: b.confidence,
      status: 'accepted' as const,
      ...(b.bevorzugt ? { preferred: true } : {}),
      ...(leer(b.wortlaut) ? { verbatim: leer(b.wortlaut) } : {}),
      ...(lesarten.length ? { verbatimAlternatives: lesarten } : {}),
      ...(b.lesungPruefen ? { needsReview: true } : {}),
      ...(leer(b.notiz) ? { note: leer(b.notiz) } : {}),
    };
  };

  /** Gleiche Quelle, Fundstelle und gleicher Wortlaut: diese Angabe steht schon da. */
  const schonDa = (vorhandene: readonly { citation: Citation; verbatim?: string; status: string }[], b: DokumentBeleg) =>
    vorhandene.some(
      (claim) =>
        claim.status !== 'rejected' &&
        claim.citation.sourceId === sourceId &&
        (claim.citation.location ?? undefined) === leer(b.fundstelle) &&
        (claim.verbatim ?? undefined) === leer(b.wortlaut),
    );

  const bevorzugen = <T extends { preferred?: boolean }>(liste: T[], neu: T) => {
    for (const andere of liste) if (andere !== neu) delete andere.preferred;
    neu.preferred = true;
  };

  const person = (id: string, wo: string) => {
    const p = d.persons.find((candidate) => candidate.id === id);
    if (!p) throw new DokumentFehler(`${wo}: Die Person „${id}" gibt es nicht. Neue Personen legt dieses Werkzeug nicht an.`);
    if (p.status !== 'accepted') throw new DokumentFehler(`${wo}: Die Person „${id}" ist nicht bestätigt.`);
    return p;
  };

  // Angaben zu Ereignissen
  for (const a of e.angaben ?? []) {
    const wo = `Angabe ${a.typ} zu „${a.ziel}"`;
    const partnerschaft = d.partnerships.find((pa) => pa.id === a.ziel);
    if (partnerschaft ? !EHE_EREIGNISSE.includes(a.typ) : !PERSONEN_EREIGNISSE.includes(a.typ)) {
      throw new DokumentFehler(`${wo}: Diese Art passt nicht zu ${partnerschaft ? 'einer Partnerschaft' : 'einer Person'}.`);
    }
    if (partnerschaft) for (const partner of partnerschaft.partners) if (partner) person(partner, wo);
    const ereignisse: { id: string; type: string; claims: EventClaim[] }[] = partnerschaft ? partnerschaft.events : person(a.ziel, wo).events;
    let date: FuzzyDate | undefined;
    if (leer(a.datum)) {
      const deutung = deuteDatum(a.datum!);
      if (!deutung.ok) throw new DokumentFehler(`${wo}: ${deutung.fehler}`);
      date = deutung.date;
    }
    let ereignis = ereignisse.find((event) => event.type === a.typ);
    if (ereignis && schonDa(ereignis.claims, a)) {
      uebersprungen++;
      continue;
    }
    const placeId = ortAufloesen(a.ort);
    const claim: EventClaim = {
      id: neueId('app-c-'),
      ...beleg(a),
      ...(date ? { date } : {}),
      ...(placeId ? { placeId } : {}),
      ...(leer(a.wert) ? { value: leer(a.wert) } : {}),
    };
    if (!date && !placeId && !claim.value && !claim.verbatim) throw new DokumentFehler(`${wo}: Die Angabe ist leer.`);
    if (!ereignis) {
      ereignis = { id: neueId('app-e-'), type: a.typ, claims: [] };
      ereignisse.push(ereignis);
    }
    ereignis.claims.push(claim);
    if (a.bevorzugt) bevorzugen(ereignis.claims, claim);
    bericht.push(
      `Angabe ${a.typ} zu ${a.ziel}: ${[a.datum, a.ort, a.wert].filter(Boolean).join(', ') || a.wortlaut}${a.bevorzugt ? ' (bevorzugt)' : ''}${a.lesungPruefen ? ' (Lesung prüfen)' : ''}`,
    );
  }

  // Weitere Namen
  for (const n of e.namen ?? []) {
    const wo = `Name zu „${n.person}"`;
    const given = leer(n.given);
    const surname = leer(n.surname);
    const callName = leer(n.callName);
    if (!given && !surname) throw new DokumentFehler(`${wo}: Der Name ist leer.`);
    const p = person(n.person, wo);
    if (schonDa(p.names, n)) {
      uebersprungen++;
      continue;
    }
    const name: NameClaim = {
      id: neueId('app-c-'),
      ...beleg(n),
      type: n.type,
      ...(given ? { given } : {}),
      ...(surname ? { surname } : {}),
      ...(callName ? { callName } : {}),
    };
    p.names.push(name);
    if (n.bevorzugt) bevorzugen(p.names, name);
    bericht.push(
      `Name zu ${n.person}: ${[given, surname].filter(Boolean).join(' ')}${callName ? ` (Rufname ${callName})` : ''}${n.bevorzugt ? ' (bevorzugt)' : ''}${n.lesungPruefen ? ' (Lesung prüfen)' : ''}`,
    );
  }

  if (uebersprungen) bericht.push(`${uebersprungen} Angabe(n) standen schon da und wurden nicht doppelt angefügt`);
  return { daten: d, bericht };

  function ortAufloesen(name: string | undefined): string | undefined {
    const text = leer(name);
    if (!text) return undefined;
    const klein = text.toLowerCase();
    const vorhanden = d.places.find(
      (place) => place.id === text || place.historicalName.toLowerCase() === klein || place.modernName?.toLowerCase() === klein,
    );
    if (vorhanden) return vorhanden.id;
    const id = neueId('app-ort-');
    d.places.push({ id, historicalName: text });
    bericht.push(`Neuer Ort: ${text}`);
    return id;
  }
}
