// Angaben aus einem Familiendokument eintragen, geprüft mit dem erfundenen Demo-Stammbaum.

import { describe, expect, it } from 'vitest';
import demo from '../../demo/demo-stammbaum.json';
import { displayName, findBrokenReferences, formatName, preferredEventClaim } from '../../src/domain/dataset.ts';
import { Dataset } from '../../src/domain/schema.ts';
import { dokumentEintragen, DokumentFehler, type DokumentEintrag } from './angaben.ts';

const heute = new Date(2026, 11, 1);
const basis = () => Dataset.parse(structuredClone(demo));

const familienbuch: DokumentEintrag = {
  quelle: { kind: 'document', title: 'Familienbuch Haferkamp (Demo)', note: 'Fotos im Medienordner' },
  angaben: [
    {
      ziel: 'p-071',
      typ: 'birth',
      datum: '24.9.1889',
      ort: 'Musterdorf',
      fundstelle: 'S. 4, Nr. 2; Standesamt Musterdorf, Reg.-Nr. 37',
      wortlaut: 'geboren in: Musterdorf am: 24. September 1889',
      confidence: 'proven',
      notiz: 'Bekenntnis: evgl.',
      bevorzugt: true,
    },
    { ziel: 'p-071', typ: 'occupation', datum: '1913', wert: 'Schlossermeister', fundstelle: 'S. 5', wortlaut: 'Schlossermeister', confidence: 'proven' },
    {
      ziel: 'pa-027',
      typ: 'marriage',
      datum: '12.4.1913',
      fundstelle: 'S. 5, Reg.-Nr. 86',
      wortlaut: 'am: 12. April 1913',
      confidence: 'proven',
      lesungPruefen: true,
      lesarten: ['am: 17. April 1913'],
    },
  ],
  namen: [
    {
      person: 'p-071',
      type: 'birth',
      given: 'Wilhelm Karl',
      surname: 'Haferkamp',
      callName: 'Wilhelm',
      fundstelle: 'S. 4, Nr. 2',
      wortlaut: 'Haferkamp / Wilhelm, Karl',
      confidence: 'proven',
      bevorzugt: true,
    },
  ],
};

describe('Dokument eintragen', () => {
  it('übernimmt Angaben mit Quelle, Fundstelle und Wortlaut und bevorzugt die Korrektur', () => {
    const alt = basis();
    const { daten, bericht } = dokumentEintragen(alt, familienbuch, heute);
    expect(Dataset.safeParse(daten).success).toBe(true);
    expect(findBrokenReferences(daten)).toEqual([]);
    expect(bericht).toContain('Neue Quelle: Familienbuch Haferkamp (Demo)');
    expect(bericht).toContain('Neuer Ort: Musterdorf');

    const quelle = daten.sources.find((source) => source.title === 'Familienbuch Haferkamp (Demo)')!;
    expect(quelle).toMatchObject({ kind: 'document', enteredBy: 'Claude (Dokument)', enteredAt: '2026-12-01' });
    expect(quelle.id.startsWith('app-src-')).toBe(true);

    const p = daten.persons.find((candidate) => candidate.id === 'p-071')!;
    const geburt = preferredEventClaim(p, 'birth')!;
    expect(geburt).toMatchObject({ status: 'accepted', confidence: 'proven', preferred: true, note: 'Bekenntnis: evgl.' });
    expect(geburt.citation).toEqual({ sourceId: quelle.id, location: 'S. 4, Nr. 2; Standesamt Musterdorf, Reg.-Nr. 37' });
    expect(geburt.date).toEqual({ kind: 'exact', date: { year: 1889, month: 9, day: 24 } });
    // Die Angabe des Originals bleibt stehen, nur nicht mehr bevorzugt.
    const original = p.events.find((event) => event.type === 'birth')!.claims.find((claim) => claim.id === 'c-272')!;
    expect(original.status).toBe('accepted');
    expect(original.preferred).toBeUndefined();

    expect(p.events.find((event) => event.type === 'occupation')!.claims.at(-1)!.value).toBe('Schlossermeister');
    expect(formatName(displayName(p))).toBe('Wilhelm Karl Haferkamp');
    expect(p.names.at(-1)!.callName).toBe('Wilhelm');

    const ehe = daten.partnerships.find((pa) => pa.id === 'pa-027')!.events.find((event) => event.type === 'marriage')!.claims.at(-1)!;
    expect(ehe).toMatchObject({ needsReview: true, verbatimAlternatives: ['am: 17. April 1913'] });
    expect(ehe.preferred).toBeUndefined();
  });

  it('fügt beim zweiten Lauf nichts doppelt an', () => {
    const einmal = dokumentEintragen(basis(), familienbuch, heute).daten;
    const { daten, bericht } = dokumentEintragen(einmal, familienbuch, heute);
    expect(daten).toEqual(einmal);
    expect(bericht).toContain('4 Angabe(n) standen schon da und wurden nicht doppelt angefügt');
  });

  it('legt keine neuen Personen an und lässt das Original als Quelle nicht zu', () => {
    const alt = basis();
    const unbekannt: DokumentEintrag = { ...familienbuch, angaben: [{ ziel: 'p-999', typ: 'birth', datum: '1900', confidence: 'proven' }], namen: [] };
    expect(() => dokumentEintragen(alt, unbekannt, heute)).toThrow(DokumentFehler);
    const originalTitel = alt.sources.find((source) => source.kind === 'original')!.title;
    const ausOriginal = { ...familienbuch, quelle: { kind: 'document' as const, title: originalTitel } };
    expect(() => dokumentEintragen(alt, ausOriginal, heute)).toThrow(/Original/);
  });

  it('weist ein Ereignis zurück, das nicht zum Ziel passt', () => {
    const falsch: DokumentEintrag = { ...familienbuch, angaben: [{ ziel: 'pa-027', typ: 'birth', datum: '1900', confidence: 'proven' }], namen: [] };
    expect(() => dokumentEintragen(basis(), falsch, heute)).toThrow(/passt nicht/);
  });
});
