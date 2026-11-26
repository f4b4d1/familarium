import { describe, expect, it } from 'vitest';
import { datumAlsEingabe, deuteDatum } from './datumseingabe.ts';

const genau = (year: number, month?: number, day?: number) => ({
  ok: true,
  date: { kind: 'exact', date: { year, ...(month ? { month } : {}), ...(day ? { day } : {}) } },
});

describe('Datumseingabe', () => {
  it('versteht vollständige und unvollständige Daten', () => {
    expect(deuteDatum('5.10.1997')).toEqual(genau(1997, 10, 5));
    expect(deuteDatum(' 05.10.1997 ')).toEqual(genau(1997, 10, 5));
    expect(deuteDatum('1997-10-05')).toEqual(genau(1997, 10, 5));
    expect(deuteDatum('10.1997')).toEqual(genau(1997, 10));
    expect(deuteDatum('Okt. 1997')).toEqual(genau(1997, 10));
    expect(deuteDatum('März 1850')).toEqual(genau(1850, 3));
    expect(deuteDatum('3. März 1850')).toEqual(genau(1850, 3, 3));
    expect(deuteDatum('1611')).toEqual(genau(1611));
  });

  it('versteht ungefähre Angaben und Zeiträume', () => {
    expect(deuteDatum('um 1560')).toEqual({ ok: true, date: { kind: 'about', date: { year: 1560 } } });
    expect(deuteDatum('ca. 1560')).toEqual({ ok: true, date: { kind: 'about', date: { year: 1560 } } });
    expect(deuteDatum('vor 1611')).toEqual({ ok: true, date: { kind: 'before', date: { year: 1611 } } });
    expect(deuteDatum('nach 3.2.1700')).toEqual({ ok: true, date: { kind: 'after', date: { year: 1700, month: 2, day: 3 } } });
    const zeitraum = { ok: true, date: { kind: 'between', from: { year: 1850 }, to: { year: 1855 } } };
    expect(deuteDatum('zwischen 1850 und 1855')).toEqual(zeitraum);
    expect(deuteDatum('1850–1855')).toEqual(zeitraum);
    expect(deuteDatum('1850-1855')).toEqual(zeitraum);
  });

  it('lässt ein leeres Feld als „kein Datum" zu', () => {
    expect(deuteDatum('  ')).toEqual({ ok: true, date: undefined });
  });

  it('meldet unverständliche und unmögliche Daten', () => {
    expect(deuteDatum('irgendwann').ok).toBe(false);
    expect(deuteDatum('31.2.1900').ok).toBe(false);
    expect(deuteDatum('1.13.1900').ok).toBe(false);
    expect(deuteDatum('zwischen 1900 und 1850').ok).toBe(false);
    expect(deuteDatum('12').ok).toBe(false);
  });

  it('macht aus jedem Datum wieder einen Eingabetext, der dasselbe ergibt', () => {
    for (const text of ['5.10.1997', '10.1997', '1611', 'um 1560', 'vor 1611', 'nach 3.2.1700', 'zwischen 1850 und 1855']) {
      const gedeutet = deuteDatum(text);
      expect(gedeutet.ok).toBe(true);
      if (gedeutet.ok) expect(deuteDatum(datumAlsEingabe(gedeutet.date))).toEqual(gedeutet);
    }
  });
});
