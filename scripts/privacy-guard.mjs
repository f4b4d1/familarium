#!/usr/bin/env node
// Datenschutz-Wächter (ADR 0001): bricht Commits und Uploads ab, die persönliche Daten enthalten.
//
// Gesperrt sind die Begriffe aus private/sperrliste.txt und dazu alle Nachnamen und Orte aus
// private/daten/stammbaum.json. Allerweltsnamen, die im Demo-Stammbaum vorkommen dürfen, stehen in
// private/sperrliste-ausnahmen.txt (gilt nur für die Begriffe aus dem Stammbaum, nicht für die Sperrliste).
//
// Aufrufe:
//   node scripts/privacy-guard.mjs pre-commit          vorgemerkte Dateien und Absender prüfen
//   node scripts/privacy-guard.mjs commit-msg <datei>  Commit-Nachricht prüfen
//   node scripts/privacy-guard.mjs pre-push <remote>   alles prüfen, was hochgeladen werden soll (Git liefert die Liste)
//   node scripts/privacy-guard.mjs audit               alle Dateien im Repo prüfen

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  checkPath,
  createMatcher,
  isBinary,
  parseBlocklist,
  parsePushLines,
  stripCommitComments,
  termsFromDataset,
} from './privacy-guard-lib.mjs';

function git(args, encoding = 'utf8') {
  return execFileSync('git', args, { encoding, maxBuffer: 256 * 1024 * 1024 });
}

const root = git(['rev-parse', '--show-toplevel']).trim();

/** Nachnamen und Orte aus dem Stammbaum ohne die Ausnahmen. Ist die Datei unlesbar, wird abgebrochen statt übersprungen. */
function datasetTerms(privateDir) {
  const datasetFile = join(privateDir, 'daten', 'stammbaum.json');
  if (!existsSync(datasetFile)) return [];
  const exceptionsFile = join(privateDir, 'sperrliste-ausnahmen.txt');
  const exceptions = new Set(
    (existsSync(exceptionsFile) ? parseBlocklist(readFileSync(exceptionsFile, 'utf8')) : []).map((term) => term.toLowerCase()),
  );
  try {
    return termsFromDataset(JSON.parse(readFileSync(datasetFile, 'utf8'))).filter((term) => !exceptions.has(term.toLowerCase()));
  } catch {
    return fail(['private/daten/stammbaum.json lässt sich nicht lesen. Ohne die Namen daraus kann nicht vollständig geprüft werden.']);
  }
}

function loadMatcher() {
  const privateDir = join(root, 'private');
  const blocklistFile = join(privateDir, 'sperrliste.txt');
  if (existsSync(blocklistFile)) {
    return createMatcher([...parseBlocklist(readFileSync(blocklistFile, 'utf8')), ...datasetTerms(privateDir)]);
  }
  if (existsSync(privateDir)) {
    fail(['private/ ist vorhanden, aber private/sperrliste.txt fehlt. Ohne Sperrliste kann nicht geprüft werden.']);
  }
  console.warn('Datenschutz-Wächter: keine private/sperrliste.txt gefunden, Namensprüfung übersprungen.');
  return createMatcher([]);
}

function fail(problems) {
  console.error(`\n✋ Datenschutz-Wächter: ${mode === 'pre-push' ? 'Hochladen' : mode === 'audit' ? 'Prüfung' : 'Commit'} abgebrochen (ADR 0001)\n`);
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error('\nPersönliche Daten gehören nach private/. Begriffe pflegst du in private/sperrliste.txt, harmlose Allerweltsnamen in private/sperrliste-ausnahmen.txt.\n');
  process.exit(1);
}

function checkFiles(paths, readContent, matcher) {
  const problems = [];
  for (const path of paths) {
    for (const problem of checkPath(path)) problems.push(`${path}: ${problem}`);
    for (const hit of matcher.findHits(path)) problems.push(`${path}: Dateiname enthält „${hit.term}"`);

    const content = readContent(path);
    if (!content || isBinary(content)) continue;
    for (const hit of matcher.findHits(content.toString('utf8'))) {
      problems.push(`${path}:${hit.line}: enthält „${hit.term}"`);
    }
  }
  return problems;
}

