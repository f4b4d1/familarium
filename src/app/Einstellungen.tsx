// Tab „Einstellungen": Darstellung (Farbwelt, hell/dunkel) und Stand der Sicherung.

import { useEffect, useState } from 'react';
import type { Status } from './api.ts';

type Farbwelt = 'archiv' | 'wappen';
type Modus = 'auto' | 'light' | 'dark';

export interface Darstellung {
  farbwelt: Farbwelt;
  modus: Modus;
  setFarbwelt(farbwelt: Farbwelt): void;
  setModus(modus: Modus): void;
}

function gespeichert<T extends string>(schluessel: string, vorgabe: T): T {
  try {
    return (localStorage.getItem(schluessel) as T | null) ?? vorgabe;
  } catch {
    return vorgabe;
  }
}

/** Farbwelt und Modus, im Browser gemerkt und auf die Seite angewendet. */
export function useDarstellung(): Darstellung {
  const [farbwelt, setFarbwelt] = useState<Farbwelt>(() => gespeichert('farbwelt', 'archiv'));
  const [modus, setModus] = useState<Modus>(() => gespeichert('modus', 'auto'));
  useEffect(() => {
    document.documentElement.dataset.theme = farbwelt;
    document.documentElement.dataset.mode = modus;
    try {
      localStorage.setItem('farbwelt', farbwelt);
      localStorage.setItem('modus', modus);
    } catch {
      // Ohne Speicher gilt die Wahl nur bis zum Neuladen.
    }
  }, [farbwelt, modus]);
  return { farbwelt, modus, setFarbwelt, setModus };
}

function Auswahl<T extends string>({ label, wert, optionen, setzen }: {
  label: string;
  wert: T;
  optionen: { id: T; label: string }[];
  setzen: (wert: T) => void;
}) {
  return (
    <div className="fact">
      <span className="label">{label}</span>
      <span className="segmented" role="group" aria-label={label}>
        {optionen.map((option) => (
          <button key={option.id} aria-pressed={wert === option.id} onClick={() => setzen(option.id)}>
            {option.label}
          </button>
        ))}
      </span>
    </div>
  );
}

export function Einstellungen({ darstellung, status }: { darstellung: Darstellung; status: Status | null }) {
  return (
    <div className="seite">
      <section>
        <h2>Darstellung</h2>
        <Auswahl
          label="Farbwelt"
          wert={darstellung.farbwelt}
          optionen={[
            { id: 'archiv', label: 'Archiv' },
            { id: 'wappen', label: 'Wappen' },
          ]}
          setzen={darstellung.setFarbwelt}
        />
        <Auswahl
          label="Hell / dunkel"
          wert={darstellung.modus}
          optionen={[
            { id: 'auto', label: 'wie Windows' },
            { id: 'light', label: 'hell' },
            { id: 'dark', label: 'dunkel' },
          ]}
          setzen={darstellung.setModus}
        />
      </section>

      <section>
        <h2>Sicherung</h2>
        <div className="fact">
          <span className="label">Zuletzt gesichert</span>
          <span>{status?.letzteSicherung ? new Date(status.letzteSicherung).toLocaleDateString('de-DE') : 'noch nie'}</span>
        </div>
        <div className="fact">
          <span className="label">Änderungen seitdem</span>
          <span>{status?.aenderungenSeitSicherung ?? '–'}</span>
        </div>
        <p className="muted">
          Bei jedem Speichern legt die App automatisch eine Sicherungskopie im Ordner <code>private/sicherungen</code> an. Die
          Sicherung auf die externe Festplatte mit Anleitung folgt in einem der nächsten Schritte.
        </p>
      </section>
    </div>
  );
}
