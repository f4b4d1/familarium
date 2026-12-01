// Lesen und Speichern des Datenbestands über die Schnittstelle der laufenden App.
// So gelten für Hilfsskripte dieselbe Prüfung, Sicherungskopie und derselbe Konfliktschutz wie für Änderungen in der App.

import { findBrokenReferences } from '../src/domain/dataset.ts';
import { Dataset } from '../src/domain/schema.ts';

/** Port aus `--port <zahl>`, sonst 4800 (die laufende App). */
export function portAusArgumenten(argumente: readonly string[]): number {
  const index = argumente.indexOf('--port');
  return index >= 0 ? Number(argumente[index + 1]) : 4800;
}

const adresse = (port: number) => `http://127.0.0.1:${port}/api/stammbaum`;

export async function ladeDatenbestand(port: number): Promise<{ version: string; daten: Dataset }> {
  let antwort: Response;
  try {
    antwort = await fetch(adresse(port));
  } catch {
    throw new Error(`Die App antwortet nicht auf Port ${port}. Bitte Familarium starten.`);
  }
  if (!antwort.ok) throw new Error(`Laden fehlgeschlagen: ${antwort.status}`);
  const body = (await antwort.json()) as { version: string; daten: unknown };
  return { version: body.version, daten: Dataset.parse(body.daten) };
}

/** Prüft den neuen Stand (Schema, Verweise); wirft bei Fehlern, sonst kommt der geprüfte Stand zurück. */
export function pruefeDatenbestand(neu: unknown): Dataset {
  const geprueft = Dataset.safeParse(neu);
  if (!geprueft.success) {
    throw new Error(`Ungültig: ${geprueft.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
  }
  const kaputt = findBrokenReferences(geprueft.data);
  if (kaputt.length) throw new Error(`Kaputte Verweise: ${kaputt.slice(0, 5).join('; ')}`);
  return geprueft.data;
}

/** Speichert den Stand; `version` ist die beim Laden erhaltene, sonst meldet die App einen Konflikt. */
export async function speichereDatenbestand(port: number, version: string, daten: Dataset): Promise<string | undefined> {
  const antwort = await fetch(adresse(port), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, daten }),
  });
  const body = (await antwort.json()) as { version?: string; fehler?: string[] };
  if (antwort.status === 409) throw new Error('Konflikt: Der Datenbestand wurde inzwischen geändert. Bitte erneut eintragen.');
  if (!antwort.ok) throw new Error(`Speichern fehlgeschlagen (${antwort.status}): ${(body.fehler ?? []).join('; ')}`);
  return body.version;
}
