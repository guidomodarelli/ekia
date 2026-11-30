"""Generates Reloop's brand from a single place: light and dark logos, the symbol alone, the app icon and the PNGs.

The word is drawn with Shrikhand (Reloop's title typeface) converted to outlines, so it looks the same on GitHub, in an
<img> or on a computer without the font. The symbol is an ∞ made of true circle arcs: the dark half is the person, the
violet half is the AI, and the violet one goes over at the crossing with a gap that keeps the loop readable.

Usage (with the kit's Python, which already has fonttools, uharfbuzz and Pillow; see brand/requirements.txt):
    python brand/generate_logos.py
"""
import math
import sys
import os

import uharfbuzz as harfbuzz
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw

for _stream in (sys.stdout, sys.stderr):   # the Windows console is not always UTF-8
    _stream.reconfigure(encoding="utf-8", errors="replace")

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_FILE = os.path.join(ROOT_DIR, "fonts", "Shrikhand-Regular.ttf")
BRAND_OUTPUT_DIR = os.path.join(ROOT_DIR, "brand")
APP_OUTPUT_DIR = os.path.join(ROOT_DIR, "reloop", "web", "public")   # Reloop's static files (Vite copies them as is into reloop/dist)

# ---- identity (the same inks as ekia) ----
INK = "#151412"
PAPER = "#f7f5f0"
VIOLET = "#8574ed"

# ---- word ----
BLACK_WORD_PART, VIOLET_WORD_PART = "re", "loop"   # «loop» in violet: the part the symbol draws
WEIGHT = None                     # Shrikhand has a single weight; with a variable font, put the number here (for example 600)
SIZE = 64
LETTER_SPACING = 0                   # between letters, in SVG units (like letter-spacing)
SYMBOL_STROKE = 10              # the ∞ follows Shrikhand's weight: its «l» is ~12 wide at this size

# ---- symbol: an ∞ of two circular lobes that cross in the center ----
RADIUS = 21
CENTER_Y = 52
LEFT_LOBE_X, RIGHT_LOBE_X = 44, 102
CENTER_X = (LEFT_LOBE_X + RIGHT_LOBE_X) / 2
KAPPA = 0.5523                  # how far the control points go so that a Bézier curve is a quarter circle
CROSSING_GAP = 0.55         # the gap at the crossing, in stroke widths on each side
SYMBOL_WORD_GAP = 0.30   # in ems of the word
MARGIN = 6


def quarter_circle(start_point, end_point, center):
    """Control points of a quarter circle from `start_point` to `end_point` around `center`."""
    # The tangent at each end is perpendicular to its radius: the control point goes in the direction of the other end's radius.
    (x0, y0), (x1, y1), (cx, cy) = start_point, end_point, center
    start_control = (x0 + KAPPA * (x1 - cx), y0 + KAPPA * (y1 - cy))
    end_control = (x1 + KAPPA * (x0 - cx), y1 + KAPPA * (y0 - cy))
    return start_control, end_control, (x1, y1)


def lobe(center_x, bottom_to_top, on_the_left):
    """Half circle (two quarters) joining the bottom and top points of a lobe."""
    bottom, top = (center_x, CENTER_Y + RADIUS), (center_x, CENTER_Y - RADIUS)
    side = (center_x - RADIUS if on_the_left else center_x + RADIUS, CENTER_Y)
    start, end = (bottom, top) if bottom_to_top else (top, bottom)
    center = (center_x, CENTER_Y)
    return [quarter_circle(start, side, center), quarter_circle(side, end, center)]


def diagonal(from_top_x, to_bottom_x):
    """The S that crosses the center: it leaves the top of one lobe horizontally and reaches the bottom of the other horizontally."""
    direction = 1 if to_bottom_x > from_top_x else -1
    top, bottom = (from_top_x, CENTER_Y - RADIUS), (to_bottom_x, CENTER_Y + RADIUS)
    center = (CENTER_X, CENTER_Y)
    handle = RADIUS * 0.62
    slope = (9 * direction, 8)   # the direction at the crossing: about 42°
    scale = 1.0
    middle_a = (center[0] - slope[0] * scale, center[1] - slope[1] * scale)
    middle_b = (center[0] + slope[0] * scale, center[1] + slope[1] * scale)
    return [((top[0] + handle * direction, top[1]), middle_a, center), (middle_b, (bottom[0] - handle * direction, bottom[1]), bottom)]


