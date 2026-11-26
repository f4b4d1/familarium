// Formulare der Recherche: Frage stellen oder ändern, Suchversuch eintragen, Frage löschen.
// Fragen zu geschützten Personen bleiben offen und gehen nicht an Claude (ADR 0003).

import { useState } from 'react';
import type { ResearchQuestion, SearchAttempt } from '../../domain/schema.ts';
import { frageAendern, frageAnlegen, frageLoeschen, suchversuchHinzufuegen } from '../bearbeiten/aenderungen.ts';
import { Dialog } from '../bearbeiten/Dialog.tsx';
import { Feld } from '../bearbeiten/Formulare.tsx';
import { useBearbeitung } from '../bearbeiten/Kontext.tsx';
import type { Modell } from '../modell.ts';
import { PersonSuche } from '../PersonSuche.tsx';
import type { Archivanfrage } from './naechsteSchritte.ts';

export const ERGEBNIS: Record<SearchAttempt['result'], string> = { found: 'gefunden', nothing: 'nichts gefunden', unclear: 'unklar' };

export function FrageDialog({ m, frage, personIds: start = [], onClose }: {
  m: Modell;
  /** Vorhandene Frage zum Ändern; fehlt sie, wird eine neue gestellt. */
  frage?: ResearchQuestion;
  personIds?: string[];
  onClose: () => void;
}) {
  const { aendere } = useBearbeitung();
  const [text, setText] = useState(frage?.question ?? '');
  const [note, setNote] = useState(frage?.note ?? '');
  const [personIds, setPersonIds] = useState<string[]>(frage?.personIds ?? start);
  const geschuetzt = personIds.some((id) => m.kurz(id).protected);

  const speichern = () => {
    const eingabe = { question: text, personIds, note };
    return frage
      ? aendere(`Frage geändert: ${text.trim()}`, (d) => frageAendern(d, frage.id, eingabe))
      : aendere(`Frage gestellt: ${text.trim()}`, (d) => frageAnlegen(d, eingabe).daten);
  };

  return (
    <Dialog titel={frage ? 'Frage ändern' : 'Eigene Frage stellen'} onClose={onClose} onSubmit={speichern} submitLabel="Frage speichern">
      <Feld label="Frage" hinweis="z. B. „Welchen Beruf hatte er in Musterdorf?“ oder „Wo lag der Hof der Familie?“">
        <textarea rows={3} value={text} onChange={(event) => setText(event.target.value)} autoFocus />
      </Feld>
      <fieldset>
        <legend>Personen</legend>
        {personIds.length === 0 ? <span className="muted klein">Keine Person gewählt (die Frage kann auch ohne Person stehen).</span> : null}
        <div className="badges">
          {personIds.map((id) => (
            <span key={id} className="badge">
              {m.kurz(id).protected ? '🔒 ' : ''}
              {m.kurz(id).name}{' '}
              <button type="button" className="linklike" onClick={() => setPersonIds((bisher) => bisher.filter((x) => x !== id))} aria-label="Person entfernen">
                ✕
              </button>
            </span>
          ))}
        </div>
        <div className="dialog-suche">
          <PersonSuche m={m} onPick={(id) => setPersonIds((bisher) => (bisher.includes(id) ? bisher : [...bisher, id]))} />
        </div>
      </fieldset>
      <Feld label="Notiz" hinweis="was du schon weißt oder vermutest, z. B. „laut Tante aus Musterdorf“">
        <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
      </Feld>
      <p className="feld-hinweis klein">
        {geschuetzt
          ? '🔒 Mindestens eine Person ist geschützt. Claude sucht zu ihr nicht im Internet; die Frage bleibt offen bei dir (Antwort z. B. aus Familienwissen).'
          : frage
            ? 'Der Status der Frage bleibt, wie er ist.'
            : 'Die Frage wird für Claude vorgemerkt und in der nächsten Recherche-Sitzung bearbeitet.'}
      </p>
    </Dialog>
  );
}

