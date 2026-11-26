// Datei-Speicher des Stammbaums: Laden, Speichern mit Konfliktschutz, automatische Sicherungskopien.
//
// - Konfliktschutz: Gespeichert wird nur, wenn die Datei seit dem Laden unverändert ist (Version = Prüfsumme).
//   So überschreibt die App keine Änderungen, die Claude oder ein anderes Fenster inzwischen gemacht hat.
// - Vor jedem Speichern wandert der bisherige Stand nach `sicherungen/`. Behalten werden die letzten 50
//   und darüber hinaus die jeweils letzte Sicherung eines Tages.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

/** So viele Sicherungen bleiben immer erhalten, ältere nur als eine pro Tag. */
export const LETZTE_SICHERUNGEN = 50;

export interface Speicherort {
  /** Die führende Datei, z. B. private/daten/stammbaum.json. */
  datei: string;
  /** Ordner für die automatischen Sicherungskopien. */
  sicherungen: string;
}

export class Konflikt extends Error {
  readonly aktuelleVersion: string;
  constructor(aktuelleVersion: string) {
    super('Die Datei wurde seit dem Laden geändert.');
    this.aktuelleVersion = aktuelleVersion;
  }
}

export function versionVon(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export async function lade(ort: Speicherort): Promise<{ text: string; version: string }> {
  const text = await readFile(ort.datei, 'utf8');
  return { text, version: versionVon(text) };
}

/** Zeitstempel für Dateinamen: 2026-11-26_14-03-07-123 (sortiert sich zeitlich richtig). */
export function zeitstempel(jetzt: Date): string {
  const zwei = (n: number) => String(n).padStart(2, '0');
  return (
    `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}_` +
    `${zwei(jetzt.getHours())}-${zwei(jetzt.getMinutes())}-${zwei(jetzt.getSeconds())}-` +
    String(jetzt.getMilliseconds()).padStart(3, '0')
  );
}

// Speichern nacheinander abarbeiten, damit sich zwei gleichzeitige Anfragen nicht in die Quere kommen.
let warteschlange: Promise<unknown> = Promise.resolve();

/**
 * Schreibt `text` in die Datei, wenn sie noch die `erwarteteVersion` hat; sonst `Konflikt`.
 * Liefert die neue Version.
 */
export function speichere(ort: Speicherort, text: string, erwarteteVersion: string, jetzt = new Date()): Promise<string> {
  const lauf = warteschlange.then(async () => {
    const bisher = await lade(ort);
    if (bisher.version !== erwarteteVersion) throw new Konflikt(bisher.version);
    if (bisher.text === text) return bisher.version;

    await mkdir(ort.sicherungen, { recursive: true });
    const name = basename(ort.datei, extname(ort.datei));
    await copyFile(ort.datei, join(ort.sicherungen, `${name}-${zeitstempel(jetzt)}.json`));

    // Erst in eine Hilfsdatei schreiben, dann umbenennen: Ein Absturz mittendrin hinterlässt keine halbe Datei.
    const hilfsdatei = `${ort.datei}.neu`;
    await writeFile(hilfsdatei, text, 'utf8');
    await rename(hilfsdatei, ort.datei);
    await raeumeSicherungenAuf(ort.sicherungen, name);
    return versionVon(text);
  });
  warteschlange = lauf.catch(() => undefined);
  return lauf;
}

/** Welche Sicherungen bleiben: die letzten 50, dazu die jeweils letzte jedes älteren Tages. */
export function zuBehalten(dateinamen: readonly string[]): Set<string> {
  const sortiert = [...dateinamen].sort().reverse();
  const behalten = new Set(sortiert.slice(0, LETZTE_SICHERUNGEN));
  const tage = new Set<string>();
  for (const datei of sortiert) {
    const tag = /(\d{4}-\d{2}-\d{2})_/.exec(datei)?.[1];
    if (!tag || tage.has(tag)) continue;
    tage.add(tag);
    behalten.add(datei);
  }
  return behalten;
}

async function raeumeSicherungenAuf(ordner: string, name: string): Promise<void> {
  const dateien = (await readdir(ordner)).filter((datei) => datei.startsWith(`${name}-`) && datei.endsWith('.json'));
  const behalten = zuBehalten(dateien);
  await Promise.all(dateien.filter((datei) => !behalten.has(datei)).map((datei) => rm(join(ordner, datei))));
}
