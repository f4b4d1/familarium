// Hilfsskript für den Befehl /recherche (siehe .claude/skills/recherche/SKILL.md).
//
//   node scripts/recherche/recherche.ts liste                 vorgemerkte Fragen mit allem, was über die Personen bekannt ist
//   node scripts/recherche/recherche.ts eintragen <datei>     Ergebnis-Datei eintragen (Format in ergebnis.ts)
//   node scripts/recherche/recherche.ts eintragen <datei> --probe   nur zeigen, was eingetragen würde
//   Option --port <zahl> (Standard 4800, die laufende App)
//
// Gelesen und geschrieben wird nur über die Schnittstelle der App. So gelten Prüfung, Sicherungskopie und
// Konfliktschutz wie bei Änderungen in der App.

import { readFile } from 'node:fs/promises';
import { findBrokenReferences } from '../../src/domain/dataset.ts';
import { formatFuzzyDate } from '../../src/domain/dates.ts';
import { protectionOf } from '../../src/domain/protection.ts';
import { Dataset } from '../../src/domain/schema.ts';
import { EVENT_LABEL, erstelleModell, type Modell } from '../../src/app/modell.ts';
import { ergebnisEintragen, ErgebnisFehler, type Ergebnis } from './ergebnis.ts';

const argumente = process.argv.slice(2);
const portIndex = argumente.indexOf('--port');
const port = portIndex >= 0 ? Number(argumente[portIndex + 1]) : 4800;
const adresse = `http://127.0.0.1:${port}/api/stammbaum`;

async function lade(): Promise<{ version: string; daten: Dataset }> {
  let antwort: Response;
  try {
    antwort = await fetch(adresse);
  } catch {
    throw new Error(`Die App antwortet nicht auf Port ${port}. Bitte Familarium starten.`);
  }
  if (!antwort.ok) throw new Error(`Laden fehlgeschlagen: ${antwort.status}`);
  const body = (await antwort.json()) as { version: string; daten: unknown };
  return { version: body.version, daten: Dataset.parse(body.daten) };
}

/** Steckbrief einer Person als Text: Namen, Ereignisse mit Wortlaut, Eltern, Partner, Kinder, Geschwister. */
function steckbrief(m: Modell, id: string, heute: Date): string[] {
  const k = m.kurz(id);
  const schutz = protectionOf(m.index, id, heute);
  if (schutz.protected) return [`${id}: GESCHÜTZT (${schutz.reason}). Nicht extern recherchieren.`];
  const p = m.index.person(id)!;
  const zeilen = [`${id}: ${k.name}${k.birthSurname && k.birthSurname !== k.surname ? ` geb. ${k.birthSurname}` : ''} (${k.sex})`];
  if (k.generationLabel) zeilen.push(`  Generation ${k.generationLabel}${k.kekule.length ? `, Kekulé ${k.kekule.join('/')}` : ''}`);
  for (const name of p.names.filter((claim) => claim.status !== 'rejected')) {
    zeilen.push(`  Name ${name.type}: ${[name.given, name.surname].filter(Boolean).join(' ')}${name.verbatim ? `  [Wortlaut: ${name.verbatim}]` : ''}`);
  }
  for (const event of p.events) {
    for (const claim of event.claims.filter((candidate) => candidate.status !== 'rejected')) {
      const ort = m.placeName(claim.placeId);
      const teile = [claim.value, claim.date ? formatFuzzyDate(claim.date) : undefined, ort !== claim.value ? ort : undefined].filter(Boolean);
      const quelle = m.source(claim.citation.sourceId)?.title;
      zeilen.push(
        `  ${EVENT_LABEL[event.type] ?? event.type}: ${teile.join(', ') || '?'}${claim.verbatim ? `  [Wortlaut: ${claim.verbatim}]` : ''}` +
          `  (${claim.confidence}${claim.status === 'suggested' ? ', Vorschlag' : ''}; ${quelle ?? claim.citation.sourceId})`,
      );
    }
  }
  const kurzText = (pid: string | null | undefined) => {
    if (!pid) return 'unbekannt';
    const andere = m.kurz(pid);
    return protectionOf(m.index, pid, heute).protected ? `${pid} (geschützt)` : `${pid} ${andere.name}${andere.years ? ` ${andere.years}` : ''}`;
  };
  const eltern = m.parentsOf(id);
  zeilen.push(`  Eltern: Vater ${kurzText(eltern.father)}; Mutter ${kurzText(eltern.mother)}`);
  if (eltern.partnership) {
    const geschwister = m.childrenOf(eltern.partnership).filter((kind) => kind.id !== id);
    if (geschwister.length) zeilen.push(`  Geschwister: ${geschwister.map((kind) => kurzText(kind.id)).join('; ')}`);
  }
  for (const pa of m.partnershipsSorted(id)) {
    const partner = m.index.partnerOf(pa, id);
    zeilen.push(`  Partner ${pa.id}: ${kurzText(partner)}${m.marriageText(pa) ? `, ${m.marriageText(pa)}` : ''}`);
    const kinder = m.childrenOf(pa);
    if (kinder.length) zeilen.push(`    Kinder: ${kinder.map((kind) => kurzText(kind.id)).join('; ')}`);
  }
  return zeilen;
}

