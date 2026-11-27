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

/** Der Nutzer hat das Sicherungspaket auf die externe Festplatte kopiert. */
export async function meldeSicherungErledigt(): Promise<Status> {
  return json<Status>(await fetch('/api/sicherung/erledigt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
}

/** Lädt das Sicherungspaket (ZIP des Ordners `private`) in den Download-Ordner; liefert den Dateinamen. */
export async function ladeSicherungspaketHerunter(): Promise<string> {
  const antwort = await fetch('/api/sicherungspaket');
  if (!antwort.ok) throw new Error(`Server antwortet mit ${antwort.status}`);
  const name = /filename="([^"]+)"/.exec(antwort.headers.get('content-disposition') ?? '')?.[1] ?? 'familarium-sicherung.zip';
  const adresse = URL.createObjectURL(await antwort.blob());
  const verweis = document.createElement('a');
  verweis.href = adresse;
  verweis.download = name;
  document.body.append(verweis);
  verweis.click();
  verweis.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 60_000);
  return name;
}

/** Legt die Verknüpfung „Familarium" auf dem Desktop an; liefert ihren Pfad. */
export async function legeVerknuepfungAn(): Promise<string> {
  const antwort = await fetch('/api/verknuepfung', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const inhalt = (await antwort.json()) as { pfad?: string; fehler?: string[] };
  if (!antwort.ok || !inhalt.pfad) throw new Error(inhalt.fehler?.join(' ') ?? `Server antwortet mit ${antwort.status}`);
  return inhalt.pfad;
}
