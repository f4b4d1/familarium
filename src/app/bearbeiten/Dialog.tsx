// Formular-Fenster über der App. Speichern ruft `onSubmit` auf; ein zurückgegebener Text ist eine Fehlermeldung
// und bleibt im Fenster stehen, `null` schließt das Fenster.

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

export function Dialog({ titel, children, onClose, onSubmit, submitLabel = 'Speichern', gefahr = false }: {
  titel: string;
  children: ReactNode;
  onClose: () => void;
  onSubmit: () => Promise<string | null> | string | null;
  submitLabel?: string;
  /** Roter Knopf, z. B. beim Löschen. */
  gefahr?: boolean;
}) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    const taste = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [onClose]);

  const absenden = async (event: FormEvent) => {
    event.preventDefault();
    setLaeuft(true);
    const ergebnis = await onSubmit();
    setLaeuft(false);
    if (ergebnis) setFehler(ergebnis);
    else onClose();
  };

  return (
    <div className="dialog-hintergrund" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-label={titel} onSubmit={absenden}>
        <header>
          <h2>{titel}</h2>
          <button type="button" className="close" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </header>
        <div className="dialog-inhalt">{children}</div>
        {fehler ? (
          <p className="dialog-fehler" role="alert">
            {fehler}
          </p>
        ) : null}
        <footer>
          <button type="button" className="tool wide" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className={gefahr ? 'tool wide gefahr' : 'tool wide haupt'} disabled={laeuft}>
            {laeuft ? 'Speichert …' : submitLabel}
          </button>
        </footer>
      </form>
    </div>
  );
}
