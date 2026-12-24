# Familarium

*Agentic coded app to explore and research my family tree.*

Eine lokale Web-App zur Ahnenforschung: Stammbaum ansehen, Angaben mit Quellen belegen, Lücken recherchieren. Sie läuft nur auf dem eigenen Rechner.

> **Status:** im Aufbau (App Version 1). Stammbaum, Personen, Original, Steckbrief mit Bearbeiten, Recherche, Statistik und Einstellungen mit Sicherung laufen.

## Datenschutz zuerst

Persönliche Daten kommen nie in dieses Repository ([ADR 0001](docs/adr/0001-persoenliche-daten-nie-im-repo.md)).

- Alles Persönliche liegt in `private/`: Bilder, Personendaten, Medien und Sicherungen. Der Ordner ist per `.gitignore` ausgeschlossen.
- Beispiele, Tests und Doku verwenden ausschließlich erfundene Daten.
- Der **Datenschutz-Wächter** (`.githooks/`, `scripts/privacy-guard.mjs`) bricht jeden Commit ab, der
  - Dateien aus `private/` enthält,
  - Bilder, PDFs, GEDCOM- oder ZIP-Dateien außerhalb der erlaubten Ordner enthält,
  - Begriffe aus der Sperrliste `private/sperrliste.txt` enthält, ob in Dateien, Dateinamen, der Commit-Nachricht oder der Git-Absenderadresse.
- Gesperrt sind zusätzlich alle Nachnamen und Orte aus `private/daten/stammbaum.json`; so sind neue Personen sofort geschützt. Allerweltsnamen, die auch im Demo-Stammbaum stehen, kommen in `private/sperrliste-ausnahmen.txt`.
- Vor jedem `git push` prüft der Wächter noch einmal alle Commits, die hochgeladen werden: Dateien, Nachrichten, Absender, Namen von Branches und Tags.
- Der **Browser** darf nur mit der App selbst sprechen (Content-Security-Policy in `server/app.ts`): Die Seite kann nichts von außen laden und nichts nach außen senden. Portal-Links öffnen sich nur per Klick.
- Der **Server** läuft mit begrenztem Dateizugriff (Berechtigungsmodell von Node, `server/main.ts`): lesen nur im Projektordner, schreiben nur in `private/daten` und `private/sicherungen`, keine anderen Programme. Netzwerkverbindungen begrenzt das nicht.
- `git commit --no-verify` ist in diesem Repo tabu, denn damit würde der Wächter umgangen.

## Einrichtung

```sh
npm install        # aktiviert auch die Git-Hooks (core.hooksPath = .githooks)
npm test           # Tests
npm run privacy:audit   # prüft alle Dateien im Repo gegen die Sperrliste
```

Für Commits eine anonyme GitHub-Adresse verwenden, die nur für dieses Repo gilt:

```sh
git config user.email "<id>+<benutzername>@users.noreply.github.com"
```

## Starten

Doppelklick auf `Familarium starten.cmd` oder:

```sh
npm start          # baut die Oberfläche, falls sich etwas geändert hat, und startet den Server auf http://127.0.0.1:4800
```

Die App liest und schreibt `private/daten/stammbaum.json`. Sie speichert nur, wenn die Datei seit dem Laden unverändert ist, und legt vor jedem Speichern eine Sicherungskopie in `private/sicherungen/` an (die letzten 50 und eine pro Tag).

Bilder für die App erzeugt `npm run medien` (läuft bei `npm start` mit): das verkleinerte Wappen, das Symbol für die Desktop-Verknüpfung und das Foto des Originals als Kacheln in mehreren Zoomstufen (`private/medien/abgeleitet/`).

Im Tab Einstellungen: Anleitung zur Sicherung auf eine externe Festplatte, Knopf „Sicherungspaket erstellen“ (ZIP des ganzen Ordners `private/` ohne `medien/abgeleitet/`, landet im Download-Ordner), Knopf „Sicherung erledigt“ (setzt die Erinnerung zurück: nach 30 Tagen oder mehr als 50 Änderungen) und „Verknüpfung anlegen“ (Symbol auf dem Windows-Desktop).

Zum Entwickeln: `npm run server` und `npm run dev` gleichzeitig (Oberfläche mit Neuladen auf http://127.0.0.1:5173).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `server/` | Lokaler Hono-Server: Laden und Speichern mit Konfliktschutz (`speicher.ts`), Sicherungskopien, Sicherungspaket (`zip.ts`), Bildkacheln; `main.ts` startet den Server (`dienst.ts`) mit begrenztem Dateizugriff, öffnet den Browser und legt die Desktop-Verknüpfung an |
| `src/domain/` | Datenmodell (`schema.ts`), Generationen, Ahnennummern, Schutzregel, Deutung von Wortlaut und Datumseingaben |
| `src/app/` | Oberfläche (React): `App.tsx` (Tabs, Speichern, Rückgängig), `modell.ts` (Anzeige-Modell), `Steckbrief.tsx` |
| `src/app/stammbaum/` | Gesamtplan: Anordnung (`layout.ts`) mit Geometrieprüfung, Darstellung, Zoom |
| `src/app/personen/` | Tab Personen: Liste, Suche, Filter |
| `src/app/original/` | Tab Original: Foto als Kacheln, markierte Kästchen |
| `src/app/recherche/` | Tab Recherche: Vorschläge bestätigen (`vorschlaege.ts`), Forschungsfragen mit Suchversuchen, Lücken nach Stufen (`luecken.ts`), Portal-Links und Archivanfrage (`naechsteSchritte.ts`) |
| `src/app/statistik/` | Tab Statistik: Kennzahlen, Diagramme (Geburten, Alter, Generationen), Bestenlisten (meiste Kinder, am ältesten geworden …) und häufigste Namen, Orte, Berufe (`statistik.ts`); Namen springen in den Stammbaum |
| `src/app/bearbeiten/` | Bearbeiten: alle Datenänderungen (`aenderungen.ts`), Formulare, Dialog |
| `scripts/` | Datenschutz-Wächter, Bildvorbereitung, Werkzeuge der Übertragung (`original/`) |
| `demo/` | Erfundener Demo-Stammbaum für Tests |
| `prototypes/` | Wegwerf-Entwürfe aus Schritt 2 |

Regeln, die der Code durchsetzt: Angaben aus dem Original bleiben wörtlich und lassen sich nur verwerfen oder bevorzugen ([ADR 0004](docs/adr/0004-original-woertlich-und-vollstaendig.md)); jede Angabe hat eine Quelle ([ADR 0002](docs/adr/0002-angaben-mit-quelle-statt-personenfelder.md)); neue Einträge aus der App bekommen Kennungen mit `app-`.

## Dokumentation

- [GLOSSARY.md](GLOSSARY.md): die Fachbegriffe der Ahnenforschung, wie sie hier verwendet werden
- [docs/adr/](docs/adr/): getroffene Architekturentscheidungen
