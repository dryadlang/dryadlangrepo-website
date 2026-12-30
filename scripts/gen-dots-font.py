#!/usr/bin/env python3
"""Builds the site's dot font: public/fonts/dryad-dots-{regular,bold}.woff2

The header scene draws with Braille patterns (U+2800 to U+28FF), which pack a
2x4 grid of dots into every character cell. System fonts cannot be trusted
with that: their Braille glyphs are a different width from the site's
monospace face, leave gaps between cells, or are missing. So the site ships
its own. It holds nothing but those 256 patterns, and in it

  - every glyph is exactly as wide as a JetBrains Mono character (600/1000),
  - the dots sit on an even pitch that carries on across cell edges, so
    neighbouring characters join into one continuous dot matrix,
  - the four dot rows fill the em exactly, so rows of text at line-height 1
    join the same way.

Each pattern is a composite of one dot outline, which keeps the files small.
The bold face has heavier dots, for things that stand in front.

Run it only to change the dot geometry:

    uv run --with fonttools --with brotli python scripts/gen-dots-font.py
"""

from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNITS_PER_EM = 1000
ADVANCE = 600  # the advance of JetBrains Mono, which the rest of the site is set in
ASCENT = 800
DESCENT = -200

# Dot centres. Two columns half a cell apart, four rows a quarter of the em apart.
COLUMNS = (ADVANCE // 4, ADVANCE * 3 // 4)
ROWS = tuple(ASCENT - (2 * row + 1) * UNITS_PER_EM // 8 for row in range(4))

# Unicode numbers the dots 1-2-3-7 down the left column and 4-5-6-8 down the right.
# Bit n of the code point's low byte is dot n+1.
DOT_CELLS = ((0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (1, 2), (0, 3), (1, 3))

# Half-width and half-height of a dot, and how square its corners are (0 round, 1 square).
FACES = {
    "regular": {"weight": 400, "rx": 92, "ry": 84, "square": 0.0, "style": "Regular"},
    "bold": {"weight": 700, "rx": 128, "ry": 110, "square": 0.45, "style": "Bold"},
}


def dot_outline(rx: int, ry: int, square: float):
    """A dot centred on the origin: an ellipse, pulled toward a rectangle by `square`."""
    pen = TTGlyphPen(None)
    # Off-curve points of a quadratic superellipse: at the corners for a square, pulled in for a circle.
    k = 0.5858 + (1 - 0.5858) * square
    pen.moveTo((rx, 0))
    pen.qCurveTo((rx, ry * k), (rx * k, ry), (0, ry))
    pen.qCurveTo((-rx * k, ry), (-rx, ry * k), (-rx, 0))
    pen.qCurveTo((-rx, -ry * k), (-rx * k, -ry), (0, -ry))
    pen.qCurveTo((rx * k, -ry), (rx, -ry * k), (rx, 0))
    pen.closePath()
    return pen.glyph()


def empty_glyph():
    return TTGlyphPen(None).glyph()


def build(face: str, spec: dict, target: Path) -> None:
    names = [".notdef", "dot"] + [f"uni{0x2800 + bits:04X}" for bits in range(256)]
    glyphs = {".notdef": empty_glyph(), "dot": dot_outline(spec["rx"], spec["ry"], spec["square"])}
    for bits in range(256):
        pen = TTGlyphPen(names)
        for index, (column, row) in enumerate(DOT_CELLS):
            if bits & (1 << index):
                pen.addComponent("dot", (1, 0, 0, 1, COLUMNS[column], ROWS[row]))
        glyphs[f"uni{0x2800 + bits:04X}"] = pen.glyph()

    builder = FontBuilder(UNITS_PER_EM, isTTF=True)
    builder.setupGlyphOrder(names)
    builder.setupCharacterMap({0x2800 + bits: f"uni{0x2800 + bits:04X}" for bits in range(256)})
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics({name: (ADVANCE, 0) for name in names})
    builder.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT, lineGap=0)
    builder.setupNameTable({"familyName": "Dryad Dots", "styleName": spec["style"]})
    builder.setupOS2(
        version=4,
        sTypoAscender=ASCENT,
        sTypoDescender=DESCENT,
        sTypoLineGap=0,
        usWinAscent=ASCENT,
        usWinDescent=-DESCENT,
        usWeightClass=spec["weight"],
        fsSelection=0x80 | (0x20 if face == "bold" else 0x40),  # USE_TYPO_METRICS, plus bold or regular
    )
    builder.setupPost(isFixedPitch=1)
    font = builder.font
    font["head"].macStyle = 1 if face == "bold" else 0
    # A fixed date, so building twice gives the same bytes and a rebuild does not show up as a change.
    font["head"].created = font["head"].modified = 3_870_000_000
    font.recalcTimestamp = False
    font.flavor = "woff2"
    font.save(target)
    print(f"wrote {target} ({target.stat().st_size} bytes)")


def main() -> None:
    out = Path(__file__).resolve().parent.parent / "public" / "fonts"
    out.mkdir(parents=True, exist_ok=True)
    for face, spec in FACES.items():
        build(face, spec, out / f"dryad-dots-{face}.woff2")


if __name__ == "__main__":
    main()
