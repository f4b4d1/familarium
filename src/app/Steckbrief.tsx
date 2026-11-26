// Steckbrief einer Person: Lebensdaten mit allen Angaben, Namen, Familie, Recherche.

import { useState } from 'react';
import { formatFuzzyDate } from '../domain/dates.ts';
import type { EventClaim } from '../domain/schema.ts';
import { CONFIDENCE_LABEL, EVENT_LABEL, KIND_LABEL, ordinal, type Modell } from './modell.ts';

const STATUS_LABEL: Record<string, string> = { suggested: 'Vorschlag', rejected: 'verworfen' };

function ClaimList({ m, claims }: { m: Modell; claims: EventClaim[] }) {
  return (
    <ul className="claims">
      {claims.map((claim) => (
        <li key={claim.id}>
          {claim.date ? formatFuzzyDate(claim.date) : claim.value ?? '–'}
          {claim.placeId ? ` in ${m.placeName(claim.placeId)}` : ''}
          {claim.cause ? ` (${claim.cause})` : ''}
          {' · '}
          <span className="muted">{m.source(claim.citation.sourceId)?.title}</span>
          {claim.citation.location ? <span className="muted">, {claim.citation.location}</span> : null}
          {' · '}
          {CONFIDENCE_LABEL[claim.confidence]}
          {claim.preferred ? ' · bevorzugt' : ''}
          {STATUS_LABEL[claim.status] ? ` · ${STATUS_LABEL[claim.status]}` : ''}
          {claim.verbatim ? (
            <div>
              Wortlaut: <span className="verbatim">„{claim.verbatim}"</span>
              {claim.verbatimAlternatives?.length ? (
                <span className="muted"> – andere Lesarten: {claim.verbatimAlternatives.join(', ')}</span>
              ) : null}
            </div>
          ) : null}
          {claim.needsReview ? <span className="badge warn">Lesung prüfen</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Fact({ m, label, claims }: { m: Modell; label: string; claims: EventClaim[] }) {
  const [open, setOpen] = useState(false);
  const accepted = claims.filter((claim) => claim.status === 'accepted');
  const main = accepted.find((claim) => claim.preferred) ?? accepted[0] ?? claims[0]!;
  const text =
    [main.date ? formatFuzzyDate(main.date) : undefined, m.placeName(main.placeId), main.value === m.placeName(main.placeId) ? undefined : main.value, main.cause ? `(${main.cause})` : undefined]
      .filter(Boolean)
      .join(' · ') || 'ohne Datum';
  return (
    <div className="fact">
      <span className="label">{label}</span>
      <span>
        {text}{' '}
        <button className="linklike" onClick={() => setOpen(!open)}>
          {claims.length > 1 ? `${claims.length} Angaben` : 'Beleg'}
        </button>
        {claims.some((claim) => claim.needsReview) ? <span className="badge warn"> prüfen</span> : null}
        {main.status === 'suggested' ? <span className="badge warn"> Vorschlag</span> : null}
      </span>
      {open ? <ClaimList m={m} claims={claims} /> : null}
    </div>
  );
}

function PersonLink({ m, id, onSelect }: { m: Modell; id: string; onSelect: (id: string) => void }) {
  const s = m.kurz(id);
  return (
    <button className="linklike" onClick={() => onSelect(id)}>
      {s.name}
    </button>
  );
}

export function Steckbrief({ m, personId, onSelect, onClose, onShowInTree, onShowInOriginal }: {
  m: Modell;
  personId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Wechselt zum Stammbaum und zeigt die Person dort; fehlt im Stammbaum-Tab selbst. */
  onShowInTree?: (id: string) => void;
  /** Wechselt zum Original und zeigt das Kästchen der Person; fehlt im Original-Tab selbst. */
  onShowInOriginal?: (id: string) => void;
}) {
  const person = m.index.person(personId)!;
  const s = m.kurz(personId);
  const { father, mother } = m.parentsOf(personId);
  const partnerships = m.partnershipsSorted(personId);
  const questions = m.dataset.researchQuestions.filter((question) => question.personIds.includes(personId));
  const otherNames = person.names.filter((name) => `${name.given ?? ''} ${name.surname ?? ''}`.trim() !== s.name);
  // Wortlaut des ganzen Kästchens aus dem Original (ADR 0004), Zeilen im Original durch „ / " getrennt.
  const wortlaut = person.names.find((name) => name.verbatim && m.source(name.citation.sourceId)?.kind === 'original')?.verbatim;

  return (
    <aside className="profile" aria-label="Steckbrief">
      <header>
        <div>
          <h2>{s.name}</h2>
          {s.birthSurname ? <div className="sub">geb. {s.birthSurname}</div> : null}
        </div>
        <button className="close" onClick={onClose} aria-label="Steckbrief schließen">
          ✕
        </button>
      </header>
      <div className="badges">
        {s.generationLabel ? <span className="badge">Generation {s.generationLabel}</span> : null}
        {s.kekule.length ? <span className="badge accent">Ahnennummer {s.kekule.join(' und ')}</span> : null}
        {s.kekule.length > 1 ? <span className="badge accent">Ahnenschwund</span> : null}
        {s.protected ? <span className="badge">🔒 geschützt</span> : null}
        {s.mentioned ? <span className="badge">nur erwähnt</span> : null}
        {s.suggested ? <span className="badge warn">Vorschlag aus Recherche</span> : null}
      </div>
      <div className="steckbrief-aktionen">
        {onShowInTree && m.imBaum(personId) ? (
          <button className="tool wide" onClick={() => onShowInTree(personId)}>
            Im Stammbaum zeigen
          </button>
        ) : null}
        {onShowInOriginal && m.regionen(personId).length > 0 ? (
          <button className="tool wide" onClick={() => onShowInOriginal(personId)}>
            Im Original zeigen
          </button>
        ) : null}
      </div>

      {wortlaut ? (
        <section>
          <h3>Im Original</h3>
          <blockquote className="wortlaut">
            {wortlaut.split(' / ').map((zeile, i) => (
              <div key={i}>{zeile}</div>
            ))}
          </blockquote>
        </section>
      ) : null}

      <section>
        <h3>Lebensdaten</h3>
        {person.events.length === 0 ? <p className="muted">Keine Angaben.</p> : null}
        {person.events.map((event) => (
          <Fact m={m} key={event.id} label={EVENT_LABEL[event.type] ?? event.type} claims={event.claims} />
        ))}
      </section>

      {otherNames.length > 0 ? (
        <section>
          <h3>Namen</h3>
          {person.names.map((name) => (
            <div key={name.id} className="fact">
              <span className="label">{{ birth: 'Geburtsname', married: 'Ehename', current: 'heute', variant: 'Variante' }[name.type]}</span>
              <span>
                {[name.given, name.surname].filter(Boolean).join(' ')}
                {name.status === 'suggested' ? <span className="badge warn"> Vorschlag</span> : null}
              </span>
            </div>
          ))}
        </section>
      ) : null}

      <section>
        <h3>Familie</h3>
        <div className="fact">
          <span className="label">Eltern</span>
          <span>
            {father ? <PersonLink m={m} id={father} onSelect={onSelect} /> : 'unbekannt'}
            {' & '}
            {mother ? <PersonLink m={m} id={mother} onSelect={onSelect} /> : 'unbekannt'}
          </span>
        </div>
        {partnerships.map((partnership, i) => {
          const partnerId = m.index.partnerOf(partnership, personId);
          const marriage = m.marriageText(partnership);
          return (
            <div key={partnership.id} className="fact">
              <span className="label">{partnerships.length > 1 ? `${ordinal(i + 1)}. Ehe` : partnership.kind === 'marriage' ? 'Ehe' : 'Verbindung'}</span>
              <span>
                {partnerId ? <PersonLink m={m} id={partnerId} onSelect={onSelect} /> : 'Partner unbekannt'}
                {marriage ? <span className="muted"> · {marriage}</span> : null}
                {m.isDivorced(partnership) ? <span className="muted"> · geschieden</span> : null}
                <br />
                {m.childrenOf(partnership).map((child, k) => (
                  <span key={child.id}>
                    {k > 0 ? ', ' : 'Kinder: '}
                    <PersonLink m={m} id={child.id} onSelect={onSelect} />
                    {KIND_LABEL[child.kind] ? <span className="muted"> ({KIND_LABEL[child.kind]})</span> : null}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </section>

      {questions.length > 0 ? (
        <section>
          <h3>Recherche</h3>
          {questions.map((question) => (
            <div key={question.id} className="fact">
              <span className="label">{{ open: 'offen', queued: 'vorgemerkt', 'in-progress': 'in Arbeit', answered: 'beantwortet', unsuccessful: 'erfolglos' }[question.status]}</span>
              <span>
                {question.question}
                <br />
                <span className="muted">{question.attempts.length} Suchversuch(e)</span>
              </span>
            </div>
          ))}
        </section>
      ) : null}
    </aside>
  );
}
