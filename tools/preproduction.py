"""Preproducción: de tu idea a un guion para grabar, a tu ritmo de habla. Lo escribe Claude en el chat; Reloop lo muestra.

  python preproduction.py pace [VIDEO o .words.json …]
      Mide tu ritmo de habla (palabras por segundo) y lo guarda en Reloop. Sin archivos, usa tus últimos videos
      editados (los .words.json de «3 Edited»). Con un video, lo transcribe en tu compu y mide ese.
      Muestra cuántas palabras entran en los rangos orientativos para guiones de 30 y 60 segundos.
  python preproduction.py save guion.json [--id <id>] [--open] [--check] [--review REVISION.json]
      Revisa el guion, lo guarda en Reloop y estima cuánto duran la apertura y el video completo con cada gancho.
      Con --id reemplaza ese guion. Si la carpeta registrada tiene verificador editorial, primero usá --check.
      Devuelve el informe local sin guardar. Revisá cada apertura y repetí con --review REVISION.json.
      Cuando pase, quitá --check. La revisión queda fuera de Reloop. Esto también vale para hook.
  python preproduction.py recording <id> archivo.json
      Completa «para_grabar» y/o «recursos» de un guion que ya está guardado, sin tocar sus líneas: el archivo trae solo
      esas claves (la sintaxis está abajo; «null» vacía una) y sube los archivos de las rutas. Parte de la versión que
      leyó: si la persona corrigió el guion mientras tanto, no pisa nada y lo dice (volvé a mirarlo con «show»).
  python preproduction.py list
      Tus guiones, tus estilos y tu ritmo.
  python preproduction.py learnings
      Los reels publicados con sus números: intención, formato, ganchos y pedido de cada uno y cuántas veces superó la
      mediana de la cuenta. Leelo antes de proponer otro guion.
  python preproduction.py show <id>
      El guion completo para escribir otra versión o sumar un gancho.
  python preproduction.py hook <id> --says "…" --card "Línea uno<br>con <em>clave</em>" [--angle "desde el dolor"]
      Suma un gancho para probar (hasta 3 en total) y vuelve a estimar los tiempos con el mismo cuerpo y cierre.
  python preproduction.py style VIDEO
      Mide el video (cuánto dura y cada cuánto cambia de plano) y lo transcribe en tu compu, para que Claude saque
      cómo está armado. Deja estilos/<id>.json y te dice cómo guardarlo.
  python preproduction.py save-style <id> estilo.json
      Guarda el estilo que escribió Claude, con lo que midió «style».
  python preproduction.py show-style <id>
      El estilo guardado, completo.
  python preproduction.py recorded <id>
      Lo marca como grabado (también se marca desde la página).
  python preproduction.py open [<id>]
      Abre Preproducción en Reloop (en ese guion).
  python preproduction.py delete <id> --confirm

guion.json (lo escribe Claude). Desde la v2.5 es el guion simple de la página Guiones: el gancho y las líneas.
{
  "titulo": "3 a 6 palabras",
  "idea": "lo que contó la persona, tal cual",
  "idea_id": "el id de la idea de la página Ideas, si el pedido dice «Sale de la idea <id>» (opcional)",
  "episodio_id": "el id del episodio de la página Series, si el pedido dice «Sale del episodio <id>» (opcional)",
  "segundos": 30,   (opcional, referencia para el video completo)
  "intencion": "educar | inspirar | entretener | vender",
  "forma": "el formato (lista de abajo)",
  "pedido": {"tipo": "pregunta | guardar | compartir | comenta | mensaje | seguime | enlace | ninguno", "palabra": "GUIA", "que": "la guía en PDF"},
  "gancho": "una apertura completa, de una o varias frases",
  "lineas": ["el desarrollo en una o más líneas, con pausas donde sea natural respirar", "…"],
  "ganchos_extra": ["otra forma de arrancar el mismo video (para Trial Reels o el armador)", "…"],   (opcional, hasta 2)
  "cierre": "lo último que se dice: cumple el pedido (ver abajo)",
  "cierres_extra": ["otra opción del mismo pedido para elegir en la página", "…"],   (opcional, hasta 2)
  "descripcion": "el texto de la publicación, con sus párrafos (opcional, hasta 2200 caracteres)"
}
Los textos llevan solo <em> para la palabra clave.
Ningún texto se corta: uno que pasa su límite frena el guardado y dice cuál es, cuánto tiene y cuánto se admite (hasta 80
caracteres el título, 4000 la idea, 30 «palabra» y 200 «que»; el ángulo de un gancho extra, hasta 40).
Escribí cada apertura completa en un solo «gancho» o elemento de «ganchos_extra». Las tres pueden tener
distinta duración. Cada versión suma una apertura, el mismo desarrollo y el cierre elegido.
Si omitís «segundos», un guion nuevo queda con duración libre y al reemplazarlo con --id se conserva
la referencia anterior. Usá «"segundos": 0» para quitarla. El rango orientativo incluye los dos extremos.
Para 30 s va de 25 a 35 s, para 60 s de 50 a 70 s y para 90 s de 80 a 100 s. Si una versión queda
afuera, probala en voz alta. Si la persona pidió un límite explícito, respetalo.

Tres decisiones separadas (cada una en su campo; la intención no se mezcla con el formato ni con el cierre):
  intencion: qué le hace el video a quien mira. Una sola por video: educar | inspirar | entretener | vender.
    «Alcance», «seguidores», «cercanía» o «autoridad» no son intenciones (son resultados que se buscan para la cuenta),
    ni «contar un caso» o «paso a paso» (son formatos).
  forma (en pantalla, «Formato»): cómo se arma. Cualquier formato va con cualquier intención:
    pasos (Paso a paso) | lista (Lista) | demo (Demostración) | comparacion (Comparación) | mito (Mito o verdad) |
    error (Error común) | objecion (Responder una objeción) | oferta (Oferta) | caso (Caso real) |
    antes_despues (Antes y después) | historia (Historia) | comentario (Respondo un comentario) | sketch (Sketch) |
    reto (Reto) | diario (Día X de…) | error_propio (Mi error más grande) | dia_en_mi_vida (Un día en mi vida) |
    aprendizajes (Lo que aprendí) | expectativa_realidad (Expectativa vs. realidad) | haria_diferente (Qué haría
    diferente) | tip (Tip rápido) | que_hago (Qué hago) | texto_corto (Texto corto sin voz)
    texto_corto no lleva voz: una o dos frases en pantalla (el gancho y, si hace falta, una línea) sobre una toma propia,
    que se lean en hasta 15 segundos. «lineas» puede ir vacía, no lleva cierre, y el desarrollo y el pedido van en
    «descripcion». Si no entra, no se guarda y dice por qué. El video lo arma styles/kinetic/short_text.py.
    caso es un resultado real con su prueba; historia, un relato con conflicto y giro. error es el que comete mucha
    gente; error_propio, uno de la persona. lista son cosas útiles; aprendizajes, lecciones propias con de dónde
    salieron. comparacion compara dos opciones; expectativa_realidad, lo que se cree contra lo que pasa.
    diario, error_propio, dia_en_mi_vida, aprendizajes, haria_diferente y que_hago piden hechos reales de la persona:
    si no los contó, se le preguntan; nunca se inventan.
  pedido: lo que se le pide a quien mira al final. Uno solo, y decide el cierre:
    pregunta (Pregunta para comentar) | guardar (Que lo guarde) | compartir (Que lo mande) | comenta (Que comente una
    palabra clave: lleva «palabra» y «que», lo real que se manda) | mensaje (Que escriba por privado; «palabra»
    opcional) | seguime (Que siga la cuenta) | enlace (Que entre al link) | ninguno (Sin pedido)
  Con «pregunta», cerrá con una pregunta abierta que lleve «?». Con «ninguno», el cierre es opcional.
  Los demás pedidos requieren un cierre y admiten una afirmación. Con «comenta», incluí la palabra clave.
  Sugerencias por intención (orientan, no obligan):
    educar → pasos, lista, demo, mito, error, tip, aprendizajes, haria_diferente, texto_corto; cierre guardar o pregunta.
    inspirar → caso, antes_despues, historia, diario, error_propio, aprendizajes, haria_diferente, dia_en_mi_vida,
      texto_corto;
      cierre ninguno o compartir.
    entretener → sketch, reto, comparacion, expectativa_realidad, dia_en_mi_vida; cierre ninguno.
    vender → comparacion, objecion, demo, oferta, caso, que_hago, antes_despues; pedido directo: mensaje, comenta o enlace.
  La persona elige y Claude recomienda, en el orden intención → formato → gancho → pedido: lo que eligió en la página o
  en el chat manda y no se vuelve a preguntar. Lo que el pedido dice «sin elegir» (la página solo pregunta la
  intención y el formato; el gancho y el pedido van siempre al chat) se elige con ella: mostrá opciones completas (para el
  pedido, las de la intención), marcá cuál recomendás y por qué en una línea, y esperá la respuesta antes de escribir.
  Juntá las preguntas en dos tandas como máximo: primero para qué es y el formato (lo que falte), después el gancho y
  el pedido. Si dice «elegí vos», o no hay nadie para contestar, usá la recomendada y decilo.
  Un guion guardado sin estos campos (de antes) se abre igual, sin intención. Al guardar con --id sin mandarlos, quedan
  los que tenía.

Cómo grabar cada línea (opcional, desde el 30/11/2026): cada gancho, cada línea y el cierre
pueden ir como objeto con sus «tomas» (el texto de siempre sigue andando). La página las muestra en «Ver movimiento de
cámara», con una simulación en 3D de cada toma.
  "gancho": {"dice": "…", "tomas": [ … ]}                         (el gancho suele tener de 2 a 4 tomas)
  "ganchos_extra": [{"dice": "…", "tomas": [ … ]}, "…"]
  "lineas": [{"texto": "…", "tomas": [ … ]}, "una línea sin tomas", …]   (una línea suele tener 1)
  "cierre": {"texto": "¿…?", "tomas": [ … ]}                      (Reloop lo guarda como «cierre» y «cierre_tomas»)
Cada toma (hasta 6 por línea; los campos que faltan los completa el visor, no se guardan):
  {"dice": "el fragmento de la línea que va en esta toma (si falta, la línea entera)",
   "plano": "general | medio | medio_corto | primer_plano | detalle | pantalla",
   "angulo": "frontal | tres_cuartos | perfil | picado | contrapicado | cenital | sobre_hombro",
   "movimiento": "fija | acercamiento | alejamiento | camina_hacia_camara | sigue | paneo | barrido | en_mano | orbita",
   "postura": "de_pie | sentado | caminando",
   "gesto": "ninguno | levanta_mano | senala | mano_al_lente | muestra_objeto | escribe | cuenta_con_dedos",
   "transicion": "corte | mano_al_lente | barrido | ninguna",
   "lugar": "hasta 60 caracteres (sillón, escritorio, otra pared)",
   "accion": "hasta 200 caracteres: lo que hace (tira el expediente sobre la mesa)"}
  acercamiento y alejamiento son zoom en la edición (el celu no se mueve); camina_hacia_camara: la persona entra
  caminando y el celu queda quieto; sigue: el celu acompaña a la persona; barrido: un giro brusco del celu (sirve de
  pase); en_mano: el celu en la mano, con un poco de movimiento; orbita: el celu gira alrededor de la persona;
  pantalla: se ve la pantalla de un celu o una compu; detalle: las manos o un objeto; sobre_hombro: el celu detrás de la
  persona, mirando lo que ella mira. Un valor que no está en la lista frena el guardado y dice cuál va.
  Tomas simples: lo que aparece en «accion» es algo que la persona ya tiene a mano (el celu, la compu, papel y
  lapicera, un par de hojas). Nada que haya que conseguir, comprar, armar o juntar en cantidad: si una idea pide un
  objeto así, contala con uno más simple, con un gesto o en la edición.
Cómo decir cada frase (opcional, desde el 22/12/2026): en el mismo objeto de un gancho, una línea o el cierre va
"como_decirlo": "tono, volumen y gesto de la cara, hasta 160 caracteres" («Bajá la voz y quedate serio hasta el final»).
Ponelo solo donde cambia cómo se entiende la frase. Reloop lo guarda oculto: la persona lo muestra con «Cómo decirlo».
Para grabar y recursos para compartir (opcional, desde el 08/12/2026): la página los muestra en un panel que se
abre desde el guion, y la persona los corrige ahí. Lo que no mandás queda como estaba, y un guion de antes se abre igual.
  "para_grabar": {
    "gancho": 1,             el gancho que recomendás, con el número con que la página los muestra: 1 es el gancho
                             del guion (G1) y 2 y 3 son los «ganchos_extra» en orden (G2, G3); null si ninguno
    "porque": "por qué ese gancho, en una o dos frases (hasta 400 caracteres)",
    "preparar": ["ropa, objetos, hojas impresas, luz… una cosa por ítem"],    pocas y simples, que ya tenga a mano:
                             con más de 5 el guardado avisa (entran hasta 12). Si hacen falta más, simplificá las tomas
    "orden": ["en qué orden grabar para cambiarte y mover la cámara lo menos posible (hasta 12)"]     cada cosa y cada paso, hasta 200 caracteres
  }
  "recursos": {              solo si el video promete mandar algo (pedido.tipo «comenta»)
    "archivos": [            hasta 6, imágenes (PNG, JPG, WEBP, GIF) o PDF, de hasta 10 MB cada uno
      {"ruta": "recursos/guia.pdf", "nombre": "Guía para compartir.pdf"},    un archivo de tu compu (la ruta es
                             relativa a la carpeta del guion.json); «nombre» es opcional: sin él, el del archivo
      {"id": "…"}            uno que el guion ya tiene (el id sale de «show»): así no se vuelve a subir
    ],
    "mensaje": "el mensaje para mandar junto con los archivos (hasta 1000 letras)",
    "pregunta": "la pregunta que sigue cuando contestan (hasta 300 letras)"
  }
  La palabra que comentan no se repite acá: es «pedido.palabra». Las rutas se leen y se suben al guardar; si una no
  existe, no se guarda nada y el mensaje dice cuál. Guardar dos veces el mismo guion no duplica los archivos (un archivo
  es el mismo si tiene el mismo contenido). «archivos»: [] los quita todos; sin «archivos» quedan los que había.
  Si el video promete algo y todavía no hay archivos, el guardado avisa que falta hacer el recurso antes de publicar.
  «para_grabar.porque» es el motivo del gancho que recomendás; «porque» y «sugerido» de «ganchos» son del formato
  anterior (v2.2 a v2.4) y la página no los muestra.

Se sigue aceptando el formato anterior (v2.2 a v2.4), con 3 ganchos y partes:
{
  "titulo": "3 a 6 palabras",
  "idea": "lo que contó la persona, tal cual",
  "intencion": "educar | inspirar | entretener | vender",
  "forma": "pasos | caso | error | mito | comentario | historia | …",
  "segundos": 45,
  "estilo": {"id": "", "nombre": "Ritmo rápido"},
  "pedido": {"tipo": "comenta | seguime | mensaje | ninguno | …", "palabra": "GUIA", "que": "la guía en PDF"},
  "ganchos": [{"placa": "Línea uno<br>con <em>clave</em>", "dice": "…", "porque": "…", "sugerido": true}, … 3 en total],
  "partes": [{"texto": "Primero, grabá en <em>tanda</em>.", "formato": "cara | grafcara | placa | grafico | iphone",
              "pantalla": "qué se ve", "dato": false}],
  "falta": "si le falta un dato real para quedar mejor, en una línea; si no, vacío"
}
"""
import argparse, hashlib, json, os, re, statistics, subprocess, sys, tempfile, time, urllib.parse, webbrowser

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff, reloop
from text_limits import has_text, one_line, paragraphs, too_long, visible_text
from pathlib import Path
from console_ui import ACCENT, BOLD, Console
from director.profile_data import identifier, local_path, read_record
from editorial.audience import normalized, unexplained, validate_audience
from editorial.narrative import review_script
from script_review import ScriptReviewError, add_review_options, verify_script

