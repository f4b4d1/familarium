// Anordnung des Gesamtplans (kompakt): Nachkommen des Stammvaters in Generationszeilen.
//
// Lesbarkeit:
// - Ein Paar steht in einem gemeinsamen Rahmen („Familienkarte"); Geschwister sind lose Kästchen.
// - Ehe = Doppellinie, Abstammung = einfache Linie. Blutlinie und Eingeheiratete unterscheidet die Darstellung.
//
// Damit der Baum nicht endlos breit wird:
// - Ehepartner stehen unter der Person, nicht daneben („Familienblock").
// - Geschwister ohne sichtbare Kinder (kinderlos oder eingeklappt) stehen untereinander an einem Kamm,
//   nur Geschwister mit aufgeklappten Kindern nebeneinander. Die Geburtsreihenfolge bleibt erhalten.
// - Eingeklappte Äste zeigen nur „+ n Nachkommen".
//
// Linienführung (keine Linien übereinander, keine Schrift unter einer Linie):
// - Eine Ehe: kurze senkrechte Linie links im Block, Heiratsangabe rechts daneben; Kinderlinie von unten mittig.
// - Zwei und mehr Ehen: Ehelinien rechts außen auf eigenen Spuren. Kinderlinien der früheren Ehen links außen
//   auf eigenen Spuren, die der letzten Ehe mittig unten. Jede Ehe hat ihre eigene Kinderleiste; deren Höhen
//   werden so gewählt, dass sich keine Linien kreuzen.

import type { Partnership } from '../../domain/schema.ts';
import { ordinal, type Kind, type Modell } from '../modell.ts';

export const BOX_W = 160;
export const BOX_H = 46;
export const NOTCH = 6;
const SIBLING_GAP = 28;
/** Abstand zwischen Person und Partner (darin steht die Heiratsangabe). */
const COUPLE_GAP = 24;
const STACK_GAP = 20;
/** Einzug gestapelter Geschwister rechts vom Kamm. */
const STACK_INDENT = 16;
/** Abstand paralleler Linien (Spuren bei mehreren Ehen, Kinderleisten): weit genug, um sie auch klein zu unterscheiden. */
const LANE = 14;
const BAR_STEP = 22;
/** Innenabstand des Rahmens um ein Paar. */
export const FRAME_PAD = 6;
/** Platz unter einem Block für den Knopf zum Ein-/Ausklappen. */
const TOGGLE_SPACE = 36;
const BAR_BASE = 18;
const ROW_MIN = BOX_H + 70;
/** Zeichen, die in eine Heiratsangabe neben der Ehelinie passen. */
const LABEL_CHARS = 23;

export type BoxKind = 'descendant' | 'partner' | 'reference' | 'unknown' | 'ancestor';

export interface Box {
  key: string;
  personId: string | null;
  kind: BoxKind;
  x: number;
  y: number;
  childKind?: string;
}

export interface Toggle {
  key: string;
  personId: string;
  x: number;
  y: number;
  /** Anzahl ausgeblendeter Nachkommen, wenn eingeklappt. */
  hidden?: number;
}

export interface Connector {
  key: string;
  d: string;
  mine: boolean;
  dashed?: boolean;
  /** Ehe: als Doppellinie zeichnen. */
  double?: boolean;
}

/** Rahmen um ein Paar (Person mit ihren Partnern). */
export interface Frame {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Label {
  key: string;
  x: number;
  y: number;
  lines: string[];
  anchor: 'start' | 'middle';
  maxChars: number;
  /** Vollständiger Text als Hinweis beim Darüberfahren. */
  title?: string;
}

export interface TreeLayout {
  boxes: Box[];
  toggles: Toggle[];
  connectors: Connector[];
  labels: Label[];
  frames: Frame[];
  minGeneration: number;
  maxGeneration: number;
  minX: number;
  maxX: number;
  maxY: number;
  rowY: (generation: number) => number;
  rowHeight: (generation: number) => number;
}

/** Jede Partnerschaft wird genau einmal gezeichnet: beim Nachkommen, bevorzugt beim Mann (wie im Original). */
export function owners(m: Modell): Map<string, string> {
  const result = new Map<string, string>();
  for (const partnership of m.index.dataset.partnerships) {
    const candidates = partnership.partners.filter((id): id is string => !!id && m.descendants.has(id));
    if (candidates.length === 0) continue;
    const male = candidates.find((id) => m.index.person(id)?.sex === 'm');
    result.set(partnership.id, male ?? candidates[0]!);
  }
  return result;
}

/**
 * Wer aufgeklappt sein muss, damit die Person im Baum zu sehen ist: die Nachkommen, unter deren
 * Familienblock sie hängt, bis hinauf zum Stammvater. Eingeheiratete stehen im Block ihres Partners.
 */
export function pathTo(m: Modell, personId: string, owner = owners(m)): string[] {
  let current = m.descendants.has(personId)
    ? personId
    : m.index.partnershipsOf(personId).map((partnership) => owner.get(partnership.id)).find((id): id is string => !!id);
  const result: string[] = [];
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current !== personId) result.push(current);
    const parentOwner: string | undefined = m.index
      .parentLinksOf(current)
      .map((link) => owner.get(link.partnership.id))
      .find((id): id is string => !!id);
    current = parentOwner;
  }
  return result;
}

