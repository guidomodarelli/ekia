# Del crudo al video revisado

El director usa el Python del kit y la copia de Slate registrada en `.instalado`. La primera ejecución descarga unos 3,4 GB del [modelo local](runtime.md). Las decisiones, los archivos de trabajo y la revisión quedan en tu computadora. Este comando guarda el resultado localmente. La entrega en Reloop es un paso independiente.

## Preparar un reel vertical con Slate

Para una versión de Reels o TikTok, empezá con `--draft`. El equipo de creación prepara la historia visual antes de cerrar la locución. El plan por toma se guarda junto al destino como `reel_vN.story.json` siguiendo `plantillas/relato.json` de la carpeta de edición. Si el audio ya existe, conservá sus palabras y tiempos al construir las acciones. `finish` comprueba el plan antes de preparar música y escenas. En el estilo EKIA, identificá el rótulo de apertura con `id: "hook"`. Si el trabajo ya tiene una historia, también se comprueba aunque se use un nombre de salida propio.

El director revisa el montaje técnico en privado y puede corregirlo hasta en tres intentos. Después presenta el mejor intento válido como borrador. La lectura de la copia muda y de la experiencia completa le corresponde a un revisor independiente. Verificá el archivo publicado en su carpeta con las reglas vigentes de Slate antes de compartirlo. Si falta evidencia, la revisión sigue pendiente.

## Voz de estudio en el proyecto

En una carpeta de Slate se aplica el mismo criterio al usar el motor público o Kinetic. La ficha privada asocia cada original con `voz: real | <sha256>` o `voz: generada | <sha256>`. Si el origen es dudoso, consultalo una vez por grabación. La preparación genera la voz humana de estudio antes de los efectos. Una aprobación existente tiene prioridad. Si falla, recuperá la pista de la misma versión antes de continuar. El motor no acepta otra locución en el pedido. El control de voz tapada compara el archivo final con la pista preparada de ese intento o el máster confirmado. Para una fuente sin tratamiento conserva la referencia original.

Para pausas o acentos seguí `verification/studio.md` de Slate. Una versión vieja puede servir de referencia de intención. Mantené la pista elegida hasta la última sílaba. En una revisión compará voz y mezcla al mismo nivel y escuchá el cierre en mono bajo.

## Editar en un paso

Desde la carpeta del kit en Linux o macOS, pasá una o varias grabaciones en el orden en que querés verlas.

```bash
python/bin/python tools/auto_edit.py "crudo.mp4"
python/bin/python tools/auto_edit.py "inicio.mov" "cuerpo.mp4" --profile ana --brief "Mostrar cómo se hace una reserva"
python/bin/python tools/auto_edit.py "demo.mp4" --assets "fotos y clips"
```

En PowerShell, desde esa misma carpeta, usá el Python de Windows.

```powershell
python/Scripts/python.exe tools/auto_edit.py "crudo.mp4"
```

El comando comprueba la imagen, detecta la orientación, elige tomas, transcribe y ajusta los cortes. Después [observa el material](perception.md), elige [el gancho y los apoyos](direction.md), prepara el sonido y ejecuta el motor. Conserva la imagen si en un clip falta la voz. El perfil se toma del proyecto de destino o del pedido. Sin una identidad conocida se usa el estilo base sin recursos de otra persona.

La salida habitual es `3 Edited/<nombre de la primera toma>/v1/reel_v1.mp4`: cada versión tiene su carpeta (`v1/`, `v2/`…) con el video, sus informes, la revisión y la carpeta privada `reel_v1.work/`. La siguiente versión libre continúa la numeración. Los cortes y las transcripciones de los crudos van aparte, en `cuts/`. Políticas y recursos disponibles dependen del [perfil y el estilo](profiles.md).