DATA_DIR = os.path.join(ff.KIT_DIR, "preproduction")
STYLES_DIR = os.path.join(DATA_DIR, "styles")
# Local script-only fields: profile selects preferences.audience, audience replaces it. See director/direction.md.
AVERAGE_PACE = 2.7   # words per second of someone talking to camera, until the person's own pace is measured
PACE_SCALE = 100   # Reloop stores the pace to two decimal places
PACE_EXAMPLE_SECONDS = (30, 60)
DURATION_MARGIN_DIVISOR = 6
MAX_DURATION_MARGIN_SECONDS = 10
# What a video is for, how it is built and what the viewer is asked at the end (07/12/2026): the same lists the server
# accepts (reloop/web/src/server/storage/script-intent.ts; a test compares them), value -> what the person reads.
INTENTS = {"educar": "Educar", "inspirar": "Inspirar", "entretener": "Entretener", "vender": "Vender"}
SHAPES = {"pasos": "Paso a paso", "lista": "Lista", "demo": "Demostración", "comparacion": "Comparación",
          "mito": "Mito o verdad", "error": "Error común", "objecion": "Responder una objeción", "oferta": "Oferta",
          "caso": "Caso real", "antes_despues": "Antes y después", "historia": "Historia",
          "comentario": "Respondo un comentario", "sketch": "Sketch", "reto": "Reto", "diario": "Día X de…",
          "error_propio": "Mi error más grande", "dia_en_mi_vida": "Un día en mi vida",
          "aprendizajes": "Lo que aprendí", "expectativa_realidad": "Expectativa vs. realidad",
          "haria_diferente": "Qué haría diferente", "tip": "Tip rápido", "que_hago": "Qué hago", "texto_corto": "Texto corto sin voz"}
REQUEST_TYPES = {"pregunta": "Pregunta para comentar", "guardar": "Que lo guarde", "compartir": "Que lo mande",
                 "comenta": "Que comente una palabra clave", "mensaje": "Que escriba por privado",
                 "seguime": "Que siga la cuenta", "enlace": "Que entre al link", "ninguno": "Sin pedido"}
# What the last line of the script is called, by request: «pregunta final» only when the request is a question.
CLOSING_NAMES = {"pregunta": "pregunta final", "ninguno": "frase final"}
PART_FORMATS = ("cara", "grafcara", "placa", "grafico", "iphone")
# How to record each line («tomas», 30/11/2026): the values of each field, the same lists the server accepts
# (reloop/web/src/server/storage/shots.ts) and the camera viewer of the page knows how to show.
SHOT_VALUES = {
    "plano": ("general", "medio", "medio_corto", "primer_plano", "detalle", "pantalla"),
    "angulo": ("frontal", "tres_cuartos", "perfil", "picado", "contrapicado", "cenital", "sobre_hombro"),
    "movimiento": ("fija", "acercamiento", "alejamiento", "camina_hacia_camara", "sigue", "paneo", "barrido", "en_mano",
                   "orbita"),
    "postura": ("de_pie", "sentado", "caminando"),
    "gesto": ("ninguno", "levanta_mano", "senala", "mano_al_lente", "muestra_objeto", "escribe", "cuenta_con_dedos"),
    "transicion": ("corte", "mano_al_lente", "barrido", "ninguna"),
}
SHOT_TEXTS = ("dice", "lugar", "accion")   # free text: the fragment said in that shot, where and what the person does
SHOT_FIELDS = ("dice", *SHOT_VALUES, "lugar", "accion")
# «Para grabar» and «Recursos para compartir» (08/12/2026): how much each field holds and which files can be shared, the
# same numbers and types the server keeps (reloop/web/src/server/storage/recording-limits.ts; a test compares them).
MAX_HOOK_NUMBER = 3
MAX_EXTRA_CLOSINGS = 2   # Reloop keeps the chosen closing and up to two alternatives
MAX_RECORDING_LIST_ITEMS = 12
EASY_PREPARATION_ITEMS = 5   # more things than this to prepare still save, with a warning: recording should be easy
MAX_RECORDING_ITEM_LENGTH = 200
MAX_RECORDING_REASON_LENGTH = 400
MAX_SHARE_MESSAGE_LENGTH = 1000
MAX_FOLLOW_UP_QUESTION_LENGTH = 300
MAX_RESOURCE_FILES = 6
MAX_RESOURCE_FILE_BYTES = 10 * 1024 * 1024
MAX_RESOURCE_FILE_NAME_LENGTH = 120
RESOURCE_FILE_TYPES = {"image/png": ("png",), "image/jpeg": ("jpg", "jpeg"), "image/webp": ("webp",), "image/gif": ("gif",),
                       "application/pdf": ("pdf",)}