async function liste() {
  const heute = new Date();
  const { daten } = await lade();
  const m = erstelleModell(daten);
  const fragen = daten.researchQuestions.filter((frage) => frage.status === 'queued' || frage.status === 'in-progress');
  if (fragen.length === 0) {
    console.log('Keine Fragen für Claude vorgemerkt. Der Nutzer merkt sie in der App unter Recherche vor.');
    return;
  }
  console.log(`${fragen.length} vorgemerkte Frage(n):\n`);
  for (const frage of fragen) {
    console.log(`── ${frage.id} [${frage.status}] ${frage.question}`);
    if (frage.gapId) console.log(`   Lücke: ${frage.gapId}`);
    if (frage.note) console.log(`   Notiz: ${frage.note}`);
    for (const versuch of frage.attempts) {
      console.log(`   Suchversuch ${versuch.date} ${versuch.portal}: ${versuch.query} → ${versuch.result}${versuch.note ? ` (${versuch.note})` : ''}`);
    }
    for (const id of frage.personIds) for (const zeile of steckbrief(m, id, heute)) console.log(`   ${zeile}`);
    console.log('');
  }
  const quellen = daten.sources.filter((source) => source.kind !== 'original' && source.kind !== 'family-knowledge');
  if (quellen.length) {
    console.log('Vorhandene Quellen aus früheren Recherchen:');
    for (const quelle of quellen) console.log(`   ${quelle.id} [${quelle.kind}] ${quelle.title}${quelle.url ? ` ${quelle.url}` : ''}`);
  }
}

async function eintragen(datei: string, probe: boolean) {
  const ergebnis = JSON.parse(await readFile(datei, 'utf8')) as Ergebnis;
  const { version, daten } = await lade();
  const { daten: neu, bericht } = ergebnisEintragen(daten, ergebnis);
  const geprueft = Dataset.safeParse(neu);
  if (!geprueft.success) throw new ErgebnisFehler(`Ungültig: ${geprueft.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
  const kaputt = findBrokenReferences(geprueft.data);
  if (kaputt.length) throw new ErgebnisFehler(`Kaputte Verweise: ${kaputt.slice(0, 5).join('; ')}`);
  for (const zeile of bericht) console.log(`- ${zeile}`);
  if (probe) {
    console.log('\nProbe: nichts gespeichert.');
    return;
  }
  const antwort = await fetch(adresse, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, daten: geprueft.data }),
  });
  const body = (await antwort.json()) as { version?: string; fehler?: string[] };
  if (antwort.status === 409) throw new Error('Konflikt: Der Datenbestand wurde inzwischen geändert. Bitte erneut eintragen.');
  if (!antwort.ok) throw new Error(`Speichern fehlgeschlagen (${antwort.status}): ${(body.fehler ?? []).join('; ')}`);
  console.log(`\nGespeichert (Version ${body.version}). In der App mit F5 neu laden.`);
}

try {
  const [befehl, datei] = argumente;
  if (befehl === 'liste') await liste();
  else if (befehl === 'eintragen' && datei && !datei.startsWith('--')) await eintragen(datei, argumente.includes('--probe'));
  else {
    console.log('Aufruf: node scripts/recherche/recherche.ts liste | eintragen <datei> [--probe] [--port 4800]');
    process.exitCode = 2;
  }
} catch (fehler) {
  console.error(fehler instanceof Error ? fehler.message : fehler);
  process.exitCode = 1;
}
