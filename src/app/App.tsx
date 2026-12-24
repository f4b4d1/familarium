// Rahmen der App: Kopfzeile mit Wappen, Tabs, Laden und Speichern der Daten (mit „Rückgängig"),
// Erkennen von Änderungen außerhalb der App.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dataset } from '../domain/schema.ts';
import { holeStatus, holeVersion, ladeStammbaum, SpeicherFehler, SpeicherKonflikt, speichereStammbaum, type Geladen, type Status } from './api.ts';
import { BearbeitenKontext, type Bearbeitung } from './bearbeiten/Kontext.tsx';
import { Einstellungen, useDarstellung } from './Einstellungen.tsx';
import { erstelleModell } from './modell.ts';
import { Original } from './original/Original.tsx';
import { Personen } from './personen/Personen.tsx';
import { Recherche } from './recherche/Recherche.tsx';
import { findeVorschlaege } from './recherche/vorschlaege.ts';
import { Gesamtplan } from './stammbaum/Gesamtplan.tsx';
import { Statistik } from './statistik/Statistik.tsx';
import { Steckbrief } from './Steckbrief.tsx';

const TABS = [
  { id: 'stammbaum', label: 'Stammbaum' },
  { id: 'personen', label: 'Personen' },
  { id: 'recherche', label: 'Recherche' },
  { id: 'original', label: 'Original' },
  { id: 'statistik', label: 'Statistik' },
  { id: 'einstellungen', label: 'Einstellungen' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** Wie oft nachgesehen wird, ob die Datei außerhalb der App geändert wurde (z. B. von Claude). */
const PRUEF_ABSTAND_MS = 5000;
/** So viele Schritte lassen sich rückgängig machen (nur bis die Daten von außen neu geladen werden). */
const RUECKGAENGIG_SCHRITTE = 20;

function tabAusAdresse(): Tab {
  const name = location.hash.replace('#', '');
  return TABS.some((tab) => tab.id === name) ? (name as Tab) : 'stammbaum';
}

/** Wappen der Familie (verkleinert aus private/medien); fehlt es, erscheint ein schlichtes Schild. */
function Wappen() {
  const [fehlt, setFehlt] = useState(false);
  if (fehlt) {
    return (
      <svg width="38" height="44" viewBox="0 0 38 44" aria-hidden>
        <path d="M3 3 H35 V20 C35 32 27 39 19 42 C11 39 3 32 3 20 Z" fill="var(--accent)" stroke="var(--ink)" strokeWidth="1.5" />
      </svg>
    );
  }
  return <img className="wappen" src="/medien/wappen-klein.jpg" alt="" onError={() => setFehlt(true)} />;
}

function Platzhalter({ titel, text }: { titel: string; text: string }) {
  return (
    <div className="platzhalter">
      <h2>{titel}</h2>
      <p className="muted">{text}</p>
    </div>
  );
}

export function App() {
  const [geladen, setGeladen] = useState<Geladen | null>(null);
  const [ladefehler, setLadefehler] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(tabAusAdresse);
  // ?person=<Kennung> öffnet gleich den Steckbrief, z. B. für Links aus Claude-Sitzungen.
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get('person'));
  const darstellung = useDarstellung();
  // Der zuletzt geladene oder gespeicherte Stand, sofort aktuell (auch zwischen zwei Neuzeichnungen).
  const aktuell = useRef<Geladen | null>(null);
  const [rueckgaengig, setRueckgaengig] = useState<{ daten: Dataset; beschreibung: string }[]>([]);
  const [gespeichert, setGespeichert] = useState<string | null>(null);

  const uebernehmen = (neu: Geladen) => {
    aktuell.current = neu;
    setGeladen(neu);
  };

  const neuLaden = useCallback(async () => {
    try {
      const neu = await ladeStammbaum();
      aktuell.current = neu;
      setGeladen(neu);
      setLadefehler(null);
      setStatus(await holeStatus());
    } catch (fehler) {
      setLadefehler(fehler instanceof Error ? fehler.message : String(fehler));
    }
  }, []);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  // Änderungen von außen (Claude, zweites Fenster): neu laden, damit nie mit altem Stand gearbeitet wird.
  useEffect(() => {
    if (!geladen) return;
    const pruefe = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        if ((await holeVersion()) !== aktuell.current?.version) {
          await neuLaden();
          setRueckgaengig([]);
          setGespeichert(null);
          setMeldung('Die Daten wurden außerhalb der App geändert und neu geladen.');
        }
      } catch {
        // Server kurz nicht erreichbar: beim nächsten Mal wieder versuchen.
      }
    };
    const zeitgeber = setInterval(pruefe, PRUEF_ABSTAND_MS);
    window.addEventListener('focus', pruefe);
    return () => {
      clearInterval(zeitgeber);
      window.removeEventListener('focus', pruefe);
    };
  }, [geladen, neuLaden]);

  useEffect(() => {
    const beiAenderung = () => setTab(tabAusAdresse());
    window.addEventListener('hashchange', beiAenderung);
    return () => window.removeEventListener('hashchange', beiAenderung);
  }, []);

  /** Speichert einen neuen Stand; liefert einen Fehlertext oder `null`. */
  const speichere = async (neu: Dataset): Promise<string | null> => {
    const stand = aktuell.current;
    if (!stand) return 'Die Daten sind noch nicht geladen.';
    try {
      uebernehmen({ version: await speichereStammbaum(neu, stand.version), daten: neu });
      setStatus(await holeStatus());
      return null;
    } catch (fehler) {
      if (fehler instanceof SpeicherKonflikt) {
        await neuLaden();
        setRueckgaengig([]);
        return 'Die Daten wurden inzwischen an anderer Stelle geändert (z. B. von Claude). Die Ansicht ist jetzt neu geladen – bitte die Änderung noch einmal machen.';
      }
      if (fehler instanceof SpeicherFehler) return `Nicht gespeichert, weil die Daten sonst fehlerhaft wären: ${fehler.details[0]}`;
      return `Speichern fehlgeschlagen: ${fehler instanceof Error ? fehler.message : String(fehler)}. Läuft die App noch?`;
    }
  };

  const bearbeitung: Bearbeitung | null = geladen
    ? {
        daten: geladen.daten,
        async aendere(beschreibung, aenderung) {
          const stand = aktuell.current!;
          let neu: Dataset;
          try {
            neu = aenderung(stand.daten);
          } catch (fehler) {
            return fehler instanceof Error ? fehler.message : String(fehler);
          }
          const fehler = await speichere(neu);
          if (fehler) return fehler;
          setRueckgaengig((bisher) => [...bisher.slice(-(RUECKGAENGIG_SCHRITTE - 1)), { daten: stand.daten, beschreibung }]);
          setGespeichert(beschreibung);
          setMeldung(null);
          return null;
        },
      }
    : null;

  const machRueckgaengig = async () => {
    const letzter = rueckgaengig.at(-1);
    if (!letzter) return;
    const fehler = await speichere(letzter.daten);
    if (fehler) {
      setMeldung(fehler);
      return;
    }
    setRueckgaengig((bisher) => bisher.slice(0, -1));
    setGespeichert(`Rückgängig gemacht: ${letzter.beschreibung}`);
  };

  const modell = useMemo(() => (geladen ? erstelleModell(geladen.daten) : null), [geladen]);
  const offeneVorschlaege = useMemo(() => (modell ? findeVorschlaege(modell).length : 0), [modell]);
  // Eine ausgewählte Person, die es nach dem Neuladen nicht mehr gibt, abwählen.
  const auswahl = selected && modell?.index.person(selected) ? selected : null;

  // „Im Stammbaum zeigen": Zähler, damit auch dieselbe Person erneut angesprungen wird.
  const [baumFokus, setBaumFokus] = useState<{ id: string; n: number } | null>(null);
  const imBaumZeigen = (id: string) => {
    setSelected(id);
    setBaumFokus((bisher) => ({ id, n: (bisher?.n ?? 0) + 1 }));
    zeigeTab('stammbaum');
  };
  const [originalFokus, setOriginalFokus] = useState<{ id: string; n: number } | null>(null);
  const imOriginalZeigen = (id: string) => {
    setSelected(id);
    setOriginalFokus((bisher) => ({ id, n: (bisher?.n ?? 0) + 1 }));
    zeigeTab('original');
  };

  const [frageFokus, setFrageFokus] = useState<{ id: string; n: number } | null>(null);
  const frageZeigen = (id: string) => {
    setFrageFokus((bisher) => ({ id, n: (bisher?.n ?? 0) + 1 }));
    zeigeTab('recherche');
  };

  const zeigeTab = (id: Tab) => {
    history.replaceState(null, '', `#${id}`);
    setTab(id);
  };

  return (
    <BearbeitenKontext.Provider value={bearbeitung}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <Wappen />
            <div>
              <h1>Familarium</h1>
              <small>{modell ? modell.lineage.name : 'wird geladen …'}</small>
            </div>
          </div>
          <nav className="tabs" aria-label="Bereiche">
            {TABS.map((eintrag) => (
              <button key={eintrag.id} aria-current={tab === eintrag.id ? 'page' : undefined} onClick={() => zeigeTab(eintrag.id)}>
                {eintrag.label}
                {eintrag.id === 'recherche' && offeneVorschlaege > 0 ? (
                  <span className="tab-zahl" title="Vorschläge zu bestätigen">
                    {offeneVorschlaege}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </header>

        {status?.sicherungFaellig ? (
          <div className="hinweis">
            Bitte die Daten wieder auf die externe Festplatte sichern.{' '}
            <button className="linklike" onClick={() => zeigeTab('einstellungen')}>
              Anleitung in den Einstellungen
            </button>
          </div>
        ) : null}
        {gespeichert ? (
          <div className="hinweis gespeichert" role="status">
            ✓ Gespeichert – {gespeichert}{' '}
            {rueckgaengig.length > 0 ? (
              <button className="linklike" onClick={machRueckgaengig}>
                Rückgängig ({rueckgaengig.at(-1)!.beschreibung})
              </button>
            ) : null}{' '}
            <button className="linklike" onClick={() => setGespeichert(null)}>
              Ausblenden
            </button>
          </div>
        ) : null}
        {meldung ? (
          <div className="hinweis leise">
            {meldung}{' '}
            <button className="linklike" onClick={() => setMeldung(null)}>
              Ausblenden
            </button>
          </div>
        ) : null}

        <div className="workspace">
          <main className="stage">
            {ladefehler ? (
              <Platzhalter
                titel="Die Daten lassen sich nicht laden"
                text={`Läuft der Server noch? Bitte die App neu starten. (Fehler: ${ladefehler})`}
              />
            ) : !modell ? (
              <Platzhalter titel="Einen Moment …" text="Der Stammbaum wird geladen." />
            ) : tab === 'einstellungen' ? (
              <div className="fuellt">
                <Einstellungen darstellung={darstellung} status={status} setStatus={setStatus} />
              </div>
            ) : null}
            {/* Stammbaum, Personenliste und Recherche bleiben eingehängt, damit Ausschnitt, eingeklappte Äste, Suche und
                Filter beim Tab-Wechsel erhalten bleiben. */}
            {modell && !ladefehler ? (
              <>
                <div className={tab === 'stammbaum' ? undefined : 'verborgen'}>
                  <Gesamtplan m={modell} selected={auswahl} onSelect={setSelected} fokus={baumFokus} />
                </div>
                <div className={tab === 'personen' ? 'fuellt' : 'verborgen'}>
                  <Personen m={modell} selected={auswahl} onSelect={setSelected} />
                </div>
                <div className={tab === 'recherche' ? 'fuellt' : 'verborgen'}>
                  <Recherche m={modell} selected={auswahl} onSelect={setSelected} fokus={frageFokus} />
                </div>
                {tab === 'statistik' ? (
                  <div className="fuellt">
                    <Statistik m={modell} selected={auswahl} onZeigen={(id) => (modell.imBaum(id) ? imBaumZeigen(id) : setSelected(id))} />
                  </div>
                ) : null}
                <div className={tab === 'original' ? undefined : 'verborgen'}>
                  <Original m={modell} selected={auswahl} onSelect={setSelected} fokus={originalFokus} />
                </div>
              </>
            ) : null}
          </main>
          {modell && auswahl && tab !== 'einstellungen' ? (
            <Steckbrief
              m={modell}
              personId={auswahl}
              onSelect={setSelected}
              onClose={() => setSelected(null)}
              onShowInTree={tab === 'stammbaum' ? undefined : imBaumZeigen}
              onShowInOriginal={tab === 'original' ? undefined : imOriginalZeigen}
              onShowQuestion={frageZeigen}
            />
          ) : null}
        </div>
      </div>
    </BearbeitenKontext.Provider>
  );
}