NOT_SHAREABLE = "tiene que ser una imagen (PNG, JPG, WEBP o GIF) o un PDF"
FILE_ID_PATTERN = re.compile(r"[a-f0-9]{32}")
# How long the texts of a script may be, as the person reads them (preproduction.ts and shots.ts; a test compares them)
MAX_TITLE_LENGTH = 80
MAX_IDEA_LENGTH = 4000
MAX_KEYWORD_LENGTH = 30
MAX_WHAT_IS_SENT_LENGTH = 200
MAX_ANGLE_LENGTH = 40
MAX_STYLE_NAME_LENGTH = 40
MAX_POST_DESCRIPTION_LENGTH = 2200   # what Instagram takes in the description of a post
SHORT_TEXT_SHAPE = "texto_corto"   # one or two phrases on screen, no voice: the same rules as storage/short-text.ts
MAX_SHORT_TEXT_PHRASES = 2
MAX_SHORT_TEXT_SECONDS = 15
READING_TENTHS_PER_WORD = 4   # 2.5 words a second, and one more second for each phrase
READING_TENTHS_PER_PHRASE = 10
MAX_DELIVERY_NOTE_LENGTH = 160   # how to say a phrase: one short note, read at a glance while recording
SHOT_TEXT_LIMITS = {"lugar": 60, "accion": 200}
SHOT_TEXT_NAMES = {"lugar": "el lugar", "accion": "la acción"}
DIRECTION_FIELDS = ("tomas", "como_decirlo")   # how to record a phrase and how to say it, next to its text
MAX_SHOTS = 6   # shots of one line (a hook usually has 2 to 4)
# The 3 hooks of a script go to Trial Reels to learn which opening hooks more, so each one starts differently (30/11/2026).
# Earlier scripts are not compared: an opening that worked may be used again. These words do not open a hook on their
# own, so they are compared with the next one.
OPENING_FUNCTION_WORDS = {"a", "al", "con", "de", "del", "el", "en", "es", "la", "las", "le", "lo", "los", "me", "mi",
                          "mis", "no", "para", "por", "que", "se", "si", "te", "tu", "tus", "un", "una", "unos", "unas", "y"}
ID_PATTERN = re.compile(r"\d{8}-\d{6}(-\d+)?")
# Look for explicit template slots only. Ordinary asides, citations and bracketed references are valid dialogue.
HOOK_QUOTATION = re.compile(r'«[^»]*»|“[^”]*”|"[^"]*"')
HOOK_TEMPLATE_SLOT = re.compile(
    r"\(\s*insert[aá]\s+(?:(?:tu|un|una)\s+)?"
    r"(?:tema|resultado|acci[oó]n|habilidad|nicho|edad|logro|cantidad\s+de\s+tiempo)\s*\)|"
    r"\[\s*resultado\s*\]|\[\s*n\s*\](?=\s+(?:pasos|formas|errores|consejos)\b)", re.IGNORECASE)


def word_count(t):
    return len([w for w in re.sub(r"<[^>]+>|&[a-z#0-9]+;", " ", t or "").split() if re.search(r"\w", w)])


def mmss(s):
    s = max(0, round(s))
    return f"{s // 60}:{s % 60:02d}"


def decimal_comma(x, d=1):
    return f"{x:.{d}f}".replace(".", ",")


def new_id():
    return time.strftime("%Y%m%d-%H%M%S")


def free_id():
    """A new id no other script uses: with the time down to the second, two saves in the same second overwrote each other (28/11/2026)."""
    base = new_id()
    used = {g.get("id") for g in reloop.request("GET", "/api/preproduction").get("guiones") or []}
    gid, n = base, 2
    while gid in used:
        gid, n = f"{base}-{n}", n + 1
    return gid


def link(gid=None):
    return f"{reloop.BASE}/preproduction" + (f"#/g/{gid}" if gid else "")


def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        sys.exit(f"No encuentro «{path}»")
    except json.JSONDecodeError as e:
        sys.exit(f"«{path}» no es un JSON válido: {e}")


# ---------------------------------------------------------------- speaking pace
def pace_of(words):
    """Words per second while talking: each word lasts until the next one starts, and long pauses count
    at most 0.6 s (breathing counts, stopping to think does not)."""
    ws = [w for w in words if str(w.get("word", "")).strip()]
    if len(ws) < 25:
        return None
    t = sum(min(b["start"] - a["start"], 0.95) for a, b in zip(ws, ws[1:]) if b["start"] >= a["start"]) + 0.35
    return len(ws) / t if t > 0 else None


