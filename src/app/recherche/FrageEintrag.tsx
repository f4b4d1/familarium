// Eine Forschungsfrage in der Liste des Tabs Recherche. Aufgeklappt: Status, Notiz, Suchversuche und Knöpfe
// zum Ändern, Eintragen und Löschen; bei „erfolglos" die nächsten Schritte (Portale, Archivanfrage).

import { useState } from 'react';
import type { ResearchQuestion } from '../../domain/schema.ts';
import { darfFrageLoeschen, frageStatusSetzen, suchversuchLoeschen } from '../bearbeiten/aenderungen.ts';
import { useBearbeitung } from '../bearbeiten/Kontext.tsx';
import type { Modell } from '../modell.ts';
import { ArchivDialog, ERGEBNIS, FrageDialog, FrageLoeschenDialog, SuchversuchDialog } from './FrageDialog.tsx';
import { archivanfrage, portalLinks } from './naechsteSchritte.ts';

export const FRAGE_STATUS: Record<ResearchQuestion['status'], string> = {
  queued: 'vorgemerkt',
  'in-progress': 'in Arbeit',
  open: 'offen',
  unsuccessful: 'erfolglos',
  answered: 'beantwortet',
};
export const STATUS_REIHENFOLGE = Object.keys(FRAGE_STATUS) as ResearchQuestion['status'][];
const STATUS_HILFE: Record<ResearchQuestion['status'], string> = {
  queued: 'Claude bearbeitet die Frage in der nächsten Recherche-Sitzung.',
  'in-progress': 'Claude arbeitet gerade daran.',
  open: 'Die Frage liegt bei dir; Claude bearbeitet sie nicht.',
  unsuccessful: 'Gesucht, aber nichts gefunden.',
  answered: 'Die Antwort steht im Stammbaum.',
};

/** „2026-11-21" → „21.11.2026". */
export function tagDeutsch(iso: string): string {
  const teile = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return teile ? `${Number(teile[3])}.${Number(teile[2])}.${teile[1]}` : iso;
}

