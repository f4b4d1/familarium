// Tab „Stammbaum": der ganze Stamm als kompakter Gesamtplan (ADR 0005), mit Generationszeilen, Zoom und Übersichtskarte.
// Start: nur die eigene Stammlinie ist aufgeklappt; „Alles ausklappen" zeigt den ganzen Stamm.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { formatGeneration } from '../../domain/generations.ts';
import { KIND_LABEL, type Modell } from '../modell.ts';
import { BOX_H, BOX_W, boxPath, collapsedExceptOwnLine, layoutTree, pathTo, type Box, type Toggle } from './layout.ts';
import { usePanZoom } from './usePanZoom.ts';

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function PersonBox({ m, box, selected, mine, onSelect, overview }: {
  m: Modell;
  box: Box;
  selected: boolean;
  mine: boolean;
  onSelect: (id: string) => void;
  overview: boolean;
}) {
  if (!box.personId) {
    return (
      <g transform={`translate(${box.x},${box.y})`} className="box unknown">
        <path d={boxPath()} />
        <text x={BOX_W / 2} y={BOX_H / 2 + 4} textAnchor="middle" className="box-sub">
          Partner unbekannt
        </text>
      </g>
    );
  }
  const s = m.kurz(box.personId);
  const classes = ['box', box.kind, selected ? 'selected' : '', mine ? 'mine' : '', s.suggested ? 'suggested' : '', s.mentioned ? 'mentioned' : '']
    .filter(Boolean)
    .join(' ');
  const click = (event: MouseEvent) => {
    event.stopPropagation();
    onSelect(box.personId!);
  };

  // Übersicht (weit herausgezoomt): nur der Vorname, groß, damit man sich orientieren kann.
  if (overview) {
    return (
      <g transform={`translate(${box.x},${box.y})`} className={classes} onClick={click}>
        <path d={boxPath()} />
        <text x={BOX_W / 2} y={BOX_H / 2 + 11} textAnchor="middle" className="box-overview">
          {clip(s.given.split(' ')[0]!, 8)}
        </text>
      </g>
    );
  }

  // Blutlinie: Nachkommen des Stammvaters (auch als Partner eines anderen Nachkommen) und seine Vorfahren.
  const blood = box.kind === 'descendant' || box.kind === 'reference' || box.kind === 'ancestor';
  const second =
    box.kind === 'reference'
      ? '↗ auch in eigener Linie'
      : box.kind === 'partner'
        ? [s.birthSurname ? `geb. ${s.birthSurname}` : '', s.years].filter(Boolean).join(' · ')
        : [s.years, KIND_LABEL[box.childKind ?? '']].filter(Boolean).join(' · ');
  const tooltip = [
    s.name,
    s.birthSurname ? `geb. ${s.birthSurname}` : '',
    s.born ? `* ${s.born}` : '',
    s.died ? `† ${s.died}` : '',
    s.kekule.length ? `Ahnennummer ${s.kekule.join(', ')}` : '',
    s.protected ? 'geschützt (lebt vielleicht noch)' : '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <g transform={`translate(${box.x},${box.y})`} className={classes} onClick={click}>
      <title>{tooltip}</title>
      <path d={boxPath()} />
      {blood ? <rect className="blood" x={3} y={6} width={4} height={BOX_H - 12} rx={2} /> : null}
      <text x={BOX_W / 2} y={19} textAnchor="middle" className="box-name">
        {clip(s.name, 22)}
      </text>
      <text x={BOX_W / 2} y={36} textAnchor="middle" className="box-sub">
        {clip(second, 26)}
      </text>
      {s.needsReview ? <circle cx={BOX_W - 8} cy={BOX_H - 8} r={3.5} className="box-review" /> : null}
    </g>
  );
}

function ToggleButton({ toggle, onToggle }: { toggle: Toggle; onToggle: (id: string) => void }) {
  return (
    <g
      className="toggle"
      transform={`translate(${toggle.x},${toggle.y})`}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(toggle.personId);
      }}
    >
      <title>{toggle.hidden ? 'Nachkommen einblenden' : 'Nachkommen einklappen'}</title>
      <circle r={10} />
      <text y={5} textAnchor="middle">
        {toggle.hidden ? '+' : '−'}
      </text>
    </g>
  );
}

/** Erklärt Kästchen und Linien; lässt sich einklappen. */
function Legende() {
  const [offen, setOffen] = useState(true);
  if (!offen) {
    return (
      <button className="legende-knopf tool wide" onClick={() => setOffen(true)}>
        Legende
      </button>
    );
  }
  return (
    <div className="legende">
      <button className="close" onClick={() => setOffen(false)} aria-label="Legende ausblenden">
        ✕
      </button>
      <svg width="200" height="150" aria-hidden>
        <g className="box descendant" transform="translate(4,6)">
          <rect width="34" height="20" rx="4" className="legende-box" />
          <rect className="blood" x={2} y={4} width={3} height={12} rx={1.5} />
        </g>
        <text x="48" y="21">Blutlinie</text>
        <g className="box partner" transform="translate(4,34)">
          <rect width="34" height="20" rx="4" className="legende-box" />
        </g>
        <text x="48" y="49">eingeheiratet</text>
        <g className="box descendant mine" transform="translate(4,62)">
          <rect width="34" height="20" rx="4" className="legende-box" />
          <rect className="blood" x={2} y={4} width={3} height={12} rx={1.5} />
        </g>
        <text x="48" y="77">meine Vorfahren</text>
        <path d="M4,102 H38" className="connector marriage" />
        <path d="M4,102 H38" className="connector marriage-gap" />
        <text x="48" y="106">Ehe</text>
        <path d="M4,130 H38" className="connector" />
        <text x="48" y="134">Abstammung</text>
      </svg>
    </div>
  );
}

