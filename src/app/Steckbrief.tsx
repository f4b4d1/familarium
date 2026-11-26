// Steckbrief einer Person: Lebensdaten mit allen Angaben, Namen, Familie, Recherche.
// Mit „Bearbeiten" erscheinen Knöpfe zum Hinzufügen, Ändern, Verwerfen und Bevorzugen (Formulare in bearbeiten/).

import { useState } from 'react';
import { formatFuzzyDate } from '../domain/dates.ts';
import type { EventClaim, NameClaim, Parentage, Partnership } from '../domain/schema.ts';
import {
  angabeBevorzugen,
  angabeLoeschen,
  angabeStatus,
  darfLoeschen,
  geschlechtSetzen,
  istAusOriginal,
  kindEntfernen,
  type Ziel,
} from './bearbeiten/aenderungen.ts';
import { AngabeDialog, ElternDialog, KindDialog, LoeschenDialog, NameDialog, PartnerDialog } from './bearbeiten/Formulare.tsx';
import { useBearbeitung } from './bearbeiten/Kontext.tsx';
import { FrageDialog } from './recherche/FrageDialog.tsx';
import { FRAGE_STATUS } from './recherche/FrageEintrag.tsx';
import { CONFIDENCE_LABEL, EVENT_LABEL, KIND_LABEL, ordinal, type Modell } from './modell.ts';

const STATUS_LABEL: Record<string, string> = { suggested: 'Vorschlag', rejected: 'verworfen' };
const NAMENS_LABEL: Record<NameClaim['type'], string> = { birth: 'Geburtsname', married: 'Ehename', current: 'heute', variant: 'Variante' };

type Offen =
  | { art: 'angabe'; ziel: Ziel; typ?: string; angabe?: EventClaim }
  | { art: 'name'; name?: NameClaim }
  | { art: 'partner' }
  | { art: 'kind'; partnershipId: string }
  | { art: 'eltern' }
  | { art: 'loeschen' }
  | { art: 'frage' }
  | null;

/** Knöpfe an einer einzelnen Angabe (nur im Bearbeiten-Modus). */
function AngabeKnoepfe({ angabe, geschwister, onAendern }: {
  angabe: EventClaim | NameClaim | Parentage;
  /** Alle Angaben derselben Sache (für „bevorzugen"). */
  geschwister: readonly { status: string; preferred?: boolean }[];
  onAendern?: () => void;
}) {
  const { daten, aendere } = useBearbeitung();
  const [fehler, setFehler] = useState<string | null>(null);
  const original = istAusOriginal(daten, angabe);
  const los = async (beschreibung: string, aenderung: Parameters<typeof aendere>[1]) => setFehler(await aendere(beschreibung, aenderung));
  const mehrere = geschwister.filter((g) => g.status === 'accepted').length > 1 || (angabe.status === 'rejected' && geschwister.length > 1);
  return (
    <span className="angabe-knoepfe">
      {!original && onAendern ? (
        <button className="mini-knopf" onClick={onAendern}>
          ändern
        </button>
      ) : null}
      {!original ? (
        <button className="mini-knopf" onClick={() => los('Angabe gelöscht', (d) => angabeLoeschen(d, angabe.id))}>
          löschen
        </button>
      ) : angabe.status === 'rejected' ? (
        <button className="mini-knopf" onClick={() => los('Angabe wiederhergestellt', (d) => angabeStatus(d, angabe.id, 'accepted'))}>
          wiederherstellen
        </button>
      ) : (
        <button className="mini-knopf" onClick={() => los('Angabe verworfen', (d) => angabeStatus(d, angabe.id, 'rejected'))}>
          verwerfen
        </button>
      )}
      {mehrere && !angabe.preferred ? (
        <button className="mini-knopf" onClick={() => los('Angabe bevorzugt', (d) => angabeBevorzugen(d, angabe.id))}>
          bevorzugen
        </button>
      ) : null}
      {fehler ? <span className="dialog-fehler klein">{fehler}</span> : null}
    </span>
  );
}

