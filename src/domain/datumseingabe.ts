// Deutung einer frei eingetippten Datumsangabe aus einem Formular in ein unscharfes Datum.
//
// Verstanden wird: „5.10.1997", „05.10.1997", „1997-10-05", „10.1997", „Okt. 1997", „Oktober 1997", „1997",
// davor „um", „ca.", „etwa", „vor", „nach", sowie „zwischen 1850 und 1855" oder „1850–1855".

import type { FuzzyDate, PartialDate } from './schema.ts';

export type Datumsdeutung = { ok: true; date: FuzzyDate | undefined } | { ok: false; fehler: string };

const MONATE: [RegExp, number][] = [
  [/^jan/, 1],
  [/^feb/, 2],
  [/^(mär|mae|mar)/, 3],
  [/^apr/, 4],
  [/^mai/, 5],
  [/^jun/, 6],
  [/^jul/, 7],
  [/^aug/, 8],
  [/^sep/, 9],
  [/^okt/, 10],
  [/^nov/, 11],
  [/^dez/, 12],
];

const TAGE_IM_MONAT = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Ein einzelnes Datum ohne Zusatz; `null` wenn nicht verständlich, Text wenn ungültig. */
function teilDatum(text: string): PartialDate | null | string {
  const t = text.trim().toLowerCase();
  let tag: number | undefined;
  let monat: number | undefined;
  let jahr: number | undefined;

  let treffer: RegExpExecArray | null;
  if ((treffer = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{3,4})$/.exec(t))) [tag, monat, jahr] = [+treffer[1]!, +treffer[2]!, +treffer[3]!];
  else if ((treffer = /^(\d{3,4})-(\d{1,2})-(\d{1,2})$/.exec(t))) [jahr, monat, tag] = [+treffer[1]!, +treffer[2]!, +treffer[3]!];
  else if ((treffer = /^(\d{1,2})\.\s*(\d{3,4})$/.exec(t))) [monat, jahr] = [+treffer[1]!, +treffer[2]!];
  else if ((treffer = /^(?:(\d{1,2})\.\s*)?([a-zäö]+)\.?\s+(\d{3,4})$/.exec(t))) {
    monat = MONATE.find(([muster]) => muster.test(treffer![2]!))?.[1];
    if (!monat) return null;
    tag = treffer[1] ? +treffer[1] : undefined;
    jahr = +treffer[3]!;
  } else if ((treffer = /^(\d{3,4})$/.exec(t))) jahr = +treffer[1]!;
  else return null;

  if (monat !== undefined && (monat < 1 || monat > 12)) return `Den Monat ${monat} gibt es nicht.`;
  if (tag !== undefined && (tag < 1 || tag > TAGE_IM_MONAT[monat! - 1]!)) return `Den ${tag}. gibt es in diesem Monat nicht.`;
  if (jahr < 500 || jahr > 2200) return `Das Jahr ${jahr} kommt nicht in Frage.`;
  return { year: jahr, ...(monat ? { month: monat } : {}), ...(tag ? { day: tag } : {}) };
}

export function deuteDatum(eingabe: string): Datumsdeutung {
  const text = eingabe.trim().replace(/\s+/g, ' ');
  if (text === '') return { ok: true, date: undefined };
  const unverstaendlich = { ok: false as const, fehler: 'Das Datum ist nicht verständlich. Beispiele: 5.10.1997, um 1850, vor 1611.' };

  const zwischen = /^(?:zwischen\s+)?(.+?)\s*(?:\bund\b|–|—|-(?=\s*\d{3,4}\s*$)|\bbis\b)\s*(.+)$/i.exec(text);
  if (zwischen && !/^\d{3,4}-\d{1,2}-\d{1,2}$/.test(text)) {
    const von = teilDatum(zwischen[1]!);
    const bis = teilDatum(zwischen[2]!);
    if (typeof von === 'string') return { ok: false, fehler: von };
    if (typeof bis === 'string') return { ok: false, fehler: bis };
    if (von && bis) {
      if (von.year > bis.year) return { ok: false, fehler: 'Bei „zwischen" muss das frühere Datum zuerst stehen.' };
      return { ok: true, date: { kind: 'between', from: von, to: bis } };
    }
  }

  const zusatz = /^(um|ca\.?|circa|etwa|vor|nach)\s+(.+)$/i.exec(text);
  const art = zusatz ? zusatz[1]!.toLowerCase().replace('.', '') : 'genau';
  const datum = teilDatum(zusatz ? zusatz[2]! : text);
  if (typeof datum === 'string') return { ok: false, fehler: datum };
  if (!datum) return unverstaendlich;
  const kind = art === 'vor' ? 'before' : art === 'nach' ? 'after' : art === 'genau' ? 'exact' : 'about';
  return { ok: true, date: { kind, date: datum } };
}

/** Umkehrung für Formulare: ein unscharfes Datum als Text, den deuteDatum wieder versteht. */
export function datumAlsEingabe(date: FuzzyDate | undefined): string {
  if (!date) return '';
  const teil = (d: PartialDate) => (d.month && d.day ? `${d.day}.${d.month}.${d.year}` : d.month ? `${d.month}.${d.year}` : String(d.year));
  switch (date.kind) {
    case 'exact':
      return teil(date.date);
    case 'about':
      return `um ${teil(date.date)}`;
    case 'before':
      return `vor ${teil(date.date)}`;
    case 'after':
      return `nach ${teil(date.date)}`;
    case 'between':
      return `zwischen ${teil(date.from)} und ${teil(date.to)}`;
  }
}
