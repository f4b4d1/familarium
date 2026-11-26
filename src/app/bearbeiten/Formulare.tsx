// Formulare zum Bearbeiten: Angabe, Name, Partner, Kind, Eltern, Person löschen.
// Jedes Formular baut eine Änderung aus aenderungen.ts und meldet sie über den Bearbeiten-Kontext.

import { useState, type ReactNode } from 'react';
import { formatFuzzyDate } from '../../domain/dates.ts';
import { datumAlsEingabe, deuteDatum } from '../../domain/datumseingabe.ts';
import type { Confidence, Dataset, EventClaim, NameClaim, Parentage, Partnership, Sex, SourceKind } from '../../domain/schema.ts';
import { CONFIDENCE_LABEL, EVENT_LABEL, type Modell } from '../modell.ts';
import { PersonSuche } from '../PersonSuche.tsx';
import {
  angabeAendern,
  angabeHinzufuegen,
  elternEintragen,
  kindHinzufuegen,
  nameAendern,
  nameHinzufuegen,
  partnerschaftAnlegen,
  personAnlegen,
  personLoeschen,
  type Beleg,
  type Ziel,
} from './aenderungen.ts';
import { Dialog } from './Dialog.tsx';
import { useBearbeitung } from './Kontext.tsx';

// ── Bausteine ─────────────────────────────────────────────────────────────────

export function Feld({ label, hinweis, fehler, children }: { label: string; hinweis?: ReactNode; fehler?: boolean; children: ReactNode }) {
  return (
    <label className="feld">
      <span className="feld-label">{label}</span>
      {children}
      {hinweis ? <small className={fehler ? 'feld-hinweis fehler' : 'feld-hinweis'}>{hinweis}</small> : null}
    </label>
  );
}

function DatumFeld({ label = 'Datum', wert, setWert }: { label?: string; wert: string; setWert: (wert: string) => void }) {
  const deutung = deuteDatum(wert);
  const hinweis = !wert.trim()
    ? 'z. B. 5.10.1997 · 10.1997 · 1997 · um 1850 · vor 1611 · zwischen 1850 und 1855'
    : deutung.ok
      ? `verstanden als: ${deutung.date ? formatFuzzyDate(deutung.date) : '–'}`
      : deutung.fehler;
  return (
    <Feld label={label} hinweis={hinweis} fehler={!deutung.ok}>
      <input value={wert} onChange={(event) => setWert(event.target.value)} />
    </Feld>
  );
}

function OrtFeld({ label = 'Ort', wert, setWert }: { label?: string; wert: string; setWert: (wert: string) => void }) {
  return (
    <Feld label={label} hinweis="Ort wie in der Quelle geschrieben; ein neuer Ort wird angelegt.">
      <input value={wert} onChange={(event) => setWert(event.target.value)} list="orte-liste" />
    </Feld>
  );
}

