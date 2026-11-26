// Geometrische Prüfung des kompakten Gesamtplans mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../../demo/demo-stammbaum.json';
import { Dataset } from '../../domain/schema.ts';
import { erstelleModell } from '../modell.ts';
import { check } from './geometrie.ts';
import { collapsedExceptOwnLine, layoutTree, pathTo } from './layout.ts';

const m = erstelleModell(Dataset.parse(demo));
const mine = new Set(m.kekule.keys());
const SAUBER = { overlaps: [], crossings: [], throughBoxes: [], throughLabels: [], boxCollisions: [] };

describe('Gesamtplan-Anordnung', () => {
  it('ist ganz ausgeklappt sauber: nichts überdeckt oder kreuzt sich', () => {
    expect(check(layoutTree(m, new Set(), mine))).toEqual(SAUBER);
  });

  it('ist im Startzustand (nur eigene Linie offen) sauber', () => {
    expect(check(layoutTree(m, collapsedExceptOwnLine(m), mine))).toEqual(SAUBER);
  });

  it('bleibt sauber, wenn einzelne Äste eingeklappt sind', () => {
    const layout = layoutTree(m, new Set(), mine);
    const some = layout.toggles.slice(0, 5).map((toggle) => toggle.personId);
    expect(check(layoutTree(m, new Set(some), mine))).toEqual(SAUBER);
  });

  it('zeigt im Startzustand den Weg zum Probanden und zählt ausgeblendete Nachkommen', () => {
    const layout = layoutTree(m, collapsedExceptOwnLine(m), mine);
    expect(layout.boxes.some((box) => box.personId === m.probandId)).toBe(true);
    const hidden = layout.toggles.reduce((sum, toggle) => sum + (toggle.hidden ?? 0), 0);
    const shownDescendants = layout.boxes.filter((box) => box.kind === 'descendant').length;
    expect(shownDescendants + hidden).toBe(m.descendants.size);
  });

  it('ist ganz ausgeklappt deutlich schmaler als eine Spalte je Person', () => {
    const layout = layoutTree(m, new Set(), mine);
    const columns = (layout.maxX - layout.minX) / 160;
    expect(columns).toBeLessThan(m.descendants.size * 0.6);
  });

  it('findet den Weg, der aufgeklappt sein muss, auch für Eingeheiratete', () => {
    const inLaw = m.dataset.persons.find((person) => !m.descendants.has(person.id) && m.index.partnershipsOf(person.id).length > 0)!;
    const path = pathTo(m, inLaw.id);
    expect(path.length).toBeGreaterThan(0);
    const layout = layoutTree(m, new Set([...m.descendants].filter((id) => !path.includes(id))), mine);
    expect(layout.boxes.some((box) => box.personId === inLaw.id)).toBe(true);
  });

  it('zeigt ein Kind, das fehlerhaft an zwei Ehen hängt, nur einmal', () => {
    const data = Dataset.parse(demo);
    const [first, second] = data.partnerships.filter((partnership) => partnership.children.length > 0);
    second!.children.push({ ...first!.children[0]!, id: 'doppelt' });
    const doubled = erstelleModell(data);
    const layout = layoutTree(doubled, new Set(), new Set());
    expect(layout.boxes.filter((box) => box.personId === first!.children[0]!.childId && box.kind === 'descendant')).toHaveLength(1);
    expect(check(layout)).toEqual(SAUBER);
  });
});