| Opción | Cuándo usarla |
|---|---|
| `--profile ana` | Elegir la ficha y su catálogo. |
| `--style ekia` o `--style kinetic` | Pedir un estilo concreto. El kinético requiere un vertical con voz y rostro visible. Si era una preferencia implícita y el plano resulta incompatible, se informa y se usa el motor base. Un estilo exigido expresamente se respeta o se explica por qué no se puede aplicar. |
| `--graphics auto`, `2d` o `3d` | Elegir cómo se ofrecen las [plantillas 3D](scenes.md) para esta edición. Sin una preferencia se usa `auto`. |
| `--assets "fotos y clips"` | Sumar [apoyos visuales de esta edición](library.md). EKIA describe los archivos localmente y elige cuándo usarlos. |
| `--format vertical` o `--format horizontal` | Cambiar el formato inferido de la primera toma. |
| `--brief "Explicar el primer paso"` | Dar contexto para esta edición sin modificar las preferencias. |
| `--comment "¿Y si no tengo tiempo?"` | Mostrar al empezar el comentario que responde el video, sin el nombre de quien lo escribió. Necesita el estilo kinético. |
| `--series-day 8/22` | Dejar fijo en pantalla «Día 8 de 22». El total es opcional. En Reloop, el día es el lugar del episodio en su serie. Necesita el estilo kinético. |
| `--music "tema.wav"` o `--no-music` | Seleccionar una pista autorizada o dejar la edición sin acompañamiento nuevo. Se conserva el sonido de origen. |
| `--output "salida.mp4"` | Elegir una ruta libre. El comando se detiene si ya existe la versión o uno de sus archivos. |
| `--workspace "carpeta"` | Indicar una instalación de confianza de Slate que contiene los motores. Esa carpeta provee código que se ejecutará en la edición. |

## Sumar material propio

Con `--assets` indicá una carpeta con 1 a 64 fotos o videos que tengas autorización para usar. Basta con los archivos del primer nivel. Las subcarpetas se omiten y los enlaces se rechazan. El programa reserva espacio en la versión privada para las copias completas con sus metadatos. Esos recursos quedan disponibles solo en esa edición.

El catálogo admite hasta 64 recursos. Los archivos de este proyecto tienen prioridad. Si una ilustración no aclara la frase, el director puede dejar la toma original.

- En `auto`, primero entran los recursos del proyecto y del perfil. Si hay diálogo y lugar para plantillas, se renderiza un cuadro de prueba local, sin descargar componentes. Cuando la prueba funciona, el director puede elegir también animaciones 3D según la frase. Si falla, avisa y sigue con los recursos autorizados.
- En `2d`, se usan únicamente los archivos del proyecto y del perfil. No se abre el navegador para probar el motor 3D.
- En `3d`, las plantillas tienen prioridad sobre el perfil, incluso si una imagen personal comparte identificador. Un fallo al generar una animación elegida se informa y detiene la entrega en cualquier modo.

## Participar antes del render

Para elegir antes de exportar, agregá `--draft`. El primer comando prepara el corte, el análisis y un borrador editable. El segundo retoma ese mismo trabajo.

```bash
python/bin/python tools/auto_edit.py "crudo.mp4" --draft --output "primera.mp4"
python/bin/python tools/auto_edit.py finish "primera.work/draft.json" --check
python/bin/python tools/auto_edit.py finish "primera.work/draft.json"
```

