// Tab „Recherche": gestellte Forschungsfragen und Lücken im Datenbestand als Vorschläge, nach Stufen geordnet.
// „Vormerken" macht aus einer Lücke eine Forschungsfrage, die Claude in einer Recherche-Sitzung bearbeitet.

import { useMemo, useState } from 'react';
import type { ResearchQuestion } from '../../domain/schema.ts';
import { frageAnlegen } from '../bearbeiten/aenderungen.ts';
import { useBearbeitung } from '../bearbeiten/Kontext.tsx';
import type { Modell } from '../modell.ts';
import { FrageDialog } from './FrageDialog.tsx';
import { findeLuecken, STUFEN, type Luecke, type LueckenArt } from './luecken.ts';

export const FRAGE_STATUS: Record<ResearchQuestion['status'], string> = {
  queued: 'vorgemerkt',
  'in-progress': 'in Arbeit',
  open: 'offen',
  unsuccessful: 'erfolglos',
  answered: 'beantwortet',
};
const STATUS_REIHENFOLGE = Object.keys(FRAGE_STATUS) as ResearchQuestion['status'][];

const ARTEN: { id: LueckenArt | 'alle'; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: 'eltern', label: 'Eltern' },
  { id: 'partner', label: 'Partner' },
  { id: 'geburt', label: 'Geburt' },
  { id: 'tod', label: 'Tod' },
  { id: 'heirat', label: 'Heirat' },
];

function Personen({ m, ids, onSelect }: { m: Modell; ids: string[]; onSelect: (id: string) => void }) {
  return (
    <span className="muted klein">
      {ids.map((id, i) => {
        const s = m.kurz(id);
        const zusatz = [s.years, s.kekule.length ? `Ahnennr. ${s.kekule.join(', ')}` : '', s.generationLabel ? `Gen. ${s.generationLabel}` : '']
          .filter(Boolean)
          .join(' · ');
        return (
          <span key={id}>
            {i > 0 ? ' und ' : ''}
            <button className="linklike" onClick={() => onSelect(id)}>
              {s.name}
            </button>
            {zusatz ? ` (${zusatz})` : ''}
          </span>
        );
      })}
    </span>
  );
}

export function Recherche({ m, selected, onSelect }: { m: Modell; selected: string | null; onSelect: (id: string) => void }) {
  const { aendere } = useBearbeitung();
  const [art, setArt] = useState<LueckenArt | 'alle'>('alle');
  const [dialog, setDialog] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const luecken = useMemo(() => findeLuecken(m), [m]);
  const gefiltert = art === 'alle' ? luecken : luecken.filter((luecke) => luecke.art === art);
  const fragen = [...m.dataset.researchQuestions].sort(
    (a, b) => STATUS_REIHENFOLGE.indexOf(a.status) - STATUS_REIHENFOLGE.indexOf(b.status) || a.createdAt.localeCompare(b.createdAt),
  );

  const vormerken = async (luecke: Luecke) =>
    setFehler(
      await aendere(`Frage ${luecke.geschuetzt ? 'angelegt' : 'vorgemerkt'}: ${luecke.frage}`, (d) =>
        frageAnlegen(d, { question: luecke.frage, personIds: luecke.personIds, gapId: luecke.id, status: luecke.geschuetzt ? 'open' : 'queued' }).daten,
      ),
    );
  const gewaehlt = (ids: string[]) => (selected && ids.includes(selected) ? 'gewaehlt' : undefined);

  return (
    <div className="seite breit recherche">
      <section>
        <div className="recherche-kopf">
          <h2>Forschungsfragen</h2>
          <button className="tool wide" onClick={() => setDialog(true)}>
            + Eigene Frage
          </button>
        </div>
        <p className="muted">
          Vorgemerkte Fragen bearbeitet Claude in einer Recherche-Sitzung. Was Claude findet, erscheint als Vorschlag, den du bestätigst.
          Fragen zu geschützten Personen (🔒) bleiben offen bei dir.
        </p>
        {fehler ? (
          <p className="dialog-fehler" role="alert">
            {fehler}
          </p>
        ) : null}
        {fragen.length === 0 ? (
          <p className="muted leer">Noch keine Fragen. Merke unten Lücken vor oder stelle eine eigene Frage.</p>
        ) : (
          <ul className="recherche-liste">
            {fragen.map((frage) => (
              <li key={frage.id} className={gewaehlt(frage.personIds)}>
                <span className={`badge status-${frage.status}`}>{FRAGE_STATUS[frage.status]}</span>
                <div>
                  <div>{frage.question}</div>
                  <Personen m={m} ids={frage.personIds} onSelect={onSelect} />
                  {frage.attempts.length > 0 ? <div className="muted klein">{frage.attempts.length} Suchversuch(e)</div> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="recherche-kopf">
          <h2>Lücken</h2>
          <div className="segmented" role="group" aria-label="Art der Lücke">
            {ARTEN.map((eintrag) => (
              <button key={eintrag.id} aria-pressed={art === eintrag.id} onClick={() => setArt(eintrag.id)}>
                {eintrag.label}
              </button>
            ))}
          </div>
        </div>
        <p className="muted">
          Was im Stammbaum fehlt, in der Reihenfolge der Recherche. Lebensumstände wie Beruf oder Wohnort erkennt die App nicht selbst; dafür
          eine eigene Frage stellen.
        </p>
        {STUFEN.map(({ stufe, titel, text }) => {
          const liste = gefiltert.filter((luecke) => luecke.stufe === stufe);
          return (
            <details key={stufe} className="stufe" open={stufe === 1}>
              <summary>
                <strong>{titel}</strong> <span className="muted">({liste.length})</span>
                <div className="muted klein">{text}</div>
              </summary>
              {liste.length === 0 ? (
                <p className="muted leer">Keine Lücken in dieser Stufe.</p>
              ) : (
                <ul className="recherche-liste">
                  {liste.map((luecke) => (
                    <li key={luecke.id} className={gewaehlt(luecke.personIds)}>
                      <div>
                        <div>
                          {luecke.frage} {luecke.geschuetzt ? <span className="badge">🔒 nur Familienwissen</span> : null}
                        </div>
                        <Personen m={m} ids={luecke.personIds} onSelect={onSelect} />
                      </div>
                      <button
                        className="mini-knopf"
                        onClick={() => vormerken(luecke)}
                        title={luecke.geschuetzt ? 'Als offene Frage anlegen (nicht für Claude)' : 'Für Claude vormerken'}
                      >
                        {luecke.geschuetzt ? 'Als Frage anlegen' : 'Vormerken'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          );
        })}
      </section>

      {dialog ? <FrageDialog m={m} onClose={() => setDialog(false)} /> : null}
    </div>
  );
}
