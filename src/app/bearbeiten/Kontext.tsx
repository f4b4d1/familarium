// Bearbeiten-Kontext: Formulare melden eine Änderung, die App speichert sie (mit Konfliktschutz) und bietet „Rückgängig".

import { createContext, useContext } from 'react';
import type { Dataset } from '../../domain/schema.ts';

export interface Bearbeitung {
  daten: Dataset;
  /**
   * Wendet die Änderung an und speichert. Liefert `null` bei Erfolg, sonst einen Fehlertext für den Nutzer.
   * `beschreibung` erscheint in der Bestätigung („Gespeichert: …") und beim Rückgängigmachen.
   */
  aendere(beschreibung: string, aenderung: (daten: Dataset) => Dataset): Promise<string | null>;
}

export const BearbeitenKontext = createContext<Bearbeitung | null>(null);

export function useBearbeitung(): Bearbeitung {
  const bearbeitung = useContext(BearbeitenKontext);
  if (!bearbeitung) throw new Error('Bearbeiten ist erst möglich, wenn die Daten geladen sind.');
  return bearbeitung;
}
