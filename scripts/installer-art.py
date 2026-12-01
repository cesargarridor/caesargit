#!/usr/bin/env python3
"""Genera las imágenes del instalador de Windows (NSIS) con la cobaya de CaesarGit.

    python scripts/installer-art.py

Escribe src-tauri/installer/header.bmp (150x57) y sidebar.bmp (164x314): BMP de 24 bits sin alfa, que es lo que exige NSIS.
Colores del tema por defecto («GitKraken Dark»): fondo #22252B, acento #4D88FF.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
COBAYA = ROOT / "src" / "assets" / "animals" / "cobaya-caesargit.png"
OUT = ROOT / "src-tauri" / "installer"
BG, PANEL, ACCENT, TEXT, MUTED = "#22252B", "#2D3139", "#4D88FF", "#F0F2F5", "#9AA3B2"


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    for name in ("segoeuib.ttf" if bold else "segoeui.ttf", "arialbd.ttf" if bold else "arial.ttf", "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def cobaya(px: int) -> Image.Image:
    # arte pixelado: se amplía sin suavizar para que no se vea borroso
    return Image.open(COBAYA).convert("RGBA").resize((px, px), Image.NEAREST)


def paste_on(base: Image.Image, art: Image.Image, xy: tuple[int, int]) -> None:
    base.paste(art, xy, art)  # el alfa de la cobaya se mezcla con el fondo (el BMP final no lleva alfa)


def header() -> Image.Image:
    im = Image.new("RGB", (150, 57), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 55, 149, 56], fill=ACCENT)
    paste_on(im, cobaya(44), (100, 6))
    d.text((8, 11), "CaesarGit", font=font(17, True), fill=TEXT)
    d.text((8, 33), "Actualizando…", font=font(11), fill=MUTED)
    return im


def sidebar() -> Image.Image:
    im = Image.new("RGB", (164, 314), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 163, 135], fill=PANEL)
    d.rectangle([0, 136, 163, 138], fill=ACCENT)
    paste_on(im, cobaya(128), (18, 4))
    d.text((82, 166), "CaesarGit", font=font(20, True), fill=TEXT, anchor="mm")
    d.text((82, 192), "Cliente de Git", font=font(11), fill=MUTED, anchor="mm")
    return im


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    header().save(OUT / "header.bmp", format="BMP")
    sidebar().save(OUT / "sidebar.bmp", format="BMP")
    print("Escrito:", OUT / "header.bmp", OUT / "sidebar.bmp")