export function Gesamtplan({ m, selected, onSelect, fokus }: {
  m: Modell;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Auftrag von außen, eine Person zu zeigen (z. B. „Im Stammbaum zeigen" im Steckbrief). */
  fokus?: { id: string; n: number } | null;
}) {
  // ?ansicht=alles startet ganz ausgeklappt (z. B. für Links aus Claude-Sitzungen).
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    new URLSearchParams(location.search).get('ansicht') === 'alles' ? new Set() : collapsedExceptOwnLine(m),
  );
  const [showMine, setShowMine] = useState(true);
  const [query, setQuery] = useState('');
  const mine = useMemo(() => (showMine ? new Set(m.kekule.keys()) : new Set<string>()), [m, showMine]);
  const layout = useMemo(() => layoutTree(m, collapsed, mine), [m, collapsed, mine]);
  const svgRef = useRef<SVGSVGElement>(null);
  const bounds = useMemo(
    () => ({ minX: layout.minX - 60, minY: -60, maxX: layout.maxX + 60, maxY: layout.maxY + 60 }),
    [layout],
  );
  const { view, size, ready, handlers, fit, centerOn, showTop, zoomAt, compensate } = usePanZoom(svgRef, bounds);
  const overview = view.k < 0.45;

  // Beim Ein-/Ausklappen bleibt die angeklickte Person an ihrer Stelle; der Rest ordnet sich drumherum neu.
  const anchor = useRef<{ key: string; x: number; y: number } | null>(null);
  // Person, auf die nach dem nächsten Neuanordnen gezielt werden soll (Suche, „Zu mir", Klick im Steckbrief).
  const focus = useRef<string | null>(null);
  const started = useRef(false);
  useLayoutEffect(() => {
    const a = anchor.current;
    if (a) {
      anchor.current = null;
      const box = layout.boxes.find((candidate) => candidate.key === a.key);
      if (box) compensate(box.x - a.x, box.y - a.y);
    }
    if (focus.current && ready) {
      const id = focus.current;
      focus.current = null;
      started.current = true;
      const box = layout.boxes.find((candidate) => candidate.personId === id && candidate.kind !== 'reference');
      if (box) centerOn(box.x + BOX_W / 2, box.y + BOX_H / 2, Math.max(view.k, 0.9));
    }
  }, [layout, ready, compensate, centerOn, view.k]);

  // Start oben beim Stammvater, lesbar groß, wie man das Original von oben liest.
  useEffect(() => {
    if (started.current || !ready) return;
    started.current = true;
    const top = layout.boxes.find((box) => box.kind === 'ancestor') ?? layout.boxes.find((box) => box.kind === 'descendant')!;
    showTop(top.x + BOX_W / 2, top.y - 110, 0.85);
  }, [ready, layout, showTop]);

  /** Klappt den Weg zur Person auf und zeigt sie in der Mitte. */
  const show = (id: string) => {
    const path = pathTo(m, id);
    focus.current = id;
    setCollapsed((current) => (path.some((step) => current.has(step)) ? new Set([...current].filter((step) => !path.includes(step))) : new Set(current)));
  };

  // Auswahl von außerhalb des Baums (z. B. Klick auf einen Namen im Steckbrief): hinspringen.
  const selectedInTree = useRef<string | null>(null);
  useEffect(() => {
    if (selected && selected !== selectedInTree.current) show(selected);
    selectedInTree.current = selected;
  }, [selected]);

  useEffect(() => {
    if (fokus) show(fokus.id);
  }, [fokus?.n]);

  const selectInTree = (id: string) => {
    selectedInTree.current = id;
    onSelect(id);
  };

  const toggle = (id: string) => {
    const box = layout.boxes.find((candidate) => candidate.key === `d-${id}`);
    if (box) anchor.current = { key: box.key, x: box.x, y: box.y };
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const persons = useMemo(() => m.allePersonen(), [m]);
  const matches = query.length >= 2 ? persons.filter((s) => s.name.toLowerCase().includes(query.toLowerCase())).slice(0, 8) : [];
  const generationsRange = Array.from({ length: layout.maxGeneration - layout.minGeneration + 1 }, (_, i) => layout.minGeneration + i);

  // Übersichtskarte
  const miniW = 220;
  const miniScale = Math.min(miniW / (bounds.maxX - bounds.minX), 160 / (bounds.maxY - bounds.minY));
  const miniH = (bounds.maxY - bounds.minY) * miniScale;
  const viewport = {
    x: (-view.x / view.k - bounds.minX) * miniScale,
    y: (-view.y / view.k - bounds.minY) * miniScale,
    w: (size.width / view.k) * miniScale,
    h: (size.height / view.k) * miniScale,
  };

  return (
    <div className="gesamtplan">
      <div className="toolbar">
        <div className="search">
          <input placeholder="Person suchen …" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Person suchen" />
          {matches.length > 0 ? (
            <ul className="search-results">
              {matches.map((s) => (
                <li key={s.id}>
                  <button
                    onClick={() => {
                      show(s.id);
                      selectInTree(s.id);
                      setQuery('');
                    }}
                  >
                    {s.name} <span className="muted">{s.generationLabel ? `· ${s.generationLabel}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <label className="check">
          <input type="checkbox" checked={showMine} onChange={(event) => setShowMine(event.target.checked)} /> Meine Linie hervorheben
        </label>
        <button className="tool" onClick={() => zoomAt(1.25, size.width / 2, size.height / 2)} aria-label="Hineinzoomen">
          +
        </button>
        <button className="tool" onClick={() => zoomAt(0.8, size.width / 2, size.height / 2)} aria-label="Herauszoomen">
          −
        </button>
        <button className="tool wide" onClick={fit}>
          Ganzer Baum
        </button>
        <button className="tool wide" onClick={() => m.probandId && show(m.probandId)}>
          Zu mir
        </button>
        <button className="tool wide" onClick={() => setCollapsed(new Set())} disabled={collapsed.size === 0}>
          Alles ausklappen
        </button>
        <button className="tool wide" onClick={() => setCollapsed(collapsedExceptOwnLine(m))}>
          Nur meine Linie
        </button>
      </div>

      <svg ref={svgRef} className="tree" {...handlers}>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {generationsRange.map((generation, i) => (
            <rect
              key={generation}
              className={i % 2 === 0 ? 'band' : 'band alt'}
              x={bounds.minX}
              y={layout.rowY(generation) - 14}
              width={bounds.maxX - bounds.minX}
              height={layout.rowHeight(generation)}
            />
          ))}
          {layout.frames.map((frame) => (
            <rect key={frame.key} className="frame" x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={10} />
          ))}
          {layout.connectors.map((connector) =>
            connector.double ? (
              // Doppellinie: breite Linie, darüber eine schmale in der Rahmenfarbe.
              <g key={connector.key}>
                <path d={connector.d} className={`connector marriage${connector.mine ? ' mine' : ''}`} />
                <path d={connector.d} className="connector marriage-gap" />
              </g>
            ) : (
              <path key={connector.key} d={connector.d} className={`connector${connector.mine ? ' mine' : ''}${connector.dashed ? ' dashed' : ''}`} />
            ),
          )}
          {overview
            ? null
            : layout.labels.map((label) => (
                <text key={label.key} x={label.x} y={label.y} textAnchor={label.anchor} className="knot-label">
                  {label.title ? <title>{label.title}</title> : null}
                  {label.lines.map((line, i) => (
                    <tspan key={i} x={label.x} dy={i === 0 ? 0 : 14}>
                      {clip(line, label.maxChars)}
                    </tspan>
                  ))}
                </text>
              ))}
          {layout.boxes.map((box) => (
            <PersonBox
              key={box.key}
              m={m}
              box={box}
              selected={box.personId === selected}
              mine={!!box.personId && mine.has(box.personId)}
              onSelect={selectInTree}
              overview={overview}
            />
          ))}
          {layout.toggles.map((item) => (
            <ToggleButton key={item.key} toggle={item} onToggle={toggle} />
          ))}
        </g>
      </svg>

      {/* Generationen bleiben am linken Rand sichtbar, egal wohin man den Baum schiebt. */}
      <div className="gen-labels" aria-hidden>
        {generationsRange.map((generation) => {
          const top = view.y + (layout.rowY(generation) + BOX_H / 2) * view.k;
          if (top < 60 || top > size.height - 10) return null;
          return (
            <div key={generation} className="gen-label" style={{ top }}>
              {formatGeneration(generation)}
            </div>
          );
        })}
      </div>

      <Legende />

      <svg
        className="minimap"
        width={miniW}
        height={miniH}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          centerOn((event.clientX - rect.left) / miniScale + bounds.minX, (event.clientY - rect.top) / miniScale + bounds.minY, view.k);
        }}
        aria-label="Übersichtskarte"
      >
        {layout.boxes.map((box) => (
          <rect
            key={box.key}
            x={(box.x - bounds.minX) * miniScale}
            y={(box.y - bounds.minY) * miniScale}
            width={Math.max(1.5, BOX_W * miniScale)}
            height={Math.max(1.5, BOX_H * miniScale)}
            className={box.personId && mine.has(box.personId) ? 'mini mine' : 'mini'}
          />
        ))}
        <rect className="viewport" x={viewport.x} y={viewport.y} width={viewport.w} height={viewport.h} />
      </svg>
    </div>
  );
}
