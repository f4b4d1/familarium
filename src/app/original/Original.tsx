// Tab „Original": das Foto des handgezeichneten Stammbaums, zoombar bis zur vollen Auflösung,
// mit allen übertragenen Kästchen markiert. Klick auf eine Markierung öffnet den Steckbrief.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Kurzinfo, Modell } from '../modell.ts';
import { PersonSuche } from '../PersonSuche.tsx';
import { usePanZoom } from '../stammbaum/usePanZoom.ts';
import { kachelnImAusschnitt, stufeFuer, type KachelInfo } from './kacheln.ts';

/** Bis 200 % der vollen Auflösung hineinzoomen, so weit heraus, dass das ganze Foto passt. */
const GRENZEN = { min: 0.02, max: 2 };

interface Markierung {
  key: string;
  personId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function Original({ m, selected, onSelect, fokus }: {
  m: Modell;
  selected: string | null;
  onSelect: (id: string) => void;
  fokus?: { id: string; n: number } | null;
}) {
  const medium = m.originalMedium;
  const basis = medium ? `/medien/kacheln/${medium.file.replace(/\.[^.]+$/, '')}` : null;
  const [info, setInfo] = useState<KachelInfo | null>(null);
  const [fehlt, setFehlt] = useState(false);
  const [zeigeMarkierungen, setZeigeMarkierungen] = useState(true);

  useEffect(() => {
    if (!basis) return;
    fetch(`${basis}/info.json`)
      .then((antwort) => (antwort.ok ? (antwort.json() as Promise<KachelInfo>) : Promise.reject(new Error('fehlt'))))
      .then(setInfo)
      .catch(() => setFehlt(true));
  }, [basis]);

  const breite = info?.breite ?? medium?.width ?? 1;
  const hoehe = info?.hoehe ?? medium?.height ?? 1;
  const svgRef = useRef<SVGSVGElement>(null);
  // Nur den Ausschnitt zeigen (ohne Teppich am Rand); Koordinaten bleiben die des ganzen Fotos.
  const crop = medium?.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const bounds = useMemo(
    () => ({
      minX: crop.x * breite,
      minY: crop.y * hoehe,
      maxX: (crop.x + crop.width) * breite,
      maxY: (crop.y + crop.height) * hoehe,
    }),
    [crop.x, crop.y, crop.width, crop.height, breite, hoehe],
  );
  const { view, size, ready, handlers, fit, centerOn, zoomAt } = usePanZoom(svgRef, bounds, GRENZEN);

  // Nur erwähnte Personen stehen im Kästchen eines anderen; dort zählt die Person mit eigenem Kästchen.
  const markierungen = useMemo<Markierung[]>(() => {
    const belegt = new Set<string>();
    const result: Markierung[] = [];
    const reihenfolge = [...m.dataset.persons].sort((a, b) => Number(a.mentioned) - Number(b.mentioned));
    for (const person of reihenfolge) {
      m.regionen(person.id).forEach((region, i) => {
        const key = `${region.x}|${region.y}`;
        if (belegt.has(key)) return;
        belegt.add(key);
        result.push({
          key: `${person.id}-${i}`,
          personId: person.id,
          x: region.x * breite,
          y: region.y * hoehe,
          width: region.width * breite,
          height: region.height * hoehe,
        });
      });
    }
    return result;
  }, [m, breite, hoehe]);

  /** Kästchen, auf das für eine Person gezielt wird (bei Erwähnten das Kästchen, in dem sie erwähnt sind). */
  const zielRegion = (id: string): Markierung | undefined => {
    const region = m.regionen(id)[0];
    return region
      ? { key: id, personId: id, x: region.x * breite, y: region.y * hoehe, width: region.width * breite, height: region.height * hoehe }
      : undefined;
  };
  const mine = useMemo(() => new Set(m.kekule.keys()), [m]);

  // Zu Beginn das ganze Foto zeigen; danach auf angeforderte Personen zielen.
  const started = useRef(false);
  const ziel = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!ready || !info) return;
    if (ziel.current) {
      const id = ziel.current;
      ziel.current = null;
      started.current = true;
      const region = zielRegion(id);
      if (region) {
        // Das Kästchen soll etwa ein Drittel der Breite füllen, damit man die Umgebung noch sieht.
        const k = Math.min(size.width / 3 / region.width, size.height / 3 / region.height, 1);
        centerOn(region.x + region.width / 2, region.y + region.height / 2, k);
      }
    } else if (!started.current) {
      started.current = true;
      // Mit gewählter Person (z. B. Link ?person=…) gleich zu ihrem Kästchen, sonst das ganze Foto.
      const region = selected ? zielRegion(selected) : undefined;
      if (region) {
        const k = Math.min(size.width / 3 / region.width, size.height / 3 / region.height, 1);
        centerOn(region.x + region.width / 2, region.y + region.height / 2, k);
      } else fit();
    }
  }, [ready, info, markierungen, size, centerOn, fit, fokus?.n]);

  const zeige = (id: string) => {
    ziel.current = id;
    if (ready && info) {
      // Sofort ausführen, wenn der Tab schon sichtbar ist (der Effekt oben läuft sonst erst beim nächsten Neuzeichnen).
      const region = zielRegion(id);
      if (region) {
        ziel.current = null;
        const k = Math.min(size.width / 3 / region.width, size.height / 3 / region.height, 1);
        centerOn(region.x + region.width / 2, region.y + region.height / 2, k);
      }
    }
  };

  // „Im Original zeigen" aus dem Steckbrief.
  useEffect(() => {
    if (fokus) zeige(fokus.id);
  }, [fokus?.n]);

  // Auswahl von außerhalb des Fotos (z. B. Klick auf einen Namen im Steckbrief): zum Kästchen springen.
  // Wer im Foto selbst klickt oder sucht, soll nicht springen; dafür merkt sich `gewaehltImFoto` die Person.
  const gewaehltImFoto = useRef<string | null>(selected);
  useEffect(() => {
    if (selected && selected !== gewaehltImFoto.current && m.regionen(selected).length > 0) zeige(selected);
    gewaehltImFoto.current = selected;
  }, [selected]);

  const waehleImFoto = (id: string) => {
    gewaehltImFoto.current = id;
    onSelect(id);
  };

  const hatMarkierung = useMemo(() => (person: Kurzinfo) => m.regionen(person.id).length > 0, [m]);

  if (!medium) return <p className="platzhalter muted">Zu diesem Stamm ist kein Foto des Originals hinterlegt.</p>;
  if (fehlt) {
    return (
      <div className="platzhalter">
        <h2>Das Foto ist noch nicht vorbereitet</h2>
        <p className="muted">Bitte die App einmal neu starten; dabei werden die Bildkacheln erzeugt.</p>
      </div>
    );
  }

  // Kacheln: grobe Gesamtansicht als Untergrund, darüber die passende Stufe für den sichtbaren Ausschnitt.
  const ausschnitt = {
    left: -view.x / view.k,
    top: -view.y / view.k,
    right: (size.width - view.x) / view.k,
    bottom: (size.height - view.y) / view.k,
  };
  const kacheln =
    info && basis && ready
      ? [
          ...kachelnImAusschnitt(info, basis, info.stufen - 1, { left: bounds.minX, top: bounds.minY, right: bounds.maxX, bottom: bounds.maxY }),
          ...(stufeFuer(info, view.k) < info.stufen - 1 ? kachelnImAusschnitt(info, basis, stufeFuer(info, view.k), ausschnitt) : []),
        ]
      : [];

  return (
    <div className="gesamtplan original">
      <div className="toolbar">
        <PersonSuche
          m={m}
          nur={hatMarkierung}
          onPick={(id) => {
            zeige(id);
            waehleImFoto(id);
          }}
        />
        <label className="check">
          <input type="checkbox" checked={zeigeMarkierungen} onChange={(event) => setZeigeMarkierungen(event.target.checked)} /> Kästchen
          markieren
        </label>
        <button className="tool" onClick={() => zoomAt(1.4, size.width / 2, size.height / 2)} aria-label="Hineinzoomen">
          +
        </button>
        <button className="tool" onClick={() => zoomAt(1 / 1.4, size.width / 2, size.height / 2)} aria-label="Herauszoomen">
          −
        </button>
        <button className="tool wide" onClick={fit}>
          Ganzes Foto
        </button>
        {selected && m.regionen(selected).length > 0 ? (
          <button className="tool wide" onClick={() => zeige(selected)}>
            Zur Auswahl
          </button>
        ) : null}
      </div>

      <svg ref={svgRef} className="tree foto" {...handlers}>
        <defs>
          <clipPath id="original-ausschnitt">
            <rect x={bounds.minX} y={bounds.minY} width={bounds.maxX - bounds.minX} height={bounds.maxY - bounds.minY} />
          </clipPath>
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`} clipPath="url(#original-ausschnitt)">
          {kacheln.map((kachel) => (
            <image
              key={kachel.key}
              href={kachel.href}
              x={kachel.x}
              y={kachel.y}
              width={kachel.width}
              height={kachel.height}
              preserveAspectRatio="none"
            />
          ))}
          {zeigeMarkierungen
            ? markierungen.map((markierung) => {
                const s = m.kurz(markierung.personId);
                const klassen = [
                  'markierung',
                  s.blood ? 'blut' : 'eingeheiratet',
                  mine.has(markierung.personId) ? 'mine' : '',
                  markierung.personId === selected ? 'gewaehlt' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <rect
                    key={markierung.key}
                    className={klassen}
                    x={markierung.x}
                    y={markierung.y}
                    width={markierung.width}
                    height={markierung.height}
                    rx={markierung.height * 0.08}
                    onClick={(event) => {
                      event.stopPropagation();
                      waehleImFoto(markierung.personId);
                    }}
                  >
                    <title>{[s.name, s.born ? `* ${s.born}` : '', s.died ? `† ${s.died}` : ''].filter(Boolean).join('\n')}</title>
                  </rect>
                );
              })
            : null}
        </g>
      </svg>
      <div className="foto-hinweis muted">
        {markierungen.length} Kästchen markiert · {Math.round(view.k * 100)} %
      </div>
    </div>
  );
}
