# Perfiles, recursos y correcciones

La edición sin persona usa el estilo `ekia` y excluye todos los recursos personales. Un perfil nuevo puede empezar sin ficha. El informe avisa que falta su configuración privada.

## Proyectos de una persona

Para una marca de la misma persona usá `--profile ana/taller`. Esa misma identidad va en `para: ana/taller` y en el campo `profile` del guion. El ejemplo reserva cada pieza en `3 Edited/ana/projects/taller/<toma>/vN/` y respeta una salida elegida con `--output`. Usá solo dos identificadores válidos separados por una barra. El estilo y la biblioteca siguen siendo nombres simples.

La ficha de la marca vive en `profiles/ana/projects/taller/director.json`. Aplicá los criterios comunes y las preferencias de esa ficha. Cada proyecto conserva su público, sus recursos y su aprendizaje en forma independiente. Los ajustes se guardan en `profiles/.learned/ana/projects/taller/<estilo>.json`. Para habilitar un catálogo propio, indicá `"library": "taller"` en la ficha y `"owner": "ana/taller"` en `assets/ana/projects/taller/resources/director.json`. Sin catálogo se omiten esos recursos.

Si la carpeta del editor tiene `plantillas/edicion.json`, los nombres de las carpetas de proyectos y recursos para las fichas, los archivos de producción y el catálogo se leen de `perfil.proyectos` y `perfil.recursos`. Cada valor debe ser un nombre simple. El historial privado de `.learned` siempre se guarda en `projects`.

## Preferencias confirmadas en Reloop

Antes de escribir un guion, leé lo que la persona confirmó con `preproduction.py preferences --profile ana/taller --json`. Incluye lo del proyecto, lo del perfil y lo que vale para todos los pedidos. Cada preferencia trae su alcance en `scope` (`document`, `project` o `profile`) y a qué apunta en `target`. Un permiso para una sola pieza tiene alcance `document` y se lee con `preproduction.py preferences <id> --json`.

Las guarda, ignora y quita solo la persona, desde el chat de una idea o de un guion. Al guardar un guion con `profile`, el kit le dice a Reloop ese identificador y nada más. La ficha privada queda en la carpeta de trabajo.

## Preparar la ficha

Guardá la configuración en la carpeta de trabajo privada. Para el perfil de ejemplo `ana`, el archivo es `profiles/ana.director.json`.

```json
{
  "style": "ekia",
  "graphics": "2d",
  "library": "ilustraciones-ana",
  "preferences": {
    "brief": "Explicar cada paso y mantener el ejemplo a la vista.",
    "purpose": "Tutorial",
    "strength": 0.55,
    "music": "auto"
  },
  "captions": {"imagínate": "imaginate"}
}
```

Cada campo es opcional. El nombre de la persona, el estilo y la biblioteca se escriben en minúsculas, con letras de la a a la z y números. Después del primer carácter también se permiten `_` y `-`. El perfil de trabajo se debe indicar explícitamente o tomar de la identidad ya asignada al proyecto. La herramienta nunca deduce la identidad por la cara.

El estilo define la base. En `styles/<estilo>/director.json` se pueden indicar `graphics` y `preferences`. La ficha personal tiene prioridad y luego se aplican las correcciones aprendidas para esa combinación de persona y estilo. El pedido concreto de la pieza puede elegir otro estilo o gráficos. El estilo `kinetic` usa el motor kinético en vertical. Para un plano horizontal se informa el cambio al motor de EKIA. Otros estilos con carpeta propia reutilizan el motor de EKIA. Se leen las opciones visuales de `styles/<estilo>/reel_config.json` para el gancho y los subtítulos, sin rutas, instrucciones ni parámetros de salida.

