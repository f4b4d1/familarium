// Vorschläge aus der Recherche sammeln, damit der Nutzer sie bestätigt oder verwirft (ohne Oberfläche, testbar).
//
// Ein Vorschlag ist entweder
// - eine neue, vorgeschlagene Person samt allen ihren vorgeschlagenen Angaben und Verwandtschaften
//   (wird als Ganzes übernommen oder verworfen; Einzelnes lässt sich danach im Steckbrief verwerfen), oder
// - eine einzelne vorgeschlagene Angabe zu einer bestehenden Person oder Ehe.

import { formatName } from '../../domain/dataset.ts';
import type { EventClaim, NameClaim, Parentage, Partnership } from '../../domain/schema.ts';
import { CONFIDENCE_LABEL, EVENT_LABEL, KIND_LABEL, type Modell } from '../modell.ts';

export interface VorschlagZeile {
  claimId: string;
  text: string;
  sicherheit: string;
}

export interface Vorschlag {
  /** `person:<id>` für eine neue Person, sonst `angabe:<Kennung der Angabe>`. */
  id: string;
  titel: string;
  /** Vorgeschlagene Person, die mit übernommen oder verworfen wird. */
  personId?: string;
  /** Beteiligte Personen zum Anklicken. */
  personIds: string[];
  zeilen: VorschlagZeile[];
  /** Forschungsfragen, aus denen der Vorschlag stammt. */
  frageIds: string[];
  /** Titel der Quellen. */
  quellen: string[];
}

const NAMENS_ART: Record<NameClaim['type'], string> = { birth: 'Geburtsname', married: 'Ehename', current: 'heutiger Name', variant: 'Namensvariante' };

export function findeVorschlaege(m: Modell): Vorschlag[] {
  const { dataset } = m;
  const name = (id: string | null) => (id ? m.kurz(id).name : 'N. N.');
  const paarName = (pa: Partnership) => pa.partners.map(name).join(' ⚭ ');
  const erledigt = new Set<string>();
  const ergebnis: Vorschlag[] = [];

  const zeileName = (claim: NameClaim) => `${NAMENS_ART[claim.type]}: ${formatName(claim)}`;
  const zeileEreignis = (typ: string, claim: EventClaim, wer?: string) => {
    const inhalt = [claim.value, m.claimText(claim)].filter(Boolean).join(', ') || claim.verbatim || '?';
    return `${EVENT_LABEL[typ] ?? typ}${wer ? ` ${wer}` : ''}: ${inhalt}`;
  };
  const zeileKind = (pa: Partnership, kind: Parentage) =>
    `${name(kind.childId)} ist ${KIND_LABEL[kind.kind] ?? 'Kind'} von ${pa.partners.filter(Boolean).map(name).join(' und ') || 'unbekannten Eltern'}`;
  const zeile = (claim: { id: string; confidence: string }, text: string): VorschlagZeile => {
    erledigt.add(claim.id);
    return { claimId: claim.id, text, sicherheit: CONFIDENCE_LABEL[claim.confidence] ?? claim.confidence };
  };
  const herkunft = (claims: { researchQuestionId?: string; citation: { sourceId: string } }[]) => ({
    frageIds: [...new Set(claims.map((claim) => claim.researchQuestionId).filter((id): id is string => !!id))],
    quellen: [...new Set(claims.map((claim) => m.source(claim.citation.sourceId)?.title).filter((titel): titel is string => !!titel))],
  });
  const vorgeschlagen = <T extends { status: string }>(claims: readonly T[]) => claims.filter((claim) => claim.status === 'suggested');

  // Neue Personen mit allem, was an ihnen hängt.
  for (const person of dataset.persons.filter((candidate) => candidate.status === 'suggested')) {
    const claims: (NameClaim | EventClaim | Parentage)[] = [];
    const zeilen: VorschlagZeile[] = [];
    const personIds = new Set<string>([person.id]);
    let beziehung = '';
    for (const claim of vorgeschlagen(person.names)) {
      claims.push(claim);
      zeilen.push(zeile(claim, zeileName(claim)));
    }
    for (const event of person.events) {
      for (const claim of vorgeschlagen(event.claims)) {
        claims.push(claim);
        zeilen.push(zeile(claim, zeileEreignis(event.type, claim)));
      }
    }
    for (const pa of dataset.partnerships) {
      const istPartner = pa.partners.includes(person.id);
      for (const kind of vorgeschlagen(pa.children)) {
        if ((!istPartner && kind.childId !== person.id) || erledigt.has(kind.id)) continue;
        claims.push(kind);
        zeilen.push(zeile(kind, zeileKind(pa, kind)));
        if (istPartner) {
          personIds.add(kind.childId);
          beziehung ||= `${person.sex === 'm' ? 'Vater' : person.sex === 'f' ? 'Mutter' : 'Elternteil'} von ${name(kind.childId)}`;
        } else {
          for (const partner of pa.partners) if (partner) personIds.add(partner);
          beziehung ||= `Kind von ${pa.partners.filter(Boolean).map(name).join(' und ')}`;
        }
      }
      if (!istPartner) continue;
      for (const event of pa.events) {
        for (const claim of vorgeschlagen(event.claims)) {
          claims.push(claim);
          zeilen.push(zeile(claim, zeileEreignis(event.type, claim, paarName(pa))));
        }
      }
    }
    ergebnis.push({
      id: `person:${person.id}`,
      titel: `Neue Person: ${name(person.id)}${beziehung ? ` – ${beziehung}` : ''}`,
      personId: person.id,
      personIds: [...personIds],
      zeilen,
      ...herkunft(claims),
    });
  }

  // Einzelne Angaben zu bestehenden Personen und Ehen.
  const einzeln = (claim: NameClaim | EventClaim | Parentage, titel: string, text: string, personIds: string[]) => {
    if (erledigt.has(claim.id)) return;
    ergebnis.push({ id: `angabe:${claim.id}`, titel, personIds, zeilen: [zeile(claim, text)], ...herkunft([claim]) });
  };
  for (const person of dataset.persons.filter((candidate) => candidate.status !== 'suggested')) {
    for (const claim of vorgeschlagen(person.names)) einzeln(claim, name(person.id), zeileName(claim), [person.id]);
    for (const event of person.events) {
      for (const claim of vorgeschlagen(event.claims)) einzeln(claim, name(person.id), zeileEreignis(event.type, claim), [person.id]);
    }
  }
  for (const pa of dataset.partnerships) {
    const partner = pa.partners.filter((id): id is string => !!id);
    for (const event of pa.events) {
      for (const claim of vorgeschlagen(event.claims)) einzeln(claim, paarName(pa), zeileEreignis(event.type, claim), partner);
    }
    for (const kind of vorgeschlagen(pa.children)) einzeln(kind, name(kind.childId), zeileKind(pa, kind), [kind.childId, ...partner]);
  }
  return ergebnis;
}