/** Startzustand: alles eingeklappt außer der eigenen Stammlinie (Stammvater bis Proband). */
export function collapsedExceptOwnLine(m: Modell): Set<string> {
  const owner = owners(m);
  const open = new Set(m.probandId ? [m.probandId, ...pathTo(m, m.probandId, owner)] : []);
  return new Set([...m.descendants].filter((id) => !open.has(id)));
}

type Slot = { type: 'tree'; child: Kind } | { type: 'stack'; items: Kind[] };

export function layoutTree(m: Modell, collapsed: ReadonlySet<string>, mine: ReadonlySet<string>): TreeLayout {
  const owner = owners(m);
  const ownedCache = new Map<string, Partnership[]>();
  const owned = (id: string): Partnership[] => {
    let result = ownedCache.get(id);
    if (!result) {
      result = m.partnershipsSorted(id).filter((partnership) => owner.get(partnership.id) === id);
      ownedCache.set(id, result);
    }
    return result;
  };
  // Hängt ein Kind (fehlerhaft) an mehreren Ehen, erscheint es nur bei der ersten; sonst stünde es doppelt im Baum.
  const primaryParent = new Map<string, string>();
  for (const partnership of m.dataset.partnerships) {
    if (!owner.has(partnership.id)) continue;
    for (const child of partnership.children) {
      if (child.status !== 'rejected' && !primaryParent.has(child.childId)) primaryParent.set(child.childId, partnership.id);
    }
  }
  const kidsOf = (partnership: Partnership) => m.childrenOf(partnership).filter((child) => primaryParent.get(child.id) === partnership.id);
  const hasKids = (id: string) => owned(id).some((partnership) => kidsOf(partnership).length > 0);
  const expanded = (id: string) => hasKids(id) && !collapsed.has(id);
  const multi = (id: string) => owned(id).length >= 2;
  const framed = (id: string) => owned(id).length > 0;
  // Links: Rahmenrand, bei mehreren Ehen mit Kindern außerhalb davon die Spuren der Kinderlinien.
  const leftPad = (id: string) =>
    !framed(id) ? 0 : expanded(id) && multi(id) ? FRAME_PAD + 10 + LANE * (owned(id).length - 2) : FRAME_PAD;
  // Rechts: bei mehreren Ehen liegen die Ehe-Spuren im Rahmen.
  const laneX = (i: number) => BOX_W + 10 + LANE * i;
  const rightPad = (id: string) => (!framed(id) ? 0 : multi(id) ? laneX(owned(id).length - 1) - BOX_W + 10 : FRAME_PAD);
  const unitW = (id: string) => leftPad(id) + BOX_W + rightPad(id);
  /** Unterkante des Blocks (letztes Kästchen mit Spitze, bei Rahmen inklusive Rand). */
  const blockBottom = (id: string) => BOX_H + owned(id).length * (COUPLE_GAP + BOX_H) + NOTCH + (framed(id) ? 4 : 0);
  const unitH = (id: string) => blockBottom(id) + (hasKids(id) ? TOGGLE_SPACE : 0);

  const slotsCache = new Map<string, Slot[]>();
  const slots = (partnership: Partnership): Slot[] => {
    let result = slotsCache.get(partnership.id);
    if (result) return result;
    result = [];
    for (const child of kidsOf(partnership)) {
      const last = result.at(-1);
      if (expanded(child.id)) result.push({ type: 'tree', child });
      else if (last?.type === 'stack') last.items.push(child);
      else result.push({ type: 'stack', items: [child] });
    }
    slotsCache.set(partnership.id, result);
    return result;
  };
  const slotW = (slot: Slot): number =>
    slot.type === 'tree'
      ? measure(slot.child.id)
      : (slot.items.length > 1 ? STACK_INDENT : 0) + Math.max(...slot.items.map((item) => unitW(item.id)));
  const groupW = (partnership: Partnership): number => {
    const list = slots(partnership);
    return list.reduce((sum, slot) => sum + slotW(slot), 0) + SIBLING_GAP * (list.length - 1);
  };
  const families = (id: string) => owned(id).filter((partnership) => kidsOf(partnership).length > 0);
  const childrenW = (id: string): number => {
    const list = families(id);
    return list.reduce((sum, partnership) => sum + groupW(partnership), 0) + SIBLING_GAP * (list.length - 1);
  };

  const widths = new Map<string, number>();
  function measure(id: string): number {
    let width = widths.get(id);
    if (width === undefined) {
      width = expanded(id) ? Math.max(unitW(id), childrenW(id)) : unitW(id);
      widths.set(id, width);
    }
    return width;
  }

  const countDescendants = (id: string): number =>
    owned(id).reduce(
      (sum, partnership) => sum + kidsOf(partnership).reduce((inner, child) => inner + 1 + countDescendants(child.id), 0),
      0,
    );

  // Vorfahren des Stammvaters („vor I") stehen über ihm.
  const ancestors: string[] = [];
  for (let current = m.lineage.progenitorId; ; ) {
    const parentId = m.index.parentLinksOf(current)[0]?.partnership.partners.find((id): id is string => !!id);
    if (!parentId || ancestors.includes(parentId)) break;
    ancestors.push(parentId);
    current = parentId;
  }

  // Zeilenhöhen: so hoch wie der höchste Block mit aufgeklappten Kindern plus Platz für die Kinderleisten.
  const need = new Map<number, number>();
  let maxGeneration = 1;
  const visit = (id: string, generation: number) => {
    maxGeneration = Math.max(maxGeneration, generation);
    if (!expanded(id)) return;
    const height = unitH(id) + BAR_BASE + 12 + (owned(id).length - 1) * BAR_STEP;
    need.set(generation, Math.max(need.get(generation) ?? 0, height));
    for (const partnership of owned(id)) for (const child of kidsOf(partnership)) visit(child.id, generation + 1);
  };
  visit(m.lineage.progenitorId, 1);
  const minGeneration = 1 - ancestors.length;
  const rowHeight = (generation: number) => Math.max(ROW_MIN, need.get(generation) ?? 0);
  const tops = new Map<number, number>();
  for (let generation = minGeneration, y = 0; generation <= maxGeneration; generation++) {
    tops.set(generation, y);
    y += rowHeight(generation);
  }
  const rowY = (generation: number) => tops.get(generation) ?? 0;

  const layout: TreeLayout = {
    boxes: [],
    toggles: [],
    connectors: [],
    labels: [],
    frames: [],
    minGeneration,
    maxGeneration,
    minX: 0,
    maxX: 0,
    maxY: 0,
    rowY,
    rowHeight,
  };

  /** Zeichnet den Familienblock (Person, Partner, Knopf); liefert die Kinder-Ausgänge je Ehe. */
  function drawUnit(id: string, bx: number, y: number, childKind?: string): Map<string, { x: number; d: string }> {
    const partnerships = owned(id);
    const k = partnerships.length;
    if (k > 0) {
      layout.frames.push({
        key: `f-${id}`,
        x: bx - FRAME_PAD,
        y: y - FRAME_PAD,
        width: FRAME_PAD + BOX_W + rightPad(id),
        height: FRAME_PAD + blockBottom(id),
      });
    }
    layout.boxes.push({ key: `d-${id}`, personId: id, kind: 'descendant', x: bx, y, childKind });
    const exits = new Map<string, { x: number; d: string }>();

    partnerships.forEach((partnership, i) => {
      const partnerId = m.index.partnerOf(partnership, id);
      const py = y + BOX_H + COUPLE_GAP + i * (BOX_H + COUPLE_GAP);
      const kind: BoxKind = !partnerId ? 'unknown' : m.descendants.has(partnerId) ? 'reference' : 'partner';
      layout.boxes.push({ key: `p-${partnership.id}`, personId: partnerId, kind, x: bx, y: py });
      const coupleMine = mine.has(id) && !!partnerId && mine.has(partnerId);
      const dashed = partnership.kind !== 'marriage';
      const text = m.marriageShort(partnership);
      const full = m.marriageText(partnership) ?? '⚭';

      if (k === 1) {
        const lx = bx + 14;
        layout.connectors.push({ key: `m-${partnership.id}`, d: `M${lx},${y + BOX_H} V${py}`, mine: coupleMine, dashed, double: !dashed });
        layout.labels.push({
          key: `l-${partnership.id}`,
          x: lx + 10,
          y: y + BOX_H + COUPLE_GAP / 2 + 4,
          lines: [text],
          title: full,
          anchor: 'start',
          maxChars: LABEL_CHARS,
        });
        exits.set(partnership.id, { x: bx + BOX_W / 2, d: `M${bx + BOX_W / 2},${py + BOX_H + NOTCH}` });
      } else {
        // Äußere Spuren beginnen weiter oben an der Person, damit sich keine Linien kreuzen.
        const lane = bx + laneX(i);
        const startY = y + BOX_H - 9 - 14 * i;
        layout.connectors.push({
          key: `m-${partnership.id}`,
          d: `M${bx + BOX_W},${startY} H${lane} V${py + BOX_H / 2} H${bx + BOX_W}`,
          mine: coupleMine,
          dashed,
          double: !dashed,
        });
        layout.labels.push({
          key: `l-${partnership.id}`,
          x: bx + 4,
          y: py - 7,
          lines: [`${ordinal(i + 1)}. ${text}`],
          title: `${ordinal(i + 1)}. Ehe ${full}`,
          anchor: 'start',
          maxChars: LABEL_CHARS + 4,
        });
        if (i === k - 1) {
          // Die letzte Ehe steht unten im Block: Kinderlinie mittig nach unten.
          exits.set(partnership.id, { x: bx + BOX_W / 2, d: `M${bx + BOX_W / 2},${py + BOX_H + NOTCH}` });
        } else {
          const gutter = bx - FRAME_PAD - 10 - LANE * (k - 2 - i);
          exits.set(partnership.id, { x: gutter, d: `M${bx},${py + BOX_H / 2} H${gutter}` });
        }
      }
    });

    if (hasKids(id)) {
      const isCollapsed = !expanded(id);
      layout.toggles.push({
        key: `t-${id}`,
        personId: id,
        x: bx + 14,
        y: y + blockBottom(id) + 18,
        hidden: isCollapsed ? countDescendants(id) : undefined,
      });
      if (isCollapsed) {
        layout.labels.push({
          key: `h-${id}`,
          x: bx + 30,
          y: y + blockBottom(id) + 22,
          lines: [`${countDescendants(id)} Nachkommen`],
          anchor: 'start',
          maxChars: 20,
        });
      }
    }
    return exits;
  }

  /** Setzt eine Person mit ihrem ganzen (sichtbaren) Ast; liefert die Mitte ihres Kästchens. */
  function place(id: string, left: number, generation: number, childKind?: string): number {
    const width = measure(id);
    const bx = left + (width - unitW(id)) / 2 + leftPad(id);
    const y = rowY(generation);
    const exits = drawUnit(id, bx, y, childKind);
    if (!expanded(id)) return bx + BOX_W / 2;

    const nextTop = rowY(generation + 1);
    const partnerships = owned(id);
    const k = partnerships.length;
    let groupLeft = left + (width - childrenW(id)) / 2;
    // Erst alle Kinder setzen, dann die Höhen der Kinderleisten wählen.
    const groups: { partnership: Partnership; index: number; points: number[]; lines: ((barY: number) => Connector)[]; anyMine: boolean }[] = [];
    partnerships.forEach((partnership, i) => {
      if (kidsOf(partnership).length === 0) return;
      const partnerId = m.index.partnerOf(partnership, id);
      const coupleMine = mine.has(id) && !!partnerId && mine.has(partnerId);
      const group = { partnership, index: i, points: [] as number[], lines: [] as ((barY: number) => Connector)[], anyMine: false };
      let slotLeft = groupLeft;

      for (const slot of slots(partnership)) {
        const width = slotW(slot);
        if (slot.type === 'tree' || slot.items.length === 1) {
          const child = slot.type === 'tree' ? slot.child : slot.items[0]!;
          let cx: number;
          if (slot.type === 'tree') cx = place(child.id, slotLeft, generation + 1, child.kind);
          else {
            const bx = slotLeft + (width - unitW(child.id)) / 2 + leftPad(child.id);
            drawUnit(child.id, bx, nextTop, child.kind);
            cx = bx + BOX_W / 2;
          }
          const childMine = coupleMine && mine.has(child.id);
          group.anyMine ||= childMine;
          group.lines.push((barY) => ({
            key: `c-${partnership.id}-${child.id}`,
            d: `M${cx},${barY} V${nextTop}`,
            mine: childMine,
            dashed: child.kind !== 'biological' || child.suggested,
          }));
          group.points.push(cx);
        } else {
          // Kamm: senkrechte Linie links, Geschwister untereinander.
          const spine = slotLeft + 4;
          let y = nextTop;
          let lastMid = y;
          for (const item of slot.items) {
            const bx = slotLeft + STACK_INDENT + leftPad(item.id);
            drawUnit(item.id, bx, y, item.kind);
            const childMine = coupleMine && mine.has(item.id);
            group.anyMine ||= childMine;
            layout.connectors.push({
              key: `c-${partnership.id}-${item.id}`,
              d: `M${spine},${y + BOX_H / 2} H${bx}`,
              mine: childMine,
              dashed: item.kind !== 'biological' || item.suggested,
            });
            lastMid = y + BOX_H / 2;
            y += unitH(item.id) + STACK_GAP;
          }
          const key = `s-${partnership.id}-${slot.items[0]!.id}`;
          group.lines.push((barY) => ({ key, d: `M${spine},${barY} V${lastMid}`, mine: false }));
          group.points.push(spine);
        }
        slotLeft += width + SIBLING_GAP;
      }
      groups.push(group);
      groupLeft += groupW(partnership) + SIBLING_GAP;
    });

    // Leistenhöhen: frühere Ehen (Spuren links) – spätere höher. Die Leiste der letzten Ehe (mittig) liegt
    // ganz oben, wenn die Kinder der vorletzten Ehe bis rechts über die Mitte reichen, sonst ganz unten.
    const base = nextTop - BAR_BASE;
    const before = groups.find((group) => group.index === k - 2);
    const lastOnTop = !before || Math.max(...before.points) > bx + BOX_W / 2;
    for (const group of groups) {
      const exit = exits.get(group.partnership.id)!;
      const isLast = group.index === k - 1 && k >= 2;
      const level = isLast ? (lastOnTop ? k - 1 : 0) : lastOnTop || k === 1 ? group.index : group.index + 1;
      const barY = base - level * BAR_STEP;
      for (const line of group.lines) layout.connectors.push(line(barY));
      if (k >= 2) {
        layout.labels.push({
          key: `n-${group.partnership.id}`,
          x: exit.x + 5,
          y: barY - 5,
          lines: [ordinal(group.index + 1)],
          title: `Kinder aus der ${ordinal(group.index + 1)}. Ehe`,
          anchor: 'start',
          maxChars: 4,
        });
      }
      const all = [exit.x, ...group.points];
      layout.connectors.push({
        key: `b-${group.partnership.id}`,
        d: `${exit.d} V${barY} M${Math.min(...all)},${barY} H${Math.max(...all)}`,
        mine: group.anyMine,
      });
    }
    return bx + BOX_W / 2;
  }

  const progenitorX = place(m.lineage.progenitorId, 0, 1) - BOX_W / 2;

  let below = 1;
  for (const ancestorId of ancestors) {
    const generation = below - 1;
    const y = rowY(generation);
    layout.boxes.push({ key: `a-${ancestorId}`, personId: ancestorId, kind: 'ancestor', x: progenitorX, y });
    layout.connectors.push({
      key: `a-${ancestorId}`,
      d: `M${progenitorX + BOX_W / 2},${y + BOX_H + NOTCH} V${rowY(below)}`,
      mine: false,
      dashed: true,
    });
    below = generation;
  }

  // Seitliche Spuren mehrerer Ehen liegen außerhalb der Kästchen; dafür etwas Rand lassen.
  const margin = LANE * 3 + 6;
  layout.minX = Math.min(...layout.boxes.map((box) => box.x)) - margin;
  layout.maxX = Math.max(...layout.boxes.map((box) => box.x + BOX_W)) + margin;
  layout.maxY = Math.max(...layout.boxes.map((box) => box.y + BOX_H + NOTCH), ...layout.toggles.map((toggle) => toggle.y + 14));
  return layout;
}

/** Kästchen mit Spitze unten, wie im Original. */
export function boxPath(w = BOX_W, h = BOX_H, notch = NOTCH, r = 8): string {
  const mid = w / 2;
  return [
    `M${r},0 H${w - r} Q${w},0 ${w},${r}`,
    `V${h - r} Q${w},${h} ${w - r},${h}`,
    `H${mid + notch} L${mid},${h + notch} L${mid - notch},${h}`,
    `H${r} Q0,${h} 0,${h - r} V${r} Q0,0 ${r},0 Z`,
  ].join(' ');
}