export function SuchversuchDialog({ frage, onClose }: { frage: ResearchQuestion; onClose: () => void }) {
  const { aendere } = useBearbeitung();
  const [date, setDate] = useState(() => {
    const heute = new Date();
    return `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, '0')}-${String(heute.getDate()).padStart(2, '0')}`;
  });
  const [portal, setPortal] = useState('');
  const [query, setQuery] = useState('');
  const [url, setUrl] = useState('');
  const [result, setResult] = useState<SearchAttempt['result']>('nothing');
  const [note, setNote] = useState('');

  const speichern = () =>
    aendere(`Suchversuch eingetragen: ${portal.trim()}`, (d) => suchversuchHinzufuegen(d, frage.id, { date, portal, query, url, result, note }));

  return (
    <Dialog titel="Suchversuch eintragen" onClose={onClose} onSubmit={speichern}>
      <p className="muted klein">{frage.question}</p>
      <Feld label="Wo gesucht?" hinweis="Portal, Archiv, Kirchenbuch oder Buch">
        <input value={portal} onChange={(event) => setPortal(event.target.value)} autoFocus />
      </Feld>
      <Feld label="Wonach gesucht?" hinweis="Suchbegriffe, Namen, Zeitraum">
        <input value={query} onChange={(event) => setQuery(event.target.value)} />
      </Feld>
      <Feld label="Ergebnis">
        <div className="segmented" role="group" aria-label="Ergebnis">
          {(Object.keys(ERGEBNIS) as SearchAttempt['result'][]).map((wert) => (
            <button key={wert} type="button" aria-pressed={result === wert} onClick={() => setResult(wert)}>
              {ERGEBNIS[wert]}
            </button>
          ))}
        </div>
      </Feld>
      <Feld label="Datum der Suche">
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </Feld>
      <Feld label="Link" hinweis="falls es eine Adresse zur Fundstelle oder Suche gibt">
        <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" />
      </Feld>
      <Feld label="Notiz">
        <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
      </Feld>
    </Dialog>
  );
}

export function FrageLoeschenDialog({ frage, onClose }: { frage: ResearchQuestion; onClose: () => void }) {
  const { aendere } = useBearbeitung();
  return (
    <Dialog
      titel="Frage löschen"
      onClose={onClose}
      onSubmit={() => aendere(`Frage gelöscht: ${frage.question}`, (d) => frageLoeschen(d, frage.id))}
      submitLabel="Löschen"
      gefahr
    >
      <p>
        „{frage.question}“ mit {frage.attempts.length} Suchversuch(en) löschen? Das lässt sich direkt danach mit „Rückgängig“ zurücknehmen.
      </p>
      {frage.gapId ? <p className="muted klein">Die Lücke erscheint danach wieder unter „Lücken“.</p> : null}
    </Dialog>
  );
}

export function ArchivDialog({ anfrage, wer, onClose }: { anfrage: Archivanfrage; wer: string; onClose: () => void }) {
  const [text, setText] = useState(anfrage.text);
  const kopieren = async () => {
    try {
      await navigator.clipboard.writeText(text);
      return null;
    } catch {
      return 'Kopieren ging nicht. Bitte den Text markieren (Strg+A) und mit Strg+C kopieren.';
    }
  };
  return (
    <Dialog titel={`Archivanfrage – ${wer}`} onClose={onClose} onSubmit={kopieren} submitLabel="Text kopieren">
      <p className="feld-hinweis">
        <strong>Wohin?</strong> {anfrage.empfaenger} Die Anschrift findest du über eine Suche nach Ort und Amt.
      </p>
      <Feld label="Entwurf" hinweis="Vor dem Absenden anpassen: Name und Anschrift einsetzen. Die App verschickt nichts.">
        <textarea className="anfrage-text" rows={18} value={text} onChange={(event) => setText(event.target.value)} />
      </Feld>
    </Dialog>
  );
}
