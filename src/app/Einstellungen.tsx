// Tab „Einstellungen": Darstellung (Farbwelt, hell/dunkel), Sicherung auf die externe Festplatte
// (Anleitung, Sicherungspaket, „Sicherung erledigt") und die Verknüpfung auf dem Desktop.

import { useEffect, useState } from 'react';
import { ladeSicherungspaketHerunter, legeVerknuepfungAn, meldeSicherungErledigt, type Status } from './api.ts';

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

type Vorgang = { art: 'laeuft' | 'ok' | 'fehler'; text: string } | null;

function Rueckmeldung({ vorgang }: { vorgang: Vorgang }) {
  if (!vorgang) return null;
  return (
    <p className={vorgang.art === 'fehler' ? 'einstellung-meldung fehler' : 'einstellung-meldung'} role="status">
      {vorgang.text}
    </p>
  );
}

function fehlertext(fehler: unknown): string {
  return fehler instanceof Error ? fehler.message : String(fehler);
}

function Sicherung({ status, setStatus }: { status: Status | null; setStatus: (status: Status) => void }) {
  const [paket, setPaket] = useState<Vorgang>(null);
  const [erledigt, setErledigt] = useState<Vorgang>(null);

  const paketErstellen = async () => {
    setPaket({ art: 'laeuft', text: 'Das Paket wird erstellt, das dauert einige Sekunden …' });
    try {
      const name = await ladeSicherungspaketHerunter();
      setPaket({ art: 'ok', text: `✓ „${name}“ liegt jetzt im Ordner „Downloads“.` });
    } catch (fehler) {
      setPaket({ art: 'fehler', text: `Das Paket ließ sich nicht erstellen: ${fehlertext(fehler)}` });
    }
  };

  const alsErledigtMelden = async () => {
    try {
      setStatus(await meldeSicherungErledigt());
      setErledigt({ art: 'ok', text: '✓ Vermerkt. Die nächste Erinnerung kommt nach 30 Tagen oder mehr als 50 Änderungen.' });
    } catch (fehler) {
      setErledigt({ art: 'fehler', text: `Das ließ sich nicht vermerken: ${fehlertext(fehler)}` });
    }
  };

  return (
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
      {status?.sicherungFaellig ? <p className="einstellung-meldung fehler">Eine Sicherung ist fällig.</p> : null}

      <h3 className="einstellung-titel">So sicherst du auf die externe Festplatte</h3>
      <ol className="anleitung">
        <li>Die externe Festplatte an den Rechner anschließen.</li>
        <li>
          Auf <b>„Sicherungspaket erstellen“</b> klicken. Die App packt alle Daten, Fotos und Notizen in eine Datei{' '}
          <code>familarium-sicherung-….zip</code> und legt sie in den Ordner „Downloads“.
          <div className="anleitung-knopf">
            <button className="tool wide haupt" onClick={paketErstellen} disabled={paket?.art === 'laeuft'}>
              Sicherungspaket erstellen
            </button>
            <Rueckmeldung vorgang={paket} />
          </div>
        </li>
        <li>
          Den Ordner „Downloads“ öffnen (Windows-Taste + E, links „Downloads“) und die Datei auf die externe Festplatte
          ziehen. Ältere Pakete auf der Festplatte dürfen bleiben – so gibt es mehrere Stände.
        </li>
        <li>
          Auf <b>„Sicherung erledigt“</b> klicken. Dann merkt sich die App das Datum und erinnert erst wieder nach 30 Tagen
          oder mehr als 50 Änderungen.
          <div className="anleitung-knopf">
            <button className="tool wide" onClick={alsErledigtMelden}>
              Sicherung erledigt
            </button>
            <Rueckmeldung vorgang={erledigt} />
          </div>
        </li>
        <li>Die Festplatte über „Hardware sicher entfernen“ abmelden und abziehen.</li>
      </ol>
      <p className="muted">
        Zusätzlich legt die App bei jedem Speichern eine Sicherungskopie im Ordner <code>private/sicherungen</code> an. Sie
        schützt vor Fehlern beim Bearbeiten, aber nicht vor einem Defekt des Rechners – dafür ist die externe Festplatte da.
      </p>
      <details className="anleitung-mehr">
        <summary>Daten aus einem Sicherungspaket zurückholen</summary>
        <ol className="anleitung">
          <li>Die App beenden (das schwarze Fenster „Familarium“ schließen).</li>
          <li>
            Den Familarium-Ordner öffnen und den Ordner <code>private</code> zur Vorsicht umbenennen, z. B. in{' '}
            <code>private-alt</code>.
          </li>
          <li>
            Das Sicherungspaket auf der Festplatte doppelklicken und den darin enthaltenen Ordner <code>private</code> in den
            Familarium-Ordner ziehen.
          </li>
          <li>Familarium wieder starten. Die verkleinerten Bilder erzeugt die App beim Start von selbst neu.</li>
        </ol>
      </details>
    </section>
  );
}

function Verknuepfung() {
  const [vorgang, setVorgang] = useState<Vorgang>(null);
  const anlegen = async () => {
    setVorgang({ art: 'laeuft', text: 'Wird angelegt …' });
    try {
      await legeVerknuepfungAn();
      setVorgang({ art: 'ok', text: '✓ Auf dem Desktop liegt jetzt „Familarium“. Ein Doppelklick darauf startet die App.' });
    } catch (fehler) {
      setVorgang({ art: 'fehler', text: `Das hat nicht geklappt: ${fehlertext(fehler)}` });
    }
  };
  return (
    <section>
      <h2>Verknüpfung auf dem Desktop</h2>
      <p>
        Legt auf dem Desktop ein Symbol „Familarium“ mit dem Wappen an. Ein Doppelklick darauf startet die App wie{' '}
        <code>Familarium starten.cmd</code>. Gibt es das Symbol schon, wird es erneuert.
      </p>
      <div className="anleitung-knopf">
        <button className="tool wide" onClick={anlegen} disabled={vorgang?.art === 'laeuft'}>
          Verknüpfung anlegen
        </button>
        <Rueckmeldung vorgang={vorgang} />
      </div>
    </section>
  );
}

export function Einstellungen({ darstellung, status, setStatus }: {
  darstellung: Darstellung;
  status: Status | null;
  setStatus: (status: Status) => void;
}) {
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

      <Sicherung status={status} setStatus={setStatus} />
      <Verknuepfung />
    </div>
  );
}