def symbol_strokes():
    """Returns (start, curves) of the dark half and the violet half."""
    left, right = LEFT_LOBE_X, RIGHT_LOBE_X
    dark_half = ((left, CENTER_Y + RADIUS), lobe(left, True, True) + diagonal(left, right))
    violet = ((right, CENTER_Y + RADIUS), lobe(right, True, False) + diagonal(right, left))
    return dark_half, violet


def bezier_point(p0, p1, p2, p3, t):
    u = 1 - t
    return tuple(u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3))


def split_bezier(p0, p1, p2, p3, t):
    """De Casteljau: the two halves of a cubic split at t."""
    mix = lambda a, b: tuple(x + (y - x) * t for x, y in zip(a, b))
    a, b, c = mix(p0, p1), mix(p1, p2), mix(p2, p3)
    d, e = mix(a, b), mix(b, c)
    f = mix(d, e)
    return (p0, a, d, f), (f, e, c, p3)


def crossing_segment(violet):
    """The part of the violet diagonal that goes through the center: the dark half is cut there."""
    start, curves = violet
    points = [start] + [point for curve in curves for point in curve]
    segments = [tuple(points[i * 3:i * 3 + 4]) for i in range(len(curves))]
    incoming, outgoing = segments[2], segments[3]   # the diagonal's two segments, which meet in the center
    _, incoming_end = split_bezier(*incoming, 0.45)
    outgoing_start, _ = split_bezier(*outgoing, 0.55)
    return incoming_end, outgoing_start


def word_outlines():
    """The word as outlines, with the font's kerning. Returns (black path, violet path, metrics).

    The metrics come from the letters' real outline (not their advance width): a slanted typeface like Shrikhand
    goes past its box, and with the advance the logo would be cropped.
    """
    from fontTools.pens.boundsPen import BoundsPen
    font = TTFont(FONT_FILE)
    if WEIGHT is not None and "fvar" in font:
        from fontTools.varLib.instancer import instantiateVariableFont
        font = instantiateVariableFont(font, {"wght": WEIGHT})
    scale = SIZE / font["head"].unitsPerEm
    hb_font = harfbuzz.Font(harfbuzz.Face(harfbuzz.Blob.from_file_path(FONT_FILE)))
    if WEIGHT is not None and "fvar" in font:
        hb_font.set_variations({"wght": WEIGHT})
    buffer = harfbuzz.Buffer()
    buffer.add_str(BLACK_WORD_PART + VIOLET_WORD_PART)
    buffer.guess_segment_properties()
    harfbuzz.shape(hb_font, buffer, {"kern": True, "liga": False})
    glyph_names, glyphs = font.getGlyphOrder(), font.getGlyphSet()
    bounds_pen = BoundsPen(glyphs)
    x = 0.0
    paths = {"black": "", "violet": ""}
    for index, (info, position) in enumerate(zip(buffer.glyph_infos, buffer.glyph_positions)):
        placement = (scale, 0, 0, -scale, x + position.x_offset * scale, 0)
        pen = SVGPathPen(glyphs, ntos=lambda number: f"{number:.2f}".rstrip("0").rstrip("."))
        glyphs[glyph_names[info.codepoint]].draw(TransformPen(pen, placement))
        glyphs[glyph_names[info.codepoint]].draw(TransformPen(bounds_pen, placement))
        paths["black" if index < len(BLACK_WORD_PART) else "violet"] += pen.getCommands()
        x += position.x_advance * scale + LETTER_SPACING
    left, top, right, bottom = bounds_pen.bounds
    metrics = {"x_height": font["OS/2"].sxHeight * scale, "left": left, "right": right,
               "top": top, "bottom": bottom, "stroke": SYMBOL_STROKE}
    return paths["black"], paths["violet"], metrics


def path_data(start, curves):
    text = f"M{start[0]:g} {start[1]:g}"
    for c1, c2, end in curves:
        text += " C" + " ".join(f"{value:.2f}".rstrip("0").rstrip(".") for point in (c1, c2, end) for value in point)
    return text


