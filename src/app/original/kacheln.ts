// Welche Bildkacheln für den sichtbaren Ausschnitt geladen werden (wie bei Online-Karten).
// Die Kacheln erzeugt scripts/medien_vorbereiten.py: Stufe 0 = volle Auflösung, jede weitere halb so groß.

export interface KachelInfo {
  breite: number;
  hoehe: number;
  /** Kantenlänge einer Kachel in Pixeln ihrer Stufe. */
  kachel: number;
  stufen: number;
}

export interface Kachel {
  key: string;
  href: string;
  /** Lage und Größe in Pixeln des Originalfotos (Stufe 0). */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Stufe, deren Pixel mindestens so fein sind wie die Bildschirmpixel: bei Maßstab k (Bildschirmpixel je
 * Originalpixel) die gröbste Stufe mit 2^-stufe ≥ k.
 */
export function stufeFuer(info: KachelInfo, k: number): number {
  const stufe = Math.floor(-Math.log2(Math.max(k, 1e-6)));
  return Math.min(info.stufen - 1, Math.max(0, stufe));
}

/** Alle Kacheln einer Stufe, die den Ausschnitt (in Originalpixeln) berühren. */
export function kachelnImAusschnitt(
  info: KachelInfo,
  basis: string,
  stufe: number,
  ausschnitt: { left: number; top: number; right: number; bottom: number },
): Kachel[] {
  const groesse = info.kachel * 2 ** stufe;
  const spalten = Math.ceil(info.breite / groesse);
  const zeilen = Math.ceil(info.hoehe / groesse);
  const von = (wert: number, anzahl: number) => Math.min(anzahl - 1, Math.max(0, Math.floor(wert / groesse)));
  const result: Kachel[] = [];
  for (let zeile = von(ausschnitt.top, zeilen); zeile <= von(ausschnitt.bottom, zeilen); zeile++) {
    for (let spalte = von(ausschnitt.left, spalten); spalte <= von(ausschnitt.right, spalten); spalte++) {
      result.push({
        key: `${stufe}/${spalte}_${zeile}`,
        href: `${basis}/${stufe}/${spalte}_${zeile}.jpg`,
        x: spalte * groesse,
        y: zeile * groesse,
        width: Math.min(groesse, info.breite - spalte * groesse),
        height: Math.min(groesse, info.hoehe - zeile * groesse),
      });
    }
  }
  return result;
}
