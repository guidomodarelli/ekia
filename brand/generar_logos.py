"""Genera la marca de Felia desde un solo lugar: logos claro y oscuro, el símbolo solo, el ícono de la app y los PNG.

La palabra se dibuja con Shrikhand (la letra de los títulos de Felia) pasada a curvas, así se ve igual en GitHub, en una
<img> o en una compu sin la fuente. El símbolo es un ∞ hecho con arcos de círculo de verdad: la mitad oscura es la persona, la
violeta es la IA, y la violeta pasa por arriba en el cruce con un corte que deja leer el lazo.

Uso (con el Python del kit, que ya tiene fonttools, uharfbuzz y Pillow; ver brand/requirements.txt):
    python brand/generar_logos.py
"""
import math
import sys
import os

import uharfbuzz as harfbuzz
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw

for _salida in (sys.stdout, sys.stderr):   # la consola de Windows no siempre es UTF-8
    _salida.reconfigure(encoding="utf-8", errors="replace")

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FUENTE = os.path.join(RAIZ, "fuentes", "Shrikhand-Regular.ttf")
SALIDA_MARCA = os.path.join(RAIZ, "brand")
SALIDA_APP = os.path.join(RAIZ, "felia", "web", "public")   # lo estático de Felia (Vite lo copia tal cual a felia/dist)

# ---- identidad (las mismas tintas que ekia) ----
TINTA = "#151412"
PAPEL = "#f7f5f0"
VIOLETA = "#8574ed"

# ---- palabra ----
PALABRA_NEGRA, PALABRA_VIOLETA = "fel", "ia"
PESO = None                     # Shrikhand tiene un solo peso; con una fuente variable va el número (por ejemplo 600)
TAMANO = 64
ESPACIADO = 0                   # entre letras, en unidades del SVG (como letter-spacing)
TRAZO_SIMBOLO = 10              # el ∞ acompaña el grosor de Shrikhand: su «l» mide ~12 a este tamaño

# ---- símbolo: un ∞ de dos lóbulos circulares que se cruzan en el centro ----
RADIO = 21
CENTRO_Y = 52
LOBULO_IZQUIERDO_X, LOBULO_DERECHO_X = 44, 102
CENTRO_X = (LOBULO_IZQUIERDO_X + LOBULO_DERECHO_X) / 2
KAPPA = 0.5523                  # cuánto se alejan los controles para que una curva Bézier sea un cuarto de círculo
SEPARACION_CRUCE = 0.55         # el corte del cruce, en anchos de trazo de cada lado
AIRE_ENTRE_SIMBOLO_Y_PALABRA = 0.30   # en em de la palabra
MARGEN = 6


def cuarto_de_circulo(desde, hasta, centro):
    """Controles de un cuarto de círculo de `desde` a `hasta` alrededor de `centro`."""
    # La tangente en cada punta es perpendicular a su radio: el control sale en la dirección del radio de la otra punta.
    (x0, y0), (x1, y1), (cx, cy) = desde, hasta, centro
    control_desde = (x0 + KAPPA * (x1 - cx), y0 + KAPPA * (y1 - cy))
    control_hasta = (x1 + KAPPA * (x0 - cx), y1 + KAPPA * (y0 - cy))
    return control_desde, control_hasta, (x1, y1)


def lobulo(centro_x, de_abajo_a_arriba, por_la_izquierda):
    """Medio círculo (dos cuartos) que une el punto de abajo y el de arriba de un lóbulo."""
    abajo, arriba = (centro_x, CENTRO_Y + RADIO), (centro_x, CENTRO_Y - RADIO)
    costado = (centro_x - RADIO if por_la_izquierda else centro_x + RADIO, CENTRO_Y)
    inicio, fin = (abajo, arriba) if de_abajo_a_arriba else (arriba, abajo)
    centro = (centro_x, CENTRO_Y)
    return [cuarto_de_circulo(inicio, costado, centro), cuarto_de_circulo(costado, fin, centro)]


def diagonal(desde_arriba_x, hasta_abajo_x):
    """La S que cruza el centro: sale horizontal del tope de un lóbulo y llega horizontal al pie del otro."""
    sentido = 1 if hasta_abajo_x > desde_arriba_x else -1
    arriba, abajo = (desde_arriba_x, CENTRO_Y - RADIO), (hasta_abajo_x, CENTRO_Y + RADIO)
    centro = (CENTRO_X, CENTRO_Y)
    tirador = RADIO * 0.62
    pendiente = (9 * sentido, 8)   # la dirección en el cruce: unos 42°
    escala = 1.0
    medio_a = (centro[0] - pendiente[0] * escala, centro[1] - pendiente[1] * escala)
    medio_b = (centro[0] + pendiente[0] * escala, centro[1] + pendiente[1] * escala)
    return [((arriba[0] + tirador * sentido, arriba[1]), medio_a, centro), (medio_b, (abajo[0] - tirador * sentido, abajo[1]), abajo)]


