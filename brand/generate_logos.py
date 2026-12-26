"""Regenera los SVG y PNG de Reloop con «python brand/generate_logos.py».

El logo horizontal y el ícono compacto tienen dibujos propios de la R. Sus
perforaciones y el botón de reproducción dejan pasar el fondo en ambos casos.
"""

from pathlib import Path

from resvg_py import svg_to_bytes

BRAND_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BRAND_DIR.parent / "reloop" / "web" / "public"
BLACK = "#000000"
WHITE = "#ffffff"
ORANGE = "#ff3500"

# Contornos del logo horizontal «En movimiento». Las dos oes comparten molde.
FILM_INITIAL = (
    "M303 149H605C698 149 753 226 753 297C753 357 710 408 653 437"
    "L746 555Q753 565 739 565H598Q590 565 586 558L513 457"
    "Q501 444 495 461L460 555Q456 565 447 565H255Q242 565 248 550"
    "L285 463Q325 383 408 383H457Q466 383 466 374V250Q466 241 457 241"
    "H267Q254 241 260 228L290 157Q293 149 303 149Z"
    "M553 264Q553 248 570 255L652 300Q667 309 652 318L569 367Q553 375 553 358Z"
)
UPPER_HOLE = "h22q8 0 5 8l-9 22q-2 6-9 6h-22q-8 0-5-8l9-22q2-6 9-6Z"
LOWER_HOLE = "h20q8 0 5 8l-9 24q-2 6-9 6h-20q-8 0-5-8l9-24q2-6 9-6Z"
PERFORATIONS = "".join(f"M{x} 174{UPPER_HOLE}" for x in (317, 395, 472, 549))
PERFORATIONS += "".join(f"M{x} 495{LOWER_HOLE}" for x in (302, 366, 430))

LETTER_E = (
    "M824 420C821 463 882 457 915 440Q933 432 958 441Q982 448 966 472"
    "C939 511 889 529 844 529C775 529 735 491 735 429"
    "C735 347 810 270 900 270C981 270 1022 324 997 404Q994 420 974 420Z"
    "M841 368H920C920 329 863 332 841 368Z"
)
LETTER_L = "M1090 193H1154Q1168 193 1163 207L1063 512Q1059 524 1046 524H984Q970 524 975 510L1074 206Q1078 193 1090 193Z"
LETTER_O = (
    "M1275 270C1347 270 1386 310 1386 365C1386 450 1312 529 1218 529"
    "C1149 529 1110 489 1110 433C1110 346 1189 270 1275 270Z"
    "M1268 349C1229 349 1198 389 1198 423C1198 440 1209 449 1226 449"
    "C1265 449 1296 406 1296 376C1296 359 1286 349 1268 349Z"
)
LETTER_P = (
    "M1726 275H1776Q1789 275 1787 293C1810 276 1827 270 1852 270"
    "C1909 270 1942 312 1942 368C1942 450 1871 529 1794 529"
    "Q1751 529 1727 504L1698 591Q1694 604 1681 604H1619Q1604 604 1608 591"
    "L1707 289Q1711 275 1726 275Z"
    "M1821 349C1785 349 1753 387 1753 420C1753 440 1764 449 1781 449"
    "C1818 449 1850 411 1850 377Q1850 349 1821 349Z"
)

# La R del ícono B1 tiene una pata más recta y perforaciones más compactas.
ICON_SYMBOL = (
    "M55 39H143C193 39 212 110 159 134L192 179H144L117 138H111"
    "L104 171Q103 175 99 175H41Q36 175 38 170L48 141Q58 115 84 115H103V69"
    "H46Q42 69 44 65L51 43Q52 39 55 39Z"
    "M130 77Q130 71 136 74L160 88Q165 91 160 95L136 109Q130 113 130 107Z"
    + "".join(f"M{x} 47h6q2 0 2 2l-1 7q-1 3-3 3h-6q-2 0-2-2l1-7q1-3 3-3Z" for x in (60, 83, 105, 127))
    + "".join(f"M{x} 151h6q2 0 2 2l-2 9q-1 3-3 3h-6q-2 0-2-2l2-9q1-3 3-3Z" for x in (53, 73, 92))
)
ICON_SIDE = 230
ICON_CORNER_RADIUS = 54
MASKABLE_SCALE = 0.9  # La R completa entra en el círculo seguro del 80 % del lado.
LOGO_WIDTH, LOGO_HEIGHT = 1728, 480
README_WIDTH = 360


def svg(view_box, content, size=""):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}"{size} role="img" aria-label="Reloop" fill-rule="evenodd">\n'
        f'<title>Reloop</title>\n{content}\n</svg>\n'
    )


def logo_svg(color, width=None):
    """GitHub necesita las dos dimensiones para reservar la altura del logo."""
    size = f' width="{width}" height="{width * LOGO_HEIGHT // LOGO_WIDTH}"' if width else ""
    return svg(
        f"230 137 {LOGO_WIDTH} {LOGO_HEIGHT}",
        f'<path fill="{ORANGE}" d="{FILM_INITIAL}{PERFORATIONS}"/>\n'
        f'<g fill="{color}">\n'
        f'<path d="{LETTER_E}"/>\n<path d="{LETTER_L}"/>\n'
        f'<path d="{LETTER_O}"/>\n<path transform="translate(275)" d="{LETTER_O}"/>\n'
        f'<path d="{LETTER_P}"/>\n</g>',
        size,
    )


def icon_svg(*, rounded, scale=1):
    """iOS y Android aplican su propia máscara a los íconos cuadrados."""
    offset = ICON_SIDE * (1 - scale) / 2
    radius = ICON_CORNER_RADIUS if rounded else 0
    return svg(
        f"0 0 {ICON_SIDE} {ICON_SIDE}",
        f'<rect width="{ICON_SIDE}" height="{ICON_SIDE}" rx="{radius}" fill="{BLACK}"/>\n'
        f'<path fill="{ORANGE}" transform="translate({offset:g} {offset:g}) scale({scale})" d="{ICON_SYMBOL}"/>',
    )


def main():
    symbol = svg("35 36 160 146", f'<path fill="{ORANGE}" d="{ICON_SYMBOL}"/>')
    rounded_icon = icon_svg(rounded=True)
    for path, content in (
        (BRAND_DIR / "reloop-logo-light.svg", logo_svg(BLACK, README_WIDTH)),
        (BRAND_DIR / "reloop-logo-dark.svg", logo_svg(WHITE, README_WIDTH)),
        (BRAND_DIR / "reloop-simbolo.svg", symbol),
        (PUBLIC_DIR / "logo.svg", logo_svg(BLACK)),
        (PUBLIC_DIR / "icon.svg", rounded_icon),
    ):
        path.write_text(content, encoding="utf-8", newline="\n")

    for side, source in (
        (180, icon_svg(rounded=False)),
        (192, rounded_icon),
        (512, icon_svg(rounded=False, scale=MASKABLE_SCALE)),
    ):
        png = svg_to_bytes(svg_string=source, width=side, height=side)
        (PUBLIC_DIR / f"reloop-{side}.png").write_bytes(png)


if __name__ == "__main__":
    main()
