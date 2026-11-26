// Suchfeld mit Trefferliste zum Springen zu einer Person (Stammbaum, Original).
// Sucht wie die Personenliste: Namen und Orte, ohne Rücksicht auf Umlaute.

import { useMemo, useState } from 'react';
import type { Kurzinfo, Modell } from './modell.ts';
import { filtere } from './personen/liste.ts';

export function PersonSuche({ m, onPick, nur }: {
  m: Modell;
  onPick: (id: string) => void;
  /** Nur Personen anbieten, für die das gilt (z. B. „hat eine Markierung im Original"). */
  nur?: (person: Kurzinfo) => boolean;
}) {
  const [query, setQuery] = useState('');
  const persons = useMemo(() => m.allePersonen().filter((person) => !nur || nur(person)), [m, nur]);
  const matches = query.trim().length >= 2 ? filtere(persons, { suche: query, gruppe: 'alle', generation: null }).slice(0, 8) : [];
  return (
    <div className="search">
      <input placeholder="Person suchen …" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Person suchen" />
      {matches.length > 0 ? (
        <ul className="search-results">
          {matches.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => {
                  onPick(s.id);
                  setQuery('');
                }}
              >
                {s.name} <span className="muted">{s.generationLabel ? `· ${s.generationLabel}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