def trazos_del_simbolo():
    """Devuelve (inicio, curvas) de la mitad oscura y la violeta, y la flecha."""
    izquierda, derecha = LOBULO_IZQUIERDO_X, LOBULO_DERECHO_X
    oscura = ((izquierda, CENTRO_Y + RADIO), lobulo(izquierda, True, True) + diagonal(izquierda, derecha))
    violeta = ((derecha, CENTRO_Y + RADIO), lobulo(derecha, True, False) + diagonal(derecha, izquierda))
    return oscura, violeta


def punto_bezier(p0, p1, p2, p3, t):
    u = 1 - t
    return tuple(u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3))


def partir_bezier(p0, p1, p2, p3, t):
    """De Casteljau: las dos mitades de una cúbica cortada en t."""
    mezcla = lambda a, b: tuple(x + (y - x) * t for x, y in zip(a, b))
    a, b, c = mezcla(p0, p1), mezcla(p1, p2), mezcla(p2, p3)
    d, e = mezcla(a, b), mezcla(b, c)
    f = mezcla(d, e)
    return (p0, a, d, f), (f, e, c, p3)


def tramo_del_cruce(violeta):
    """La parte de la diagonal violeta que pasa por el centro: ahí se corta la oscura."""
    inicio, curvas = violeta
    puntos = [inicio] + [punto for curva in curvas for punto in curva]
    segmentos = [tuple(puntos[i * 3:i * 3 + 4]) for i in range(len(curvas))]
    llegada, salida = segmentos[2], segmentos[3]   # los dos tramos de la diagonal, que se juntan en el centro
    _, fin_llegada = partir_bezier(*llegada, 0.45)
    principio_salida, _ = partir_bezier(*salida, 0.55)
    return fin_llegada, principio_salida


def palabra_en_curvas():
    """La palabra pasada a curvas, con el kerning de la fuente. Devuelve (trazo negro, trazo violeta, medidas).

    Las medidas salen del contorno real de las letras (no de su ancho de avance): una letra inclinada como Shrikhand
    se sale de su caja, y con el avance el logo quedaría cortado.
    """
    from fontTools.pens.boundsPen import BoundsPen
    fuente = TTFont(FUENTE)
    if PESO is not None and "fvar" in fuente:
        from fontTools.varLib.instancer import instantiateVariableFont
        fuente = instantiateVariableFont(fuente, {"wght": PESO})
    escala = TAMANO / fuente["head"].unitsPerEm
    fuente_hb = harfbuzz.Font(harfbuzz.Face(harfbuzz.Blob.from_file_path(FUENTE)))
    if PESO is not None and "fvar" in fuente:
        fuente_hb.set_variations({"wght": PESO})
    buffer = harfbuzz.Buffer()
    buffer.add_str(PALABRA_NEGRA + PALABRA_VIOLETA)
    buffer.guess_segment_properties()
    harfbuzz.shape(fuente_hb, buffer, {"kern": True, "liga": False})
    nombres, glifos = fuente.getGlyphOrder(), fuente.getGlyphSet()
    medidor = BoundsPen(glifos)
    x = 0.0
    trazos = {"negro": "", "violeta": ""}
    for indice, (info, posicion) in enumerate(zip(buffer.glyph_infos, buffer.glyph_positions)):
        ubicacion = (escala, 0, 0, -escala, x + posicion.x_offset * escala, 0)
        pluma = SVGPathPen(glifos, ntos=lambda numero: f"{numero:.2f}".rstrip("0").rstrip("."))
        glifos[nombres[info.codepoint]].draw(TransformPen(pluma, ubicacion))
        glifos[nombres[info.codepoint]].draw(TransformPen(medidor, ubicacion))
        trazos["negro" if indice < len(PALABRA_NEGRA) else "violeta"] += pluma.getCommands()
        x += posicion.x_advance * escala + ESPACIADO
    izquierda, arriba, derecha, abajo = medidor.bounds
    medidas = {"x_altura": fuente["OS/2"].sxHeight * escala, "izquierda": izquierda, "derecha": derecha,
               "arriba": arriba, "abajo": abajo, "palo": TRAZO_SIMBOLO}
    return trazos["negro"], trazos["violeta"], medidas


def d_de(inicio, curvas):
    texto = f"M{inicio[0]:g} {inicio[1]:g}"
    for c1, c2, fin in curvas:
        texto += " C" + " ".join(f"{valor:.2f}".rstrip("0").rstrip(".") for punto in (c1, c2, fin) for valor in punto)
    return texto


