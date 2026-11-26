// Nächste Schritte nach einer erfolglosen Suche: Links zu frei zugänglichen Portalen und ein Entwurf für eine
// Anfrage an ein Archiv. Beides nur für Personen, die nicht geschützt sind (ADR 0003): Ihre Daten dürfen in
// externe Suchanfragen. Die Oberfläche bietet es erst an, wenn eine Frage auf „erfolglos" steht.
//
// Geprüfte Suchadressen (Stand 2026-11-27): FamilySearch (alle Treffer erst mit kostenlosem Konto),
// Matricula (Ortssuche), Archivportal-D (Volltext). CompGen-Metasuche und GEDBAS haben keine verlässliche
// Suchadresse; dorthin führt nur die Startseite.

import { preferredEventClaim } from '../../domain/dataset.ts';
import { latestBirthYear } from '../../domain/protection.ts';
import type { ResearchQuestion } from '../../domain/schema.ts';
import type { Modell } from '../modell.ts';

export interface PortalLink {
  name: string;
  url: string;
  hinweis: string;
}

/** Spanne um das geschätzte Geburtsjahr für die Suche bei FamilySearch. */
const JAHRE_SPANNE = 5;

function eckdaten(m: Modell, personId: string) {
  const s = m.kurz(personId);
  const person = m.index.person(personId)!;
  const geburt = preferredEventClaim(person, 'birth') ?? preferredEventClaim(person, 'baptism');
  const ort = m.place(geburt?.placeId);
  return {
    s,
    vorname: s.given === 'N. N.' ? '' : s.given,
    /** Bei Eingeheirateten zählt für die Suche der Geburtsname. */
    nachname: s.birthSurname ?? s.surname,
    jahr: latestBirthYear(m.index, personId),
    ort: ort?.modernName ?? ort?.historicalName,
  };
}

export function portalLinks(m: Modell, personId: string): PortalLink[] {
  if (m.kurz(personId).protected) return [];
  const { vorname, nachname, jahr, ort } = eckdaten(m, personId);
  const fs = new URLSearchParams();
  if (vorname) fs.set('q.givenName', vorname);
  if (nachname) fs.set('q.surname', nachname);
  if (jahr !== undefined) {
    fs.set('q.birthLikeDate.from', String(jahr - JAHRE_SPANNE));
    fs.set('q.birthLikeDate.to', String(jahr + JAHRE_SPANNE));
  }
  const links: PortalLink[] = [
    {
      name: 'FamilySearch',
      url: `https://www.familysearch.org/search/record/results?${fs.toString()}`,
      hinweis: 'Kirchenbücher und Register weltweit; alle Treffer erst mit kostenlosem Konto sichtbar.',
    },
  ];
  if (ort) {
    links.push({
      name: 'Matricula',
      url: `https://data.matricula-online.eu/de/suchen/?place=${encodeURIComponent(ort)}`,
      hinweis: `Kirchenbücher online (vor allem katholisch): Pfarreien in ${ort} suchen und die Bücher durchblättern.`,
    });
  }
  links.push(
    {
      name: 'Archivportal-D',
      url: `https://www.archivportal-d.de/objekte?query=${encodeURIComponent([vorname.split(' ')[0], nachname].filter(Boolean).join(' '))}`,
      hinweis: 'Bestände deutscher Archive; zeigt, welches Archiv Unterlagen hat.',
    },
    {
      name: 'CompGen-Metasuche',
      url: 'https://meta.genealogy.net/',
      hinweis: `Durchsucht viele Vereinsdatenbanken (Ortsfamilienbücher, Grabsteine, Verlustlisten). Dort „${nachname}“${ort ? ` und „${ort}“` : ''} eingeben.`,
    },
    {
      name: 'GEDBAS',
      url: 'https://gedbas.genealogy.net/',
      hinweis: `Stammbäume anderer Forscher. Dort nach „${[vorname, nachname].filter(Boolean).join(' ')}“ suchen.`,
    },
  );
  return links;
}

export interface Archivanfrage {
  /** Wohin die Anfrage gehen sollte, je nach Zeit. */
  empfaenger: string;
  text: string;
}

/** Ab diesem Jahr führen Standesämter die Register (Preußen ab 1874, ganzes Reich ab 1876). */
const STANDESAMT_AB = 1874;

export function archivanfrage(m: Modell, frage: ResearchQuestion, personId: string): Archivanfrage | undefined {
  if (m.kurz(personId).protected) return undefined;
  const { s, jahr, ort } = eckdaten(m, personId);
  const wo = ort ? ` in ${ort}` : '';
  const empfaenger =
    jahr === undefined
      ? `Zuständig ist für die Zeit vor ${STANDESAMT_AB} das Pfarramt oder Kirchenbuchamt${wo}, danach das Standesamt${wo}.`
      : jahr < STANDESAMT_AB
        ? `Kirchenbuch: das Pfarramt oder Kirchenbuchamt${wo}. Ältere Kirchenbücher liegen oft im Archiv der Landeskirche oder des Bistums.`
        : `Standesamt${wo}. Geburtseinträge älter als 110 Jahre, Heiraten älter als 80 und Sterbefälle älter als 30 Jahre liegen oft schon im Stadt- oder Kreisarchiv.`;

  const { father, mother } = m.parentsOf(personId);
  const eltern = [father, mother].filter((id): id is string => !!id).map((id) => m.kurz(id).name);
  const ehen = m
    .partnershipsSorted(personId)
    .map((pa) => {
      const partner = m.index.partnerOf(pa, personId);
      return partner ? `${m.marriageText(pa) ?? '⚭'} mit ${m.kurz(partner).name}` : undefined;
    })
    .filter(Boolean);
  const gesucht = [...new Set(frage.attempts.map((versuch) => versuch.portal))];

  const zeilen = [
    `Betreff: Anfrage zu ${s.name}${s.years ? ` (${s.years})` : ''}`,
    '',
    'Sehr geehrte Damen und Herren,',
    '',
    'ich erforsche die Geschichte meiner Familie und suche Angaben zu folgender Person:',
    '',
    `${s.name}${s.birthSurname ? `, geb. ${s.birthSurname}` : ''}`,
    `Geburt: ${s.born ?? 'unbekannt'}`,
    `Tod: ${s.died ?? 'unbekannt'}`,
    ...ehen.map((ehe) => `Ehe: ${ehe}`),
    ...(eltern.length > 0 ? [`Eltern: ${eltern.join(' und ')}`] : []),
    ...(s.occupation ? [`Beruf: ${s.occupation}`] : []),
    '',
    `Meine Frage: ${frage.question}`,
    ...(gesucht.length > 0 ? ['', `Ohne Erfolg habe ich bereits gesucht in: ${gesucht.join(', ')}.`] : []),
    '',
    'Ich wäre Ihnen dankbar, wenn Sie in Ihren Unterlagen nachsehen könnten, ob dazu Einträge vorhanden sind, und mir gegebenenfalls eine Kopie oder einen Auszug zusenden. Falls dafür Gebühren anfallen, teilen Sie mir diese bitte vorher mit.',
    '',
    'Mit freundlichen Grüßen',
    '',
    '[Dein Name]',
    '[Anschrift, E-Mail]',
  ];
  return { empfaenger, text: zeilen.join('\n') };
}
