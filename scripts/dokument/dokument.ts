// Angaben aus einem Familiendokument an vorhandene Personen anfügen (Logik und Dateiformat in angaben.ts).
//
//   node scripts/dokument/dokument.ts eintragen <datei>           Angaben übernehmen
//   node scripts/dokument/dokument.ts eintragen <datei> --probe   nur zeigen, was eingetragen würde
//   Option --port <zahl> (Standard 4800, die laufende App)
//
// Die Eintrags-Dateien enthalten Familiendaten und gehören nach `private/` (z. B. neben die Fotos des Dokuments).

import { readFile } from 'node:fs/promises';
import { ladeDatenbestand, portAusArgumenten, pruefeDatenbestand, speichereDatenbestand } from '../schnittstelle.ts';
import { dokumentEintragen, type DokumentEintrag } from './angaben.ts';

const argumente = process.argv.slice(2);
const port = portAusArgumenten(argumente);

async function eintragen(datei: string, probe: boolean) {
  const eintrag = JSON.parse(await readFile(datei, 'utf8')) as DokumentEintrag;
  const { version, daten } = await ladeDatenbestand(port);
  const { daten: neu, bericht } = dokumentEintragen(daten, eintrag);
  const geprueft = pruefeDatenbestand(neu);
  for (const zeile of bericht) console.log(`- ${zeile}`);
  if (probe) {
    console.log('\nProbe: nichts gespeichert.');
    return;
  }
  const neueVersion = await speichereDatenbestand(port, version, geprueft);
  console.log(`\nGespeichert (Version ${neueVersion}). In der App mit F5 neu laden.`);
}

try {
  const [befehl, datei] = argumente;
  if (befehl === 'eintragen' && datei && !datei.startsWith('--')) await eintragen(datei, argumente.includes('--probe'));
  else {
    console.log('Aufruf: node scripts/dokument/dokument.ts eintragen <datei> [--probe] [--port 4800]');
    process.exitCode = 2;
  }
} catch (fehler) {
  console.error(fehler instanceof Error ? fehler.message : fehler);
  process.exitCode = 1;
}