export function PersonenZeile({ m, ids, onSelect }: { m: Modell; ids: string[]; onSelect: (id: string) => void }) {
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
            {s.protected ? '🔒 ' : ''}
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

type Offen = 'aendern' | 'suchversuch' | 'loeschen' | { archiv: string } | null;

/** Nach erfolgloser Suche: Portale und Archivanfrage je Person; für geschützte Personen nur ein Hinweis. */
function NaechsteSchritte({ m, frage, onArchiv }: { m: Modell; frage: ResearchQuestion; onArchiv: (personId: string) => void }) {
  if (frage.personIds.length === 0) return null;
  return (
    <div className="naechste-schritte">
      <h4>Nächste Schritte</h4>
      {frage.personIds.map((id) => {
        const s = m.kurz(id);
        if (s.protected) {
          return (
            <p key={id} className="muted klein">
              🔒 {s.name} ist geschützt: keine Portale und keine Anfragen an Archive. Frag am besten in der Familie nach.
            </p>
          );
        }
        return (
          <div key={id}>
            {frage.personIds.length > 1 ? <div className="feld-label">{s.name}</div> : null}
            <ul className="portale">
              {portalLinks(m, id).map((link) => (
                <li key={link.name}>
                  <a href={link.url} target="_blank" rel="noreferrer noopener">
                    {link.name}
                  </a>{' '}
                  <span className="muted klein">– {link.hinweis}</span>
                </li>
              ))}
            </ul>
            <button className="tool wide" onClick={() => onArchiv(id)}>
              Entwurf für Archivanfrage
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function FrageEintrag({ m, frage, aufgeklappt, onToggle, onSelect, gewaehlt }: {
  m: Modell;
  frage: ResearchQuestion;
  aufgeklappt: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
  gewaehlt: boolean;
}) {
  const { daten, aendere } = useBearbeitung();
  const [offen, setOffen] = useState<Offen>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const geschuetzt = frage.personIds.some((id) => m.kurz(id).protected);
  const los = async (beschreibung: string, aenderung: Parameters<typeof aendere>[1]) => setFehler(await aendere(beschreibung, aenderung));

  return (
    <li id={`frage-${frage.id}`} className={[gewaehlt ? 'gewaehlt' : '', aufgeklappt ? 'aufgeklappt' : ''].filter(Boolean).join(' ') || undefined}>
      <span className={`badge status-${frage.status}`}>{FRAGE_STATUS[frage.status]}</span>
      <div>
        <button className="frage-titel" onClick={onToggle} aria-expanded={aufgeklappt}>
          <span aria-hidden>{aufgeklappt ? '▾' : '▸'}</span> {frage.question}
        </button>
        <PersonenZeile m={m} ids={frage.personIds} onSelect={onSelect} />
        {!aufgeklappt && frage.attempts.length > 0 ? <div className="muted klein">{frage.attempts.length} Suchversuch(e)</div> : null}
      </div>

      {aufgeklappt ? (
        <div className="frage-details">
          <div className="muted klein">
            Gestellt am {tagDeutsch(frage.createdAt)} · {frage.origin === 'gap' ? 'aus einer Lücke' : 'eigene Frage'}
          </div>
          {frage.note ? <p className="frage-notiz">{frage.note}</p> : null}

          <div className="frage-status">
            <span className="feld-label">Status</span>
            <div className="segmented" role="group" aria-label="Status">
              {STATUS_REIHENFOLGE.map((status) => {
                const gesperrt = geschuetzt && (status === 'queued' || status === 'in-progress');
                return (
                  <button
                    key={status}
                    aria-pressed={frage.status === status}
                    disabled={gesperrt}
                    title={gesperrt ? 'Geschützte Person: Claude recherchiert sie nicht extern.' : STATUS_HILFE[status]}
                    onClick={() => frage.status !== status && los(`Frage „${frage.question}“: ${FRAGE_STATUS[status]}`, (d) => frageStatusSetzen(d, frage.id, status))}
                  >
                    {FRAGE_STATUS[status]}
                  </button>
                );
              })}
            </div>
            <span className="muted klein">{STATUS_HILFE[frage.status]}</span>
          </div>

          <h4>Suchversuche</h4>
          {frage.attempts.length === 0 ? (
            <p className="muted klein">Noch keine. Claude trägt jede Suche hier ein, auch erfolglose; eigene Suchen kannst du selbst eintragen.</p>
          ) : (
            <table className="suchversuche">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Wo</th>
                  <th>Wonach</th>
                  <th>Ergebnis</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {frage.attempts.map((versuch) => (
                  <tr key={versuch.id}>
                    <td className="schmal">{tagDeutsch(versuch.date)}</td>
                    <td>
                      {versuch.url ? (
                        <a href={versuch.url} target="_blank" rel="noreferrer noopener">
                          {versuch.portal}
                        </a>
                      ) : (
                        versuch.portal
                      )}
                    </td>
                    <td>
                      {versuch.query}
                      {versuch.note ? <div className="muted klein">{versuch.note}</div> : null}
                    </td>
                    <td className={`schmal ergebnis-${versuch.result}`}>{ERGEBNIS[versuch.result]}</td>
                    <td className="schmal">
                      <button
                        className="mini-knopf"
                        onClick={() => los(`Suchversuch gelöscht: ${versuch.portal}`, (d) => suchversuchLoeschen(d, frage.id, versuch.id))}
                      >
                        löschen
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {frage.status === 'unsuccessful' ? <NaechsteSchritte m={m} frage={frage} onArchiv={(id) => setOffen({ archiv: id })} /> : null}

          {fehler ? (
            <p className="dialog-fehler klein" role="alert">
              {fehler}
            </p>
          ) : null}
          <div className="frage-knoepfe">
            <button className="tool wide" onClick={() => setOffen('suchversuch')}>
              + Suchversuch
            </button>
            <button className="tool wide" onClick={() => setOffen('aendern')}>
              Frage ändern
            </button>
            {darfFrageLoeschen(daten, frage.id) ? (
              <button className="tool wide gefahr" onClick={() => setOffen('loeschen')}>
                Frage löschen
              </button>
            ) : (
              <span className="muted klein">Aus dieser Frage stammen Angaben; sie bleibt als Beleg erhalten.</span>
            )}
          </div>
        </div>
      ) : null}

      {offen === 'aendern' ? <FrageDialog m={m} frage={frage} onClose={() => setOffen(null)} /> : null}
      {offen === 'suchversuch' ? <SuchversuchDialog frage={frage} onClose={() => setOffen(null)} /> : null}
      {offen === 'loeschen' ? <FrageLoeschenDialog frage={frage} onClose={() => setOffen(null)} /> : null}
      {offen && typeof offen === 'object' && archivanfrage(m, frage, offen.archiv) ? (
        <ArchivDialog anfrage={archivanfrage(m, frage, offen.archiv)!} wer={m.kurz(offen.archiv).name} onClose={() => setOffen(null)} />
      ) : null}
    </li>
  );
}
