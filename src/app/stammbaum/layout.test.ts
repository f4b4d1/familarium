// Geometrische Prüfung des Gesamtplans: keine Linien übereinander, keine Linie durch Kästchen oder Beschriftungen.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { Dataset } from '../../domain/schema.ts';
import { erstelleModell } from '../modell.ts';
import { check } from './geometrie.ts';
import { layoutTree } from './layout.ts';

const m = erstelleModell(Dataset.parse(demo));

describe('Gesamtplan-Anordnung', () => {
  const mine = new Set(m.kekule.keys());

  it('hat keine überdeckten Linien, keine Linie durch Kästchen oder Beschriftung, keine überlappenden Kästchen', () => {
    expect(check(layoutTree(m, new Set(), mine))).toEqual({ overlaps: [], throughBoxes: [], throughLabels: [], boxCollisions: [] });
  });

  it('bleibt sauber, wenn Äste eingeklappt sind', () => {
    const layout = layoutTree(m, new Set(), mine);
    const someWithChildren = layout.boxes.filter((box) => box.hasChildren).slice(0, 5).map((box) => box.personId!);
    expect(check(layoutTree(m, new Set(someWithChildren), mine))).toEqual({ overlaps: [], throughBoxes: [], throughLabels: [], boxCollisions: [] });
  });

  it('zählt beim Einklappen alle ausgeblendeten Nachkommen', () => {
    const layout = layoutTree(m, new Set(), mine);
    const progenitor = layout.boxes.find((box) => box.kind === 'descendant')!;
    const collapsed = layoutTree(m, new Set([progenitor.personId!]), mine);
    const descendantBoxes = layout.boxes.filter((box) => box.kind === 'descendant').length;
    expect(collapsed.boxes.find((box) => box.key === progenitor.key)!.hiddenDescendants).toBe(descendantBoxes - 1);
  });
});
