// Start der App: `npm start` baut die Oberfläche und ruft dieses Skript auf.
// Optionen: --port 4800, --ohne-browser (öffnet kein Browserfenster), --ohne-oberflaeche (nur die Schnittstelle, zum Entwickeln).
//
// Der Server selbst (dienst.ts) läuft in einem eigenen Prozess mit begrenztem Dateizugriff. So kommt auch fremder Code
// aus einem Zusatzpaket nicht an andere Dateien des Rechners. Dieses Skript hat alle Rechte und lädt deshalb nur
// Bausteine von Node selbst, keine Zusatzpakete.

import { exec, execFile, fork } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Nachrichten des Servers an dieses Skript: nur feste Aufträge, keine frei wählbaren Befehle oder Pfade. */
export type Auftrag = 'bereit' | 'verknuepfung';
/** Antwort auf den Auftrag „verknuepfung". */
export type Antwort = { pfad: string } | { fehler: string };

const wurzel = resolve(fileURLToPath(new URL('..', import.meta.url)));
const argumente = process.argv.slice(2);
const portIndex = argumente.indexOf('--port');
const port = portIndex >= 0 ? Number(argumente[portIndex + 1]) : 4800;
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  console.error('Bitte eine gültige Zahl angeben, z. B. --port 4800.');
  process.exit(1);
}

const schreibbar = ['daten', 'sicherungen'].map((name) => join(wurzel, 'private', name));
// Die Ordner müssen beim Start da sein, sonst gilt die Freigabe nicht für ihren Inhalt.
for (const ordner of schreibbar) mkdirSync(ordner, { recursive: true });

const server = fork(
  join(wurzel, 'server', 'dienst.ts'),
  [JSON.stringify({ port, mitOberflaeche: !argumente.includes('--ohne-oberflaeche') })],
  {
    cwd: wurzel,
    execArgv: ['--permission', `--allow-fs-read=${wurzel}`, ...schreibbar.map((ordner) => `--allow-fs-write=${ordner}`)],
  },
);

server.on('message', (auftrag: Auftrag) => {
  if (auftrag === 'bereit' && !argumente.includes('--ohne-browser')) oeffneBrowser();
  if (auftrag === 'verknuepfung') {
    legeVerknuepfungAn().then(
      (pfad) => server.send({ pfad } satisfies Antwort),
      (problem: unknown) => server.send({ fehler: problem instanceof Error ? problem.message : String(problem) } satisfies Antwort),
    );
  }
});
server.on('exit', (code) => process.exit(code ?? 1));

function oeffneBrowser() {
  const adresse = `http://127.0.0.1:${port}/`;
  exec(process.platform === 'win32' ? `start "" "${adresse}"` : process.platform === 'darwin' ? `open ${adresse}` : `xdg-open ${adresse}`);
}

/** Verknüpfung „Familarium“ auf dem Desktop, die `Familarium starten.cmd` aufruft (nur Windows). */
function legeVerknuepfungAn(): Promise<string> {
  const symbol = join(wurzel, 'private', 'medien', 'abgeleitet', 'familarium.ico');
  // Pfade über Umgebungsvariablen statt im Befehl: so stören Leerzeichen und Anführungszeichen nicht.
  const befehl = [
    '$desktop = [Environment]::GetFolderPath("Desktop")',
    '$pfad = Join-Path $desktop "Familarium.lnk"',
    '$v = (New-Object -ComObject WScript.Shell).CreateShortcut($pfad)',
    '$v.TargetPath = $env:FAMILARIUM_ZIEL',
    '$v.WorkingDirectory = Split-Path $env:FAMILARIUM_ZIEL',
    '$v.Description = "Familarium starten"',
    'if ($env:FAMILARIUM_SYMBOL) { $v.IconLocation = $env:FAMILARIUM_SYMBOL }',
    '$v.Save()',
    'Write-Output $pfad',
  ].join('; ');
  const env = { ...process.env, FAMILARIUM_ZIEL: join(wurzel, 'Familarium starten.cmd'), FAMILARIUM_SYMBOL: existsSync(symbol) ? symbol : '' };
  return new Promise((fertig, fehler) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', befehl],
      { env, timeout: 20_000, windowsHide: true },
      (problem, ausgabe) => (problem ? fehler(problem) : fertig(ausgabe.trim())),
    );
  });
}