function OrteListe({ daten }: { daten: Dataset }) {
  const namen = [...new Set(daten.places.flatMap((place) => [place.historicalName, place.modernName].filter((n): n is string => !!n)))];
  return (
    <datalist id="orte-liste">
      {namen.sort((a, b) => a.localeCompare(b, 'de')).map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}

const QUELLEN_ART: { id: SourceKind; label: string }[] = [
  { id: 'church-record', label: 'Kirchenbuch' },
  { id: 'civil-record', label: 'Standesamt' },
  { id: 'document', label: 'Urkunde / Dokument' },
  { id: 'website', label: 'Webseite' },
  { id: 'literature', label: 'Buch / Literatur' },
  { id: 'other', label: 'Sonstiges' },
];

interface BelegZustand {
  /** 'familienwissen', 'neu' oder die Kennung einer vorhandenen Quelle. */
  quelle: string;
  neuTitel: string;
  neuArt: SourceKind;
  neuUrl: string;
  fundstelle: string;
  confidence: Confidence;
  note: string;
}

function belegStart(daten: Dataset, vorher?: { citation: { sourceId: string; location?: string }; confidence: Confidence; note?: string }): BelegZustand {
  const quelle = vorher ? daten.sources.find((source) => source.id === vorher.citation.sourceId) : undefined;
  return {
    quelle: !quelle || quelle.kind === 'family-knowledge' ? 'familienwissen' : quelle.id,
    neuTitel: '',
    neuArt: 'church-record',
    neuUrl: '',
    fundstelle: vorher?.citation.location ?? '',
    confidence: vorher?.confidence ?? 'probable',
    note: vorher?.note ?? '',
  };
}

function belegAus(z: BelegZustand): Beleg {
  return {
    quelle:
      z.quelle === 'familienwissen'
        ? { art: 'familienwissen' }
        : z.quelle === 'neu'
          ? { art: 'neu', kind: z.neuArt, title: z.neuTitel, url: z.neuUrl }
          : { art: 'vorhanden', sourceId: z.quelle },
    fundstelle: z.fundstelle,
    confidence: z.confidence,
    note: z.note,
  };
}

function BelegFelder({ z, setZ, daten }: { z: BelegZustand; setZ: (z: BelegZustand) => void; daten: Dataset }) {
  // Das Original ist keine Quelle für neue Angaben (es ist vollständig übertragen, ADR 0004).
  const quellen = daten.sources.filter((source) => source.kind !== 'original' && source.kind !== 'family-knowledge');
  return (
    <fieldset className="beleg">
      <legend>Beleg</legend>
      <Feld label="Quelle">
        <select value={z.quelle} onChange={(event) => setZ({ ...z, quelle: event.target.value })}>
          <option value="familienwissen">Familienwissen</option>
          {quellen.map((source) => (
            <option key={source.id} value={source.id}>
              {source.title}
            </option>
          ))}
          <option value="neu">Neue Quelle …</option>
        </select>
      </Feld>
      {z.quelle === 'neu' ? (
        <>
          <Feld label="Titel der Quelle" hinweis={'z. B. „Taufbuch Musterdorf 1840–1860" oder „Heiratsurkunde Großeltern"'}>
            <input value={z.neuTitel} onChange={(event) => setZ({ ...z, neuTitel: event.target.value })} />
          </Feld>
          <Feld label="Art">
            <select value={z.neuArt} onChange={(event) => setZ({ ...z, neuArt: event.target.value as SourceKind })}>
              {QUELLEN_ART.map((art) => (
                <option key={art.id} value={art.id}>
                  {art.label}
                </option>
              ))}
            </select>
          </Feld>
          <Feld label="Link (falls online)">
            <input value={z.neuUrl} onChange={(event) => setZ({ ...z, neuUrl: event.target.value })} />
          </Feld>
        </>
      ) : null}
      <Feld label="Fundstelle" hinweis={z.quelle === 'familienwissen' ? 'leer lassen: das heutige Datum wird vermerkt' : 'z. B. Seite, Nummer, Eintrag'}>
        <input value={z.fundstelle} onChange={(event) => setZ({ ...z, fundstelle: event.target.value })} />
      </Feld>
      <Feld label="Sicherheit">
        <span className="segmented" role="group" aria-label="Sicherheit">
          {(['proven', 'probable', 'assumed', 'unknown'] as const).map((stufe) => (
            <button type="button" key={stufe} aria-pressed={z.confidence === stufe} onClick={() => setZ({ ...z, confidence: stufe })}>
              {CONFIDENCE_LABEL[stufe]}
            </button>
          ))}
        </span>
      </Feld>
      <Feld label="Notiz">
        <input value={z.note} onChange={(event) => setZ({ ...z, note: event.target.value })} />
      </Feld>
    </fieldset>
  );
}

// ── Angabe zu einem Ereignis ──────────────────────────────────────────────────

const PERSON_TYPEN = ['birth', 'baptism', 'death', 'burial', 'occupation', 'residence', 'military', 'emigration', 'note'] as const;
const PARTNERSCHAFT_TYPEN = ['marriage', 'engagement', 'divorce', 'separation'] as const;

const WERT_LABEL: Record<string, string | undefined> = {
  occupation: 'Beruf / Amt',
  residence: 'Zusatz (z. B. Straße, Hof)',
  military: 'Einheit / Rang',
  emigration: 'Ziel / Hinweis',
  note: 'Text',
};

export function AngabeDialog({ m, ziel, wer, typ: startTyp, angabe, onClose }: {
  m: Modell;
  ziel: Ziel;
  /** Für die Bestätigung, z. B. „Peter Muster". */
  wer: string;
  typ?: string;
  /** Vorhandene eigene Angabe zum Ändern. */
  angabe?: EventClaim;
  onClose: () => void;
}) {
  const { daten, aendere } = useBearbeitung();
  const typen: readonly string[] = 'person' in ziel ? PERSON_TYPEN : PARTNERSCHAFT_TYPEN;
  const [typ, setTyp] = useState(startTyp ?? typen[0]!);
  const [datum, setDatum] = useState(datumAlsEingabe(angabe?.date));
  const [ort, setOrt] = useState(m.placeName(angabe?.placeId) ?? '');
  const [wert, setWert] = useState(angabe?.value ?? '');
  const [ursache, setUrsache] = useState(angabe?.cause ?? '');
  const [bevorzugt, setBevorzugt] = useState(angabe?.preferred ?? false);
  const [beleg, setBeleg] = useState(() => belegStart(daten, angabe));

  const ereignisse = 'person' in ziel ? m.index.person(ziel.person)?.events : m.dataset.partnerships.find((pa) => pa.id === ziel.partnerschaft)?.events;
  const andere = (ereignisse ?? []).filter((event) => event.type === typ).flatMap((event) => event.claims).filter((claim) => claim.id !== angabe?.id && claim.status === 'accepted');

  const speichern = () => {
    const deutung = deuteDatum(datum);
    if (!deutung.ok) return deutung.fehler;
    if (!deutung.date && !ort.trim() && !wert.trim() && !ursache.trim()) return 'Bitte mindestens Datum, Ort oder Text eintragen.';
    const eingabe = { ...belegAus(beleg), date: deutung.date, ort, value: wert, cause: ursache, bevorzugt };
    const beschreibung = `${EVENT_LABEL[typ] ?? typ} bei ${wer}`;
    return aendere(beschreibung, (d) => (angabe ? angabeAendern(d, angabe.id, eingabe) : angabeHinzufuegen(d, ziel, typ as never, eingabe)));
  };

  return (
    <Dialog titel={angabe ? 'Angabe ändern' : `Angabe hinzufügen – ${wer}`} onClose={onClose} onSubmit={speichern}>
      <OrteListe daten={daten} />
      <Feld label="Art">
        <select value={typ} onChange={(event) => setTyp(event.target.value)} disabled={!!angabe || !!startTyp}>
          {typen.map((t) => (
            <option key={t} value={t}>
              {EVENT_LABEL[t]}
            </option>
          ))}
        </select>
      </Feld>
      <DatumFeld wert={datum} setWert={setDatum} />
      <OrtFeld wert={ort} setWert={setOrt} />
      {WERT_LABEL[typ] ? (
        <Feld label={WERT_LABEL[typ]!}>
          <input value={wert} onChange={(event) => setWert(event.target.value)} />
        </Feld>
      ) : null}
      {typ === 'death' ? (
        <Feld label="Todesursache">
          <input value={ursache} onChange={(event) => setUrsache(event.target.value)} />
        </Feld>
      ) : null}
      {andere.length > 0 ? (
        <label className="check-zeile">
          <input type="checkbox" checked={bevorzugt} onChange={(event) => setBevorzugt(event.target.checked)} />
          Diese Angabe statt der {andere.length === 1 ? 'vorhandenen' : `${andere.length} vorhandenen`} verwenden (bevorzugen)
        </label>
      ) : null}
      <BelegFelder z={beleg} setZ={setBeleg} daten={daten} />
    </Dialog>
  );
}

// ── Name ──────────────────────────────────────────────────────────────────────

const NAMENS_ART: { id: NameClaim['type']; label: string }[] = [
  { id: 'birth', label: 'Geburtsname' },
  { id: 'married', label: 'Ehename' },
  { id: 'current', label: 'Heutiger Name' },
  { id: 'variant', label: 'Andere Schreibweise' },
];

export function NameDialog({ personId, wer, name, onClose }: { personId: string; wer: string; name?: NameClaim; onClose: () => void }) {
  const { daten, aendere } = useBearbeitung();
  const [art, setArt] = useState<NameClaim['type']>(name?.type ?? 'variant');
  const [given, setGiven] = useState(name?.given ?? '');
  const [surname, setSurname] = useState(name?.surname ?? '');
  const [callName, setCallName] = useState(name?.callName ?? '');
  const [beleg, setBeleg] = useState(() => belegStart(daten, name));

  const speichern = () => {
    const eingabe = { ...belegAus(beleg), type: art, given, surname, callName };
    return aendere(`Name bei ${wer}`, (d) => (name ? nameAendern(d, name.id, eingabe) : nameHinzufuegen(d, personId, eingabe)));
  };

  return (
    <Dialog titel={name ? 'Name ändern' : `Name hinzufügen – ${wer}`} onClose={onClose} onSubmit={speichern}>
      <Feld label="Art">
        <select value={art} onChange={(event) => setArt(event.target.value as NameClaim['type'])}>
          {NAMENS_ART.map((eintrag) => (
            <option key={eintrag.id} value={eintrag.id}>
              {eintrag.label}
            </option>
          ))}
        </select>
      </Feld>
      <Feld label="Vornamen">
        <input value={given} onChange={(event) => setGiven(event.target.value)} />
      </Feld>
      <Feld label="Nachname">
        <input value={surname} onChange={(event) => setSurname(event.target.value)} />
      </Feld>
      <Feld label="Rufname" hinweis="falls ein anderer als der erste Vorname">
        <input value={callName} onChange={(event) => setCallName(event.target.value)} />
      </Feld>
      <BelegFelder z={beleg} setZ={setBeleg} daten={daten} />
    </Dialog>
  );
}

// ── Person wählen: neu anlegen, vorhandene suchen oder unbekannt ──────────────

interface PersonWahlZustand {
  modus: 'neu' | 'vorhanden' | 'unbekannt';
  given: string;
  surname: string;
  birthSurname: string;
  sex: Sex;
  vorhandenId: string | null;
}

const personWahlStart = (sex: Sex, surname = '', modus: PersonWahlZustand['modus'] = 'neu'): PersonWahlZustand => ({
  modus,
  given: '',
  surname,
  birthSurname: '',
  sex,
  vorhandenId: null,
});

function PersonWahl({ m, titel, z, setZ, unbekanntErlaubt = false }: {
  m: Modell;
  titel: string;
  z: PersonWahlZustand;
  setZ: (z: PersonWahlZustand) => void;
  unbekanntErlaubt?: boolean;
}) {
  const modi: { id: PersonWahlZustand['modus']; label: string }[] = [
    { id: 'neu', label: 'neue Person' },
    { id: 'vorhanden', label: 'schon im Stammbaum' },
    ...(unbekanntErlaubt ? [{ id: 'unbekannt' as const, label: 'unbekannt' }] : []),
  ];
  return (
    <fieldset className="person-wahl">
      <legend>{titel}</legend>
      <span className="segmented" role="group" aria-label={titel}>
        {modi.map((modus) => (
          <button type="button" key={modus.id} aria-pressed={z.modus === modus.id} onClick={() => setZ({ ...z, modus: modus.id })}>
            {modus.label}
          </button>
        ))}
      </span>
      {z.modus === 'neu' ? (
        <>
          <Feld label="Vornamen">
            <input value={z.given} onChange={(event) => setZ({ ...z, given: event.target.value })} />
          </Feld>
          <Feld label="Nachname (heute)">
            <input value={z.surname} onChange={(event) => setZ({ ...z, surname: event.target.value })} />
          </Feld>
          <Feld label="Geburtsname" hinweis="nur wenn anders als der Nachname">
            <input value={z.birthSurname} onChange={(event) => setZ({ ...z, birthSurname: event.target.value })} />
          </Feld>
          <Feld label="Geschlecht">
            <span className="segmented" role="group" aria-label="Geschlecht">
              {(
                [
                  ['m', 'männlich'],
                  ['f', 'weiblich'],
                  ['u', 'unbekannt'],
                ] as const
              ).map(([id, label]) => (
                <button type="button" key={id} aria-pressed={z.sex === id} onClick={() => setZ({ ...z, sex: id })}>
                  {label}
                </button>
              ))}
            </span>
          </Feld>
        </>
      ) : null}
      {z.modus === 'vorhanden' ? (
        z.vorhandenId ? (
          <p>
            <strong>{m.kurz(z.vorhandenId).name}</strong> {m.kurz(z.vorhandenId).born ? <span className="muted">* {m.kurz(z.vorhandenId).born}</span> : null}{' '}
            <button type="button" className="linklike" onClick={() => setZ({ ...z, vorhandenId: null })}>
              andere wählen
            </button>
          </p>
        ) : (
          <div className="dialog-suche">
            <PersonSuche m={m} onPick={(id) => setZ({ ...z, vorhandenId: id })} />
          </div>
        )
      ) : null}
    </fieldset>
  );
}

/** Setzt die Wahl um: legt ggf. die neue Person an. `id` ist `null` bei „unbekannt". */
function personAusWahl(d: Dataset, z: PersonWahlZustand, beleg: Beleg): { daten: Dataset; id: string | null } {
  if (z.modus === 'unbekannt') return { daten: d, id: null };
  if (z.modus === 'vorhanden') {
    if (!z.vorhandenId) throw new Error('Bitte eine Person aus dem Stammbaum auswählen.');
    return { daten: d, id: z.vorhandenId };
  }
  return personAnlegen(d, { given: z.given, surname: z.surname, birthSurname: z.birthSurname, sex: z.sex }, beleg);
}

/** Fehler beim Zusammensetzen der Änderung als Text für das Formular. */
async function versuche(aufgabe: () => Promise<string | null>): Promise<string | null> {
  try {
    return await aufgabe();
  } catch (fehler) {
    return fehler instanceof Error ? fehler.message : String(fehler);
  }
}

const gegenteil = (sex: Sex): Sex => (sex === 'm' ? 'f' : sex === 'f' ? 'm' : 'u');

// ── Partner, Kind, Eltern ─────────────────────────────────────────────────────

export function PartnerDialog({ m, personId, onClose }: { m: Modell; personId: string; onClose: () => void }) {
  const { daten, aendere } = useBearbeitung();
  const ich = m.kurz(personId);
  const [partner, setPartner] = useState(() => personWahlStart(gegenteil(ich.sex)));
  const [art, setArt] = useState<Partnership['kind']>('marriage');
  const [datum, setDatum] = useState('');
  const [ort, setOrt] = useState('');
  const [beleg, setBeleg] = useState(() => belegStart(daten));

  const speichern = () =>
    versuche(() => {
      const deutung = deuteDatum(datum);
      if (!deutung.ok) return Promise.resolve(deutung.fehler);
      const b = belegAus(beleg);
      return aendere(`Partner von ${ich.name}`, (d) => {
        const neu = personAusWahl(d, partner, b);
        const paar = partnerschaftAnlegen(neu.daten, personId, neu.id, art);
        if (art === 'marriage' && (deutung.date || ort.trim())) {
          return angabeHinzufuegen(paar.daten, { partnerschaft: paar.id }, 'marriage', { ...b, date: deutung.date, ort });
        }
        return paar.daten;
      });
    });

  return (
    <Dialog titel={`Partner / Ehe – ${ich.name}`} onClose={onClose} onSubmit={speichern}>
      <OrteListe daten={daten} />
      <PersonWahl m={m} titel="Partner" z={partner} setZ={setPartner} unbekanntErlaubt />
      <Feld label="Art der Verbindung">
        <span className="segmented" role="group" aria-label="Art der Verbindung">
          <button type="button" aria-pressed={art === 'marriage'} onClick={() => setArt('marriage')}>
            Ehe
          </button>
          <button type="button" aria-pressed={art === 'union'} onClick={() => setArt('union')}>
            ohne Trauschein
          </button>
        </span>
      </Feld>
      {art === 'marriage' ? (
        <>
          <DatumFeld label="Heiratsdatum" wert={datum} setWert={setDatum} />
          <OrtFeld label="Heiratsort" wert={ort} setWert={setOrt} />
        </>
      ) : null}
      <BelegFelder z={beleg} setZ={setBeleg} daten={daten} />
    </Dialog>
  );
}

const KIND_ART: { id: Parentage['kind']; label: string }[] = [
  { id: 'biological', label: 'leiblich' },
  { id: 'adopted', label: 'adoptiert' },
  { id: 'step', label: 'Stiefkind' },
  { id: 'foster', label: 'Pflegekind' },
];

function KindArtFeld({ wert, setWert }: { wert: Parentage['kind']; setWert: (wert: Parentage['kind']) => void }) {
  return (
    <Feld label="Art">
      <span className="segmented" role="group" aria-label="Art der Elternschaft">
        {KIND_ART.map((art) => (
          <button type="button" key={art.id} aria-pressed={wert === art.id} onClick={() => setWert(art.id)}>
            {art.label}
          </button>
        ))}
      </span>
    </Feld>
  );
}

export function KindDialog({ m, partnershipId, onClose }: { m: Modell; partnershipId: string; onClose: () => void }) {
  const { daten, aendere } = useBearbeitung();
  const paar = m.dataset.partnerships.find((pa) => pa.id === partnershipId)!;
  const eltern = paar.partners.filter((id): id is string => !!id).map((id) => m.kurz(id));
  // Vorschlag für den Nachnamen: der des Vaters (sonst des ersten Elternteils).
  const nachname = (eltern.find((e) => e.sex === 'm') ?? eltern[0])?.surname ?? '';
  const [kind, setKind] = useState(() => personWahlStart('u', nachname));
  const [art, setArt] = useState<Parentage['kind']>('biological');
  const [datum, setDatum] = useState('');
  const [ort, setOrt] = useState('');
  const [beleg, setBeleg] = useState(() => belegStart(daten));
  const elternText = eltern.map((e) => e.name).join(' und ') || 'Partner unbekannt';

  const speichern = () =>
    versuche(() => {
      const deutung = deuteDatum(datum);
      if (!deutung.ok) return Promise.resolve(deutung.fehler);
      const b = belegAus(beleg);
      return aendere(`Kind von ${elternText}`, (d) => {
        const neu = personAusWahl(d, kind, b);
        let ergebnis = kindHinzufuegen(neu.daten, partnershipId, neu.id!, art, b);
        if (kind.modus === 'neu' && (deutung.date || ort.trim())) {
          ergebnis = angabeHinzufuegen(ergebnis, { person: neu.id! }, 'birth', { ...b, date: deutung.date, ort });
        }
        return ergebnis;
      });
    });

  return (
    <Dialog titel={`Kind hinzufügen – ${elternText}`} onClose={onClose} onSubmit={speichern}>
      <OrteListe daten={daten} />
      <PersonWahl m={m} titel="Kind" z={kind} setZ={setKind} />
      {kind.modus === 'neu' ? (
        <>
          <DatumFeld label="Geburtsdatum" wert={datum} setWert={setDatum} />
          <OrtFeld label="Geburtsort" wert={ort} setWert={setOrt} />
        </>
      ) : null}
      <KindArtFeld wert={art} setWert={setArt} />
      <BelegFelder z={beleg} setZ={setBeleg} daten={daten} />
    </Dialog>
  );
}

export function ElternDialog({ m, personId, onClose }: { m: Modell; personId: string; onClose: () => void }) {
  const { daten, aendere } = useBearbeitung();
  const ich = m.kurz(personId);
  const [vater, setVater] = useState(() => personWahlStart('m', ich.birthSurname ?? ich.surname));
  const [mutter, setMutter] = useState(() => personWahlStart('f', '', 'unbekannt'));
  const [art, setArt] = useState<Parentage['kind']>('biological');
  const [beleg, setBeleg] = useState(() => belegStart(daten));

  const speichern = () =>
    versuche(() => {
      const b = belegAus(beleg);
      return aendere(`Eltern von ${ich.name}`, (d) => {
        const v = personAusWahl(d, vater, b);
        const mu = personAusWahl(v.daten, mutter, b);
        return elternEintragen(mu.daten, personId, v.id, mu.id, art, b);
      });
    });

  return (
    <Dialog titel={`Eltern eintragen – ${ich.name}`} onClose={onClose} onSubmit={speichern}>
      <PersonWahl m={m} titel="Vater" z={vater} setZ={setVater} unbekanntErlaubt />
      <PersonWahl m={m} titel="Mutter" z={mutter} setZ={setMutter} unbekanntErlaubt />
      <KindArtFeld wert={art} setWert={setArt} />
      <BelegFelder z={beleg} setZ={setBeleg} daten={daten} />
    </Dialog>
  );
}

export function LoeschenDialog({ m, personId, onClose, onGeloescht }: { m: Modell; personId: string; onClose: () => void; onGeloescht: () => void }) {
  const { aendere } = useBearbeitung();
  const name = m.kurz(personId).name;
  return (
    <Dialog
      titel={`${name} löschen?`}
      submitLabel="Endgültig löschen"
      gefahr
      onClose={onClose}
      onSubmit={async () => {
        const fehler = await versuche(() => aendere(`${name} gelöscht`, (d) => personLoeschen(d, personId)));
        if (!fehler) onGeloescht();
        return fehler;
      }}
    >
      <p>
        Die Person wird mit allen ihren Angaben entfernt, ebenso ihre Einträge als Partner und Kind. Direkt danach lässt sich das mit
        „Rückgängig" zurückholen.
      </p>
    </Dialog>
  );
}
