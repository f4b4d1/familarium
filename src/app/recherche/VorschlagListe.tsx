// Abschnitt „Zu bestätigen" im Tab Recherche: Vorschläge aus der Recherche übernehmen oder verwerfen.

import { useState } from 'react';
import { vorschlagEntscheiden } from '../bearbeiten/aenderungen.ts';
import { useBearbeitung } from '../bearbeiten/Kontext.tsx';
import type { Modell } from '../modell.ts';
import { PersonenZeile } from './FrageEintrag.tsx';
import type { Vorschlag } from './vorschlaege.ts';

function VorschlagEintrag({ m, vorschlag, onSelect, onFrage }: {
  m: Modell;
  vorschlag: Vorschlag;
  onSelect: (id: string) => void;
  onFrage: (id: string) => void;
}) {
  const { aendere } = useBearbeitung();
  const [fehler, setFehler] = useState<string | null>(null);
  const entscheide = async (entscheidung: 'accepted' | 'rejected') =>
    setFehler(
      await aendere(`Vorschlag ${entscheidung === 'accepted' ? 'übernommen' : 'verworfen'}: ${vorschlag.titel}`, (d) =>
        vorschlagEntscheiden(d, { personId: vorschlag.personId, claimIds: vorschlag.zeilen.map((zeile) => zeile.claimId) }, entscheidung),
      ),
    );
  const fragen = vorschlag.frageIds.map((id) => m.dataset.researchQuestions.find((frage) => frage.id === id)).filter((frage) => !!frage);

  return (
    <li>
      <div>
        <strong>{vorschlag.titel}</strong>
        <ul className="vorschlag-zeilen">
          {vorschlag.zeilen.map((zeile) => (
            <li key={zeile.claimId}>
              {zeile.text} <span className="muted klein">· {zeile.sicherheit}</span>
            </li>
          ))}
        </ul>
        <PersonenZeile m={m} ids={vorschlag.personIds} onSelect={onSelect} />
        <div className="muted klein">
          {vorschlag.quellen.length > 0 ? `Quelle: ${vorschlag.quellen.join('; ')}` : null}
          {fragen.map((frage) => (
            <span key={frage.id}>
              {' · aus der Frage '}
              <button className="linklike" onClick={() => onFrage(frage.id)}>
                {frage.question}
              </button>
            </span>
          ))}
        </div>
        {fehler ? (
          <p className="dialog-fehler klein" role="alert">
            {fehler}
          </p>
        ) : null}
      </div>
      <div className="vorschlag-knoepfe">
        <button className="tool wide haupt" onClick={() => entscheide('accepted')}>
          Übernehmen
        </button>
        <button className="tool wide" onClick={() => entscheide('rejected')}>
          Verwerfen
        </button>
      </div>
    </li>
  );
}

export function VorschlagListe({ m, vorschlaege, onSelect, onFrage }: {
  m: Modell;
  vorschlaege: Vorschlag[];
  onSelect: (id: string) => void;
  onFrage: (id: string) => void;
}) {
  if (vorschlaege.length === 0) return null;
  return (
    <section className="zu-bestaetigen">
      <div className="recherche-kopf">
        <h2>Zu bestätigen ({vorschlaege.length})</h2>
      </div>
      <p className="muted">
        Das hat die Recherche gefunden. Übernommenes zählt wie jede andere Angabe; Verworfenes bleibt gespeichert, damit es nicht erneut
        vorgeschlagen wird. Einzelne Angaben lassen sich danach im Steckbrief unter „Bearbeiten“ ändern oder löschen.
      </p>
      <ul className="recherche-liste">
        {vorschlaege.map((vorschlag) => (
          <VorschlagEintrag key={vorschlag.id} m={m} vorschlag={vorschlag} onSelect={onSelect} onFrage={onFrage} />
        ))}
      </ul>
    </section>
  );
}
