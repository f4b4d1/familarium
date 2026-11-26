"""Verkleinerte Bilder für die App erzeugen (`npm run medien`).

Die Originalfotos in private/medien/ sind sehr groß (bis 200 Megapixel). Der Server liefert sie deshalb
nie direkt aus, sondern nur Ableitungen aus private/medien/abgeleitet/:

- wappen-klein.jpg: Wappen für die Kopfzeile (Höhe 160 Pixel).

Vorhandene Ableitungen werden nur neu erzeugt, wenn das Original jünger ist.
"""

from pathlib import Path

from PIL import Image, ImageOps

# Die Fotos sind absichtlich so groß; die Schutzgrenze von Pillow gilt hier nicht.
Image.MAX_IMAGE_PIXELS = None

WURZEL = Path(__file__).resolve().parent.parent
MEDIEN = WURZEL / "private" / "medien"
ZIEL = MEDIEN / "abgeleitet"


def veraltet(quelle: Path, ziel: Path) -> bool:
    return not ziel.exists() or ziel.stat().st_mtime < quelle.stat().st_mtime


def verkleinere(quelle: Path, ziel: Path, hoehe: int) -> None:
    if not quelle.exists():
        print(f"fehlt: {quelle.name}")
        return
    if not veraltet(quelle, ziel):
        print(f"aktuell: {ziel.name}")
        return
    with Image.open(quelle) as bild:
        bild.draft("RGB", (hoehe * 4, hoehe * 4))  # JPEG gleich verkleinert einlesen, spart Speicher
        bild = ImageOps.exif_transpose(bild).convert("RGB")
        bild.thumbnail((hoehe * 4, hoehe), Image.Resampling.LANCZOS)
        bild.save(ziel, "JPEG", quality=88)
    print(f"erzeugt: {ziel.name}")


def main() -> None:
    ZIEL.mkdir(parents=True, exist_ok=True)
    verkleinere(MEDIEN / "wappen.jpg", ZIEL / "wappen-klein.jpg", 160)


if __name__ == "__main__":
    main()