def symbol_svg(dark_color, stroke, prefix):
    """The ∞ as an SVG group. `dark_color` is the color of the person's half; the gap at the crossing is a mask."""
    dark_half, violet_half = symbol_strokes()
    incoming, outgoing = crossing_segment(violet_half)
    cut = f"M{incoming[0][0]:.2f} {incoming[0][1]:.2f} C" + " ".join(f"{v:.2f}" for p in incoming[1:] for v in p) + " C" + " ".join(f"{v:.2f}" for p in outgoing[1:] for v in p)
    cut_width = stroke * (1 + 2 * CROSSING_GAP)
    arrow = " ".join(f"{'M' if i == 0 else 'L'}{x:.2f} {y:.2f}" for i, (x, y) in enumerate(arrow_points(stroke)))
    return (f'<mask id="{prefix}-cruce" maskUnits="userSpaceOnUse"><rect x="0" y="0" width="200" height="120" fill="#fff"/>'
            f'<path d="{cut}" fill="none" stroke="#000" stroke-width="{cut_width:.2f}"/></mask>'
            f'<g fill="none" stroke-width="{stroke:.2f}" stroke-linecap="round" stroke-linejoin="round">'
            f'<path d="{path_data(*dark_half)}" stroke="{dark_color}" mask="url(#{prefix}-cruce)"/>'
            f'<path d="{path_data(*violet_half)}" stroke="{VIOLET}"/>'
            f'<path d="{arrow}" stroke="{VIOLET}"/></g>')


def arrow_points(stroke):
    """The arrow goes on the right side of the violet lobe, pointing down: that is the direction of the turn and there it
    crosses no other stroke (at the top, the lower arm overlapped the diagonal that reaches the top)."""
    tip_x, tip_y = RIGHT_LOBE_X + RADIUS, CENTER_Y + stroke * 0.45
    arm = stroke * 1.0
    return [(tip_x - arm, tip_y - arm), (tip_x, tip_y), (tip_x + arm, tip_y - arm)]


def symbol_box(stroke):
    half = stroke / 2
    return (LEFT_LOBE_X - RADIUS - half, CENTER_Y - RADIUS - half,
            RIGHT_LOBE_X + RADIUS + stroke * 1.0 + half, CENTER_Y + RADIUS + half)


def logo_svg(dark_color, black, violet, metrics, width_px=None):
    stroke = metrics["stroke"]
    x0, y0, x1, y1 = symbol_box(stroke)
    base = CENTER_Y + metrics["x_height"] / 2          # the middle of the word's x-height sits at the crossing's height
    word_start = x1 + SYMBOL_WORD_GAP * SIZE - metrics["left"]
    top = min(y0, base + metrics["top"])
    right = word_start + metrics["right"]
    bottom = max(y1, base + metrics["bottom"])
    box = (x0 - MARGIN, top - MARGIN, right - x0 + 2 * MARGIN, bottom - top + 2 * MARGIN)
    # width and height together: with only the width, an SVG embedded in a page is 150 px tall and gets cropped at the bottom
    size_attributes = f' width="{width_px}" height="{width_px * box[3] / box[2]:.0f}"' if width_px else ""
    prefix = "reloop-claro" if dark_color == INK else "reloop-oscuro"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box[0]:.1f} {box[1]:.1f} {box[2]:.1f} {box[3]:.1f}"{size_attributes} role="img" aria-label="reloop">'
            f"<title>reloop</title>{symbol_svg(dark_color, stroke, prefix)}"
            f'<g transform="translate({word_start:.2f} {base:.2f})"><path fill="{dark_color}" d="{black}"/><path fill="{VIOLET}" d="{violet}"/></g></svg>\n')


def symbol_only_svg(dark_color, stroke):
    x0, y0, x1, y1 = symbol_box(stroke)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0 - MARGIN:.1f} {y0 - MARGIN:.1f} {x1 - x0 + 2 * MARGIN:.1f} {y1 - y0 + 2 * MARGIN:.1f}" role="img" aria-label="reloop">'
            f"<title>reloop</title>{symbol_svg(dark_color, stroke, 'reloop-simbolo')}</svg>\n")