function ClaimList({ m, claims, bearbeiten, onAendern }: {
  m: Modell;
  claims: EventClaim[];
  bearbeiten?: boolean;
  onAendern?: (angabe: EventClaim) => void;
}) {
  return (
    <ul className="claims">
      {claims.map((claim) => (
        <li key={claim.id} className={claim.status === 'rejected' ? 'verworfen' : undefined}>
          {claim.date ? formatFuzzyDate(claim.date) : (claim.value ?? '–')}
          {claim.date && claim.value && claim.value !== m.placeName(claim.placeId) ? ` · ${claim.value}` : ''}
          {claim.placeId ? ` in ${m.placeName(claim.placeId)}` : ''}
          {claim.cause ? ` (${claim.cause})` : ''}
          {' · '}
          <span className="muted">{m.source(claim.citation.sourceId)?.title}</span>
          {claim.citation.location ? <span className="muted">, {claim.citation.location}</span> : null}
          {' · '}
          {CONFIDENCE_LABEL[claim.confidence]}
          {claim.preferred ? ' · bevorzugt' : ''}
          {STATUS_LABEL[claim.status] ? ` · ${STATUS_LABEL[claim.status]}` : ''}
          {claim.note ? <div className="muted">Notiz: {claim.note}</div> : null}
          {claim.verbatim ? (
            <div>
              Wortlaut: <span className="verbatim">„{claim.verbatim}"</span>
              {claim.verbatimAlternatives?.length ? (
                <span className="muted"> – andere Lesarten: {claim.verbatimAlternatives.join(', ')}</span>
              ) : null}
            </div>
          ) : null}
          {claim.needsReview ? <span className="badge warn">Lesung prüfen</span> : null}
          {bearbeiten ? <AngabeKnoepfe angabe={claim} geschwister={claims} onAendern={onAendern ? () => onAendern(claim) : undefined} /> : null}
        </li>
      ))}
    </ul>
  );
}

