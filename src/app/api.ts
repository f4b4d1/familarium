// Verbindung zum lokalen Server (server/app.ts).

import { Dataset } from '../domain/schema.ts';

export interface Geladen {
  version: string;
  daten: Dataset;
}

export interface Status {
  letzteSicherung: string | null;
  aenderungenSeitSicherung: number;
  sicherungFaellig: boolean;
}

/** Die Datei wurde seit dem Laden von anderer Stelle geändert (z. B. von Claude). */
export class SpeicherKonflikt extends Error {}

/** Der Server hat die Daten abgelehnt (ungültig oder kaputte Verweise). */
export class SpeicherFehler extends Error {
  readonly details: string[];
  constructor(details: string[]) {
    super(details.join('\n'));
    this.details = details;
  }
}

async function json<T>(antwort: Response): Promise<T> {
  if (!antwort.ok) throw new Error(`Server antwortet mit ${antwort.status}`);
  return (await antwort.json()) as T;
}

export async function ladeStammbaum(): Promise<Geladen> {
  const roh = await json<{ version: string; daten: unknown }>(await fetch('/api/stammbaum'));
  return { version: roh.version, daten: Dataset.parse(roh.daten) };
}

export async function holeVersion(): Promise<string> {
  return (await json<{ version: string }>(await fetch('/api/version'))).version;
}

export async function holeStatus(): Promise<Status> {
  return json<Status>(await fetch('/api/status'));
}

/** Speichert den ganzen Datenbestand; liefert die neue Version. */
export async function speichereStammbaum(daten: Dataset, version: string): Promise<string> {
  const antwort = await fetch('/api/stammbaum', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, daten }),
  });
  if (antwort.status === 409) throw new SpeicherKonflikt('Die Daten wurden inzwischen an anderer Stelle geändert.');
  if (antwort.status === 422) throw new SpeicherFehler(((await antwort.json()) as { fehler: string[] }).fehler);
  return (await json<{ version: string }>(antwort)).version;
}
