import { describe, expect, it } from 'vitest';
import { kachelnImAusschnitt, stufeFuer, type KachelInfo } from './kacheln.ts';

// Erfundenes Foto: 2000 × 1200 Pixel, Kacheln 512, Stufen 0 bis 2.
const info: KachelInfo = { breite: 2000, hoehe: 1200, kachel: 512, stufen: 3 };

describe('Bildkacheln', () => {
  it('wählt die Stufe passend zum Zoom', () => {
    expect(stufeFuer(info, 1)).toBe(0);
    expect(stufeFuer(info, 2)).toBe(0);
    expect(stufeFuer(info, 0.6)).toBe(0);
    expect(stufeFuer(info, 0.5)).toBe(1);
    expect(stufeFuer(info, 0.3)).toBe(1);
    expect(stufeFuer(info, 0.01)).toBe(2);
  });

  it('lädt nur die Kacheln im Ausschnitt, am Rand passend gekürzt', () => {
    const kacheln = kachelnImAusschnitt(info, '/k', 0, { left: 600, top: 0, right: 1999, bottom: 100 });
    expect(kacheln.map((kachel) => kachel.key)).toEqual(['0/1_0', '0/2_0', '0/3_0']);
    expect(kacheln.at(-1)).toMatchObject({ href: '/k/0/3_0.jpg', x: 1536, width: 464, height: 512 });
  });

  it('bleibt im Bild, auch wenn der Ausschnitt darüber hinausgeht', () => {
    const kacheln = kachelnImAusschnitt(info, '/k', 1, { left: -5000, top: -5000, right: 9000, bottom: 9000 });
    expect(kacheln).toHaveLength(2 * 2);
    expect(kacheln.every((kachel) => kachel.width > 0 && kachel.height > 0)).toBe(true);
  });
});