function Fact({ m, label, claims, bearbeiten, onAendern, onNeu }: {
  m: Modell;
  label: string;
  claims: EventClaim[];
  bearbeiten?: boolean;
  onAendern?: (angabe: EventClaim) => void;
  onNeu?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const accepted = claims.filter((claim) => claim.status === 'accepted');
  const main = accepted.find((claim) => claim.preferred) ?? accepted[0] ?? claims[0]!;
  const text =
    [
      main.date ? formatFuzzyDate(main.date) : undefined,
      m.placeName(main.placeId),
      main.value === m.placeName(main.placeId) ? undefined : main.value,
      main.cause ? `(${main.cause})` : undefined,
    ]
      .filter(Boolean)
      .join(' · ') || 'ohne Datum';
  return (
    <div className="fact">
      <span className="label">{label}</span>
      <span>
        {accepted.length === 0 ? <span className="muted">alle Angaben verworfen</span> : text}{' '}
        {bearbeiten ? null : (
          <button className="linklike" onClick={() => setOpen(!open)}>
            {claims.length > 1 ? `${claims.length} Angaben` : 'Beleg'}
          </button>
        )}
        {claims.some((claim) => claim.needsReview) ? <span className="badge warn"> prüfen</span> : null}
        {main.status === 'suggested' ? <span className="badge warn"> Vorschlag</span> : null}
        {bearbeiten && onNeu ? (
          <button className="mini-knopf" onClick={onNeu}>
            + weitere Angabe
          </button>
        ) : null}
      </span>
      {open || bearbeiten ? <ClaimList m={m} claims={claims} bearbeiten={bearbeiten} onAendern={onAendern} /> : null}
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

/** Kind-Zuordnung samt Beleg, um sie im Bearbeiten-Modus lösen zu können. */
function zuordnung(partnership: Partnership, childId: string): Parentage | undefined {
  return partnership.children.find((child) => child.childId === childId && child.status !== 'rejected');
}

export function Steckbrief({ m, personId, onSelect, onClose, onShowInTree, onShowInOriginal, onShowQuestion }: {
  m: Modell;
  personId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Wechselt zum Stammbaum und zeigt die Person dort; fehlt im Stammbaum-Tab selbst. */
  onShowInTree?: (id: string) => void;
  /** Wechselt zum Original und zeigt das Kästchen der Person; fehlt im Original-Tab selbst. */
  onShowInOriginal?: (id: string) => void;
  /** Wechselt zur Recherche und klappt die Forschungsfrage auf. */
  onShowQuestion?: (questionId: string) => void;
}) {
  const { daten, aendere } = useBearbeitung();
  const [bearbeiten, setBearbeiten] = useState(false);
  const [offen, setOffen] = useState<Offen>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const person = m.index.person(personId)!;
  const s = m.kurz(personId);
  const parentLink = m.index.parentLinksOf(personId)[0];
  const { father, mother } = m.parentsOf(personId);
  const partnerships = m.partnershipsSorted(personId);
  const questions = m.dataset.researchQuestions.filter((question) => question.personIds.includes(personId));
  const otherNames = person.names.filter((name) => `${name.given ?? ''} ${name.surname ?? ''}`.trim() !== s.name);
  // Wortlaut des ganzen Kästchens aus dem Original (ADR 0004), Zeilen im Original durch „ / " getrennt.
  const wortlaut = person.names.find((name) => name.verbatim && m.source(name.citation.sourceId)?.kind === 'original')?.verbatim;
  const los = async (beschreibung: string, aenderung: Parameters<typeof aendere>[1]) => setFehler(await aendere(beschreibung, aenderung));

  return (
    <aside className={bearbeiten ? 'profile bearbeiten' : 'profile'} aria-label="Steckbrief">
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
        <button className={bearbeiten ? 'tool wide haupt' : 'tool wide'} onClick={() => setBearbeiten(!bearbeiten)}>
          {bearbeiten ? 'Fertig' : 'Bearbeiten'}
        </button>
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
      {bearbeiten ? (
        <p className="muted klein bearbeiten-hinweis">
          Angaben aus dem Original bleiben wörtlich. Sie lassen sich nur verwerfen oder durch eine eigene, bevorzugte Angabe ersetzen.
        </p>
      ) : null}
      {fehler ? (
        <p className="dialog-fehler" role="alert">
          {fehler}
        </p>
      ) : null}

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
          <Fact
            m={m}
            key={event.id}
            label={EVENT_LABEL[event.type] ?? event.type}
            claims={event.claims}
            bearbeiten={bearbeiten}
            onAendern={(angabe) => setOffen({ art: 'angabe', ziel: { person: personId }, angabe })}
            onNeu={() => setOffen({ art: 'angabe', ziel: { person: personId }, typ: event.type })}
          />
        ))}
        {bearbeiten ? (
          <button className="tool wide neu" onClick={() => setOffen({ art: 'angabe', ziel: { person: personId } })}>
            + Angabe hinzufügen
          </button>
        ) : null}
      </section>

      {otherNames.length > 0 || bearbeiten ? (
        <section>
          <h3>Namen</h3>
          {person.names.map((name) => (
            <div key={name.id} className={name.status === 'rejected' ? 'fact verworfen' : 'fact'}>
              <span className="label">{NAMENS_LABEL[name.type]}</span>
              <span>
                {[name.given, name.surname].filter(Boolean).join(' ')}
                {name.callName ? <span className="muted"> (Rufname {name.callName})</span> : null}
                {name.status === 'suggested' ? <span className="badge warn"> Vorschlag</span> : null}
                {name.status === 'rejected' ? <span className="muted"> · verworfen</span> : null}
                {bearbeiten ? (
                  <>
                    <br />
                    <span className="muted klein">
                      {m.source(name.citation.sourceId)?.title} · {CONFIDENCE_LABEL[name.confidence]}
                    </span>
                    <AngabeKnoepfe angabe={name} geschwister={person.names} onAendern={() => setOffen({ art: 'name', name })} />
                  </>
                ) : null}
              </span>
            </div>
          ))}
          {bearbeiten ? (
            <button className="tool wide neu" onClick={() => setOffen({ art: 'name' })}>
              + Name hinzufügen
            </button>
          ) : null}
        </section>
      ) : null}

      {bearbeiten ? (
        <section>
          <h3>Geschlecht</h3>
          <span className="segmented" role="group" aria-label="Geschlecht">
            {(
              [
                ['m', 'männlich'],
                ['f', 'weiblich'],
                ['u', 'unbekannt'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={person.sex === id}
                onClick={() => person.sex !== id && los(`Geschlecht von ${s.name}`, (d) => geschlechtSetzen(d, personId, id))}
              >
                {label}
              </button>
            ))}
          </span>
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
            {bearbeiten && parentLink ? (
              <span className="angabe-knoepfe">
                <button
                  className="mini-knopf"
                  onClick={() => los(`Eltern von ${s.name} gelöst`, (d) => kindEntfernen(d, parentLink.partnership.id, personId))}
                >
                  {istAusOriginal(daten, parentLink.parentage) ? 'Zuordnung verwerfen' : 'Zuordnung löschen'}
                </button>
              </span>
            ) : null}
            {bearbeiten && !parentLink ? (
              <button className="mini-knopf" onClick={() => setOffen({ art: 'eltern' })}>
                + Eltern eintragen
              </button>
            ) : null}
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
                {bearbeiten ? (
                  <>
                    {partnership.events.map((event) => (
                      <div key={event.id} className="ehe-angaben">
                        <span className="muted">{EVENT_LABEL[event.type]}:</span>
                        <ClaimList
                          m={m}
                          claims={event.claims}
                          bearbeiten
                          onAendern={(angabe) => setOffen({ art: 'angabe', ziel: { partnerschaft: partnership.id }, angabe })}
                        />
                      </div>
                    ))}
                    <button className="mini-knopf" onClick={() => setOffen({ art: 'angabe', ziel: { partnerschaft: partnership.id } })}>
                      + Heirat, Scheidung …
                    </button>
                    <ul className="kinder-liste">
                      {m.childrenOf(partnership).map((child) => {
                        const z = zuordnung(partnership, child.id);
                        return (
                          <li key={child.id}>
                            <PersonLink m={m} id={child.id} onSelect={onSelect} />
                            {KIND_LABEL[child.kind] ? <span className="muted"> ({KIND_LABEL[child.kind]})</span> : null}
                            {z ? (
                              <button
                                className="mini-knopf"
                                onClick={() => los(`${m.kurz(child.id).name} aus der Familie genommen`, (d) => kindEntfernen(d, partnership.id, child.id))}
                              >
                                {istAusOriginal(daten, z) ? 'Zuordnung verwerfen' : 'aus Familie nehmen'}
                              </button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                    <button className="mini-knopf" onClick={() => setOffen({ art: 'kind', partnershipId: partnership.id })}>
                      + Kind
                    </button>
                  </>
                ) : (
                  m.childrenOf(partnership).map((child, k) => (
                    <span key={child.id}>
                      {k > 0 ? ', ' : 'Kinder: '}
                      <PersonLink m={m} id={child.id} onSelect={onSelect} />
                      {KIND_LABEL[child.kind] ? <span className="muted"> ({KIND_LABEL[child.kind]})</span> : null}
                    </span>
                  ))
                )}
              </span>
            </div>
          );
        })}
        {bearbeiten ? (
          <button className="tool wide neu" onClick={() => setOffen({ art: 'partner' })}>
            + Partner / Ehe hinzufügen
          </button>
        ) : null}
      </section>

      {questions.length > 0 || bearbeiten ? (
        <section>
          <h3>Recherche</h3>
          {questions.map((question) => (
            <div key={question.id} className="fact">
              <span className="label">{FRAGE_STATUS[question.status]}</span>
              <span>
                {onShowQuestion ? (
                  <button className="linklike" onClick={() => onShowQuestion(question.id)}>
                    {question.question}
                  </button>
                ) : (
                  question.question
                )}
                <br />
                <span className="muted">{question.attempts.length} Suchversuch(e)</span>
              </span>
            </div>
          ))}
          {bearbeiten ? (
            <button className="tool wide neu" onClick={() => setOffen({ art: 'frage' })}>
              + Frage stellen
            </button>
          ) : null}
        </section>
      ) : null}

      {bearbeiten && darfLoeschen(daten, personId) ? (
        <section>
          <button className="tool wide gefahr" onClick={() => setOffen({ art: 'loeschen' })}>
            Person löschen
          </button>
        </section>
      ) : null}

      {offen?.art === 'angabe' ? (
        <AngabeDialog m={m} ziel={offen.ziel} wer={s.name} typ={offen.typ} angabe={offen.angabe} onClose={() => setOffen(null)} />
      ) : null}
      {offen?.art === 'name' ? <NameDialog personId={personId} wer={s.name} name={offen.name} onClose={() => setOffen(null)} /> : null}
      {offen?.art === 'partner' ? <PartnerDialog m={m} personId={personId} onClose={() => setOffen(null)} /> : null}
      {offen?.art === 'kind' ? <KindDialog m={m} partnershipId={offen.partnershipId} onClose={() => setOffen(null)} /> : null}
      {offen?.art === 'eltern' ? <ElternDialog m={m} personId={personId} onClose={() => setOffen(null)} /> : null}
      {offen?.art === 'frage' ? <FrageDialog m={m} personIds={[personId]} onClose={() => setOffen(null)} /> : null}
      {offen?.art === 'loeschen' ? <LoeschenDialog m={m} personId={personId} onClose={() => setOffen(null)} onGeloescht={onClose} /> : null}
    </aside>
  );
}
