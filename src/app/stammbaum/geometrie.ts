// Geometrische Prüfung des Gesamtplans: keine Linien übereinander oder über Kreuz, keine Linie durch Kästchen,
// Knöpfe oder Beschriftungen, nichts überlappt.

import { BOX_H, BOX_W, NOTCH, type TreeLayout } from './layout.ts';

interface Segment {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
interface Rect {
  key: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Zerlegt einen Pfad aus M/H/V-Befehlen in waagerechte und senkrechte Stücke. */
function segments(key: string, d: string): Segment[] {
  const result: Segment[] = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([MHV])\s*([-\d.,\s]+)/g)) {
    const numbers = args!.trim().split(/[\s,]+/).map(Number);
    if (command === 'M') [x, y] = numbers as [number, number];
    if (command === 'H') {
      result.push({ key, x1: Math.min(x, numbers[0]!), x2: Math.max(x, numbers[0]!), y1: y, y2: y });
      x = numbers[0]!;
    }
    if (command === 'V') {
      result.push({ key, x1: x, x2: x, y1: Math.min(y, numbers[0]!), y2: Math.max(y, numbers[0]!) });
      y = numbers[0]!;
    }
  }
  return result.filter((s) => s.x1 !== s.x2 || s.y1 !== s.y2);
}

const EPS = 0.5;

function collinearOverlap(a: Segment, b: Segment): boolean {
  if (a.y1 === a.y2 && b.y1 === b.y2 && Math.abs(a.y1 - b.y1) < EPS) return Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > EPS;
  if (a.x1 === a.x2 && b.x1 === b.x2 && Math.abs(a.x1 - b.x1) < EPS) return Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > EPS;
  return false;
}

/** Läuft das Stück durch das Innere des Rechtecks (Berühren der Kante zählt nicht)? */
function crosses(s: Segment, r: Rect): boolean {
  const inner = { left: r.left + 1, right: r.right - 1, top: r.top + 1, bottom: r.bottom - 1 };
  return s.x2 > inner.left && s.x1 < inner.right && s.y2 > inner.top && s.y1 < inner.bottom;
}

export function check(layout: TreeLayout) {
  const all = layout.connectors.flatMap((connector) => segments(connector.key, connector.d));
  const boxes: Rect[] = layout.boxes.map((box) => ({ key: box.key, left: box.x, top: box.y, right: box.x + BOX_W, bottom: box.y + BOX_H + NOTCH }));
  const labels: Rect[] = layout.labels.map((label) => {
    const width = Math.max(...label.lines.map((line) => Math.min(line.length, label.maxChars))) * 5.6;
    const left = label.anchor === 'start' ? label.x : label.x - width / 2;
    return { key: label.key, left, right: left + width, top: label.y - 10, bottom: label.y - 10 + label.lines.length * 14 };
  });
  const toggles: Rect[] = layout.toggles.map((toggle) => ({
    key: toggle.key,
    left: toggle.x - 10,
    right: toggle.x + 10,
    top: toggle.y - 10,
    bottom: toggle.y + 10,
  }));

  const overlaps: string[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (all[i]!.key !== all[j]!.key && collinearOverlap(all[i]!, all[j]!)) overlaps.push(`${all[i]!.key} ↔ ${all[j]!.key}`);
    }
  }
  // Für Linien zählt die genaue Form: Kästchen ohne Spitze plus die schmale Spitze unten in der Mitte.
  const shapes: Rect[] = layout.boxes.flatMap((box) => [
    { key: box.key, left: box.x, top: box.y, right: box.x + BOX_W, bottom: box.y + BOX_H },
    { key: box.key, left: box.x + BOX_W / 2 - NOTCH, top: box.y + BOX_H - 1, right: box.x + BOX_W / 2 + NOTCH, bottom: box.y + BOX_H + NOTCH },
  ]);
  const throughBoxes = all.flatMap((s) => shapes.filter((r) => crosses(s, r)).map((r) => `${s.key} durch ${r.key}`));
  const throughLabels = all.flatMap((s) => [...labels, ...toggles].filter((r) => crosses(s, r)).map((r) => `${s.key} durch ${r.key}`));

  // Kreuzungen: ein waagerechtes und ein senkrechtes Stück schneiden sich im Inneren beider (T-Stöße sind erlaubt).
  const crossings: string[] = [];
  const horizontal = all.filter((s) => s.y1 === s.y2);
  const vertical = all.filter((s) => s.x1 === s.x2);
  for (const h of horizontal) {
    for (const v of vertical) {
      if (h.key === v.key) continue;
      if (v.x1 > h.x1 + EPS && v.x1 < h.x2 - EPS && h.y1 > v.y1 + EPS && h.y1 < v.y2 - EPS) crossings.push(`${h.key} × ${v.key}`);
    }
  }

  // Rahmen um Paare dürfen sich nicht berühren; Knöpfe liegen außerhalb jedes Rahmens.
  const frames: Rect[] = layout.frames.map((frame) => ({
    key: frame.key,
    left: frame.x,
    top: frame.y,
    right: frame.x + frame.width,
    bottom: frame.y + frame.height,
  }));
  for (let i = 0; i < frames.length; i++) {
    for (let j = i + 1; j < frames.length; j++) {
      const a = frames[i]!;
      const b = frames[j]!;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) crossings.push(`Rahmen ${a.key} ↔ ${b.key}`);
    }
    for (const toggle of toggles) {
      const a = frames[i]!;
      if (a.left < toggle.right && toggle.left < a.right && a.top < toggle.bottom && toggle.top < a.bottom) crossings.push(`Knopf ${toggle.key} in ${a.key}`);
    }
  }

  const boxCollisions: string[] = [];
  const solid = [...boxes, ...labels, ...toggles];
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) boxCollisions.push(`${a.key} ↔ ${b.key}`);
    }
  }
  // Jede Person höchstens einmal als Nachkomme (doppelte Kennungen bringen die Anzeige durcheinander).
  const keys = new Set<string>();
  for (const item of [...layout.boxes, ...layout.toggles, ...layout.frames]) {
    if (keys.has(item.key)) boxCollisions.push(`doppelt: ${item.key}`);
    keys.add(item.key);
  }
  return { overlaps, crossings, throughBoxes, throughLabels, boxCollisions };
}