function checkIdentities(matcher) {
  const identities = new Set(
    ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((variable) => git(['var', variable]).replace(/>.*$/, '>').trim()),
  );
  const terms = new Set([...identities].flatMap((ident) => matcher.findHits(ident).map((hit) => hit.term)));
  if (terms.size === 0) return [];
  return [
    `Git-Absender (Name oder E-Mail) enthält ${[...terms].map((term) => `„${term}"`).join(', ')}. ` +
      'Für dieses Repo eine anonyme Adresse setzen: git config user.email "<id>+<name>@users.noreply.github.com"',
  ];
}

/** Prüft jeden Commit, den der Push neu hochlädt: Dateien, Nachricht, Absender, dazu Namen von Branches und Tags. */
function checkPush(remote, lines, matcher) {
  const problems = [];
  const commits = new Set();
  for (const { localRef, localSha, remoteRef } of parsePushLines(lines)) {
    for (const hit of [localRef, remoteRef].flatMap((ref) => matcher.findHits(ref))) {
      problems.push(`Branch oder Tag enthält „${hit.term}"`);
    }
    if (git(['cat-file', '-t', localSha]).trim() === 'tag') {
      for (const hit of matcher.findHits(git(['cat-file', 'tag', localSha]))) problems.push(`Tag-Beschreibung enthält „${hit.term}"`);
    }
    // Bei unbekanntem Ziel (z. B. Adresse statt Name) schließt --remotes nichts aus: Dann wird die ganze Historie geprüft.
    for (const commit of git(['rev-list', localSha, '--not', `--remotes=${remote}`]).split('\n').filter(Boolean)) commits.add(commit);
  }
  for (const commit of commits) {
    const short = commit.slice(0, 7);
    const changed = splitNul(git(['diff-tree', '-r', '-m', '--root', '--no-commit-id', '--name-only', '-z', '--diff-filter=ACMRT', commit]));
    const found = checkFiles([...new Set(changed)], (path) => git(['show', `${commit}:${path}`], 'buffer'), matcher);
    for (const hit of matcher.findHits(git(['show', '-s', '--format=%an <%ae>%n%cn <%ce>%n%B', commit]))) {
      found.push(`Nachricht oder Absender enthält „${hit.term}"`);
    }
    problems.push(...found.map((problem) => `Commit ${short}: ${problem}`));
  }
  return problems;
}

function splitNul(output) {
  return output.split('\0').filter(Boolean);
}

const mode = process.argv[2];
const matcher = loadMatcher();
let problems = [];

if (mode === 'pre-commit') {
  const staged = splitNul(git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']));
  problems = [
    ...checkFiles(staged, (path) => git(['show', `:${path}`], 'buffer'), matcher),
    ...checkIdentities(matcher),
  ];
} else if (mode === 'commit-msg') {
  const messageFile = resolve(process.argv[3] ?? join(root, '.git', 'COMMIT_EDITMSG'));
  const message = stripCommitComments(readFileSync(messageFile, 'utf8'));
  problems = matcher.findHits(message).map((hit) => `Commit-Nachricht, Zeile ${hit.line}: enthält „${hit.term}"`);
} else if (mode === 'pre-push') {
  problems = checkPush(process.argv[3] ?? 'origin', readFileSync(0, 'utf8'), matcher);
} else if (mode === 'audit') {
  const tracked = splitNul(git(['ls-files', '-z']));
  problems = checkFiles(tracked, (path) => readFileSync(join(root, path)), matcher);
} else {
  console.error('Aufruf: privacy-guard.mjs pre-commit | commit-msg <datei> | pre-push <remote> | audit');
  process.exit(2);
}

if (problems.length > 0) fail(problems);
console.log(`Datenschutz-Wächter (${mode}): keine Probleme gefunden.`);
