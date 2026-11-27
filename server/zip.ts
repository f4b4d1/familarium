// Ein einfaches ZIP-Archiv ohne Zusatzpaket: für das Sicherungspaket in den Einstellungen.
// Bilder werden unverändert abgelegt (JPEG lässt sich nicht weiter packen), alles andere gepackt (Deflate).
// Dateinamen stehen in UTF-8, damit Umlaute in Windows richtig ankommen. Grenze: 4 GB je Archiv.

import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEintrag {
  /** Pfad im Archiv mit „/" als Trenner, z. B. `private/daten/stammbaum.json`. */
  name: string;
  inhalt: Buffer;
  geaendert: Date;
}

const UNGEPACKT = /\.(jpe?g|png|webp|gif|zip|gz)$/i;
const GRENZE = 0xffff_ffff;

function dosZeit(datum: Date): { zeit: number; tag: number } {
  const jahr = Math.max(1980, datum.getFullYear());
  return {
    zeit: (datum.getHours() << 11) | (datum.getMinutes() << 5) | Math.floor(datum.getSeconds() / 2),
    tag: ((jahr - 1980) << 9) | ((datum.getMonth() + 1) << 5) | datum.getDate(),
  };
}

export function erstelleZip(eintraege: ZipEintrag[]): Buffer {
  const teile: Buffer[] = [];
  const verzeichnis: Buffer[] = [];
  let versatz = 0;

  for (const eintrag of eintraege) {
    const name = Buffer.from(eintrag.name, 'utf8');
    const packen = !UNGEPACKT.test(eintrag.name);
    const daten = packen ? deflateRawSync(eintrag.inhalt, { level: 6 }) : eintrag.inhalt;
    const pruefsumme = crc32(eintrag.inhalt);
    const { zeit, tag } = dosZeit(eintrag.geaendert);
    if (eintrag.inhalt.length > GRENZE || versatz + daten.length > GRENZE) throw new Error('Das Sicherungspaket wäre größer als 4 GB.');

    const kopf = Buffer.alloc(30);
    kopf.writeUInt32LE(0x04034b50, 0);
    kopf.writeUInt16LE(20, 4); // nötige Version 2.0
    kopf.writeUInt16LE(0x0800, 6); // Bit 11: Name in UTF-8
    kopf.writeUInt16LE(packen ? 8 : 0, 8);
    kopf.writeUInt16LE(zeit, 10);
    kopf.writeUInt16LE(tag, 12);
    kopf.writeUInt32LE(pruefsumme, 14);
    kopf.writeUInt32LE(daten.length, 18);
    kopf.writeUInt32LE(eintrag.inhalt.length, 22);
    kopf.writeUInt16LE(name.length, 26);
    kopf.writeUInt16LE(0, 28);

    const zentral = Buffer.alloc(46);
    zentral.writeUInt32LE(0x02014b50, 0);
    zentral.writeUInt16LE(20, 4); // erstellt mit Version 2.0
    zentral.writeUInt16LE(20, 6);
    zentral.writeUInt16LE(0x0800, 8);
    zentral.writeUInt16LE(packen ? 8 : 0, 10);
    zentral.writeUInt16LE(zeit, 12);
    zentral.writeUInt16LE(tag, 14);
    zentral.writeUInt32LE(pruefsumme, 16);
    zentral.writeUInt32LE(daten.length, 20);
    zentral.writeUInt32LE(eintrag.inhalt.length, 24);
    zentral.writeUInt16LE(name.length, 28);
    // Felder 30–41 (Extra, Kommentar, Datenträger, Attribute) bleiben 0.
    zentral.writeUInt32LE(versatz, 42);

    teile.push(kopf, name, daten);
    verzeichnis.push(zentral, name);
    versatz += kopf.length + name.length + daten.length;
  }

  const verzeichnisLaenge = verzeichnis.reduce((summe, teil) => summe + teil.length, 0);
  if (eintraege.length > 0xffff || versatz + verzeichnisLaenge > GRENZE) throw new Error('Das Sicherungspaket ist zu groß.');
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0);
  ende.writeUInt16LE(eintraege.length, 8);
  ende.writeUInt16LE(eintraege.length, 10);
  ende.writeUInt32LE(verzeichnisLaenge, 12);
  ende.writeUInt32LE(versatz, 16);
  return Buffer.concat([...teile, ...verzeichnis, ende]);
}

/**
 * Sammelt alle Dateien unter `ordner` als Einträge, im Archiv unter `praefix/…`.
 * `auslassen` sind Pfade relativ zu `ordner` (mit „/"), deren Inhalt nicht mitkommt.
 */
export async function sammleDateien(ordner: string, praefix: string, auslassen: string[] = []): Promise<ZipEintrag[]> {
  const eintraege: ZipEintrag[] = [];
  const besuche = async (aktuell: string) => {
    const kinder = await readdir(aktuell, { withFileTypes: true });
    kinder.sort((a, b) => a.name.localeCompare(b.name));
    for (const kind of kinder) {
      const pfad = join(aktuell, kind.name);
      const relativ = relative(ordner, pfad).split(sep).join('/');
      if (auslassen.includes(relativ)) continue;
      if (kind.isDirectory()) await besuche(pfad);
      else if (kind.isFile()) {
        eintraege.push({ name: `${praefix}/${relativ}`, inhalt: await readFile(pfad), geaendert: (await stat(pfad)).mtime });
      }
    }
  };
  await besuche(ordner);
  return eintraege;
}
