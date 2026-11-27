"""Verkleinerte Bilder für die App erzeugen (`npm run medien`).

Die Originalfotos in private/medien/ sind sehr groß (bis 200 Megapixel). Der Server liefert sie deshalb
nie direkt aus, sondern nur Ableitungen aus private/medien/abgeleitet/:

- wappen-klein.jpg: Wappen für die Kopfzeile (Höhe 160 Pixel).
- familarium.ico: Wappen als Symbol für die Desktop-Verknüpfung (Einstellungen).
- kacheln/<Bildname>/: das Foto jedes Originals (Stamm → Quelle → Medium) als Kacheln in mehreren Zoomstufen,
  wie bei Online-Karten. Stufe 0 ist die volle Auflösung, jede weitere halb so groß, bis das ganze Bild in eine
  Kachel passt. Dazu info.json mit Breite, Höhe, Kachelgröße und Zahl der Stufen.

Vorhandene Ableitungen werden nur neu erzeugt, wenn das Original jünger ist.
"""

import json
import shutil
from pathlib import Path

from PIL import Image, ImageOps

# Die Fotos sind absichtlich so groß; die Schutzgrenze von Pillow gilt hier nicht.
Image.MAX_IMAGE_PIXELS = None

WURZEL = Path(__file__).resolve().parent.parent
MEDIEN = WURZEL / "private" / "medien"
ZIEL = MEDIEN / "abgeleitet"
DATEN = WURZEL / "private" / "daten" / "stammbaum.json"
KACHEL = 512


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


def symbol(quelle: Path, ziel: Path) -> None:
    """Wappen quadratisch mit durchsichtigem Rand als Windows-Symbol in mehreren Größen."""
    if not quelle.exists():
        print(f"fehlt: {quelle.name}")
        return
    if not veraltet(quelle, ziel):
        print(f"aktuell: {ziel.name}")
        return
    with Image.open(quelle) as bild:
        bild.draft("RGB", (1024, 1024))
        bild = ImageOps.exif_transpose(bild).convert("RGBA")
        bild.thumbnail((256, 256), Image.Resampling.LANCZOS)
        quadrat = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
        quadrat.paste(bild, ((256 - bild.width) // 2, (256 - bild.height) // 2))
        quadrat.save(ziel, "ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print(f"erzeugt: {ziel.name}")


def kachle(quelle: Path) -> None:
    ordner = ZIEL / "kacheln" / quelle.stem
    info = ordner / "info.json"
    if not quelle.exists():
        print(f"fehlt: {quelle.name}")
        return
    if not veraltet(quelle, info):
        print(f"aktuell: Kacheln {quelle.stem}")
        return
    if ordner.exists():
        shutil.rmtree(ordner)
    with Image.open(quelle) as roh:
        bild = ImageOps.exif_transpose(roh).convert("RGB")
    breite, hoehe = bild.size
    stufe = 0
    while True:
        ziel = ordner / str(stufe)
        ziel.mkdir(parents=True)
        w, h = bild.size
        for zeile in range((h + KACHEL - 1) // KACHEL):
            for spalte in range((w + KACHEL - 1) // KACHEL):
                kachel = bild.crop((spalte * KACHEL, zeile * KACHEL, min(w, (spalte + 1) * KACHEL), min(h, (zeile + 1) * KACHEL)))
                kachel.save(ziel / f"{spalte}_{zeile}.jpg", "JPEG", quality=82)
        print(f"Kacheln {quelle.stem}: Stufe {stufe} ({w} x {h})")
        if w <= KACHEL and h <= KACHEL:
            break
        bild = bild.reduce(2)
        stufe += 1
    # info.json zuletzt schreiben: Fehlt sie, gilt die Kachelung als unvollständig und wird neu gemacht.
    info.write_text(json.dumps({"breite": breite, "hoehe": hoehe, "kachel": KACHEL, "stufen": stufe + 1}), encoding="utf-8")


def originale() -> list[Path]:
    """Fotos der Originale laut Datenbestand (Stamm → Quelle → Medium)."""
    daten = json.loads(DATEN.read_text(encoding="utf-8"))
    quellen = {quelle["id"]: quelle for quelle in daten["sources"]}
    medien = {medium["id"]: medium for medium in daten["media"]}
    dateien = []
    for stamm in daten["lineages"]:
        quelle = quellen.get(stamm.get("originalSourceId", ""))
        medium = medien.get(quelle.get("mediaId", "")) if quelle else None
        if medium:
            dateien.append(MEDIEN / medium["file"])
    return dateien


def main() -> None:
    ZIEL.mkdir(parents=True, exist_ok=True)
    verkleinere(MEDIEN / "wappen.jpg", ZIEL / "wappen-klein.jpg", 160)
    symbol(MEDIEN / "wappen.jpg", ZIEL / "familarium.ico")
    for datei in originale():
        kachle(datei)


if __name__ == "__main__":
    main()