def icon_svg(stroke):
    """App icon: the symbol in paper and violet over the ink, centered in a rounded square."""
    x0, y0, x1, y1 = symbol_box(stroke)
    side_length = 512
    scale = side_length * 0.70 / (x1 - x0)
    dx = side_length / 2 - (x0 + x1) / 2 * scale
    dy = side_length / 2 - (CENTER_Y) * scale
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="{INK}"/>'
            f'<g transform="translate({dx:.2f} {dy:.2f}) scale({scale:.4f})">{symbol_svg(PAPER, stroke * 1.15, "reloop-icono")}</g></svg>\n')


def icon_png(stroke, side_length, rounded, path, fill_ratio=0.70):
    """The same icon as PNG (iOS and Android do not use SVG for the home screen). It is drawn 4 times larger and scaled down."""
    large_size = side_length * 4
    image = Image.new("RGBA", (large_size, large_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    background = tuple(int(INK[i:i + 2], 16) for i in (1, 3, 5))
    if rounded:
        draw.rounded_rectangle((0, 0, large_size - 1, large_size - 1), radius=large_size * 112 // 512, fill=background)
    else:
        draw.rectangle((0, 0, large_size, large_size), fill=background)
    x0, y0, x1, y1 = symbol_box(stroke)
    scale = large_size * fill_ratio / (x1 - x0)
    to_pixel = lambda point: ((point[0] - (x0 + x1) / 2) * scale + large_size / 2, (point[1] - CENTER_Y) * scale + large_size / 2)
    thickness = stroke * 1.15 * scale

    def line(points, color, line_width, round_caps=True):
        draw.line(points, fill=color, width=int(line_width), joint="curve")
        if round_caps:
            for x, y in (points[0], points[-1]):
                draw.ellipse((x - line_width / 2, y - line_width / 2, x + line_width / 2, y + line_width / 2), fill=color)

    def sample(start, curves):
        points, current = [to_pixel(start)], start
        for c1, c2, end in curves:
            points += [to_pixel(bezier_point(current, c1, c2, end, t / 40)) for t in range(1, 41)]
            current = end
        return points

    dark_half, violet_half = symbol_strokes()
    paper = tuple(int(PAPER[i:i + 2], 16) for i in (1, 3, 5))
    violet = tuple(int(VIOLET[i:i + 2], 16) for i in (1, 3, 5))
    line(sample(*dark_half), paper, thickness)
    incoming, outgoing = crossing_segment(violet_half)
    cut = sample(incoming[0], [incoming[1:], outgoing[1:]])
    line(cut, background, thickness * (1 + 2 * CROSSING_GAP), round_caps=False)
    line(sample(*violet_half), violet, thickness)
    line([to_pixel(point) for point in arrow_points(stroke)], violet, thickness)
    image.resize((side_length, side_length), Image.LANCZOS).save(path, optimize=True)


def write_file(path, content):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(content)
    print(f"  ✔ {os.path.relpath(path, ROOT_DIR)} ({len(content.encode()) / 1024:.1f} KB)")


def main():
    black, violet, metrics = word_outlines()
    stroke = metrics["stroke"]
    print(f"{os.path.basename(FONT_FILE)} a {SIZE}: trazo {stroke:.1f}, x {metrics['x_height']:.1f}, palabra {metrics['right'] - metrics['left']:.1f}")
    write_file(os.path.join(BRAND_OUTPUT_DIR, "reloop-logo-light.svg"), logo_svg(INK, black, violet, metrics, width_px=360))
    write_file(os.path.join(BRAND_OUTPUT_DIR, "reloop-logo-dark.svg"), logo_svg(PAPER, black, violet, metrics, width_px=360))
    write_file(os.path.join(BRAND_OUTPUT_DIR, "reloop-simbolo.svg"), symbol_only_svg(INK, stroke))
    write_file(os.path.join(APP_OUTPUT_DIR, "logo.svg"), logo_svg(INK, black, violet, metrics))
    write_file(os.path.join(APP_OUTPUT_DIR, "icon.svg"), icon_svg(stroke))
    for side_length, rounded, name, fill_ratio in ((180, False, "lite-180.png", 0.70), (192, True, "lite-192.png", 0.70), (512, False, "lite-512.png", 0.60)):
        icon_png(stroke, side_length, rounded, os.path.join(APP_OUTPUT_DIR, name), fill_ratio)   # the 512 one is «maskable»: the drawing fits in the safe zone
        print(f"  ✔ reloop/web/public/{name}")


if __name__ == "__main__":
    main()
