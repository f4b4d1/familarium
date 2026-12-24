// Tab „Statistik": Kennzahlen, Diagramme, Bestenlisten (meiste Kinder, am ältesten geworden …) und häufige Namen, Orte, Berufe.
// Ein Klick auf eine Person springt in den Stammbaum; wer dort nicht vorkommt, erscheint nur im Steckbrief.

import { Fragment, useMemo, type CSSProperties } from 'react';
import type { Modell } from '../modell.ts';
import { berechneStatistik, type Bestenliste, type Haeufigste, type Platz, type Saeule } from './statistik.ts';

function Kachel({ wert, titel, zusatz }: { wert: string | number; titel: string; zusatz?: string }) {
  return (
    <div className="kennzahl">
      <div className="kennzahl-wert">{wert}</div>
      <div className="kennzahl-titel">{titel}</div>
      {zusatz ? <div className="muted klein">{zusatz}</div> : null}
    </div>
  );
}

/** Länge eines Balkens als Anteil des größten Werts; die Farbe und Dicke stehen in app.css. */
const anteil = (wert: number, groesster: number) => ({ '--anteil': wert / groesster }) as CSSProperties;

/** Säulendiagramm mit einer Zahl über jeder Säule; beim Zeigen mit der Maus erscheint die ausgeschriebene Angabe. */
function Diagramm({ titel, text, saeulen, einheit }: { titel: string; text: string; saeulen: Saeule[]; einheit: [string, string] }) {
  const groesster = Math.max(...saeulen.map((saeule) => saeule.anzahl));
  return (
    <section className="statistik-karte">
      <h3>{titel}</h3>
      <p className="muted klein">{text}</p>
      {saeulen.length === 0 ? (
        <p className="muted klein">Dafür fehlen noch Daten.</p>
      ) : (
        <ol className="saeulen">
          {saeulen.map((saeule) => {
            const hinweis = `${saeule.lang}: ${saeule.anzahl} ${saeule.anzahl === 1 ? einheit[0] : einheit[1]}`;
            return (
              <li key={saeule.lang} aria-label={hinweis} data-hinweis={hinweis} style={anteil(saeule.anzahl, groesster)}>
                <span className="saeule-flaeche" aria-hidden>
                  <span className="saeule-zahl">{saeule.anzahl > 0 ? saeule.anzahl : ''}</span>
                  <span className="saeule" />
                </span>
                <span className="saeule-name" aria-hidden>
                  {saeule.kurz}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Namen({ ids, m, selected, onZeigen }: { ids: string[]; m: Modell; selected: string | null; onZeigen: (id: string) => void }) {
  return ids.map((id, i) => (
    <Fragment key={id}>
      {i > 0 ? <span className="muted"> und </span> : null}
      <button
        className={id === selected ? 'linklike gewaehlt' : 'linklike'}
        title={m.imBaum(id) ? 'Im Stammbaum zeigen' : 'Steckbrief öffnen (kommt im Stammbaum nicht vor)'}
        onClick={() => onZeigen(id)}
      >
        {m.kurz(id).name}
      </button>
    </Fragment>
  ));
}

function Liste({ liste, m, selected, onZeigen }: { liste: Bestenliste; m: Modell; selected: string | null; onZeigen: (id: string) => void }) {
  const zeile = (platz: Platz, i: number) => (
    <li key={`${platz.personen.join('+')}-${i}`}>
      <div className="bestenliste-name">
        <Namen ids={platz.personen} m={m} selected={selected} onZeigen={onZeigen} />
        {platz.hinweis ? <div className="muted klein">{platz.hinweis}</div> : null}
      </div>
      <div className="bestenliste-wert">{platz.text}</div>
    </li>
  );
  return (
    <section className="statistik-karte">
      <h3>{liste.titel}</h3>
      <p className="muted klein">{liste.erklaerung}</p>
      {liste.plaetze.length === 0 ? <p className="muted klein">Dafür fehlen noch Daten.</p> : <ol className="bestenliste">{liste.plaetze.map(zeile)}</ol>}
      {liste.weitere > 0 ? (
        <p className="muted klein statistik-rest">
          {liste.weitere === 1 ? 'dazu 1 weiterer Eintrag' : `dazu ${liste.weitere} weitere Einträge`} mit dem Wert von Platz {liste.plaetze.length}
        </p>
      ) : null}
      {liste.zuPruefen.length > 0 ? (
        <div className="statistik-pruefen">
          <p className="klein">
            <span className="badge warn">Datum prüfen</span> Kaum möglich, vermutlich ein Lesefehler:
          </p>
          <ul className="bestenliste">{liste.zuPruefen.map(zeile)}</ul>
        </div>
      ) : null}
    </section>
  );
}

function Haeufigkeiten({ titel, haeufigste }: { titel: string; haeufigste: Haeufigste }) {
  const { eintraege, weitere } = haeufigste;
  return (
    <section className="statistik-karte">
      <h3>{titel}</h3>
      {eintraege.length === 0 ? (
        <p className="muted klein">Dafür fehlen noch Daten.</p>
      ) : (
        <ol className="haeufigkeiten">
          {eintraege.map((eintrag) => (
            <li key={eintrag.wert} style={anteil(eintrag.anzahl, eintraege[0]!.anzahl)}>
              <span className="haeufigkeit-name">{eintrag.wert}</span>
              <span className="haeufigkeit-balken" aria-hidden />
              <span className="haeufigkeit-zahl">{eintrag.anzahl}</span>
            </li>
          ))}
        </ol>
      )}
      {weitere > 0 ? <p className="muted klein statistik-rest">dazu {weitere} weitere</p> : null}
    </section>
  );
}

const zahl = (n: number) => n.toLocaleString('de-DE');

export function Statistik({ m, selected, onZeigen }: { m: Modell; selected: string | null; onZeigen: (id: string) => void }) {
  const s = useMemo(() => berechneStatistik(m), [m]);
  return (
    <div className="seite breit statistik">
      <h2>Überblick</h2>
      <div className="kennzahlen">
        <Kachel wert={zahl(s.personen)} titel="Personen" zusatz={`${s.maenner} Männer · ${s.frauen} Frauen${s.geschlechtUnbekannt > 0 ? ` · ${s.geschlechtUnbekannt} unbekannt` : ''}`} />
        <Kachel wert={zahl(s.blutlinie)} titel="Blutlinie" zusatz={`${s.eingeheiratet} eingeheiratet oder nur erwähnt`} />
        <Kachel
          wert={zahl(s.ehen)}
          titel="Ehen"
          zusatz={s.weitereVerbindungen > 0 ? `dazu ${s.weitereVerbindungen} ohne belegte Heirat` : undefined}
        />
        {s.generationen ? <Kachel wert={s.generationen.anzahl} titel="Generationen" zusatz={`${s.generationen.erste} bis ${s.generationen.letzte}`} /> : null}
        {s.zeitspanne ? (
          <Kachel wert={`${s.zeitspanne.bis - s.zeitspanne.von} Jahre`} titel="Zeitspanne" zusatz={`von ${s.zeitspanne.von} bis ${s.zeitspanne.bis}`} />
        ) : null}
        {s.durchschnittsalter !== null ? (
          <Kachel
            wert={`${s.durchschnittsalter} Jahre`}
            titel="Mittleres Lebensalter"
            zusatz={s.durchschnittsalterErwachsene !== null ? `${s.durchschnittsalterErwachsene} Jahre bei allen, die erwachsen wurden` : undefined}
          />
        ) : null}
        {s.durchschnittKinderJePaar !== null ? (
          <Kachel wert={s.durchschnittKinderJePaar.toLocaleString('de-DE')} titel="Kinder je Paar" zusatz="im Durchschnitt, soweit erfasst" />
        ) : null}
        <Kachel wert={zahl(s.ahnen)} titel="Ahnen" zusatz="mit Ahnennummer" />
        <Kachel wert={zahl(s.orte)} titel="Orte" />
        <Kachel wert={zahl(s.quellen)} titel="Quellen" />
      </div>
      {s.vorschlaege > 0 ? (
        <p className="muted klein">
          {s.vorschlaege === 1
            ? '1 vorgeschlagene Person aus der Recherche zählt erst nach dem Bestätigen mit.'
            : `${s.vorschlaege} vorgeschlagene Personen aus der Recherche zählen erst nach dem Bestätigen mit.`}
        </p>
      ) : null}

      <h2>Im Lauf der Zeit</h2>
      <div className="statistik-raster">
        <Diagramm titel="Geburten" text="Je 50 Jahre, soweit das Geburts- oder Taufjahr bekannt ist." saeulen={s.geburten} einheit={['Geburt', 'Geburten']} />
        <Diagramm
          titel="Erreichtes Alter"
          text={`In Jahren, von ${s.mitLebensalter} Personen mit bekannter Geburt und bekanntem Tod.`}
          saeulen={s.lebensalter}
          einheit={['Person', 'Personen']}
        />
        <Diagramm titel="Generationen" text="Personen je Generation, mit Ehepartnern." saeulen={s.jeGeneration} einheit={['Person', 'Personen']} />
      </div>

      <h2>Bestenlisten</h2>
      <p className="muted klein statistik-hinweis">Ein Klick auf einen Namen zeigt die Person im Stammbaum.</p>
      <div className="statistik-raster">
        {s.bestenlisten.map((liste) => (
          <Liste key={liste.id} liste={liste} m={m} selected={selected} onZeigen={onZeigen} />
        ))}
      </div>

      <h2>Am häufigsten</h2>
      <div className="statistik-raster">
        <Haeufigkeiten titel="Vornamen der Männer" haeufigste={s.vornamenMaenner} />
        <Haeufigkeiten titel="Vornamen der Frauen" haeufigste={s.vornamenFrauen} />
        <Haeufigkeiten titel="Eingeheiratete Familien" haeufigste={s.familiennamen} />
        <Haeufigkeiten titel="Orte (Personen mit Bezug)" haeufigste={s.orteHaeufig} />
        <Haeufigkeiten titel="Berufe und Ämter" haeufigste={s.berufe} />
      </div>
    </div>
  );
}