Con `--check` ves qué se muestra en cada frase, qué falta y si cada [pantalla se lee en el celular](screens.md#que-se-lea-en-el-celular), sin exportar ni preparar el modelo.

Abrí `draft.json` y modificá solamente lo que te interese.

- `hook` contiene una o dos líneas. `emotion` admite `neutral`, `calm` y `urgent`.
- `visual_reviews` empieza vacío. Usá solo los modos que autorizó la persona. Con `["autonomy", "independence"]` la primera copia conserva los apoyos que se entienden de un vistazo y la segunda intenta quitar todas las palabras. Las dos omiten sonido y subtítulos. Si una explicación ya forma parte de un recurso, prepará una variante desde la fuente editable. El diagnóstico sin palabras es opcional. Las copias propias del kit se guardan en `review/previews/autonomy.mp4` y `review/previews/independence.mp4`. El SRT acompaña la versión en `review/`. Con la plantilla del editor se usan la carpeta de avances y los nombres de archivo que establece el proyecto.
- `captions` admite una palabra por posición. Cada una hereda el tiempo del corte y conserva la transcripción original aparte.
- `cues` usa `word_index` contando desde cero. Cada marca puede ser `focus`, `warning`, `action`, `result` o `rest`. La [guía de edición](../editorial/plan.md) detalla intensidad y separación.
- `inserts` admite solo un `id` permitido por `catalog.json`, sus tiempos de inicio y fin en segundos (`start`, `end`) y el motivo opcional en `reason`. Se exige orden y se rechazan solapes y rutas ajenas al catálogo.
- `cases` y `scenes` empiezan vacíos. Sirven para mostrar un caso con sus datos mientras la voz nombra las categorías. Ver [qué muestra cada frase](concepts.md).

Para seguir el mismo objeto a través de varios planos, el motor recibe la familia de cada recurso desde el catálogo autorizado. Si un recurso no tiene familia, se usa su propio identificador. Las correcciones de continuidad conservan esa asociación. El borrador rechaza el campo `family` en `inserts`.

Para elegir qué muestra cada frase mirando el video, subí el corte con `reloop.py upload … --scenes "primera.work/draft.json"`. En «Escenas» se prueba otra forma u otro canal y se puede volver atrás. Después `reloop.py scenes pull <id> "primera.work/draft.json"` deja lo elegido en el borrador y rehace solo las vistas previas afectadas. Una vista previa es un cuadro del borrador, y el video final se revisa entero igual. El estilo kinético y las plantillas 3D no tienen vista previa.

Conservá la carpeta entera junto a la salida. `finish` mantiene el corte, el gancho y el pedido de esta pieza. Por ejemplo, `--brief "solo voz"` sigue evitando una base musical nueva. Si elegiste una pista con `--music`, se conserva una copia local. Para cambiar esa decisión al terminar, usá `finish` con `--music` o `--no-music`. Si preparaste el borrador con `--workspace`, pasá la misma opción al terminar.

La versión guarda en `assets/` sus propios apoyos y el índice visual. Podés mover los originales después de preparar el borrador. Al terminar se comprueban el perfil, el índice y las copias de los recursos sin pedir nuevas descripciones. La sesión recuerda los identificadores y tipos habilitados al preparar el borrador. Si se retira una imagen elegida, la edición se detiene aunque exista una plantilla con el mismo nombre. Se renderizan solo las plantillas elegidas, sin repetir la prueba de disponibilidad. Para elegir otra carpeta de apoyos, creá una nueva versión. El video vuelve a pasar por todos los controles antes de la entrega.

## Aprender de una corrección

```bash
python/bin/python tools/auto_edit.py learn --profile ana --feedback "Usá menos zoom"
python/bin/python tools/auto_edit.py learn --profile ana --metrics "comparacion.json"
```

La corrección se guarda para la persona y el estilo elegidos. La [guía de perfiles](profiles.md) explica el archivo de retención y cómo volver a las preferencias originales.

## Revisar la entrega

El archivo `.director.json` conserva las decisiones, los intentos, sus controles y los ajustes. Las palabras quedan en `.words.json` y las rutas de los cortes en `.cuts.json`. Los intentos y sus diagnósticos se guardan en la carpeta de trabajo. Cada corrección se vuelve a renderizar y revisar, hasta tres intentos en total. Si persiste un error se detiene la entrega. Los avisos quedan identificados para consulta.

Los avances y diagnósticos van a stderr. El resultado de una ejecución correcta es JSON en stdout. El código de salida es 0 al completar, 1 si no se pudo procesar, 2 por uso incorrecto y 130 por cancelación con Ctrl+C. No hay preguntas interactivas.

### Estilo kinético con acabado de cristal

Para aplicar cristal, metal y brillo naranja a las palabras clave de una pieza, empezá el argumento `--brief` con `[cristal]` y elegí `--style kinetic`. Por ejemplo, `--style kinetic --brief "[cristal] Mostrá cómo cambia el tiempo de espera en cada paso"`. El marcador se aplica a la composición kinética con HyperFrames. La palabra «cristal» dentro de una frase no cambia el estilo. Para exigir el motor local, usá `EKIA_HYPERFRAMES=on`.
