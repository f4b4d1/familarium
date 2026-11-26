// Rahmen der App: Kopfzeile mit Wappen, Tabs, Laden der Daten und Erkennen von Änderungen außerhalb der App.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { holeStatus, holeVersion, ladeStammbaum, type Geladen, type Status } from './api.ts';
import { Einstellungen, useDarstellung } from './Einstellungen.tsx';
import { erstelleModell } from './modell.ts';
import { Original } from './original/Original.tsx';
import { Personen } from './personen/Personen.tsx';
import { Gesamtplan } from './stammbaum/Gesamtplan.tsx';
import { Steckbrief } from './Steckbrief.tsx';

const TABS = [
  { id: 'stammbaum', label: 'Stammbaum' },
  { id: 'personen', label: 'Personen' },
  { id: 'recherche', label: 'Recherche' },
  { id: 'original', label: 'Original' },
  { id: 'einstellungen', label: 'Einstellungen' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** Wie oft nachgesehen wird, ob die Datei außerhalb der App geändert wurde (z. B. von Claude). */
const PRUEF_ABSTAND_MS = 5000;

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

  const neuLaden = useCallback(async () => {
    try {
      setGeladen(await ladeStammbaum());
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
        if ((await holeVersion()) !== geladen.version) {
          await neuLaden();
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

  const modell = useMemo(() => (geladen ? erstelleModell(geladen.daten) : null), [geladen]);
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

  const zeigeTab = (id: Tab) => {
    history.replaceState(null, '', `#${id}`);
    setTab(id);
  };

  return (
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
          ) : tab === 'stammbaum' || tab === 'personen' || tab === 'original' ? null : tab === 'einstellungen' ? (
            <Einstellungen darstellung={darstellung} status={status} />
          ) : (
            <Platzhalter titel={TABS.find((eintrag) => eintrag.id === tab)!.label} text="Dieser Bereich wird als Nächstes gebaut." />
          )}
          {/* Stammbaum und Personenliste bleiben eingehängt, damit Ausschnitt, eingeklappte Äste, Suche und
              Filter beim Tab-Wechsel erhalten bleiben. */}
          {modell && !ladefehler ? (
            <>
              <div className={tab === 'stammbaum' ? undefined : 'verborgen'}>
                <Gesamtplan m={modell} selected={auswahl} onSelect={setSelected} fokus={baumFokus} />
              </div>
              <div className={tab === 'personen' ? 'fuellt' : 'verborgen'}>
                <Personen m={modell} selected={auswahl} onSelect={setSelected} />
              </div>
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
          />
        ) : null}
      </div>
    </div>
  );
}