def simbolo_svg(oscuro, trazo, prefijo):
    """El ∞ como grupo SVG. `oscuro` es el color de la mitad de la persona; el corte del cruce va con una máscara."""
    mitad_oscura, mitad_violeta = trazos_del_simbolo()
    llegada, salida = tramo_del_cruce(mitad_violeta)
    corte = f"M{llegada[0][0]:.2f} {llegada[0][1]:.2f} C" + " ".join(f"{v:.2f}" for p in llegada[1:] for v in p) + " C" + " ".join(f"{v:.2f}" for p in salida[1:] for v in p)
    ancho_corte = trazo * (1 + 2 * SEPARACION_CRUCE)
    flecha = " ".join(f"{'M' if i == 0 else 'L'}{x:.2f} {y:.2f}" for i, (x, y) in enumerate(puntas_de_flecha(trazo)))
    return (f'<mask id="{prefijo}-cruce" maskUnits="userSpaceOnUse"><rect x="0" y="0" width="200" height="120" fill="#fff"/>'
            f'<path d="{corte}" fill="none" stroke="#000" stroke-width="{ancho_corte:.2f}"/></mask>'
            f'<g fill="none" stroke-width="{trazo:.2f}" stroke-linecap="round" stroke-linejoin="round">'
            f'<path d="{d_de(*mitad_oscura)}" stroke="{oscuro}" mask="url(#{prefijo}-cruce)"/>'
            f'<path d="{d_de(*mitad_violeta)}" stroke="{VIOLETA}"/>'
            f'<path d="{flecha}" stroke="{VIOLETA}"/></g>')


def puntas_de_flecha(trazo):
    """La flecha va en el costado derecho del lóbulo violeta, apuntando hacia abajo: es el sentido del giro y ahí no
    se cruza con ningún otro trazo (arriba, el brazo de abajo pisaba la diagonal que llega al tope)."""
    punta_x, punta_y = LOBULO_DERECHO_X + RADIO, CENTRO_Y + trazo * 0.45
    brazo = trazo * 1.0
    return [(punta_x - brazo, punta_y - brazo), (punta_x, punta_y), (punta_x + brazo, punta_y - brazo)]


def caja_del_simbolo(trazo):
    medio = trazo / 2
    return (LOBULO_IZQUIERDO_X - RADIO - medio, CENTRO_Y - RADIO - medio,
            LOBULO_DERECHO_X + RADIO + trazo * 1.0 + medio, CENTRO_Y + RADIO + medio)


def logo_svg(oscuro, negro, violeta, medidas, ancho_px=None):
    trazo = medidas["palo"]
    x0, y0, x1, y1 = caja_del_simbolo(trazo)
    base = CENTRO_Y + medidas["x_altura"] / 2          # la mitad de la x de la palabra queda a la altura del cruce
    inicio_palabra = x1 + AIRE_ENTRE_SIMBOLO_Y_PALABRA * TAMANO - medidas["izquierda"]
    arriba = min(y0, base + medidas["arriba"])
    derecha = inicio_palabra + medidas["derecha"]
    abajo = max(y1, base + medidas["abajo"])
    caja = (x0 - MARGEN, arriba - MARGEN, derecha - x0 + 2 * MARGEN, abajo - arriba + 2 * MARGEN)
    # ancho y alto juntos: con solo el ancho, un SVG pegado en una página queda de 150 px de alto y se corta abajo
    medida = f' width="{ancho_px}" height="{ancho_px * caja[3] / caja[2]:.0f}"' if ancho_px else ""
    prefijo = "felia-claro" if oscuro == TINTA else "felia-oscuro"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{caja[0]:.1f} {caja[1]:.1f} {caja[2]:.1f} {caja[3]:.1f}"{medida} role="img" aria-label="felia">'
            f"<title>felia</title>{simbolo_svg(oscuro, trazo, prefijo)}"
            f'<g transform="translate({inicio_palabra:.2f} {base:.2f})"><path fill="{oscuro}" d="{negro}"/><path fill="{VIOLETA}" d="{violeta}"/></g></svg>\n')


def simbolo_solo_svg(oscuro, trazo):
    x0, y0, x1, y1 = caja_del_simbolo(trazo)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0 - MARGEN:.1f} {y0 - MARGEN:.1f} {x1 - x0 + 2 * MARGEN:.1f} {y1 - y0 + 2 * MARGEN:.1f}" role="img" aria-label="felia">'
            f"<title>felia</title>{simbolo_svg(oscuro, trazo, 'felia-simbolo')}</svg>\n")


