// Tab „Personen": alle Personen als Tabelle mit Suche, Auswahl (Blutlinie, Eingeheiratete, Ahnen) und Sortierung.
// „Nur Ahnen" nach Ahnennummer sortiert ergibt die Ahnenliste.

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatGeneration } from '../../domain/generations.ts';
import type { Kurzinfo, Modell } from '../modell.ts';
import { filtere, sortiere, type Filter, type Gruppe, type Sortierung } from './liste.ts';

const GRUPPEN: { id: Gruppe; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: 'blutlinie', label: 'Blutlinie' },
  { id: 'eingeheiratet', label: 'Eingeheiratete' },
  { id: 'ahnen', label: 'Nur Ahnen' },
];

const SPALTEN: { id: Sortierung | null; label: string; className?: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'geburt', label: 'Geburt' },
  { id: null, label: 'Tod' },
  { id: 'generation', label: 'Generation', className: 'schmal' },
  { id: 'ahnennummer', label: 'Ahnennr.', className: 'schmal' },
  { id: null, label: 'Hinweise' },
];

function Zeile({ person, selected, onSelect }: { person: Kurzinfo; selected: boolean; onSelect: (id: string) => void }) {
  const ref = useRef<HTMLTableRowElement>(null);
  // Wird die Person anderswo ausgewählt (z. B. im Steckbrief), bleibt sie in der Liste sichtbar.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const herkunft = person.birthSurname ? `geb. ${person.birthSurname}` : !person.blood ? 'eingeheiratet' : '';
  return (
    <tr
      ref={ref}
      className={selected ? 'gewaehlt' : undefined}
      aria-selected={selected}
      tabIndex={0}
      onClick={() => onSelect(person.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onSelect(person.id);
      }}
    >
      <td>
        <span className={person.blood ? 'name blut' : 'name'}>{person.name}</span>
        {herkunft ? <div className="muted klein">{herkunft}</div> : null}
      </td>
      <td>{person.born ?? <span className="muted">–</span>}</td>
      <td>{person.died ?? <span className="muted">–</span>}</td>
      <td className="schmal">{person.generationLabel ?? <span className="muted">–</span>}</td>
      <td className="schmal">{person.kekule.length ? person.kekule.join(', ') : <span className="muted">–</span>}</td>
      <td className="hinweise">
        {person.protected ? <span className="badge">🔒 geschützt</span> : null}
        {person.needsReview ? <span className="badge warn">Lesung prüfen</span> : null}
        {person.mentioned ? <span className="badge">nur erwähnt</span> : null}
        {person.suggested ? <span className="badge warn">Vorschlag</span> : null}
        {person.kekule.length > 1 ? <span className="badge accent">Ahnenschwund</span> : null}
      </td>
    </tr>
  );
}

export function Personen({ m, selected, onSelect }: { m: Modell; selected: string | null; onSelect: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>({ suche: '', gruppe: 'alle', generation: null });
  const [sortierung, setSortierung] = useState<Sortierung>('name');
  const alle = useMemo(() => m.allePersonen(), [m]);
  const liste = useMemo(() => sortiere(filtere(alle, filter), sortierung), [alle, filter, sortierung]);
  const generationen = useMemo(
    () => [...new Set(alle.map((person) => person.generation).filter((g): g is number => g !== undefined))].sort((a, b) => a - b),
    [alle],
  );

  const waehleGruppe = (gruppe: Gruppe) => {
    setFilter((bisher) => ({ ...bisher, gruppe }));
    // Ahnen liest man in der Reihenfolge der Ahnennummern (Ahnenliste).
    if (gruppe === 'ahnen') setSortierung('ahnennummer');
    else if (sortierung === 'ahnennummer') setSortierung('name');
  };

  return (
    <div className="seite breit personen">
      <div className="personen-werkzeuge">
        <input
          type="search"
          placeholder="Suchen: Name, Ort oder Jahr …"
          value={filter.suche}
          onChange={(event) => setFilter((bisher) => ({ ...bisher, suche: event.target.value }))}
          aria-label="Personen durchsuchen"
        />
        <div className="segmented" role="group" aria-label="Auswahl">
          {GRUPPEN.map((gruppe) => (
            <button key={gruppe.id} aria-pressed={filter.gruppe === gruppe.id} onClick={() => waehleGruppe(gruppe.id)}>
              {gruppe.label}
            </button>
          ))}
        </div>
        <select
          value={filter.generation ?? ''}
          onChange={(event) => setFilter((bisher) => ({ ...bisher, generation: event.target.value === '' ? null : Number(event.target.value) }))}
          aria-label="Generation"
        >
          <option value="">Alle Generationen</option>
          {generationen.map((generation) => (
            <option key={generation} value={generation}>
              Generation {formatGeneration(generation)}
            </option>
          ))}
        </select>
        <span className="muted anzahl">
          {liste.length === alle.length ? `${alle.length} Personen` : `${liste.length} von ${alle.length} Personen`}
        </span>
      </div>

      <table className="personen-tabelle">
        <thead>
          <tr>
            {SPALTEN.map((spalte) => (
              <th key={spalte.label} className={spalte.className} aria-sort={spalte.id && spalte.id === sortierung ? 'ascending' : undefined}>
                {spalte.id ? (
                  <button className="sortieren" onClick={() => setSortierung(spalte.id!)}>
                    {spalte.label}
                    {spalte.id === sortierung ? ' ▾' : ''}
                  </button>
                ) : (
                  spalte.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {liste.map((person) => (
            <Zeile key={person.id} person={person} selected={person.id === selected} onSelect={onSelect} />
          ))}
        </tbody>
      </table>
      {liste.length === 0 ? <p className="muted leer">Keine Person passt zu Suche und Auswahl.</p> : null}
    </div>
  );
}