def words_of(path):
    if path.endswith(".json"):
        return read_json(path)
    with tempfile.TemporaryDirectory() as td:
        r = subprocess.run([sys.executable, os.path.join(ff.TOOLS_DIR, "transcribe.py"), path, "--output", td],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        js = os.path.join(td, os.path.splitext(os.path.basename(path))[0] + ".words.json")
        if r.returncode or not os.path.exists(js):
            sys.exit(f"No pude transcribir «{path}»: {(r.stderr or r.stdout)[-300:]}")
        return read_json(js)


def work_folder():
    try:
        data = dict(l.strip().split("=", 1) for l in open(os.path.join(ff.KIT_DIR, ".instalado"), encoding="utf-8") if "=" in l)
        return data.get("kit") or ""
    except OSError:
        return ""


def measure_pace(files):
    measured = []
    if not files:   # the latest edited videos: the .words.json files reel.py left in «3 Edited»
        edited_dir = os.path.join(work_folder(), "3 Edited")
        candidates = []
        for root, _, fs in os.walk(edited_dir):
            for f in fs:
                if f.endswith(".words.json"):
                    p = os.path.join(root, f)
                    candidates.append((os.path.getmtime(p), p))
        files = [p for _, p in sorted(candidates, reverse=True)[:5]]
        if not files:
            print(f"SIN_VIDEOS Todavía no hay videos editados con el kit para medir tu ritmo. Usamos {decimal_comma(AVERAGE_PACE)} palabras por "
                  "segundo, el promedio. Para medirlo ya, pasale a Claude un video donde hables vos (unos 30 segundos alcanzan).")
            return
    for a in files:
        w = words_of(a)
        v = pace_of(w)
        name = os.path.basename(a).replace(".words.json", "")
        if v:
            measured.append(v)
            print(f"  · {name}: {decimal_comma(v, 2)} palabras por segundo ({len(w)} palabras)")
        else:
            print(f"  · {name}: muy corto para medir (hacen falta unas 25 palabras)")
    if not measured:
        sys.exit("No pude medir: los videos son muy cortos o no se escucha a nadie hablando.")
    v = statistics.median(measured)
    if not 1.2 <= v <= 5:
        sys.exit(f"Me dio {decimal_comma(v, 2)} palabras por segundo, que no parece alguien hablando. ¿Es un video con voz?")
    source = f"medido en {len(measured)} video{'s' if len(measured) > 1 else ''} tuyo{'s' if len(measured) > 1 else ''}"
    reloop.ensure_running()
    pace = round(v, 2)
    reloop.request("PUT", "/api/preproduction/pace", {"valor": pace, "fuente": source})
    print(f"✔ Tu ritmo: {decimal_comma(pace, 2)} palabras por segundo ({source}).")
    scaled_pace = round(pace * PACE_SCALE)
    for seconds in PACE_EXAMPLE_SECONDS:
        minimum, maximum = duration_bounds(seconds)
        # Round inward so either word count still fits at the saved pace.
        minimum_words = (minimum * scaled_pace + PACE_SCALE - 1) // PACE_SCALE
        maximum_words = maximum * scaled_pace // PACE_SCALE
        print(f"  Para {seconds} s · {duration_label(seconds)} · {minimum_words}–{maximum_words} palabras")


def saved_pace():
    """Estimate only if Reloop confirms there is no measurement. A failed read stops the review."""
    pace = reloop.request("GET", "/api/preproduction").get("ritmo")
    if not pace or not pace.get("valor"):
        return AVERAGE_PACE, ""
    return pace["valor"], pace.get("fuente") or "ritmo guardado"


# ---------------------------------------------------------------- scripts
def text_and_direction(item, text_field):
    """A line of the simple script: a plain text, or an object with its text (`texto` for the lines and the final
    question, `dice` for the hooks) and its direction: how to record it (`tomas`) and how to say it (`como_decirlo`).
    Returns (text, direction): only what it has (anything else goes on, for check_script)."""
    if not isinstance(item, dict):
        return ("" if item is None else str(item)), {}
    return str(item.get(text_field) or ""), {field: item[field] for field in DIRECTION_FIELDS
                                             if item.get(field) not in (None, [], "")}


def simple_to_full(g):
    """Turns the simple script (hook + lines) into the shape Reloop stores (one chosen hook + parts), as the page does.
    Each line, hook and the final question may come as an object with its `tomas` (how to record it)."""
    g = dict(g)
    if isinstance(g.get("gancho"), (str, dict)) and isinstance(g.get("lineas"), list):
        opening = g.pop("gancho")
        hook, direction = text_and_direction(opening, "dice")
        card = str(opening.get("placa") or "") if isinstance(opening, dict) else ""
        g["ganchos"] = [{"placa": card, "dice": hook, "porque": "", "sugerido": True, **direction}]
        g["partes"] = []
        for line in g.pop("lineas"):
            text, direction = text_and_direction(line, "texto")
            if text.strip():
                g["partes"].append({"texto": text, "formato": "cara", "pantalla": "", "dato": False, **direction})
        g["variantes"] = []
        for extra in g.pop("ganchos_extra", None) or []:
            text, direction = text_and_direction(extra, "dice")
            fields = extra if isinstance(extra, dict) else {}
            if text.strip():
                g["variantes"].append({"dice": text, "placa": str(fields.get("placa") or ""),
                                       "angulo": str(fields.get("angulo") or ""), **direction})
        g["simple"] = True
    else:
        # Legacy elegido indexes the original array. If its slot was empty, defer to the suggested hook.
        chosen = g.pop("elegido", None)
        candidates = []
        for index, hook in enumerate(g.get("ganchos") or []):
            if not isinstance(hook, dict) or not str(hook.get("dice") or "").strip():
                continue
            if type(chosen) is int and chosen == index:
                g["elegido"] = len(candidates)
            candidates.append(hook)
        g["ganchos"] = candidates
        g["partes"] = [part for part in g.get("partes") or []
                       if isinstance(part, dict) and str(part.get("texto") or "").strip()]
        g["variantes"] = [variant if isinstance(variant, dict) else {"dice": variant}
                          for variant in g.get("variantes") or []
                          if isinstance(variant, (str, dict)) and text_and_direction(variant, "dice")[0].strip()]
    closing, direction = text_and_direction(g.get("cierre") or "", "texto")
    g["cierre"] = closing.strip()
    g.update({f"cierre_{field}": value for field, value in direction.items()})
    g["cierres_extra"] = [str(ending).strip() for ending in g.get("cierres_extra") or []
                          if ending is not None and str(ending).strip()]
    return g


def hook_opening(text):
    """How a hook starts: its first word, or the first two when the first one is an article or a preposition («la
    misma…» and «la diferencia…» start differently), in lowercase and without «¿», «¡» or punctuation."""
    words = [re.sub(r"^\W+|\W+$", "", w) for w in re.sub(r"<[^>]+>|&[a-z#0-9]+;", " ", text or "").lower().split()]
    words = [w for w in words if w]
    if not words:
        return ""
    return " ".join(words[:2]) if words[0] in OPENING_FUNCTION_WORDS else words[0]


def opening_warnings(hook_texts):
    """Flag repeated openings and explicit template slots without blocking a recording."""
    warnings, openings = [], [hook_opening(t) for t in hook_texts]
    for i, opening in enumerate(openings):
        spoken = HOOK_QUOTATION.sub(" ", hook_texts[i] or "")
        for marker in HOOK_TEMPLATE_SLOT.findall(spoken):
            warnings.append(f"G{i + 1} conserva «{marker}» de la plantilla. Completalo con el dato de tu caso antes de grabar.")
        twin = next((j for j in range(i) if opening and openings[j] == opening), None)
        if twin is not None:
            warnings.append(f"los ganchos {twin + 1} y {i + 1} arrancan igual («{opening}»): que cada uno empiece de otra forma")
    return warnings


def of_place(where):
    """«el cierre» -> «del cierre», «la línea 2» -> «de la línea 2», to follow «las tomas» in a message."""
    return "del " + where[3:] if where.startswith("el ") else "de " + where


def length_errors(clean, limit, field):
    """The error of a text over its limit as a list, empty when it fits."""
    error = too_long(clean, limit, field)
    return [error] if error else []


def shot_errors(shots, where):
    """What is wrong with the shots of one line (`where`: «la línea 3», «el gancho»…): a value off its list, a field
    that does not exist, a shot that is not an object or too many of them. A missing field is fine (the viewer shows a
    sensible default); `null` or "" counts as missing."""
    if shots is None:
        return []
    if not isinstance(shots, list):
        return [f"las tomas {of_place(where)} tienen que ser una lista («tomas»: [{{\"plano\": \"medio\", …}}])"]
    errors = []
    if len(shots) > MAX_SHOTS:
        errors.append(f"{where} tiene {len(shots)} tomas. Agrupá las acciones en hasta {MAX_SHOTS} tomas y conservá el texto completo")
    for number, shot in enumerate(shots, 1):
        at = f"{where}, toma {number}"
        if not isinstance(shot, dict):
            errors.append(f"{at}: cada toma es un objeto con plano, angulo, movimiento… y vino "
                          f"{json.dumps(shot, ensure_ascii=False)[:60]}")
            continue
        for field, value in shot.items():
            if field not in SHOT_FIELDS:
                errors.append(f"{at}: «{field}» no es un campo de las tomas; los campos son {', '.join(SHOT_FIELDS)}")
            elif value is None or value == "":
                continue
            elif field in SHOT_VALUES and value not in SHOT_VALUES[field]:
                errors.append(f"{at}: «{field}» dice «{value}», que no es un valor válido; usá uno de estos: "
                              f"{', '.join(SHOT_VALUES[field])}")
            elif field in SHOT_TEXTS and not isinstance(value, str):
                errors.append(f"{at}: «{field}» tiene que ser un texto")
            elif field in SHOT_TEXT_LIMITS:
                errors += length_errors(visible_text(value), SHOT_TEXT_LIMITS[field],
                                        f"{at[0].upper()}{at[1:]}: {SHOT_TEXT_NAMES[field]}")
    return errors


def delivery_errors(note, where):
    """What is wrong with how to say one phrase (`where`: «la línea 3», «el gancho»…), as a list."""
    if note is None:
        return []
    if not isinstance(note, str):
        return [f"{where}: «como_decirlo» tiene que ser un texto"]
    return length_errors(visible_text(note), MAX_DELIVERY_NOTE_LENGTH, f"{where[0].upper()}{where[1:]}: cómo decirlo")


def direction_errors(hooks, variants, parts, closing):
    """What is wrong with how to record and how to say each phrase of the script, each error saying where it is."""
    phrases = [("el gancho" if len(hooks) == 1 else f"el gancho {number}", hook) for number, hook in enumerate(hooks, 1)]
    phrases += [(f"el gancho extra {number}", variant) for number, variant in enumerate(variants, 2)]
    phrases += [(f"la línea {number}", part) for number, part in enumerate(parts, 1)]
    phrases.append(("el cierre", closing))
    return [error for where, phrase in phrases
            for error in (*shot_errors(phrase.get("tomas"), where), *delivery_errors(phrase.get("como_decirlo"), where))]


def shot_value_text(value):
    """A value of a shot as the person reads it: «primer_plano» → «primer plano»."""
    return str(value).replace("_", " ")


def shot_line(shot):
    """A shot in one line, for `show`: «[medio · frontal · fija · sillón] «lo que dice»», then the posture, the gesture,
    the action and the transition to the next shot."""
    framing = [shot_value_text(shot[f]) for f in ("plano", "angulo", "movimiento") if shot.get(f)]
    framing += [str(shot["lugar"])] if shot.get("lugar") else []
    rest = [f"«{re.sub(r'<[^>]+>', '', str(shot['dice']))}»"] if shot.get("dice") else []
    rest += [shot_value_text(shot[f]) for f in ("postura", "gesto") if shot.get(f) and shot[f] != "ninguno"]
    rest += [str(shot["accion"])] if shot.get("accion") else []
    rest += [f"pase: {shot_value_text(shot['transicion'])}"] if shot.get("transicion") and shot["transicion"] != "ninguna" else []
    return f"[{' · '.join(framing) or 'sin indicaciones'}]" + (" " + " · ".join(rest) if rest else "")


def is_request_type(value):
    """Whether it is one of the request types (anything else, a number or a list included, is not)."""
    return isinstance(value, str) and value in REQUEST_TYPES


def closing_name(request_type):
    """What the last line is called for that request («pregunta final» also when the script has no request yet)."""
    if not is_request_type(request_type):
        return CLOSING_NAMES["pregunta"]
    return CLOSING_NAMES.get(request_type, "cierre")


def request_of(g):
    """The script's `pedido` as a dict (what is not one counts as empty: check_script reports it)."""
    return g.get("pedido") if isinstance(g.get("pedido"), dict) else {}


def intent_summary(g):
    """«Vender · Qué hago · Que escriba por privado»: the three decisions as the person reads them."""
    label = lambda allowed, value: allowed.get(value) if isinstance(value, str) else None
    parts = [label(INTENTS, g.get("intencion")), label(SHAPES, g.get("forma")), label(REQUEST_TYPES, request_of(g).get("tipo"))]
    return " · ".join(p for p in parts if p) or "sin intención, formato ni pedido"


def choice_error(field, value, allowed):
    """What is wrong with a field that takes one value of a list, or None (a missing one is only a warning)."""
    if value is None or value == "" or (isinstance(value, str) and value in allowed):
        return None
    return f"«{field}» dice «{str(value)[:40]}», que no es un valor válido; usá uno de estos: {', '.join(allowed)}"


def intent_checks(g):
    """Errors (a value off its list) and warnings (a missing field) of the intention, the format and the request."""
    errors, warnings = [], []
    if "pedido" in g and g["pedido"] is not None and not isinstance(g["pedido"], dict):
        errors.append("«pedido» tiene que ser un objeto con tipo, palabra y que")
    request_type = request_of(g).get("tipo")
    for field, value, allowed in (("intencion", g.get("intencion"), INTENTS), ("forma", g.get("forma"), SHAPES),
                                  ("pedido.tipo", request_type, REQUEST_TYPES)):
        error = choice_error(field, value, allowed)
        if error:
            errors.append(error)
        elif not value:
            warnings.append(f"falta «{field}»: elegí uno de {', '.join(allowed)}")
    return errors, warnings


def is_short_text(g):
    return g.get("forma") == SHORT_TEXT_SHAPE


def reading_seconds(phrases):
    """How long the phrases take to read, in whole seconds rounded up (as the server counts it)."""
    counts = [count for count in map(word_count, phrases) if count]
    tenths = sum(count * READING_TENTHS_PER_WORD + READING_TENTHS_PER_PHRASE for count in counts)
    return -(-tenths // 10)


def short_text_errors(g):
    """What the server would refuse in a short text reel (the same words): too many phrases, or too much to read."""
    if not is_short_text(g) or not g.get("ganchos"):
        return []
    shared = [part.get("texto") for part in g["partes"]] + [g.get("cierre")]
    for number, hook in enumerate(recording_hooks(g), 1):
        phrases = [text for text in [hook.get("dice"), *shared] if word_count(text)]
        if len(phrases) > MAX_SHORT_TEXT_PHRASES:
            return [f"El texto corto tiene {len(phrases)} frases en pantalla y van hasta {MAX_SHORT_TEXT_PHRASES}: dejá el gancho y una "
                    "más, y pasá el resto a la descripción"]
        seconds = reading_seconds(phrases)
        if seconds > MAX_SHORT_TEXT_SECONDS:
            return [f"El texto corto tarda {seconds} s en leerse con el gancho {number} y entran hasta {MAX_SHORT_TEXT_SECONDS}: "
                    "acortalo y pasá el resto a la descripción"]
    return []


def description_errors(g):
    description = g.get("descripcion")
    if description is not None and not isinstance(description, str):
        return ["«descripcion» tiene que ser un texto"]
    return length_errors(paragraphs(description), MAX_POST_DESCRIPTION_LENGTH, "La descripción") if description else []


def closing_warnings(g):
    """Check what the closing asks of the viewer, independently of its length."""
    request = request_of(g)
    request_type = request.get("tipo")
    if request_type is None or request_type == "":
        request_type = "pregunta"   # a script without a request is judged as before: a question
    elif not is_request_type(request_type):
        return []   # a type off the list is already an error (intent_checks): there is no request whose closing to judge
    if is_short_text(g):
        return []   # nobody speaks: what it asks goes in the description
    closing = g.get("cierre") or ""
    if request_type == "ninguno":
        return []
    warnings = []
    name = closing_name(request_type)
    if request_type == "comenta" and not str(request.get("palabra") or "").strip():
        warnings.append("falta «pedido.palabra»: la palabra que tienen que comentar")
    if request_type == "comenta" and not str(request.get("que") or "").strip():
        warnings.append("falta «pedido.que»: lo real que se manda a quien comenta")
    if request_type == "pregunta":
        for k, alternative in enumerate(g.get("cierres_extra") or [], 2):
            if "?" not in alternative:
                warnings.append(f"la {name} {k} no tiene «?»: tiene que ser una pregunta")
    if not word_count(closing):
        warnings.append("falta la pregunta final («cierre»): una pregunta abierta sobre el tema, para que comenten"
                        if request_type == "pregunta" else
                        f"falta el cierre («cierre»): lo último que se dice, para pedir «{REQUEST_TYPES[request_type]}»")
        return warnings
    if request_type == "pregunta" and "?" not in closing:
        warnings.append(f"la {name} («cierre») no tiene «?»: tiene que ser una pregunta")
    keyword = str(request.get("palabra") or "").strip()
    if request_type == "comenta" and keyword and keyword.lower() not in re.sub(r"<[^>]+>", "", closing).lower():
        warnings.append(f"el cierre no dice la palabra «{keyword}»: que quien mira sepa qué comentar")
    return warnings


def shown_value(value):
    """A wrong value as an error shows it (the server says it the same way): text as is, anything else as JSON, cut at 40."""
    return (value if isinstance(value, str) else json.dumps(value, ensure_ascii=False))[:40]


def recording_plan_errors(g):
    """What the server would refuse in «para_grabar» (the same words): not an object, a hook that is not 1, 2 or 3, a text
    that is not text or is too long, a list that is not a list of texts or has too many things."""
    if "para_grabar" not in g or g["para_grabar"] is None:
        return []
    plan = g["para_grabar"]
    if not isinstance(plan, dict):
        return ["«para_grabar» tiene que ser un objeto con gancho, porque, preparar y orden"]
    errors = []
    hook = plan.get("gancho")
    if hook is not None and hook != "" and not (isinstance(hook, (int, float)) and not isinstance(hook, bool)
                                                and float(hook).is_integer() and 1 <= hook <= MAX_HOOK_NUMBER):
        errors.append(f"«para_grabar.gancho» dice «{shown_value(hook)}», que no es un gancho; usá 1, 2 o 3 (el número con el que la "
                      "página muestra los ganchos: G1, G2, G3)")
    if plan.get("porque") is not None and not isinstance(plan["porque"], str):
        errors.append("«para_grabar.porque» tiene que ser un texto")
    elif plan.get("porque"):
        errors += length_errors(one_line(plan["porque"]), MAX_RECORDING_REASON_LENGTH, "Para grabar, el porqué del gancho")
    for field, name in (("preparar", "la cosa para preparar"), ("orden", "el paso")):
        items = plan.get(field)
        if items is None:
            continue
        if not isinstance(items, list) or any(not isinstance(item, str) for item in items):
            errors.append(f"«para_grabar.{field}» tiene que ser una lista de textos")
            continue
        for number, item in enumerate(items, 1):
            errors += length_errors(one_line(item), MAX_RECORDING_ITEM_LENGTH, f"Para grabar, {name} {number}")
        count = len([item for item in items if has_text(item)])
        if count > MAX_RECORDING_LIST_ITEMS:
            errors.append(f"«para_grabar.{field}» tiene {count} cosas y van hasta {MAX_RECORDING_LIST_ITEMS}: dejá las que importan")
    return errors


def resources_errors(g):
    """What the server would refuse in «recursos» (the same words), without looking at each file (`local_resource_files`)."""
    if "recursos" not in g or g["recursos"] is None:
        return []
    resources = g["recursos"]
    if not isinstance(resources, dict):
        return ["«recursos» tiene que ser un objeto con archivos, mensaje y pregunta"]
    errors = []
    for field, limit, name in (("mensaje", MAX_SHARE_MESSAGE_LENGTH, "El mensaje para mandar con los archivos"),
                               ("pregunta", MAX_FOLLOW_UP_QUESTION_LENGTH, "La pregunta que sigue")):
        if resources.get(field) is not None and not isinstance(resources[field], str):
            errors.append(f"«recursos.{field}» tiene que ser un texto")
        elif resources.get(field):
            errors += length_errors(paragraphs(resources[field]), limit, name)
    if resources.get("archivos") is not None and not isinstance(resources["archivos"], list):
        errors.append("«recursos.archivos» tiene que ser una lista de archivos")
    return errors


def sniff_file_type(content):
    """The type of a file by its first bytes (what the server does): a type of RESOURCE_FILE_TYPES, or None."""
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "image/webp"
    if content.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def file_id_of(content):
    """The id the server gives a file: the first 32 hex characters of the SHA-256 of its content."""
    return hashlib.sha256(content).hexdigest()[:32]


def local_resource_files(g, base_folder):
    """The files `recursos.archivos` names, read from this computer before anything is uploaded.

    Each entry is a path (text, or `{"ruta": …, "nombre": …}`, relative to the folder of guion.json) or a file the script
    already has (`{"id": …}`, kept as it is). Returns (files, errors): each file as {id, nombre, bytes, content or None};
    one that is not found, is a folder, is empty, is too heavy or is not an image or a PDF is an error that says its path.
    """
    resources = g.get("recursos")
    entries = resources.get("archivos") if isinstance(resources, dict) else None
    if not isinstance(entries, list):
        return [], []
    files, errors, seen = [], [], set()
    for number, entry in enumerate(entries, 1):
        where = f"recursos.archivos[{number}]"
        path = entry.get("ruta") if isinstance(entry, dict) else entry
        sent_id = entry.get("id") if isinstance(entry, dict) else None
        name = str(entry.get("nombre") or "") if isinstance(entry, dict) else ""
        if isinstance(path, str) and path.strip():
            shown = path.strip()
            full = os.path.join(base_folder, os.path.expanduser(shown))
            if os.path.isdir(full):
                errors.append(f"{where}: «{shown}» es una carpeta; mandá el archivo que se comparte")
                continue
            if not os.path.isfile(full):
                errors.append(f"{where}: no existe el archivo «{shown}» (se busca desde la carpeta de guion.json: {os.path.abspath(base_folder)})")
                continue
            with open(full, "rb") as file:
                content = file.read()
            if not content:
                errors.append(f"{where}: «{shown}» está vacío")
            elif len(content) > MAX_RESOURCE_FILE_BYTES:
                errors.append(f"{where}: «{shown}» pesa {len(content) / 1048576:.1f} MB y se admiten hasta {MAX_RESOURCE_FILE_BYTES // 1048576} MB".replace(".", ",", 1))
            elif sniff_file_type(content) is None:
                errors.append(f"{where}: «{shown}» no se puede compartir: {NOT_SHAREABLE}")
            else:
                file_id = file_id_of(content)
                if file_id not in seen:
                    seen.add(file_id)
                    files.append({"id": file_id, "nombre": name or os.path.basename(full), "bytes": len(content), "content": content})
        elif isinstance(sent_id, str):
            if not FILE_ID_PATTERN.fullmatch(sent_id):
                errors.append(f"{where}: «{shown_value(sent_id)}» no es un id de archivo: usá el que devuelve «show» (32 letras y números)")
            elif sent_id not in seen:
                seen.add(sent_id)
                files.append({"id": sent_id, "nombre": name, "bytes": None, "content": None})
        else:
            errors.append(f"{where}: cada archivo es una ruta de tu compu, o un objeto con «ruta» (un archivo nuevo) o «id» (uno que el guion ya tiene)")
    if len(files) > MAX_RESOURCE_FILES and not errors:
        errors.append(f"«recursos.archivos» tiene {len(files)} archivos y van hasta {MAX_RESOURCE_FILES}: dejá los que se mandan")
    return files, errors


def recording_warnings(g, stored):
    """What a script is missing before recording or publishing: «para_grabar», and the resources a video that promises
    something needs (files, message and question). `stored` is the script Reloop already has when saving again with
    --id (what this one does not send stays as it was), or None.
    """
    stored = stored or {}
    warnings = []
    plan = g.get("para_grabar") if "para_grabar" in g else stored.get("para_grabar")
    plan = plan if isinstance(plan, dict) else {}
    if not (plan.get("porque") or plan.get("preparar") or plan.get("orden")):
        warnings.append("falta «para_grabar»: qué gancho recomendás y por qué, qué preparar antes (ropa, objetos, hojas, luz) y en "
                        "qué orden grabar para cambiarte y mover la cámara lo menos posible")
    things = plan.get("preparar") if "para_grabar" in g else None   # what was already saved is not warned about again
    count = len([item for item in things or [] if item.strip()])
    if count > EASY_PREPARATION_ITEMS:
        warnings.append(f"«para_grabar.preparar» tiene {count} cosas y es mucho para preparar (mejor hasta {EASY_PREPARATION_ITEMS}): sacá lo que haya que "
                        "conseguir, comprar, armar o juntar en cantidad, dejá lo que la persona ya tiene a mano y, si una toma lo necesita, "
                        "proponele una toma más simple")
    hooks = 1 + len([x for x in g.get("variantes") or [] if isinstance(x, dict)]) if "variantes" in g or "ganchos" in g else None
    recommended = plan.get("gancho")
    if hooks is not None and isinstance(recommended, int) and not isinstance(recommended, bool) and recommended > hooks:
        warnings.append(f"«para_grabar.gancho» dice {recommended}, pero el guion tiene {hooks} gancho{'s' if hooks > 1 else ''}: "
                        f"el gancho {recommended} no existe")
    request = (g.get("pedido") if "pedido" in g else stored.get("pedido")) or {}
    request = request if isinstance(request, dict) else {}
    resources = g.get("recursos") if isinstance(g.get("recursos"), dict) else {}
    kept = stored.get("recursos") if isinstance(stored.get("recursos"), dict) else {}

    def has(field):
        return resources.get(field) if field in resources else kept.get(field)

    if request.get("tipo") == "comenta":
        keyword = str(request.get("palabra") or "").strip()
        if not has("archivos"):
            warnings.append(f"el video promete mandar algo a quien comente «{keyword or 'la palabra'}» pero no tiene archivos para "
                            "mandar («recursos.archivos»): hacé el recurso y sumalo antes de publicar")
        if not str(has("mensaje") or "").strip():
            warnings.append("falta «recursos.mensaje»: el mensaje para mandar junto con los archivos")
        if not str(has("pregunta") or "").strip():
            warnings.append("falta «recursos.pregunta»: la pregunta que sigue cuando contestan")
    return warnings


def script_audience(document):
    """Only use an explicitly named local audience. Never infer it from a title or send it to the server."""
    if "audience" in document or "profile" not in document:
        return document.get("audience", {})
    profile = identifier(document["profile"], "profile")
    root = Path.cwd() if Path("profiles").is_dir() else Path(work_folder() or ".").resolve()
    path = local_path(root, "profiles", profile + ".director.json")
    if not path.is_file():
        raise ValueError(f"No encuentro la ficha local {path.name}. Revisá profile o indicá audience.")
    settings = read_record(path).get("preferences", {})
    if not isinstance(settings, dict):
        raise ValueError(f"Revisá preferences en {path.name}.")
    return settings.get("audience", {})


def script_text_errors(g):
    """The texts of the script that are over their limit (the server refuses them with the same words)."""
    request = g.get("pedido") if isinstance(g.get("pedido"), dict) else {}
    style = g.get("estilo") if isinstance(g.get("estilo"), dict) else {}
    texts = [(visible_text, g.get("titulo"), MAX_TITLE_LENGTH, "El título")]
    texts += [(visible_text, variant.get("angulo"), MAX_ANGLE_LENGTH, f"El gancho extra {number}: el ángulo")
              for number, variant in enumerate(g.get("variantes") or [], 2) if isinstance(variant, dict)]
    texts += [(str, g.get("idea"), MAX_IDEA_LENGTH, "La idea"),
              (str, request.get("palabra"), MAX_KEYWORD_LENGTH, "La palabra clave"),
              (str, request.get("que"), MAX_WHAT_IS_SENT_LENGTH, "Lo que reciben"),
              (visible_text, style.get("nombre"), MAX_STYLE_NAME_LENGTH, "El nombre del estilo")]
    return [error for clean, text, limit, field in texts if isinstance(text, str)
            for error in length_errors(clean(text), limit, field)]


def local_script_checks(g):
    """Validate the script and private audience before contacting Reloop for the speaker's pace."""
    errors, warnings = [], []
    simple = bool(g.get("simple"))
    hooks = [x for x in g.get("ganchos") or [] if isinstance(x, dict) and word_count(x.get("dice"))]
    parts = [x for x in g.get("partes") or [] if isinstance(x, dict) and word_count(x.get("texto"))]
    if not hooks:
        errors.append("falta el gancho")
    elif len(g["ganchos"]) > MAX_HOOK_NUMBER:
        errors.append(f"«ganchos» supera el límite de Reloop. Elegí hasta {MAX_HOOK_NUMBER} candidatos")
    if len(g.get("variantes") or []) >= MAX_HOOK_NUMBER:
        field = "ganchos_extra" if simple else "variantes"
        errors.append(f"«{field}» supera el límite de Reloop. Elegí hasta {MAX_HOOK_NUMBER} ganchos en total")
    if len(g.get("cierres_extra") or []) > MAX_EXTRA_CLOSINGS:
        errors.append(f"«cierres_extra» supera el límite de Reloop. Elegí hasta {MAX_EXTRA_CLOSINGS} alternativas al cierre")
    if not parts and not is_short_text(g):
        errors.append("faltan las partes del guion")
    variants = [x for x in g.get("variantes") or [] if isinstance(x, dict)]
    errors.extend(direction_errors(hooks, variants, parts, {field: g.get(f"cierre_{field}") for field in DIRECTION_FIELDS}))
    errors.extend(script_text_errors(g))
    errors.extend(description_errors(g))
    errors.extend(short_text_errors(g))
    errors.extend(recording_plan_errors(g))
    errors.extend(resources_errors(g))
    intent_errors, intent_warnings = intent_checks(g)
    errors.extend(intent_errors)
    warnings.extend(intent_warnings)
    if is_short_text(g) and "descripcion" in g and not has_text(g["descripcion"]):
        warnings.append("falta «descripcion»: en un texto corto el desarrollo y el pedido van en el texto de la publicación")
    if not str(g.get("titulo") or "").strip():
        warnings.append("no tiene «titulo»")
    for i, x in enumerate(hooks, 1):
        card = str(x.get("placa") or "")
        lines = [re.sub(r"<[^>]+>", "", l).strip() for l in card.split("<br>")]
        if len(lines) > 2 or any(len(l) > 26 for l in lines):
            warnings.append(f"la placa del gancho {i} es larga: 2 líneas de hasta unas 22 letras")
        if "¿" in card or "¡" in card:
            warnings.append(f"la placa del gancho {i} lleva «¿» o «¡»: en pantalla van sin")
    audience = {}
    try:
        audience = script_audience(g)
        validate_audience(audience)
    except ValueError as error:
        errors.append(str(error))
    for i, x in enumerate(parts, 1):
        if not simple and x.get("formato") not in PART_FORMATS:
            warnings.append(f"la parte {i} no tiene un formato válido ({', '.join(PART_FORMATS)}): queda «cara»")
    warnings.extend(closing_warnings(g))
    em = sum(1 for x in parts if "<em>" in str(x.get("texto")))
    if parts and em > len(parts) / 2 + 0.5:
        warnings.append(f"hay palabra resaltada en {em} de {len(parts)} partes: dejala en la mitad o menos")
    streak = 1
    for a, b in zip(parts, parts[1:]):
        streak = streak + 1 if a.get("formato") == b.get("formato") else 1
        if streak == 3 and not simple:
            warnings.append(f"el formato «{b.get('formato')}» se repite 3 partes seguidas")
            break
    return errors, warnings, audience


def recording_hooks(script):
    """Only the chosen legacy candidate is recorded as G1. Its variants are G2 and G3."""
    candidates = script["ganchos"]
    chosen = script.get("elegido")
    if type(chosen) is int and 0 <= chosen < len(candidates):
        first = candidates[chosen]
    else:
        first = next((hook for hook in candidates if hook.get("sugerido")), candidates[0])
    return [first, *(script.get("variantes") or [])]


def story_warnings(script, pace, audience):
    """Review the same openings that will be timed. Audience data stays in this process."""
    hooks = recording_hooks(script)
    warnings = opening_warnings([hook.get("dice") for hook in hooks])
    warnings.extend(review_script({**script, "audience": audience}, hooks, script["partes"], pace))
    return warnings


def recording_term_positions(script, audience):
    """Share word positions, never the local dictionary or its explanations, with the recording view."""
    if not audience.get("jargon"):
        return []
    shared = [(f"body-{index}", part.get("texto")) for index, part in enumerate(script["partes"], 1)]
    shared.append(("closing", script.get("cierre")))
    positions = []
    for number, hook in enumerate(recording_hooks(script), 1):
        blocks = [(f"hook-{number}", hook.get("dice")), *shared]
        words = []
        locations = []
        for block_id, text in blocks:
            tokens = normalized(re.sub(r"<[^>]+>", "", str(text or ""))).split()
            words.extend(tokens)
            locations.extend((block_id, offset) for offset in range(len(tokens)))
        for term, _, index in unexplained(" ".join(words), audience):
            block_id, offset = locations[index]
            length = len(normalized(term).split())
            if locations[index + length - 1][0] == block_id:
                positions.append({"blockId": block_id, "offset": offset, "length": length, "opening": number})
    return positions


def check_script(g):
    """Offline review for callers with a script and, optionally, its words per second."""
    g = simple_to_full(g)
    errors, warnings, audience = local_script_checks(g)
    if not errors:
        warnings.extend(story_warnings(g, g.get("ritmo") or AVERAGE_PACE, audience))
    return errors, warnings


def refused_with(error, status):
    """True when `error` (the SystemExit of `reloop.request`) is Reloop answering that HTTP status."""
    return f"Reloop respondió {status} en " in str(error.code)


def stored_script(gid):
    """The script Reloop has with that id (what a save without some fields keeps), or None when Reloop confirms with a
    404 that there is none. Any other failure (a 500, a cut connection) stops with its own message: it is not a new script."""
    if not gid:
        return None
    try:
        return reloop.request("GET", f"/api/preproduction/scripts/{gid}")
    except SystemExit as failed:
        if refused_with(failed, 404):
            return None
        raise


def upload_resource_files(gid, g, files):
    """Uploads the files of `recursos.archivos` that came as paths and puts what the script lists in their place:
    `{id, nombre}` of each one (the same content uploaded again is the same file, so saving twice never duplicates)."""
    listed = []
    for file in files:
        if file["content"] is not None:
            name = urllib.parse.quote(file["nombre"], safe="")
            reloop.request("POST", f"/api/preproduction/scripts/{gid}/files?name={name}", raw=file["content"],
                           content_type="application/octet-stream")
            print(f"  ↑ {file['nombre']} ({max(1, round(file['bytes'] / 1024))} KB)")
        listed.append({"id": file["id"], **({"nombre": file["nombre"]} if file["nombre"] else {})})
    g["recursos"] = {**g["recursos"], "archivos": listed}


def round_ratio(numerator, denominator):
    """Round a nonnegative ratio half up, as in the script editor."""
    return (numerator + denominator // 2) // denominator


def duration_bounds(seconds):
    """Inclusive limits for the whole recording, with up to ten seconds on each side."""
    margin = min(MAX_DURATION_MARGIN_SECONDS, round_ratio(seconds, DURATION_MARGIN_DIVISOR))
    return seconds - margin, seconds + margin


def duration_label(seconds):
    if not seconds:
        return "duración libre"
    minimum, maximum = duration_bounds(seconds)
    return f"rango orientativo {minimum}–{maximum} s"


def total_estimate(words, scaled_pace, seconds):
    """Compare hundredths of a word before rounding. A nearby limit must not hide a small overrun."""
    scaled_words = words * PACE_SCALE
    rounded = round_ratio(scaled_words, scaled_pace)
    estimate = f"≈ {mmss(rounded)}"
    if not seconds:
        return estimate, ""
    minimum, maximum = duration_bounds(seconds)
    if scaled_words < minimum * scaled_pace:
        edge, sign, direction = minimum, "<", "debajo"
    elif scaled_words > maximum * scaled_pace:
        edge, sign, direction = maximum, ">", "encima"
    else:
        return estimate, ""
    if rounded == edge:
        estimate = f"{sign}{mmss(edge)}"
    tenths = round_ratio(10 * abs(scaled_words - edge * scaled_pace), scaled_pace)
    difference = decimal_comma(tenths / 10).removesuffix(",0") if tenths else "<0,1"
    return estimate, f"{difference} s por {direction} del rango"


def print_script_times(script, pace, source, summary):
    """Use the saved target, including the one a replacement kept when the input omitted segundos."""
    openings = recording_hooks(script)
    if is_short_text(script):
        shared = [*(part.get("texto") for part in script["partes"]), script.get("cierre")]
        times = " · ".join(f"con G{number} se lee en {reading_seconds([hook.get('dice'), *shared])} s"
                           for number, hook in enumerate(openings, 1))
        print(f"{summary} · sin voz · {times.removeprefix('con G1 ') if len(openings) == 1 else times}")
        return
    shared_words = sum(word_count(part.get("texto")) for part in script["partes"]) + word_count(script.get("cierre"))
    requested_seconds = script.get("segundos") or 0
    scaled_pace = round(pace * PACE_SCALE)
    timing = f"{decimal_comma(pace, 2)} palabras por segundo, {source or 'el promedio: todavía no lo medimos'}"
    goal = duration_label(requested_seconds)
    console = Console(sys.stdout)
    if len(openings) > 1:
        print(f"{summary} · {timing} · {goal}")
    for number, hook in enumerate(openings, 1):
        opening_words = word_count(hook.get("dice"))
        total_words = opening_words + shared_words
        opening_seconds = decimal_comma(round_ratio(10 * opening_words * PACE_SCALE, scaled_pace) / 10)
        duration, deviation = total_estimate(total_words, scaled_pace, requested_seconds)
        total = f"{total_words} palabras {duration}"
        label = console.paint(f"G{number}", ACCENT, BOLD)
        if len(openings) == 1:
            print(f"{summary} · {total} a tu ritmo ({timing}) · {goal}")
            print(f"  {label} · apertura ≈ {opening_seconds} s")
        else:
            print(f"  {label} · apertura ≈ {opening_seconds} s · total {total}")
        if deviation:
            print(f"  ⚠️  G{number} queda {deviation}. Probalo en voz alta.")


def save(path, gid=None, open_browser=False, *, review_path=None, check_only=False):
    if gid and not ID_PATTERN.fullmatch(gid):
        sys.exit("El id tiene que ser como 20261108-153000")
    g = simple_to_full(read_json(path))
    if "review" in g:
        raise ScriptReviewError("La revisión es privada. Quitá «review» del guion y pasala en un archivo con --review.")
    if gid and not check_only:
        reloop.ensure_running()
    stored = stored_script(gid)
    # The server keeps the saved shape when this one does not send it, and the shape decides what is valid.
    if stored and "forma" not in g:
        g["forma"] = stored.get("forma") or ""
    errors, warnings, audience = local_script_checks(g)
    files, file_errors = local_resource_files(g, os.path.dirname(os.path.abspath(path)))
    errors.extend(file_errors)
    if errors:
        sys.exit("✗ No lo guardé: " + "; ".join(errors) + ".")
    if not check_only:
        reloop.ensure_running()
    warnings.extend(recording_warnings(g, stored))
    pace, source = saved_pace()
    # A replacement may inherit the original request and description. Review what the server will keep.
    inherited = {key: stored[key] for key in ("intencion", "pedido", "descripcion")
                 if stored and key in stored}
    candidate = {**inherited, **g}
    if candidate.get("segundos") in (None, ""):
        candidate["segundos"] = (stored or {}).get("segundos", 0)
    notices = story_warnings(candidate, pace, audience)
    report = verify_script(work_folder(), candidate, recording_hooks(candidate), pace, notices, review_path, check_only)
    if check_only:
        return report
    g.pop("profile", None)
    g.pop("audience", None)
    warnings.extend(notices)
    # Only trusted, local checks can contribute positions. Never forward caller-provided review data.
    g.pop("reviewTerms", None)
    positions = recording_term_positions(g, audience)
    if positions:
        g["reviewTerms"] = positions
    g["ritmo"] = round(pace, 2)
    gid = gid or free_id()
    if isinstance(g.get("recursos"), dict) and isinstance(g["recursos"].get("archivos"), list):
        upload_resource_files(gid, g, files)
    saved = reloop.request("PUT", f"/api/preproduction/scripts/{gid}", g)
    summary = f"✔ Guion guardado: «{re.sub('<[^>]+>', '', saved['titulo'])}»"
    print_script_times(saved, pace, source, summary)
    for a in warnings:
        print(f"  ⚠️  {a}")
    print(f"ID {gid}")
    print(f"LINK {link(gid)}")
    if open_browser:
        webbrowser.open(link(gid))


def recording_edit(path):
    """What `recording` sends, read from its JSON: only «para_grabar» and/or «recursos» (the lines are not touched).

    Returns (edit, files, errors): `edit` has the fields the file brings (`null` empties it), `files` are the files
    `recursos.archivos` names by path (read from this computer, relative to the folder of the JSON), and `errors` is
    everything the server would refuse plus anything else the file carries.
    """
    g = read_json(path)
    if not isinstance(g, dict):
        return {}, [], ["el archivo tiene que ser un objeto con «para_grabar» y/o «recursos»"]
    edit = {field: g[field] for field in ("para_grabar", "recursos") if field in g}
    extra = [field for field in g if field not in edit]
    if not edit:
        return {}, [], ["el archivo no trae «para_grabar» ni «recursos»: es lo único que cambia «recording»"]
    if extra:
        return edit, [], [f"«recording» solo cambia «para_grabar» y «recursos», y el archivo trae también {', '.join('«' + field + '»' for field in extra)}: "
                          "sacalos (para cambiar las líneas o el resto del guion usá «save» con el guion.json completo)"]
    errors = recording_plan_errors(edit) + resources_errors(edit)
    files, file_errors = local_resource_files(edit, os.path.dirname(os.path.abspath(path)))
    return edit, files, errors + file_errors


def post_script_edit(gid, stored, edit, command):
    """Reject a stale edit if someone changed the script while files or timing data were being read."""
    try:
        return reloop.request("POST", f"/api/preproduction/scripts/{gid}", {**edit, "editado_base": stored["editado"]})
    except SystemExit as refused:
        if refused_with(refused, 409):
            sys.exit(f"✗ El guion {gid} cambió y no guardé la modificación. "
                     f"Revisalo con «show {gid}» antes de volver a usar «{command}».")
        raise


def save_recording(gid, path):
    """Changes only «para_grabar» and «recursos» of the script `gid`, uploading the files the JSON names by path.

    The version of the script is read first and sent back with the change (`editado_base`): if the script changed in
    between (the person corrected it on the page), nothing is overwritten and the message says what to do.
    """
    if not ID_PATTERN.fullmatch(gid):
        sys.exit("El id tiene que ser como 20261108-153000")
    edit, files, errors = recording_edit(path)
    if errors:
        sys.exit("✗ No lo guardé: " + "; ".join(errors) + ".")
    reloop.ensure_running()
    stored = stored_script(gid)
    if stored is None:
        sys.exit(f"✗ No hay un guion con el id {gid}: «recording» solo completa uno que ya está guardado (mirá los ids con «list», o creá el guion con «save»).")
    if isinstance(edit.get("recursos"), dict) and isinstance(edit["recursos"].get("archivos"), list):
        upload_resource_files(gid, edit, files)
    d = post_script_edit(gid, stored, edit, "recording")
    print(f"✔ «Para grabar» y recursos guardados en «{re.sub('<[^>]+>', '', d['titulo'])}» (las líneas quedaron como estaban)")
    for a in recording_warnings(edit, stored):
        print(f"  ⚠️  {a}")
    print(f"ID {gid}")
    print(f"LINK {link(gid)}")


def list_all():
    reloop.ensure_running()
    d = reloop.request("GET", "/api/preproduction")
    r = d.get("ritmo")
    print(f"Tu ritmo: {decimal_comma(r['valor'], 2)} palabras por segundo ({r.get('fuente')})" if r else
          f"Tu ritmo: sin medir (se usa {decimal_comma(AVERAGE_PACE)}, el promedio)")
    print(f"\nGuiones ({len(d['guiones'])}):")
    for g in d["guiones"]:
        print(f"  {g['id']}  {g['estado']:10s} {duration_label(g.get('segundos'))} · {g['palabras']} palabras · {g['ganchos']} gancho(s) · "
              f"{re.sub('<[^>]+>', '', g['titulo'])}  →  {link(g['id'])}")
        print(f"      {intent_summary({'intencion': g.get('intencion'), 'forma': g.get('forma'), 'pedido': {'tipo': g.get('pedido')}})}")
    print(f"\nEstilos ({len(d['estilos'])}):")
    for e in d["estilos"]:
        print(f"  {e['id']}  {e['nombre']} · {e.get('segundos') or '?'} s · cambia cada {e.get('cambio') or '?'} s")


def print_recording(g):
    """«Para grabar» and «Recursos para compartir» of a script, as `show` prints them (nothing when it has neither)."""
    plan = g.get("para_grabar") or {}
    if plan.get("gancho") or plan.get("porque") or plan.get("preparar") or plan.get("orden"):
        print("\nPara grabar:")
        if plan.get("gancho") or plan.get("porque"):
            print(f"  Gancho recomendado: {'G' + str(plan['gancho']) if plan.get('gancho') else '(ninguno)'} · {plan.get('porque') or '(sin motivo)'}")
        for title, items in (("Preparar", plan.get("preparar")), ("Orden para grabar", plan.get("orden"))):
            for number, item in enumerate(items or [], 1):
                print(f"  {title if number == 1 else ' ' * len(title)} {number}. {item}")
    resources = g.get("recursos") or {}
    if resources.get("archivos") or resources.get("mensaje") or resources.get("pregunta"):
        print("\nRecursos para compartir:")
        if request_of(g).get("palabra"):
            print(f"  Palabra que comentan: {request_of(g)['palabra']}")
        for file in resources.get("archivos") or []:
            print(f"  Archivo {file['id']}  {file['nombre']} ({file['tipo']}, {max(1, round(file['bytes'] / 1024))} KB)")
        print(f"  Mensaje: {resources.get('mensaje') or '(falta)'}")
        print(f"  Pregunta que sigue: {resources.get('pregunta') or '(falta)'}")


def show(gid):
    reloop.ensure_running()
    g = reloop.request("GET", f"/api/preproduction/scripts/{gid}")
    strip_tags = lambda t: re.sub(r"<[^>]+>", "", (t or "").replace("<br>", " / "))
    chosen_hook = g["ganchos"][g.get("elegido", 0)]
    print(f"# {strip_tags(g['titulo'])}  ({g['estado']}, {duration_label(g.get('segundos'))}, "
          f"estilo {g['estilo'].get('nombre')}, forma {SHAPES.get(g.get('forma'), g.get('forma') or 'sin formato')})")
    print(f"Intención, formato y pedido: {intent_summary(g)}")
    print(f"Idea: {g.get('idea') or '(sin idea guardada)'}\n")
    def print_direction(shots, note):
        for shot in shots or []:
            print(f"      🎥 {shot_line(shot)}")
        if note:
            print(f"      🎭 {strip_tags(note)}")

    for i, x in enumerate(g["ganchos"]):
        print(f"{'→' if i == g.get('elegido', 0) else ' '} Gancho {i + 1}: {strip_tags(x['dice'])}  [placa: {strip_tags(x['placa'])}]")
        print_direction(x.get("tomas"), x.get("como_decirlo"))
    for k, v in enumerate(g.get("variantes") or [], 2):
        print(f"  Gancho extra {k}: {strip_tags(v['dice'])}  [placa: {strip_tags(v.get('placa'))}]")
        print_direction(v.get("tomas"), v.get("como_decirlo"))
    print()
    for i, p in enumerate(g["partes"], 1):
        print(f"{i:2d}. [{p['formato']}] {strip_tags(p['texto'])}  ({strip_tags(p.get('pantalla'))})")
        print_direction(p.get("tomas"), p.get("como_decirlo"))
    closing_label = closing_name(request_of(g).get("tipo")).capitalize()
    print(f"\n{closing_label}: {strip_tags(g.get('cierre')) or ('(sin cierre)' if request_of(g).get('tipo') == 'ninguno' else '(falta)')}")
    if request_of(g).get("palabra") or request_of(g).get("que"):
        print(f"  Comentan «{request_of(g).get('palabra') or '–'}» y reciben: {request_of(g).get('que') or '–'}")
    print_direction(g.get("cierre_tomas"), g.get("cierre_como_decirlo"))
    for k, alternative in enumerate(g.get("cierres_extra") or [], 2):
        print(f"  Opción {k}: {strip_tags(alternative)}")
    if g.get("descripcion"):
        print(f"\nDescripción de la publicación:\n{g['descripcion']}")
    print_recording(g)
    print("\n" + json.dumps(g, ensure_ascii=False, indent=1))
    return chosen_hook


def add_hook(gid, says, card, angle, *, review_path=None, check_only=False):
    if not word_count(says):
        sys.exit("Falta el texto del gancho. Escribí lo que vas a decir en --says.")
    if not check_only:
        reloop.ensure_running()
    script = reloop.request("GET", f"/api/preproduction/scripts/{gid}")
    variants = [variant for variant in script.get("variantes") or [] if variant.get("dice")]
    if len(variants) + 1 >= MAX_HOOK_NUMBER:
        sys.exit(f"El guion ya tiene {MAX_HOOK_NUMBER} ganchos. Elegí cuáles querés conservar antes de sumar otro.")
    variants.append({"dice": says, "placa": card, "angulo": angle})
    angle_error = too_long(visible_text(angle), MAX_ANGLE_LENGTH, f"El gancho extra {len(variants) + 1}: el ángulo")
    if angle_error:
        sys.exit(f"✗ No lo guardé: {angle_error}.")
    pace, source = saved_pace()
    candidate = {**script, "variantes": variants}
    notices = story_warnings(candidate, pace, {})
    report = verify_script(work_folder(), candidate, recording_hooks(candidate), pace, notices, review_path, check_only)
    if check_only:
        return report
    saved = post_script_edit(gid, script, {"variantes": variants}, "hook")
    title = re.sub("<[^>]+>", "", saved["titulo"])
    print_script_times(saved, pace, source, f"✔ G{len(variants) + 1} guardado en «{title}»")
    for warning in notices:
        print(f"  ⚠️  {warning}")
    print(f"LINK {link(gid)}")


# ---------------------------------------------------------------- copying a video's style
def shot_changes(video):
    """The seconds where the shot changes (ffmpeg scene detection, on a tiny scaled copy so it is fast)."""
    r = subprocess.run([ff.ffmpeg(), "-hide_banner", "-nostats", "-i", video, "-an", "-vf", "scale=160:-2,select='gt(scene,0.3)',showinfo",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = []
    for t in (float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)):
        if not out or t - out[-1] > 0.4:   # two cuts close together (a flash) count as one
            out.append(t)
    return out


def measure_style(video):
    if not os.path.exists(video):
        sys.exit(f"No encuentro el video «{video}»")
    os.makedirs(STYLES_DIR, exist_ok=True)
    dur = ff.duration(video)
    if dur <= 0:
        sys.exit("No pude leer ese video. Probá con un MP4 o un MOV.")
    print(f"… midiendo y transcribiendo «{os.path.basename(video)}» ({mmss(dur)})", flush=True)
    words = words_of(video)
    if len(words) < 8:
        sys.exit("En este video casi no se escucha a nadie hablando: para copiar un estilo de guion hace falta un video con voz.")
    shots = len(shot_changes(video)) + 1
    phrases = [{"de": round(s["s"], 1), "a": round(s["e"], 1), "texto": s["t"]} for s in reloop.segments(words)]
    eid = new_id()
    data = {"id": eid, "archivo": os.path.basename(video), "segundos": round(dur), "planos": shots, "cambio": round(dur / shots, 1),
             "palabras": len(words), "ritmo_ref": round(pace_of(words) or 0, 2), "transcripcion": " ".join(w["word"] for w in words)[:8000],
             "frases": phrases}
    with open(os.path.join(STYLES_DIR, f"{eid}.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"✔ Dura {mmss(dur)}, tiene {shots} planos (cambia cada {decimal_comma(dur / shots)} s) y {len(words)} palabras.")
    print("\nLo que dice, frase por frase (puede estar en otro idioma: se copia la forma, nunca el texto):")
    for x in phrases:
        print(f"  [{mmss(x['de'])}] {x['texto']}")
    print(f"\nID {eid}")
    print("Ahora escribí estilo.json con: nombre (2 a 4 palabras), resumen (una línea), estructura "
          f"[{{parte, de, a, que_hace}}], ritmo, forma ({'|'.join(SHAPES)}), pedido ({'|'.join(REQUEST_TYPES)}), "
          f"gancho y cierre (una línea cada uno). Guardalo con: preproduction.py save-style {eid} estilo.json")


def save_style(eid, path):
    if not ID_PATTERN.fullmatch(eid):
        sys.exit("El id tiene que ser el que te dio «style» (como 20261108-153000)")
    p = os.path.join(STYLES_DIR, f"{eid}.json")
    measured_style = read_json(p) if os.path.exists(p) else {}
    e = {**measured_style, **read_json(path)}
    for k in ("segundos", "planos", "cambio", "archivo", "transcripcion"):   # the measured values win
        if k in measured_style:
            e[k] = measured_style[k]
    if not e.get("nombre") or not e.get("estructura"):
        sys.exit("Al estilo le falta «nombre» o «estructura».")
    style_errors = [x for x in (choice_error("forma", e.get("forma"), SHAPES), choice_error("pedido", e.get("pedido"), REQUEST_TYPES),
                                 too_long(visible_text(str(e["nombre"])), MAX_STYLE_NAME_LENGTH, "El nombre del estilo")) if x]
    if style_errors:
        sys.exit("✗ No lo guardé: " + "; ".join(style_errors) + ".")
    reloop.ensure_running()
    d = reloop.request("PUT", f"/api/preproduction/styles/{eid}", e)
    print(f"✔ Estilo «{d['nombre']}» guardado ({d.get('segundos')} s, cambia cada {decimal_comma(d.get('cambio') or 0)} s). Ya se puede usar en un guion → {link()}")


def show_style(eid):
    reloop.ensure_running()
    print(json.dumps(reloop.request("GET", f"/api/preproduction/styles/{eid}"), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="preproduction.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMANDO")
    s = commands.add_parser("pace", help="mide tu ritmo de habla"); s.add_argument("files", nargs="*")
    s = commands.add_parser("save", allow_abbrev=False, help="revisa y guarda un guion en Reloop")
    s.add_argument("file"); s.add_argument("--id"); s.add_argument("--open", action="store_true", help="abrirlo en Reloop")
    add_review_options(s)
    s = commands.add_parser("recording", help="completa «para_grabar» y «recursos» de un guion ya guardado, sin tocar las líneas")
    s.add_argument("id"); s.add_argument("file", help="un JSON con «para_grabar» y/o «recursos» (sintaxis en la ayuda de este archivo)")
    commands.add_parser("list", help="tus guiones, estilos y ritmo")
    commands.add_parser("learnings", help="qué enseñan los reels publicados, con sus números")
    s = commands.add_parser("show", help="un guion completo"); s.add_argument("id")
    s = commands.add_parser("hook", allow_abbrev=False, help="suma un gancho y estima cada versión por separado")
    s.add_argument("id"); s.add_argument("--says", required=True); s.add_argument("--card", default=""); s.add_argument("--angle", default="")
    add_review_options(s)
    s = commands.add_parser("style", help="mide un video para copiar su estilo"); s.add_argument("video")
    s = commands.add_parser("save-style", help="guarda el estilo que escribió Claude"); s.add_argument("id"); s.add_argument("file")
    s = commands.add_parser("show-style", help="un estilo guardado"); s.add_argument("id")
    s = commands.add_parser("recorded", help="marca un guion como grabado"); s.add_argument("id")
    s = commands.add_parser("open", help="abre Guiones en Reloop"); s.add_argument("id", nargs="?")
    s = commands.add_parser("delete", help="borra un guion"); s.add_argument("id")
    s.add_argument("--confirm", action="store_true", required=True, help="hace falta para borrar")
    a = parser.parse_args()
    if a.command == "pace":
        measure_pace(a.files)
    elif a.command in ("save", "hook"):
        try:
            if a.command == "save":
                report = save(a.file, a.id, a.open, review_path=a.review, check_only=a.check)
            else:
                report = add_hook(a.id, a.says, a.card, a.angle, review_path=a.review, check_only=a.check)
        except ScriptReviewError as error:
            raise SystemExit(str(error)) from error
        if a.check:
            print(json.dumps(report))
            sys.exit(1 if report["errors"] else 0)
    elif a.command == "recording":
        save_recording(a.id, a.file)
    elif a.command == "list":
        list_all()
    elif a.command == "learnings":
        import reel_learnings   # it reads this module: only when the command asks for it
        reel_learnings.show_learnings()
    elif a.command == "show":
        show(a.id)
    elif a.command == "style":
        measure_style(a.video)
    elif a.command == "save-style":
        save_style(a.id, a.file)
    elif a.command == "show-style":
        show_style(a.id)
    elif a.command == "recorded":
        reloop.ensure_running()
        g = reloop.request("POST", f"/api/preproduction/scripts/{a.id}", {"estado": "grabado"})
        print(f"✔ «{re.sub('<[^>]+>', '', g['titulo'])}» quedó como grabado")
    elif a.command == "open":
        reloop.ensure_running()
        webbrowser.open(link(a.id))
        print(f"✔ {link(a.id)}")
    elif a.command == "delete":
        reloop.ensure_running()
        reloop.request("DELETE", f"/api/preproduction/scripts/{a.id}")
        print("✔ Guion borrado")