def icono_svg(trazo):
    """Ícono de la app: el símbolo en papel y violeta sobre la tinta, centrado en un cuadrado redondeado."""
    x0, y0, x1, y1 = caja_del_simbolo(trazo)
    lado = 512
    escala = lado * 0.70 / (x1 - x0)
    dx = lado / 2 - (x0 + x1) / 2 * escala
    dy = lado / 2 - (CENTRO_Y) * escala
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="{TINTA}"/>'
            f'<g transform="translate({dx:.2f} {dy:.2f}) scale({escala:.4f})">{simbolo_svg(PAPEL, trazo * 1.15, "felia-icono")}</g></svg>\n')


def icono_png(trazo, lado, redondeado, ruta, relleno=0.70):
    """El mismo ícono en PNG (iOS y Android no usan SVG para la pantalla de inicio). Se dibuja 4 veces más grande y se achica."""
    grande = lado * 4
    imagen = Image.new("RGBA", (grande, grande), (0, 0, 0, 0))
    dibujo = ImageDraw.Draw(imagen)
    fondo = tuple(int(TINTA[i:i + 2], 16) for i in (1, 3, 5))
    if redondeado:
        dibujo.rounded_rectangle((0, 0, grande - 1, grande - 1), radius=grande * 112 // 512, fill=fondo)
    else:
        dibujo.rectangle((0, 0, grande, grande), fill=fondo)
    x0, y0, x1, y1 = caja_del_simbolo(trazo)
    escala = grande * relleno / (x1 - x0)
    a_pixel = lambda punto: ((punto[0] - (x0 + x1) / 2) * escala + grande / 2, (punto[1] - CENTRO_Y) * escala + grande / 2)
    grosor = trazo * 1.15 * escala

    def linea(puntos, color, ancho, redondo=True):
        dibujo.line(puntos, fill=color, width=int(ancho), joint="curve")
        if redondo:
            for x, y in (puntos[0], puntos[-1]):
                dibujo.ellipse((x - ancho / 2, y - ancho / 2, x + ancho / 2, y + ancho / 2), fill=color)

    def muestrear(inicio, curvas):
        puntos, actual = [a_pixel(inicio)], inicio
        for c1, c2, fin in curvas:
            puntos += [a_pixel(punto_bezier(actual, c1, c2, fin, t / 40)) for t in range(1, 41)]
            actual = fin
        return puntos

    mitad_oscura, mitad_violeta = trazos_del_simbolo()
    papel = tuple(int(PAPEL[i:i + 2], 16) for i in (1, 3, 5))
    violeta = tuple(int(VIOLETA[i:i + 2], 16) for i in (1, 3, 5))
    linea(muestrear(*mitad_oscura), papel, grosor)
    llegada, salida = tramo_del_cruce(mitad_violeta)
    corte = muestrear(llegada[0], [llegada[1:], salida[1:]])
    linea(corte, fondo, grosor * (1 + 2 * SEPARACION_CRUCE), redondo=False)
    linea(muestrear(*mitad_violeta), violeta, grosor)
    linea([a_pixel(punto) for punto in puntas_de_flecha(trazo)], violeta, grosor)
    imagen.resize((lado, lado), Image.LANCZOS).save(ruta, optimize=True)


def escribir(ruta, contenido):
    with open(ruta, "w", encoding="utf-8", newline="\n") as archivo:
        archivo.write(contenido)
    print(f"  ✔ {os.path.relpath(ruta, RAIZ)} ({len(contenido.encode()) / 1024:.1f} KB)")


def main():
    negro, violeta, medidas = palabra_en_curvas()
    trazo = medidas["palo"]
    print(f"{os.path.basename(FUENTE)} a {TAMANO}: trazo {trazo:.1f}, x {medidas['x_altura']:.1f}, palabra {medidas['derecha'] - medidas['izquierda']:.1f}")
    escribir(os.path.join(SALIDA_MARCA, "felia-logo-light.svg"), logo_svg(TINTA, negro, violeta, medidas, ancho_px=360))
    escribir(os.path.join(SALIDA_MARCA, "felia-logo-dark.svg"), logo_svg(PAPEL, negro, violeta, medidas, ancho_px=360))
    escribir(os.path.join(SALIDA_MARCA, "felia-simbolo.svg"), simbolo_solo_svg(TINTA, trazo))
    escribir(os.path.join(SALIDA_APP, "logo.svg"), logo_svg(TINTA, negro, violeta, medidas))
    escribir(os.path.join(SALIDA_APP, "icon.svg"), icono_svg(trazo))
    for lado, redondeado, nombre, relleno in ((180, False, "lite-180.png", 0.70), (192, True, "lite-192.png", 0.70), (512, False, "lite-512.png", 0.60)):
        icono_png(trazo, lado, redondeado, os.path.join(SALIDA_APP, nombre), relleno)   # el de 512 es «maskable»: el dibujo entra en la zona segura
        print(f"  ✔ felia/web/public/{nombre}")


if __name__ == "__main__":
    main()
