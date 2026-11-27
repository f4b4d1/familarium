---
name: recherche
description: Arbeitet die in der App vorgemerkten Forschungsfragen ab (Ahnenforschung). Sucht in frei zugänglichen Quellen, protokolliert jeden Suchversuch und trägt Funde nur als Vorschläge ein. Verwenden bei „/recherche", „arbeite die Recherche ab" oder einer Recherche-Runde.
---

# Recherche-Runde

Der Nutzer merkt in der App (Tab Recherche) Forschungsfragen für Claude vor. Diese Runde arbeitet sie ab. Der Nutzer bestätigt jeden Fund selbst in der App unter Recherche → „Zu bestätigen".

## Harte Regeln

1. **Schutzregel (ADR 0003).** An externe Dienste (Suchmaschinen, Portale, Archive) gehen nur Namen, Daten und Orte von Personen, die `liste` nicht als `GESCHÜTZT` markiert. Geschützte Verwandte nie in eine Suche schreiben, auch nicht als Zusatz („Kinder: …"). Keine Angaben über den Nutzer selbst, den Probanden oder lebende Verwandte nach außen geben.
2. **Ausnahmen aus der Planung.** `private/planung/stand-grilling.md` nennt eine Familie, zu der nur auf ausdrücklichen Wunsch recherchiert wird. Vor der Runde dort nachsehen (Abschnitt „Bezugspunkte").
3. **Nur frei zugängliche Quellen.** Keine Anmeldung, keine Bezahlschranke umgehen. FamilySearch nie automatisch abfragen (Nutzungsbedingungen); dafür gibt es Suchaufträge an den Nutzer (siehe unten).
4. **Nichts direkt in `private/daten/stammbaum.json` schreiben.** Eingetragen wird nur mit `recherche.ts eintragen`. Das Skript geht über die Schnittstelle der App (Prüfung, Sicherungskopie, Konfliktschutz).
5. **Funde sind Vorschläge.** Nie selbst übernehmen. Lieber eine Angabe zu wenig als eine falsche Person anhängen.
6. **Keine echten Namen oder Orte in Repo-Dateien** (ADR 0001). Ergebnis-Dateien liegen in `private/arbeit/recherche/`.

## Ablauf

1. Prüfen, ob die App läuft: `node scripts/recherche/recherche.ts liste`. Antwortet sie nicht, den Nutzer bitten, Familarium zu starten. Den laufenden Prozess auf Port 4800 nie beenden.
2. `liste` zeigt jede vorgemerkte Frage mit dem Steckbrief der Personen: Namen, Ereignisse mit Wortlaut aus dem Original, Eltern, Geschwister, Partner, Kinder, bisherige Suchversuche. Daraus die Suchmerkmale ableiten: Name mit Schreibvarianten, Zeitraum, Ort mit heutigem Namen und zuständiger Pfarrei bzw. zuständigem Standesamt.
3. Je Frage einen kurzen Suchplan machen, dann suchen (WebSearch, WebFetch). Reihenfolge der Quellen:
   - Ortsfamilienbücher (online-ofb.de, GenWiki-Seite des Ortes), weil sie ganze Familien verknüpfen.
   - GenWiki und Wikipedia zum Ort: Kirchspiel, Kirchenbuch-Bestand und Archiv, Standesamt.
   - Matricula (Kirchenbuch-Scans, frei), Archivportal-D und Deutsche Digitale Bibliothek (Findbücher).
   - CompGen-Datenbanken (Verlustlisten 1. Weltkrieg, Adressbücher, Grabsteine) und GEDBAS, soweit ohne Anmeldung abrufbar.
   - Digitalisierte Literatur (Google Books, Internet Archive, Landesbibliotheken): Chroniken, Kirchenbuch-Abschriften, Leichenpredigten.
   - Schreibvarianten mitsuchen (z. B. ä/e, dt/tt, C/K, -mann/-man).
4. **Jeder Suchversuch kommt ins Protokoll**, auch erfolglose: Portal, Suchbegriff, Adresse, Ergebnis `found`/`nothing`/`unclear`, eine Zeile Notiz.
5. **Treffer bewerten.** Ein Treffer gehört nur zur Person, wenn mindestens zwei Merkmale passen (Name plus Datum, Ort oder Verwandter). Sicherheit:
   - `proven`: Primärquelle (Kirchenbuch, Standesamtsregister) selbst gesehen, eindeutig zuzuordnen.
   - `probable`: Index, Abschrift oder Ortsfamilienbuch mit passendem Namen, Datum und Ort.
   - `assumed`: Hinweis ohne volle Übereinstimmung, z. B. Sekundärliteratur oder nur Name und Ort.
   Widerspricht ein Fund dem Original, trotzdem eintragen. Der Widerspruch gehört in die Notiz. Das Original nie überschreiben.
6. **FamilySearch-Suchauftrag** für den Nutzer, wenn FamilySearch helfen kann. Der Nutzer hat ein Konto und sucht selbst:
   - Link bauen: `https://www.familysearch.org/search/record/results?q.givenName=<Vorname>&q.surname=<Nachname>&q.birthLikeDate.from=<Jahr-2>&q.birthLikeDate.to=<Jahr+2>` (bei Bedarf `&q.birthLikePlace=<Ort>`).
   - Dazu in einfachen Worten sagen, welche Treffer passen könnten und was er zurückkopieren soll: Name, Datum, Ort, genannte Eltern, Adresse (URL) des Datensatzes.
   - Kopiert der Nutzer Treffer in den Chat, daraus eine Ergebnis-Datei machen. Quelle: `kind: "website"`, Titel „FamilySearch: <Sammlung>", URL des Datensatzes, Suchversuch mit Portal „FamilySearch (durch den Nutzer)".
7. **Ergebnis-Datei schreiben:** `private/arbeit/recherche/<frageId>-<JJJJ-MM-TT>.json`, Format `Ergebnis` in `scripts/recherche/ergebnis.ts`. Kurzform:

   ```json
   {
     "frageId": "app-q-0001",
     "status": "answered",
     "notiz": "Kurz: was gefunden wurde und wie sicher.",
     "quellen": { "ofb": { "kind": "website", "title": "Ortsfamilienbuch Musterdorf", "url": "https://…" } },
     "versuche": [{ "portal": "Ortsfamilienbuch Musterdorf", "query": "Lüders 1850–1880", "url": "https://…", "result": "found", "note": "Familie Nr. 123" }],
     "personen": [{ "ref": "vater", "sex": "m", "given": "Heinrich", "surname": "Lüders", "quelle": "ofb", "fundstelle": "Familie Nr. 123", "confidence": "probable" }],
     "partnerschaften": [{ "ref": "ehe", "partner": ["vater", null], "kind": "marriage" }],
     "kinder": [{ "partnerschaft": "ehe", "kind": "app-p-0007", "art": "biological", "quelle": "ofb", "fundstelle": "Familie Nr. 123", "confidence": "probable" }],
     "angaben": [{ "ziel": "vater", "typ": "birth", "datum": "um 1820", "ort": "Musterdorf", "quelle": "ofb", "confidence": "probable", "wortlaut": "geb. ca. 1820" }],
     "namen": [{ "person": "app-p-0007", "type": "variant", "surname": "Lüdders", "quelle": "ofb", "confidence": "probable" }]
   }
   ```

   - `ref` ist ein frei gewählter Verweis innerhalb der Datei. Vorhandene Personen und Partnerschaften stehen mit ihrer Kennung aus `liste`.
   - `typ` bei Personen: `birth`, `baptism`, `death`, `burial`, `occupation`, `residence`, `emigration`, `military`, `note`. Bei Partnerschaften: `marriage`, `engagement`, `divorce`, `separation`.
   - `datum` wie in der App: „5.10.1880", „um 1850", „vor 1611", „nach 1700", „zwischen 1700 und 1710".
   - `wortlaut` genau wie in der Quelle, auch Abkürzungen. `fundstelle` so genau, dass der Nutzer die Stelle wiederfindet.
   - Hat eine Person schon eine Eltern-Partnerschaft mit einem unbekannten Partner, keine zweite anlegen. Stattdessen dem Nutzer den Fund nennen und fragen.
8. Erst zur Probe, dann wirklich eintragen:
   - `node scripts/recherche/recherche.ts eintragen private/arbeit/recherche/<datei>.json --probe`
   - `node scripts/recherche/recherche.ts eintragen private/arbeit/recherche/<datei>.json`
   Meldet das Skript einen Konflikt, hat der Nutzer gerade etwas geändert. Dann einfach erneut eintragen.
9. Stand der Frage:
   - `answered`: Die Frage ist mit Vorschlägen beantwortet.
   - `in-progress`: Ein FamilySearch-Auftrag oder eine Rückfrage an den Nutzer ist offen.
   - `unsuccessful`: Alle frei zugänglichen Quellen sind ohne Ergebnis durchsucht. Die App zeigt dann Portal-Links und einen Entwurf für eine Archivanfrage.

## Bericht an den Nutzer

Am Ende kurz und auf Deutsch, ohne Fachsprache (der Nutzer hat wenig Technik-Erfahrung):
- je Frage: gefunden oder nicht, wie sicher, aus welcher Quelle;
- was er in der App bestätigen soll (Recherche → „Zu bestätigen"; vorher F5 drücken);
- offene FamilySearch-Aufträge mit Link und genauer Anleitung;
- Empfehlung für den nächsten Schritt, z. B. eine Archivanfrage.
