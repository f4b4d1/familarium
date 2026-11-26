// Eigene Forschungsfrage stellen (Tab Recherche oder Steckbrief). Fragen zu geschützten Personen bleiben
// offen und gehen nicht an Claude (ADR 0003); alle anderen werden für Claude vorgemerkt.

import { useState } from 'react';
import { frageAnlegen } from '../bearbeiten/aenderungen.ts';
import { Dialog } from '../bearbeiten/Dialog.tsx';
import { Feld } from '../bearbeiten/Formulare.tsx';
import { useBearbeitung } from '../bearbeiten/Kontext.tsx';
import type { Modell } from '../modell.ts';
import { PersonSuche } from '../PersonSuche.tsx';

export function FrageDialog({ m, personIds: start = [], onClose }: { m: Modell; personIds?: string[]; onClose: () => void }) {
  const { aendere } = useBearbeitung();
  const [frage, setFrage] = useState('');
  const [personIds, setPersonIds] = useState<string[]>(start);
  const geschuetzt = personIds.filter((id) => m.kurz(id).protected);

  const speichern = () =>
    aendere(`Frage gestellt: ${frage.trim()}`, (d) =>
      frageAnlegen(d, { question: frage, personIds, status: geschuetzt.length > 0 ? 'open' : 'queued' }).daten,
    );

  return (
    <Dialog titel="Eigene Frage stellen" onClose={onClose} onSubmit={speichern} submitLabel="Frage speichern">
      <Feld label="Frage" hinweis="z. B. „Welchen Beruf hatte er in Musterdorf?“ oder „Wo lag der Hof der Familie?“">
        <textarea rows={3} value={frage} onChange={(event) => setFrage(event.target.value)} autoFocus />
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
      <p className="feld-hinweis klein">
        {geschuetzt.length > 0
          ? '🔒 Mindestens eine Person ist geschützt. Claude sucht zu ihr nicht im Internet; die Frage bleibt offen bei dir (Antwort z. B. aus Familienwissen).'
          : 'Die Frage wird für Claude vorgemerkt und in der nächsten Recherche-Sitzung bearbeitet.'}
      </p>
    </Dialog>
  );
}