- `graphics` admite `auto`, `2d` o `3d`. El valor predeterminado `auto` respeta las imágenes y los clips personales. Puede sumar plantillas pertinentes cuando el motor 3D local está disponible. El modo `2d` excluye las plantillas y el modo `3d` las prioriza sobre la biblioteca del perfil. Los [archivos del proyecto](usage.md#sumar-material-propio) tienen prioridad en los tres modos. Cargar el perfil o registrar una corrección no necesita Chromium.
- En `preferences`, `brief` orienta la dirección y `purpose` indica el objetivo. El [plan editorial](../editorial/plan.md) usa `strength`, `gap` y `emotion`. El intervalo `gap` separa los acentos visuales. Las pausas de voz pertenecen al montaje.
- `zoom` multiplica la intensidad de cámara, por encima de cero y hasta 1. `music` puede ser `auto` u `off`. `music_level_db` ajusta el fondo entre −40 y −18 dB.
- `captions` reemplaza palabras o frases sobre una copia de los subtítulos. Cada entrada conserva la cantidad de palabras. Se prioriza la frase más larga, se mantienen los signos y se conservan los tiempos originales. Limitá estas variantes a correcciones confirmadas para esa persona.

## Autorizar recursos

Si se declara `library`, creá `assets/ilustraciones-ana/director.json`. Poné junto a ese archivo únicamente imágenes, clips y música que esa persona tiene permiso de usar.

```json
{
  "owner": "ana",
  "catalog": [
    {"id": "page", "description": "Página en blanco", "family": "document", "kind": "image", "path": "page.png"},
    {"id": "finished", "description": "Documento con las secciones completas", "family": "document", "kind": "video", "path": "finished.mp4"}
  ],
  "music": [{"path": "tema.wav", "emotion": "calm"}]
}
```

El propietario debe coincidir con el perfil. Usá solo nombres de archivos de esa carpeta. Se rechazan enlaces simbólicos, rutas externas, clips sin duración de imagen útil y temas sin pista de audio. Hay hasta 64 apoyos por catálogo. Elegí identificadores únicos distintos de `camera` y descripciones concretas de hasta 140 caracteres. Usá la misma familia para estados de un mismo objeto. Las rutas se mantienen separadas de las descripciones que recibe el modelo local.

### Guardar tomas propias para reutilizar

Un clip del catálogo puede llevar tres etiquetas opcionales para elegirlo después. `place` dice dónde se grabó y `action` qué se hace, con hasta 60 caracteres cada una. `clear_zone` marca dónde queda lugar para un texto (`top`, `center` o `bottom`), con los mismos valores que `text_zone` en el reel de texto corto.

```json
{"id": "desk_writing", "description": "Manos escribiendo en un cuaderno", "kind": "video", "path": "desk_writing.mp4",
 "place": "escritorio", "action": "escribe a mano", "clear_zone": "top"}
```

Grabá cada toma de 20 segundos o más, con el celular quieto y sin hablar, para poder usar tramos distintos.

## Aprender sin mezclar preferencias

El módulo `director.learning` acepta un pedido explícito mediante `learn(model, workspace, profile, style, feedback="Menos zoom y más pausas")`. El modelo clasifica la intención. Los cambios que puede aplicar el programa son acotados y las rutas nunca las decide el modelo. Una instrucción ambigua puede dar lugar a una interpretación equivocada. Revisá `changes` y `reason` al guardarla.

- «Menos zoom» reduce en 0,2 el multiplicador de cámara. «Menos intensidad» cambia en 0,1 la intensidad general. Los ajustes relativos de estos dos parámetros tienen pisos de 0,25 y 0,1 respectivamente.
- «Más pausas» suma medio segundo entre acentos, respetando la separación inicial de cada formato. «Menos música» baja 3 dB el fondo. «Sin música» lo desactiva. El sistema avisa si alcanza un límite.
- «Sin 3D» pide gráficos planos. «Elegí los gráficos según el contenido» activa el modo automático para esta persona y estilo. «Volvé al zoom original» quita solo el ajuste aprendido de cámara.

El historial local de cada combinación se guarda en `profiles/.learned/<persona>/<estilo>.json`, ignorado por Git en la carpeta de trabajo de Slate. Se registran los ajustes, su origen y el instante UTC. El texto libre de la corrección no se guarda allí.

Para comparar retención, usá `learn(None, workspace, profile, style, metrics=datos)`. Este es un ejemplo ficticio del JSON de entrada.

```json
{
  "field": "gap",
  "orientation": "vertical",
  "baseline": {"value": 2.5, "retention": 0.42},
  "variant": {"value": 3, "retention": 0.5}
}
```

Compará el mismo contenido, público, intervalo y definición de retención, con un único parámetro diferente. Importá la retención como fracción entre 0 y 1. El ritmo se compara por formato (`vertical` por defecto). La intensidad general (`strength`) se aplica a todo el estilo de la persona. Se conserva la base si ya no coincide con la configuración, si hay una corrección explícita vigente o si la variante no mejoró. Si la retención observada es mayor, la siguiente edición prueba la variante y queda registrada la comparación. Estos datos no prueban causalidad ni se consultan automáticamente en redes.

Desde `tools/`, ejecutá `../python/bin/python -m pytest -n 0 tests/test_director_profiles*.py tests/test_b_roll.py` para verificar perfiles, subtítulos, recursos, límites y aprendizaje.

## Público de una pieza

Usá `preferences.audience` para indicar a quién se dirige la pieza. Es opcional para cualquier estilo. En la raíz del proyecto, junto a `project.txt`, un `audience.json` reemplaza el objeto completo si se habla a otro público. Un objeto vacío quita los criterios del perfil. Para volver a los valores del perfil retiralo del proyecto.

```json
{
  "intent": "vender",
  "viewer": "Personas que gestionan un consultorio",
  "problem": "Quedan turnos vacíos cuando un paciente se olvida.",
  "stakes": "Se pierde una hora de atención.",
  "fear": "Molestar con mensajes repetidos.",
  "attempts": "Recordar los turnos por teléfono.",
  "objection": "¿Voy a tener que cargar todo de nuevo?",
  "benefit": "Revisar las confirmaciones en la agenda.",
  "proof": "Mostrar una reserva de prueba y su confirmación.",
  "action": "Pedir una demostración.",
  "jargon": {"CRM": "agenda de clientes"}
}
```

Todos los campos son opcionales. Los textos admiten hasta 400 caracteres. `intent` acepta `vender`, `educar`, `inspirar` o `entretener`. Usá hasta 40 entradas en `jargon`, con la palabra o expresión y su explicación en lenguaje cotidiano. El control señala la primera mención si no encuentra antes esa explicación literal. No modifica la transcripción. Los supuestos del perfil orientan al modelo y nunca prueban una afirmación del guion.

La identidad visual y sonora es independiente. En `preferences.identity` se puede indicar `pixel` para los motores kinéticos compatibles. Se transmite en `editorial.identity` para trabajos verticales sin prioridad explícita del 3D. Con `classic` o sin identidad se conserva el comportamiento anterior. El público no viaja en el trabajo del motor gráfico.

### Reservar frases para animaciones del estilo

Si el estilo ya anima ciertas expresiones, declará esas expresiones literales en la raíz de `styles/kinetic/director.json`. Por ejemplo, con la identidad `pixel` seleccionada en el perfil o en el estilo se puede usar esta configuración.

```json
{
  "animation_terms": {
    "pixel": ["ia", "inteligencia artificial", "verificado", "sin sumar horas"]
  }
}
```

El mapa es opcional. Cada clave debe ser una identidad válida (`pixel` o `classic`) y su valor, una lista de expresiones con palabras. Solo se aplica la lista de la identidad activa en kinético vertical con gráficos `auto` o `2d`. Las palabras deben estar completas, seguidas y en la misma frase de la transcripción con las correcciones del perfil. Se ignoran mayúsculas, tildes y puntuación. Por ejemplo, «I.A.» coincide con «ia» y «día» queda fuera.

El director reserva la frase entera y 0,8 segundos a cada lado. Si una imagen fija de la biblioteca personal invade ese intervalo, la omite de la propuesta automática y deja el veredicto `reserved_animation` en `decisions`. Conserva los videos, las plantillas y el material de `--assets`. La reserva deja espacio para las animaciones que implemente el estilo. El catálogo sigue disponible para elegir cualquier apoyo autorizado en `draft.json` antes de ejecutar `finish`.
