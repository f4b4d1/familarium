// Kleine Zustandsdatei neben dem Stammbaum: wann zuletzt von Hand gesichert wurde und wie viel seitdem geändert ist.
// Daraus entsteht der Hinweis „Bitte sichern" (mehr als 30 Tage oder mehr als 50 Änderungen).

import { readFile, writeFile } from 'node:fs/promises';

export const SICHERUNG_NACH_TAGEN = 30;
export const SICHERUNG_NACH_AENDERUNGEN = 50;

export interface Einstellungen {
  /** ISO-Datum der letzten Sicherung auf die externe Festplatte, `null` = noch nie. */
  letzteSicherung: string | null;
  aenderungenSeitSicherung: number;
}

const LEER: Einstellungen = { letzteSicherung: null, aenderungenSeitSicherung: 0 };

export async function ladeEinstellungen(datei: string): Promise<Einstellungen> {
  try {
    return { ...LEER, ...(JSON.parse(await readFile(datei, 'utf8')) as Partial<Einstellungen>) };
  } catch {
    return { ...LEER };
  }
}

export async function aendereEinstellungen(datei: string, aendern: (bisher: Einstellungen) => Einstellungen): Promise<Einstellungen> {
  const neu = aendern(await ladeEinstellungen(datei));
  await writeFile(datei, `${JSON.stringify(neu, null, 1)}\n`, 'utf8');
  return neu;
}

/** Ob die App an die Sicherung erinnern soll. */
export function sicherungFaellig(einstellungen: Einstellungen, jetzt = new Date()): boolean {
  if (einstellungen.aenderungenSeitSicherung > SICHERUNG_NACH_AENDERUNGEN) return true;
  if (!einstellungen.letzteSicherung) return einstellungen.aenderungenSeitSicherung > 0;
  const tage = (jetzt.getTime() - new Date(einstellungen.letzteSicherung).getTime()) / 86_400_000;
  return tage > SICHERUNG_NACH_TAGEN;
}
