# web/src

- `comun.ts`: script clásico (IIFE) compilado a `/comun.js`, que va primero en el `<head>`.
- `app/`: la app de Reloop, en React 19 con React Compiler, TanStack Router y TanStack Query. La sirven
  `web/reloop-app.html` (en las rutas de `public/app-routes.json`) y `web/404.html` (cualquier otra dirección).
- `ui/`: los componentes compartidos, sobre [ReUI](https://reui.io/) (AGENTS.md, «Librería de componentes»).
- `attentive-dock/`: el botón flotante de Faro (DOM plano; la app lo monta desde `AppLayout` con
  `ClaudeAttentiveProvider`).

**Los textos largos** no se cortan nunca. El servidor rechaza con 400 el que pasa su límite (`withinLimit`, en
`server/storage/document-text.ts`) y dice cuál, cuánto tiene y cuánto se admite. Las cajas no llevan `maxLength`: la página
conserva lo escrito y muestra ese motivo. La que tiene que avisar antes de mandar usa el mismo mensaje (`tooLong`, en
`comun/length-limits.ts`) y las herramientas del kit lo repiten (`tools/text_limits.py`; los `*-parity.test.ts` los comparan).

## Los componentes (`ui/`)

`ui/reui/` es el código de ReUI y shadcn, instalado con el CLI (`bunx shadcn@4.23.1 add @reui/<nombre> --path
web/src/ui/reui`, desde `reloop/`, con el Bun del kit; `components.json` tiene el registro `@reui` y el estilo
`radix-nova`). Solo lo importan los componentes de `ui/`; las páginas usan esos (un test lo controla:
`tests/ui/component-boundary.test.ts`). Al sumar uno con el CLI, el CLI quiere escribir variables en `ui/theme.css`:
dejá las que ya están (son las de ReUI, con el violeta de Reloop como `--primary`).

La insignia viene de ReUI `ui-sdk-nova`. Los plegables, casillas, interruptores, botones de alternancia, barras de
progreso, separadores, grupos de radio y pestañas usan los primitivos de `@ui-sdk/react` con las clases y los tokens de Nova de Reloop.
Las versiones de `@ui-sdk/react` y `@ui-sdk/core` se fijan juntas.

Los componentes compartidos son ReUI tal cual: no le cambian radio, borde, fondo, alto ni colores (salvo la regla «Sin
cards», que en `Notice` cambia la caja por una línea). Solo usan tokens de ReUI: `tests/ui/theme-variants.test.ts`
falla si uno vuelve a la paleta vieja.

| Archivo                  | Qué trae                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme.css`              | Tailwind v4 y los tokens de ReUI tal cual (shadcn `neutral` más `success`, `warning`, `info`, `invert`), claros en `:root` y oscuros en `.dark`; de Reloop quedan solo las letras (`font-sans`, `display-title`) y el violeta como `--primary`. Más las capas `--layer-*`, las animaciones y las variantes de estado (`data-open:`, `data-checked:`… leen el `data-state` de Radix). La paleta vieja (`ink`, `paper`, `line`, `brand`, `gold-*`, `stage-*`, `status-*`…) es un alias TEMPORAL de esos tokens.                                                                         |
| `button.tsx`             | `Button`, el de ReUI: `variant` `default` (el violeta, por defecto), `outline`, `secondary`, `ghost`, `destructive`, `link`; `size` `default`, `xs`, `sm`, `lg`, `icon`, `icon-xs`, `icon-sm`, `icon-lg`. Reloop suma `type="button"` por defecto. `IconButton` (`ghost` por defecto, `label` como nombre y tooltip, `tooltipSide`).                                                                                                                                                                                                                                                  |
| `fields.tsx`             | `TextInput`, `AutoGrowTextarea`, `SelectField` (el select nativo), `Checkbox`, `Switch`, `Slider`, `Label`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `place-select.tsx`       | `PlaceSelect`: el número de una fila en una lista con orden. Elegir otro la mueve a ese lugar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `dialog.tsx`             | `Dialog` (centrado; `size` `default`, `wide` o `full`, casi toda la pantalla, para un visor que necesita el lugar; `onKeyDown` para sus propias teclas) y `Sheet` (desde un borde: las hojas del celu, paneles).                                                                                                                                                                                                                                                                                                                                                                      |
| `confirm-dialog.tsx`     | `ConfirmDialog` y `useConfirm()`: `await confirm({ title, confirmLabel })` en lugar de `window.confirm`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `prompt-dialog.tsx`      | `useNamePrompt()`: `await askName({ title, confirmLabel, check })` pide un nombre (con el chequeo antes de cerrar).                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `popover.tsx`            | `Popover`/`PopoverContent` y el menú: `Menu`, `MenuTrigger`, `MenuContent`, `MenuItem`, `MenuSub`…                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tooltip.tsx`            | `Tooltip` (`label` sobre un hijo que toma ref).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `toaster.tsx`            | `notify.info`, `notify.error` (queda hasta cerrarlo), `notify.undoable` («Deshacer») y `useRaisedNotices`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `notice.tsx`             | `Notice`: el `Alert` de ReUI con sus variantes (`error` → `destructive`, `warning`, `info`, `success`), con una línea del color de la variante a la izquierda en vez de la caja (sin cards).                                                                                                                                                                                                                                                                                                                                                                                          |
| `status.tsx`             | `StatusDot` y `StatusBadge` (el `Badge` de ReUI, variantes `-light`): el estado de revisión con su token (`review` → `warning`, `redo` → `info`, `rejected` → `destructive`, `approved` → `success`, `none` → `muted-foreground`, `working` → `warning`).                                                                                                                                                                                                                                                                                                                             |
| `badge.tsx`              | `Badge`, el de ReUI tal cual (`variant` `default`, `secondary`, `outline`, `info`, `success`, `warning`, `destructive`, `invert` y sus `-light` y `-outline`; `size`, `radius`): una etiqueta corta (el tipo de pieza del Estudio, «Trial Reel»). Para un estado de revisión, `StatusBadge`.                                                                                                                                                                                                                                                                                          |
| `breadcrumb.tsx`         | `Breadcrumb` y sus partes, el de shadcn (`radix-nova`, en `ui/reui/breadcrumb.tsx`): las migas de la Biblioteca y de un guion.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `sidebar-menu.tsx`       | `SidebarMenuSub` de ReUI: una lista anidada en la barra lateral (las subcarpetas), con su línea a la izquierda.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `skeleton.tsx`           | `Skeleton`: el lugar de lo que todavía carga, el de ReUI tal cual (la página le da solo tamaño y lugar).                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `empty-state.tsx`        | `EmptyState`: lo que dice una lista vacía.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `tabs.tsx`               | `Tabs`, `TabsList` (la variante `line` de ReUI), `TabsTrigger`, `TabsContent` y `SegmentedControl` (una opción entre pocas: el toggle group `outline` de ReUI).                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sidebar.tsx`            | El marco de la barra lateral: columna en la compu, panel en el celu (`SidebarFrame`, `SidebarItem` con `current` → la fila activa de ReUI y `compact` → su `sm`…).                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `feedback.tsx`           | `ProgressBar`, `Spinner`, `Kbd`, `Separator`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `toggle.tsx`             | `Toggle` y `IconToggle` (el toggle de ReUI: un botón que queda apretado, `aria-pressed`; `IconToggle` con `label` como nombre y tooltip): una herramienta de dibujo, «✓ Bien», «Entrada (Q)», los sonidos del lector.                                                                                                                                                                                                                                                                                                                                                                 |
| `choice-group.tsx`       | `ChoiceGroup`: una opción entre pocas, cada una con título y explicación (sobre el radio group de shadcn).                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `choice-menu.tsx`        | `ChoiceMenu`: una opción entre muchas (más de las que entran en un `SegmentedControl`), como un botón que dice la pregunta y la respuesta y abre un menú de ReUI con las opciones en grupos (las sugeridas primero), una pista corta bajo cada nombre y una primera opción «sin respuesta». Queda dentro de la pantalla y su cuerpo hace scroll si no entra: «¿Para qué es?» y «Formato» de Guiones.                                                                                                                                                                                  |
| `file-drop-zone.tsx`     | `FileDropZone`: soltar o elegir archivos (los crudos de un proyecto, las capturas del Estudio).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `timeline.tsx`           | `Timeline` y `TimelineEntry` muestran las versiones en orden, con un marcador para la selección actual y controles independientes para los favoritos.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `collapsible.tsx`        | `Collapsible`, de Vercel UI SDK (en `ui/reui/collapsible.tsx`): algo que no siempre hace falta, plegado detrás de un botón que dice qué hay adentro. Con `keepMounted` el contenido queda en la página (`hidden`) al cerrarlo: los ganchos de un guion, que se leen del DOM.                                                                                                                                                                                                                                                                                                          |
| `editable-text-list.tsx` | `TextListField`: una lista de textos cortos, uno por fila (qué preparar, en qué orden grabar): Enter abre la fila siguiente, Backspace en una vacía la quita, tope de filas (no corta las largas); avisa cuándo vale guardar (`onCommit`).                                                                                                                                                                                                                                                                                                                                            |
| `markdown.tsx`           | `Markdown`: un texto que Claude escribe en Markdown (el detalle de una idea), sobre `react-markdown` con `remark-gfm` (ReUI no trae uno). Títulos (el de más arriba pasa a `<h3>`, chicos y en la letra del texto), listas anidadas, negrita, itálica, código, citas con una línea, separadores, tablas GFM con scroll horizontal propio y links. Seguro: el HTML se ve como texto, un link es link solo con `http`, `https` o `mailto` (en otra pestaña, `noopener noreferrer`) y una imagen muestra su texto alternativo. Lo que dictó una persona va como texto plano, no por acá. |

Un arreglo de cómo se ve algo va en su componente de `ui/` y llega a todas las páginas. En la página queda solo lo
del contexto (un margen, dónde va). Sin cards: lo que flota (diálogos, menús, avisos) tiene superficie propia; lo
demás se agrupa con espacio, títulos y líneas finas.

## La app (`app/`)

| Carpeta / archivo  | Qué va                                                                                                                                                                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`         | La entrada: importa `ui/theme.css` y monta `ReloopApp` con el historial del navegador.                                                                                                                                                                                                                                           |
| `reloop-app.tsx`   | Query, el cliente de la API y el router, en ese orden.                                                                                                                                                                                                                                                                           |
| `router.tsx`       | El árbol de rutas y el límite de error por defecto. Cada página suma su ruta acá.                                                                                                                                                                                                                                                |
| `routes/<página>/` | Una carpeta por página: `*-routes.tsx` con `createRoute`, sus componentes y su lógica pura.                                                                                                                                                                                                                                      |
| `components/`      | Lo de la app que comparten las páginas: `AppLayout`, `ApiErrorNotice`, `NotFoundPage`, `AppSidebar`, `SidebarLayout`, `ClaudeAttentiveProvider` (`useAttentiveResponse`, `useAttentiveStore`), `useProjectDialogs` y los íconos de Reloop (`icons.tsx`; los genéricos, de `lucide-react`).                                       |
| `api/`             | `api-client.ts` (la única forma de llamar a `/api/*`, sin React), `api-messages.ts`, `query-client.ts`, `api-context.tsx` (`useApi()`) y `queries/` (un `queryOptions` por recurso).                                                                                                                                             |
| `lib/`             | Lo que usan varias páginas y no es un componente: `dictation.ts` con `use-dictation.ts` (`useDictation` y `useDictationNotice`, el aviso de qué hace el dictado), `device.ts` (`IS_PHONE`), `share.ts`, `load-classic-script.ts`, `video-upload.ts` (subir un video: el grabador y los crudos de un proyecto) y `raw-videos.ts`. |

Convenciones:

- **Estilos**: clases de Tailwind con los tokens de ReUI de `ui/theme.css` (`bg-background`, `text-foreground`,
  `text-muted-foreground`, `border-border`, `bg-primary`, `text-warning-foreground`…; `display-title` para los títulos).
  Nada nuevo con la paleta vieja (`paper`, `ink`, `line`, `brand`…), que es un alias temporal. El escenario oscuro
  detrás de un video es un contenedor con la clase `dark`, que pasa los tokens a los oscuros de ReUI. Sin CSS modules ni
  colores sueltos: si un color se repite, va como token. `svh` para altos atados
  al viewport, prefijos `-webkit-` con la propiedad estándar al lado (AGENTS.md, «Chromium y WebKit»). Lo que flota
  usa las capas `z-(--layer-*)`, nunca un `z-index` propio.
- **API**: nunca `fetch` directo a `/api`. El cliente es el tipado de Hono (`hc`) del propio servidor (`AppType` de
  `web/src/server/app.ts`): `api.call(api.rpc.api.meta[":vid"].$get({ param: { vid } }))`. Una ruta, un método, un
  param, una query o un campo del body que no coincide con el servidor no compila, y la respuesta trae el tipo que arma
  el servidor (los tipos de dominio están en `web/src/server/storage/*.ts` y `routes/*.ts`). Los cuerpos crudos (el
  audio del dictado, las partes de un video, la miniatura) van con `{ init: { body } }`. `useQuery(miQuery(useApi()))`
  para leer y `useMutation` para escribir. Toda falla (Reloop apagado, un error, una respuesta que no es JSON) llega
  como `ApiError` con `userMessage`: mostrala con `<ApiErrorNotice title="No se pudo …" error={…} />` o
  `notify.error(reasonForPerson(error))`.
- **React Compiler** (el nativo de Oxc: `@vitejs/plugin-react` con `compiler` y `oxc-transform-react`, sin Babel; ver
  `vite-plugins/react-app.ts`) memoiza los componentes y hooks al compilar: no hace falta `useMemo`/`useCallback` a
  mano. Escribí componentes puros (nada de mutar props ni leer refs mientras se renderiza, ni `++` sobre una variable
  del módulo); el compilador saltea lo que no cumple y lo avisa (`compiler.reportDiagnostics`).
  `tests/react-compiler.test.ts` corre el mismo compilador sobre cada archivo de `app/` y `ui/` y falla con el motivo.
- **3D** (el visor «Movimiento de cámara» de Guiones, `routes/preproduction/camera/`, que se abre desde la
  camarita al lado de cada frase con tomas, en la primera, y es el único lugar con el detalle): la lógica pura de cada toma (`shot-plan.ts`, con sus tests en Node)
  va aparte del dibujo con Three.js. El dibujo se carga con `import()` desde un módulo propio (`load-camera-stage.ts`;
  el React Compiler nativo no compila un `import()` dentro de un componente), así la página no baja Three.js hasta
  abrir el visor. Sin WebGL, el visor lo dice y muestra igual las indicaciones; al cerrarlo se liberan los renderers,
  la escena y el loop.
- **La habitación del visor** (`camera/room/`): cada toma pasa en un lugar (`room-places.ts`: `living`, `estudio` o
  `abierto`, según los muebles que le da el motor y su `lugar`), una habitación moderna armada en Blender con la luz
  horneada en una textura, que se dibuja sin luces (`baked-room.ts`). Los muebles (`furniture.ts`) se muestran solo si
  la toma los tiene y van donde dice `plan.props`: el sillón o la silla bajo la cadera, el escritorio con su cuaderno,
  la notebook de las tomas sobre el hombro y la pantalla sobre pie de las tomas «pantalla». `room-scene.ts` junta el
  lugar, los muebles y el maniquí con la vida del ambiente (la planta, el polvo, la lámpara, las pantallas, el vapor,
  la respiración y el parpadeo; quieta con `prefers-reduced-motion`), y `room-stage.ts` la dibuja: las dos vistas
  fuera de la página, copiadas a los lienzos del visor, con las guías del celu nítidas encima y la calidad que baja
  sola (`frame-rate-governor.ts`). El visor carga al abrirse los lugares de sus tomas, los muebles y el maniquí; el
  set de alambre de siempre (`stage-scene.ts`, `camera-stage.ts`) es su red, con un aviso corto: si un lugar no carga
  o si la compu no llega a 20 cuadros por segundo ni en la calidad más baja. Los lugares y los muebles los arma
  `reloop/blender/diorama.py` (headless, unos 25 minutos todo en un Ryzen 7 5700G), desde la raíz del kit:
  `"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python reloop/blender/diorama.py`
  (`-- --only living,muebles` arma solo esos; `-- --renders <carpeta>` deja renders de Cycles y primeros planos de
  lo horneado, tal como lo dibuja el visor, para mirarlos antes de dar por buenos los GLB). Los escribe en
  `web/public/models/` (`place-<lugar>.glb` y `furniture.glb`, una malla por archivo o por mueble, un solo material
  `baked` con su textura WebP). Se niega a hornear piezas que se atraviesan (la luz sale negra donde se cruzan) y
  hornea aparte lo que va sobre el escritorio (la notebook y el cuaderno), para que su huella no quede en la mesa.
  Después, `bun run test tests/app/camera-places-model.test.ts` comprueba el contrato: los nodos que lee el código, el
  material, el peso y cada mueble del tamaño y en el lugar que da el motor.
- **Los objetos realistas del visor** (hoy, el reloj despertador de las tomas que nombran un reloj o un cronómetro:
  `ALARM_CLOCK` en `shot-plan.ts`) salen de los assets SimReady de NVIDIA (CC BY 4.0), y sus créditos están en
  `web/public/models/CREDITS.md`, junto a los modelos. `reloop/blender/simready.py` los baja de Hugging Face
  (`-- --download`, a `reloop/asset-sources/`, fuera de git), hornea en cada uno la luz de la habitación sobre la malla
  original, la baja a unos miles de triángulos y lo exporta como `web/public/models/prop-<objeto>.glb`, con el mismo
  material `baked` que los muebles y un nodo por pose (parado, o acostado boca arriba para las tomas cenitales). El
  visor los carga solo si alguna toma los tiene (`propsOfPlan`, `room/room-props.ts`); si uno no carga, la habitación
  sigue sin él. Desde la raíz del kit:
  `"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python reloop/blender/simready.py -- --download`
  (unos 4 minutos; `-- --renders <carpeta>` deja renders del original y de lo horneado). Después,
  `bun run test tests/app/camera-props-model.test.ts` comprueba el contrato. Para sumar otro objeto: `PROPS` en el
  script, `PROP_MODELS` en `room/room-places.ts` y una línea en los créditos.
- **El maniquí del visor** se arma en Blender: `reloop/blender/mannequin.py` lo construye desde cero con las medidas de
  `camera/body-measures.json` (las mismas que lee `body.ts`) y lo exporta a `web/public/models/mannequin.glb`, que
  Reloop sirve como archivo estático y el visor carga con `GLTFLoader` al abrirse (`mannequin-model.ts`, junto con el
  3D). Está pintado: sus materiales con nombre (`shirt`, `pants`, `shoes`, `skin`, `hair`, `ink` y `nose`) traen sus
  colores y el código los respeta. Cada articulación es un nodo con el pivote donde la pone `body.ts`. Si no carga, el visor lo dice y muestra igual las indicaciones. Para
  regenerarlo (headless, Blender 5.3), desde la raíz del kit:
  `"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python reloop/blender/mannequin.py`
  (con `-- --renders <carpeta>` deja PNG de frente, perfil y poses exigentes para mirarlo). Después,
  `bun run test tests/app/camera-mannequin-model.test.ts` comprueba el contrato (pivotes, piezas con nombre,
  materiales y en qué segmento va cada uno, y peso, menos de 250 KB) y `tests/app/camera-stage-scene.test.ts`, que la cabeza y las manos caen donde
  las calculó el motor.
- **Links**: `<Link to>` entre rutas de la app; un botón con forma de link es `<Button asChild><Link …/></Button>`.
- **Faro** indica su estado con un punto y un interruptor con nombre accesible. En la computadora se ve también el asistente elegido. En pantallas angostas se abre el panel para cambiar de asistente o usar el interruptor. La actividad se consulta al abrirlo. `FaroDock` administra el montaje y la posición. `useAttentiveResponse()` lee la respuesta de `GET /api/watch` y `useAttentiveStore().refresh()` la actualiza.
- **Guiones: el guion primero** (`routes/preproduction/`): la página tiene dos vistas según la dirección
  (`script-view.ts`): un guion (`#/g/<id>`) o todos, con el compositor (`#/all`). Sin ninguna de las dos abre sola el
  último guion que se miró en ese navegador o, si ya no está, el primero por grabar. La vista del guion
  (`script-editor.tsx`) deja a la vista las acciones y las frases, con los otros ganchos y cierres plegados.
  «Resumen» reúne las decisiones sobre la idea. «Descripción» guarda el texto de la publicación.
  «Para compartir» aparece solo si hay un recurso o el video promete algo. El guion sigue visible al cambiar
  de pestaña y los campos se guardan al perder el foco. «Lo relacionado» aparece si hay otra pieza disponible
  en el mismo proyecto. Lo que se le pide a Faro (un guion nuevo desde el
  compositor; otra versión, otro gancho, la descripción o los recursos desde un guion) sale con `useClaudeRequest`
  (`routes/production/use-claude-request.tsx`): la página manda solo lo que eligió la persona, el estado, las preguntas y
  la respuesta quedan ahí mismo y al terminar se abre el guion nuevo o se actualiza el que está abierto. Cómo se hace cada
  cosa está en `TASKS["script"]` de `tools/production_jobs.py`, y `tools/tests/test_production_tasks.py` comprueba que los
  comandos que nombra existan.
  Las frases se revisan desde el mismo editor en celular y escritorio. En pantallas angostas, «Detalles del guion» agrupa las pestañas secundarias y «Leer mientras grabo» inicia el teleprónter. En ambos modos de lectura se graban solo la apertura principal, el cuerpo y el cierre elegido. Para leer otra apertura, movela al primer lugar. Las alternativas siguen disponibles en el editor y en «Copiar guion». Se comprueba la versión guardada antes de leer. Se puede pasar de desplazamiento automático a lectura por frases y volver. Los filtros de grabación se recuerdan por navegador.
  Si el navegador expone WebMCP, el agente puede leer el guion abierto y proponer reemplazar una frase con su motivo. La persona revisa cada cambio en el editor. La propuesta se descarta al salir del guion.
- **Descripción y recursos para compartir**. El asistente puede escribirlos al guardar el guion o
  completarlos con `preproduction.py recording <id> archivo.json` sin tocar las líneas. La descripción introduce
  el reel y se edita en su pestaña. «Para compartir» aparece al pedir un comentario con palabra clave o al cargar
  recursos (`promisesResources`). Muestra la palabra de `pedido.palabra`, el mensaje, la pregunta y hasta seis
  imágenes o PDF de 10 MB cada uno. Permite copiarlos o descargarlos y avisa si falta el archivo prometido.
  El texto de publicación y los recursos quedan fuera de la lectura y del cálculo de duración. Las ediciones
  usan la misma cola y el mismo control de versión que el guion (`editado_base`, 409).
  Los archivos viven en `preproduction/files/<guion>/<id>` (el id sale del contenido, el tipo se lee de los primeros
  bytes), se sirven por `/api/preproduction/scripts/<id>/files/<archivo>[?download=1]` con el mismo control de acceso que el
  guion (también desde el celu), y los de un guion en la papelera se conservan hasta que se vacía. Los límites están en
  `server/storage/recording-limits.ts` y los usan el servidor, la app y la herramienta (un test los compara).
- **Series** (`routes/series/`, `/series`): varios reels conectados por un tema, uno por día. Arriba, «Pedile una serie a
  Claude» (`series-request-box.tsx`): el tema y cuántos episodios; manda el pedido a la cola (`seriesRequest`: solo lo que pidió
  la persona) y Claude guarda la serie con `tools/series.py save`. **Pedirle algo a Claude desde la página donde queda el
  resultado** es `production/use-claude-request.tsx` (lo usan Series e Historias): manda el
  pedido, muestra ahí mismo su estado, la pregunta de Claude y el aviso si Faro está apagado (`JobPanel`), retoma
  el que ya estaba en curso y avisa al terminar. Cómo se hace cada pieza lo dice `TASKS` (`tools/production_jobs.py`), no el
  pedido. Cada serie es una sección (`series-section.tsx`) con sus episodios como filas
  (`episode-row.tsx`: día, tema, «Para qué es», formato, guion con su estado, subir/bajar y borrar); todo se corrige ahí y se
  guarda solo con `use-series-editor.ts`: una cola por serie donde cada guardado parte del `updatedAt` que dejó el anterior
  (`baseUpdatedAt`; un 409 trae la serie vigente y descarta lo que esperaba), una respuesta tardía nunca pisa un cambio
  nuevo (`mergeSeries`) y una versión nueva no reemplaza un campo que se está escribiendo. Reordenar cambia los temas y deja
  los días en su lugar. El episodio no guarda su estado: se deduce de su guion (`episodio_id` en el guion, ver
  `episodeScripts`). «Crear guion» lleva a `/preproduction?episode=<id>`: Guiones lee el episodio de la API, lo pone en el
  compositor (`episodeAsScriptIdea`) con su intención y formato, y el pedido lleva «Sale del episodio <id>…» para que el
  guion.json traiga `episodio_id`. Borrar una serie la manda a la papelera 7 días («Deshacer»); sus guiones no se borran.
- **Historias** (`routes/stories/`, `/stories`): secuencias cortas de pantallas para las historias de Instagram (Reloop no
  publica: se copia el texto, se baja el archivo y se publica a mano). Arriba, «Nueva historia» y «Pedile ideas a Claude»
  (`story-request-box.tsx`): manda el pedido a la cola (`storiesRequest`); Claude propone 3 secuencias como pregunta, la
  persona contesta ahí cuáles quiere y recién entonces las guarda. La lista se agrupa
  por grupo (`storiesInGroups`: De marca, Vender sin vender y De venta, siempre, los vacíos al final; «Sin elegir» solo si hay) con la línea de
  cada uno y filas (`story-row.tsx`, con su tipo); un grupo vacío es corto y trae «Pedir ideas» de ese grupo. Los filtros
  Por publicar / Publicadas / Descartadas / Todas (`storiesWithFilter`) se combinan con los grupos, y plegada va la guía
  «Cómo repartirlas en la semana» (`WEEK_GUIDE`, sin fechas). Los grupos y tipos, y cuáles van «solo si pasó de verdad»,
  están en `server/storage/stories-limits.ts` con los límites de cada texto y cuántas pantallas convienen según el tipo
  (los repite `tools/stories.py`; un test los compara).
  Una fila abre la historia (`story-editor.tsx`): título, estado, grupo y tipo (el tipo es de su grupo: cambiar de grupo
  lo vacía si no corresponde, `kindAfterGroupChange`), «por qué podría andar» en voz baja, sus pantallas
  (`story-frame-editor.tsx`, reutilizable: lo visto, el texto con «Copiar texto», el sticker en `sticker-editor.tsx` y la
  foto o el video en `frame-media.tsx`) y, al publicar o descartar, `story-feedback.tsx` («¿Cómo te fue?» / «¿Por qué
  no?»), que Claude lee antes de proponer otras. Se guarda solo con `use-story-editor.ts`, que es el editor compartido
  `lib/use-versioned-editor.ts` (el mismo de Series: cola por documento, `baseUpdatedAt`, 409): si Reloop no
  toma un guardado, lo escrito se queda en pantalla, un aviso dice que no se guardó y «Guardar de nuevo» lo reenvía. Un
  sticker incompleto no se manda hasta que lo esté (`stickerGap`); los archivos se revisan antes de subir
  (`refusalOfStoryFile`: foto hasta 20 MB, video hasta 100 MB). `/stories?open=<id>` abre esa historia. Las historias guardadas conservan
  su vínculo con el guion. En el celular se puede editar, copiar el texto, guardar el archivo y compartirlo si el navegador lo admite. El primer toque prepara el archivo y el segundo abre la hoja de compartir. Borrar manda la historia a la papelera 7 días
  («Deshacer»); sus archivos se borran al vaciarla.
- **Chat de un documento** (`document-chat/`): la misma caja para hablar con Faro en Ideas y en Guiones. Queda pegada
  abajo, sobre el teclado del celu (`use-chat-dock.ts`), e integra el selector de Faro a la izquierda del campo
  (`data-attentive-seat`). El micrófono y el avión de papel quedan a la derecha. Dice de qué documento y versión se habla y quién contesta. En Guiones, el título queda visible en el chat angosto y la versión se consulta junto al estado. Se puede minimizar la última respuesta sin perder el borrador y
  «Ver conversación» despliega el resto. La flecha de la esquina baja para plegar y sube para restaurar. Lo que la persona selecciona en el documento viaja con el mensaje. El borrador, el
  fragmento y la posición de lectura quedan por documento mientras viva la pestaña (`chat-draft.ts`).
  - En Codex, Faro fija el modelo y el esfuerzo en `tools/watcher_codex.py` sin cargar las preferencias personales.
    La respuesta conserva lo solicitado. El CLI puede omitir el modelo efectivo. Si informa otro, Faro interrumpe el trabajo.
    No se asignan modelos a respuestas anteriores. La cancelación acompaña al estado de espera y deja el envío en su lugar.
  - Cada mensaje va a un solo asistente. Si la persona cambia de asistente, el chat lo avisa y ofrece pedírselo al nuevo.
    El nuevo recibe lo que ya se conversó, pero no lo que espera a otro ni lo que se le canceló a otro.
    Si se corta la conexión, lo escrito queda y volver a mandarlo no lo repite.
  - En Guiones, conversar no cambia el guion ni crea una versión (`routes/preproduction/script-chat.tsx`,
    `tools/preproduction.py reply`). La conversación sigue al guion a la papelera y vuelve con él.
  - En Ideas y Guiones, «Nueva conversación» separa el contexto sin borrar los mensajes anteriores.
    Cada mensaje lleva `thread` (12 dígitos hexadecimales), salvo en la conversación inicial.
    `threadMessages` en `comun/document-chat.ts` selecciona los mensajes de esa conversación.
    Cancelar y reintentar usan `?thread=…` o ninguna query para la inicial.
    `pending-chats` entrega por documento la conversación con el pedido más antiguo para el asistente activo.
    Al contestar, `answers` identifica el pedido y su conversación. Si queda otra pendiente, el servidor avisa a Faro.
  - Debajo del campo se elige el modo (`comun/chat-modes.ts`, `document-chat/chat-mode-line.tsx`) y se muestra el fragmento elegido.
    El teclado junto al selector de tema abre los comandos y atajos. También podés escribir `/` en el chat. Vale para el próximo mensaje. Sin elegir es Automático, que interpreta el pedido y, si no queda
    claro, pregunta con `reply … --clarify` y no propone nada.
  - Con el campo vacío, «Enviar ahora» permite criticar la selección o revisar el documento completo en un solo paso.
    Con un borrador o una respuesta en curso, elegir el modo conserva lo escrito y espera el envío manual.
  - Conversar no admite propuestas, y Explorar solo admite alternativas. El servidor rechaza lo demás
    (`checkModes` en `server/storage/proposal-answers.ts`). Los pedidos sobre un fragmento ya mandan el suyo.
  - Criticar es una opinión informal. Revisar pide primero una lectura independiente del documento completo.
    Para proponer en Revisar sobre un guion hace falta un dictamen a ciegas del pedido actual para todas sus aperturas.
    En Ideas la lectura se comunica en la respuesta. En ambos modos, si hay algo que mejorar, Faro explica el problema,
    el efecto y la solución y adjunta una propuesta. El original y el dictamen se conservan hasta que decidas qué aceptar.
  - Quien contesta lee qué hacer en cada modo en `MODE_GUIDES` (`tools/document_chats.py`).
- **Selección y preferencias**
  - Si lo elegido está dentro de un solo texto (`data-chat-field`), aparecen Mejorar, Acortar, Alternativas, Preguntar y
    «Más» (`selection-actions.tsx`). Salen de un toque y no tocan el borrador. Lo que cruza varios textos es solo una cita.
  - El fragmento viaja con las palabras de alrededor (`comun/document-selection.ts`). Reloop lo ubica al recibir el
    mensaje y otra vez al contestar. Si cambió o puede ser más de uno, pide elegirlo de nuevo: nunca cambia otra frase.
  - Faro contesta con `reply … --replace <mensaje> "<texto>"`. Eso crea una propuesta que cambia solo ese fragmento
    (`server/storage/proposals.ts`), y «Ver el cambio» la abre en «Versiones» para aceptarla o descartarla.
  - «Más» también protege lo elegido (`comun/protections.ts`, `server/storage/protections.ts`). **Palabras** quedan
    exactas y las comprueba Reloop, sin mirar marcas ni cuántos espacios hay y aunque cambien de renglón dentro de su parte. **La
    idea** es una condición escrita. Reloop no la juzga: Faro dice cómo se cumple y la persona lo lee antes de guardar.
  - Una propuesta, una combinación o una versión recuperada que pierde palabras protegidas no entra (423) hasta que la
    persona las desbloquea en la vista previa (`history/protected-review.tsx`). Claude tampoco puede pisarlas al guardar
    un documento entero, ni quitar una protección. Quien escribe a mano no tiene límites.
  - Las protecciones son del documento y no de su texto: no crean versiones ni vuelven con una anterior. Si solo decir lo
    protegido ya pasa el tiempo elegido, el chat lo avisa y no recorta nada.
  - «Preferencias» (`document-chat/document-preferences.tsx`, `comun/preferences.ts`, `server/storage/preferences.ts`)
    guarda lo que Faro tiene que tener en cuenta, con su alcance: este documento, el proyecto o todo el perfil. Lo de un
    proyecto no llega a otro. Una regla que ya vale acá no se guarda dos veces, tampoco si está en «Lo que Faro recuerda».
  - Al guardar o deshacer una baja, `expectedOwner` identifica el perfil y proyecto que se veían al elegir el alcance.
    Si cambiaron, el servidor rechaza el pedido (409). El panel actualiza los destinos y conserva lo escrito.
  - Lo que la persona corrige tres veces se sugiere con sus ejemplos (`comun/corrections.ts`). Cuenta sin un modelo las
    palabras que cambió a mano y lo que pidió en el chat o en comentarios. No aplica nada sola. Ignorar no agrega ninguna
    regla. Si sumás un pedido fijo al menú de selección, decí en `RULE_OF_REQUEST` si corrige algo.
  - De quién es cada documento es solo un nombre (`ana` o `ana/taller`). Lo manda el kit al guardar o lo dice la persona, y
    lo que dice la persona queda. La ficha del perfil sigue en la carpeta de trabajo y nunca llega a Reloop.
  - Guardar, ignorar y quitar es de la persona (Claude recibe 403). `preference-store.ts` no importa nada de los
    documentos: el historial lo usa al borrar, y un ciclo entre esos módulos rompe el servidor.
  - Lo elegido también se comenta (`comun/document-comments.ts`, `server/storage/document-comments.ts`,
    `document-chat/document-comments.tsx`). El comentario guarda la versión y las palabras de alrededor. Si esas palabras
    cambian, queda en su versión y nunca pasa a otra frase. En Guiones, cada frase en revisión tiene además su botón.
  - «Resolver N con Faro» manda los elegidos. Faro contesta cada uno con `reply … --resolve <id> "<texto>"` o
    `--leave <id> "<motivo>"`. Si contradice otro comentario, algo protegido o una frase que cambió, sigue con el resto.
  - Un comentario se resuelve cuando su cambio entra en una versión, o a mano. Los que quedan afuera siguen abiertos.
    Volver a una versión anterior a ese cambio lo reabre.
  - Se dicta con un toque, o manteniendo apretado el micrófono o ⌃ Control (`components/dictate-button.tsx`). Mientras
    tanto se ve el tiempo, a dónde va el audio y «Cancelar», que deja el texto como estaba (`dictation-line.tsx`). Reloop
    no guarda el audio. Sin permiso o sin micrófono lo dice ahí mismo y se sigue escribiendo.
  - Si el texto trae dos o más indicaciones, «Separar en N indicaciones» las pasa a una lista para corregirlas y elegir
    cuáles mandar (`instruction-list.tsx`). Las separa `comun/spoken-instructions.ts` con reglas fijas, sin modelo. Lo
    dudoso queda junto. «No toques el final» protege esas palabras antes de mandar el mensaje, y solo si la indicación
    no dice nada más. En los otros casos se la lleva Faro. Lo que no se mandó vuelve con «Deshacer».
- **Explorar otra dirección** en Ideas y Guiones. En «Versiones», elegí en «Hasta» la versión desde la que querés
  partir. Podés pedir dos desarrollos, otra forma de contar lo que suena a tutorial o cinco enfoques
  (demostración, relato, humor, explicación y oferta). La conversación
  recibe la recomendación y su motivo. Si solo querés una opinión usá «Preguntar» sobre el fragmento. Para cambiar
  esa frase usá «Mejorar» o «Alternativas». Ningún pedido reemplaza lo escrito.
  - El chat manda `exploreFrom` con el número de una revisión guardada. `pending-chats` muestra su texto y
    `--alternative` recibe el desarrollo entero en `partes` del guion o `body` de la idea. Las variantes conservan esa
    base. El servidor rechaza cambiar otros campos en esa exploración o mezclarla con un pedido sobre otra base.
  - Para conservar una frase de una opción sin aceptar el resto, entrá a «Combinar opciones», elegí sus cambios
    y abrí «Ver la combinación». Marcá la estrella de esa nueva propuesta. «Descartar propuesta» deja intacto el
    original. Cada combinación guarda en `origins` los identificadores de las opciones, sus nombres y las partes elegidas.
    Revisá «Origen de los cambios» antes de aceptar o «Origen de la propuesta» al consultar la versión guardada.
    Si aceptaste solo una parte, la comparación de versiones muestra qué entró.
  - «Ver cómo queda» contrasta el texto con la versión abierta y las protecciones. Una alerta señala contradicciones
    explícitas de cantidad entre apertura y desarrollo, por ejemplo dos títulos frente a uno solo. Verificá la prueba
    en la toma y las conexiones con el cierre. Guardar crea otra versión. La lectura del texto anterior queda con él.
    «Deshacer» recupera el contenido como una versión nueva, con su historial.
- **Comparar aperturas** (`routes/preproduction/compare-openings.tsx`): desde «Otros ganchos», elegí dos
  ganchos para ver su texto y la primera imagen. Las notas sobre lo que se entiende al decirlo y lo que suma la
  imagen se guardan por separado para las palabras exactas de cada gancho (`server/storage/opening-notes.ts`).
  Podés elegir una grabación local por opción, probar los primeros tres segundos y continuar desde la pausa.
  El audio queda en el dispositivo y se descarta al cambiar de apertura o cerrar el panel.
  Comparar y tomar notas no modifica el guion ni crea versiones.
- **Leer por frases** (`routes/preproduction/reading/`): leé cada frase en pantalla. Si el navegador admite reconocimiento
  de voz y aceptás usar el micrófono, se marcan las palabras que decís. También podés avanzar con las flechas.
  Los avisos sonoros son opcionales.
- **Lecturas de un guion** (`comun/script-verdicts.ts`, `server/storage/script-verdicts.ts`): cada dictamen vale para
  una apertura con su desarrollo y su cierre, tal como se leyeron.
  - En una observación sobre una frase hablada, «Elegir audio del tramo» te permite escuchar y pausar un recorte que
    ya tengas. El audio queda en el dispositivo. Se descarta al cerrar la observación o cuando el guion cambia y
    Reloop vuelve a comprobar qué lectura corresponde.
  - Si cambia el texto, para qué es, el público, las fuentes o el ritmo, la versión vuelve a borrador. La página dice qué
    cambió, qué hay que volver a mirar (`checksAfter`) y conserva el resultado anterior. Otra apertura pide volver a
    leer también el desarrollo y el cierre. Renombrar el guion o cambiar su estado no invalida nada.
  - El público y las fuentes no salen de la carpeta de trabajo: el kit manda solo sus huellas (`readingBasis`).
  - Un dictamen que llega cuando el guion ya cambió queda con la versión del historial que leyó (`readText`) y no aprueba
    la de ahora. Tampoco reemplaza una lectura de una versión posterior, aunque llegue después.
  - Proteger algo no invalida la lectura. Las ideas protegidas después de leer (`readAt`, la fecha en que se escribió la
    revisión), o en una parte que cambió, figuran como no comprobadas (`unchecked`).
  - El resumen muestra todos los errores comprobados y una sola objeción para empezar (`prioritized`). El resto queda en
    un enlace por frase. Una estimación nunca es el consejo, porque nadie la midió.
  - Cada observación tiene un id del dictamen (`FoundObservation`). Su enlace marca las palabras en la frase. Si la
    lectura es de otra versión, abre «Versiones» en la frase que se leyó, con la nota al lado (`noteOn`).
  - «Proponer el cambio» y «Alternativas» le mandan a Faro las palabras y el motivo, sin tocar lo que la persona estaba
    escribiendo. El cambio llega como propuesta. «Descartar con motivo» o «Responder» deja un comentario atado a la
    observación (`observation`): pasa a la siguiente objeción, y un error sigue frenando el guion. Si se borra ese
    comentario, la objeción vuelve.
  - Una crítica en el chat es una conversación. Solo `POST …/verdicts` guarda una lectura.
  - `preferred` marca la apertura que elegiría quien leyó, cuando comparó más de una. Su motivo privado no se publica.
- **Ideas** (`routes/ideas/`): un solo cuadro (`new-idea-box.tsx`) para escribir o dictar (⌃ Control en la compu, el
  micrófono en el celu); se guarda crudo (`raw`, sin título, `organizedAt` null) y lo ordena Faro con
  `tools/ideas.py organize`. Mientras haya una sin ordenar, la lista se vuelve a pedir cada 3 s y la fila dice
  «Ordenando…» (Faro puede trabajar) o «Sin ordenar». Cada idea ordenada tiene «Editar con Faro»,
  que abre su chat al pie de la página (abajo, «Chat de un documento»). Faro contesta con `tools/ideas.py reply`, que
  también edita la idea.
  Las relaciones entre ideas (`links`, guardadas una sola vez en la idea que las declara; `ideaRelations` las muestra en
  las dos) y lo que Claude fusionó en una idea (`merges`) van en `idea-relations.tsx`: «Variante de …», «Variantes: …» y
  «Relacionada con: …» como links que llevan a esa idea (si el filtro la esconde, pasa a «Todas» y la resalta), con ✕
  para quitarlas, y la nota de lo que Claude sumó con las palabras de la persona plegadas. «Crear guion» lleva a
  `/preproduction?idea=<id>`: Guiones lee la idea de la API, la pone en el compositor como texto para un guion
  (`ideaAsScriptIdea`: título y detalle sin Markdown y sin «Preguntas para vos»), saca el id de la dirección y confirma el
  borrador al enviar con `POST /api/history/ideas/<id>?draft=<borrador>`. Si otra pestaña lo reemplazó antes de
  confirmarlo y no quedó en el historial, el formulario conserva el pedido y avisa cómo volver a la idea.
  Faro recibe `idea_id` e `idea_draft`. El servidor busca el borrador en las versiones de esa idea y guarda
  `idea_revision` en el guion. Los reintentos para la misma idea conservan ese origen aunque llegue otra versión.
  Junto al enlace de cada guion se puede comparar la versión de origen con la actual. Si falta el dato comprobable,
  aparece «Versión de origen no disponible». Una idea puede tener varios guiones.
  Al reutilizar el texto desde Resumen, se recupera el origen del guion abierto. Si quedó otro pedido sin enviar,
  se puede cancelar el reemplazo y conservarlo.
  Hasta que llega la lista de guiones, la fila no muestra ni el guion ni «Crear guion».
- **Pausas** (`components/pause-review.tsx`, con su lógica en `lib/pause-review.ts` y la API en `api/queries/pauses.ts`):
  las pausas entre palabras que midió `cut.py` y las marcas de la persona y de Claude (`pauses/<vid>.json`, servidor en
  `server/routes/pauses.ts` y `server/storage/pauses.ts`, con la forma de los archivos de slate). La misma lista va en la
  pestaña «Pausas» del video (solo el dueño, si el video se subió con `--pauses`). Arriba,
  «Para decidir» (Claude pidió que decida la persona, o la medición no está segura y nadie la marcó); las demás, plegadas.
  «Está bien», «Respetar» y «Achicar» guardan la marca enseguida (vuelve atrás si Reloop no la guarda), y la pausa
  marcada queda en su lugar hasta cerrar el panel. «Escuchar» repite la pausa en el reel desde un segundo antes. Las
  marcas llegan al archivo de la compu con `tools/reloop.py pauses sync`.
- **Escenas** (`routes/video/scenes/`, con las reglas en `comun/scenes.ts`): qué se ve mientras se dice cada frase
  (`scenes/<vid>.json`, servidor en `server/routes/scenes.ts` y `server/storage/scenes.ts`). Es una pestaña del video, solo
  para el dueño y si se subió con `--scenes`. Se llega también con «Ver escena», desde una frase de la transcripción o un
  comentario.
  - Una escena se une a su frase por las palabras y no por el segundo. Los tiempos los manda el kit, que tiene la voz.
    La huella `rhythm` incluye el inicio y el fin de cada palabra de esa frase. Si cambia una pausa interna, se marca la
    vista previa de esa escena y se avisa que el video conserva la voz anterior, aunque la frase dure lo mismo.
  - Al subir una vista previa, el servidor comprueba que puede leer el JPEG completo antes de guardar. Una carga
    interrumpida deja la vista pendiente y conserva la imagen anterior. El límite es de 4 MB y 4 megapíxeles.
  - El nombre de cada vista previa (`scene-previews/<vid>/<clave>.jpg`) resume aquello de lo que se dibujó: la pantalla,
    sus datos, los tiempos y lo que la rodea (`basisOf`). Un cambio deja viejas solo las escenas que alcanza, y deshacer
    vuelve a la imagen que ya estaba. Nadie marca una imagen como vieja a mano. Si sumás algo que cambia el dibujo, va en
    `basisOf` o en `look_of` de `tools/director/scene_previews.py`.
  - Elegí la forma y el canal en la misma escena. Antes de guardar, `POST /api/scenes/:vid/impact` comprueba la
    representación contra la versión abierta sin escribir. La imagen sigue siendo la guardada. «Cancelar» descarta
    la prueba. «Guardar cambios» aplica las dos decisiones en una sola versión.
  - En «Ver cómo queda», el historial calcula el mismo impacto sobre los cambios elegidos. Cada frase afectada indica
    si hace falta actualizar la vista, crearla o ubicarla en la voz, si se puede reutilizar o si se quita la escena.
    Se usa la voz actual incluso al recuperar una dirección anterior.
  - El texto conserva sus saltos y los datos entre llaves. Al editar un dato se indican las escenas que lo muestran
    (`appearancesOf`). El servidor vuelve a comprobar la versión y la protección al guardar. Un dato protegido contesta 423.
  - Cada cambio es una versión (`history/`, tipo `scenes`). El video subido no cambia: la escena avisa si todavía muestra
    lo anterior o si la voz del borrador ya es otra.
  - Reloop no dibuja ni escribe en la compu. Eso lo hace `tools/reloop.py scenes pull`.
- **Confirmar**: `const confirm = useConfirm(); if (!(await confirm({ title, confirmLabel }))) return;`.
- **Avisos**: `notify.info("Fijado arriba")`, `notify.undoable("Video en la papelera", deshacer)`, `notify.error(…)`.
- **Celular y escritorio** usan las mismas rutas de `app-routes.json`. El QR entra por `/phone`. La instalación usa `/reloop.webmanifest`. La puerta del celular requiere el código de acceso y conserva el inicio de la sesión instalada. En las listas de Biblioteca, Guiones e Historias, tirá hacia abajo para actualizar sin recargar el documento.
- **Tests**: `reloop/tests/app/*.test.tsx` con React Testing Library en jsdom, contra `startFakeReloop` (un servidor HTTP
  real que contesta como el servidor de `web/src/server`), nunca mockeando `fetch`, React ni TanStack. `tests/setup/jsdom-layout.ts` da lo
  que jsdom no tiene (`matchMedia` según `innerWidth`, lo que Radix llama). Los de `ui/` en `tests/ui/`.

## Páginas con barra lateral

Solo la persona puede pasar un guion a «Por grabar». Si el asistente cambia las palabras que se van a grabar, el guion vuelve a revisión. Un cambio de título conserva el estado. El servidor verifica el autor declarado en cada intento de escritura y rechaza el pase automático incluso al crear el guion.

En Guiones, el resumen del guion abierto reúne estado, intención, formato e idea a la derecha.
Con varios ganchos, los tiempos por versión se ven en «Otros ganchos» → «Comparar aperturas».
Con poco ancho, «Detalles del guion» permite consultarlos sin achicar las frases.

En el historial, cada versión numerada muestra la lectura de esa revisión. Si se repite la locución con otro público, se espera su lectura antes de comparar. La estrella solo sirve para encontrarla.

Bajo el nombre de cada gancho se lee el resultado de su lectura independiente. Al desplegarlo muestra primero lo que frena el guion y una objeción para empezar, con su motivo y su cambio. Siguen un enlace por cada frase con algo más y la primera impresión. La nota de la frase distingue un error comprobado, una objeción de quien leyó y una estimación sin medir. Si falta juzgar un criterio, dice cuál en lugar de mostrar una nota.

En la instalación local, **Hoy** abre en `/`. Los filtros `?carpeta=` y `?estado=` pertenecen a `/biblioteca`.
Los accesos sin espacio de trabajo local entran a la biblioteca. Las vistas de producción se sirven desde
`app/routes/production/`.
**Hoy** prioriza lo pendiente y **Tus piezas** (`/proyectos`) permite buscar y filtrar todo.
El menú local muestra Hoy, Crear, Ideas, Guiones y Biblioteca. Desde Biblioteca se abre Tus piezas.
Almacenamiento queda fijo al pie de la barra aunque se desplacen las carpetas. En el celular se consulta al abrir el menú. Las direcciones guardadas de Historias, Series, Estudio y Variantes siguen disponibles. **Lo que Claude recuerda** (`/memoria`) se abre desde un pedido o una pieza.
El asistente informa el público, el objetivo y lo que tiene que recordar al terminar cada pedido
(`context` y `remember` en `JobReport`).
El [recorrido de producción](../../../tools/production.md) explica cómo se vinculan las piezas y los pedidos.

Hoy, Crear, Biblioteca y los editores comparten la barra izquierda
(`components/app-sidebar.tsx`) a través de `components/sidebar-layout.tsx`.

```tsx
<SidebarLayout sidebar={{ active: "scale" }} header={<MisControles />}>
  <main>…</main>
</SidebarLayout>
```

- `active` identifica la sección actual (`SidebarSection`). La biblioteca pasa además `currentFolderId` y
  `libraryActions` para la papelera.
- Con menos de 768 px, «Abrir el menú» abre el panel. Los enlaces a secciones van antes de las carpetas.
  El panel consulta los datos al abrirse. Se cierra al seguir un enlace, tocar afuera o pulsar Escape.
  Mientras está abierto, `data-modal-open` desactiva los atajos del video.
- El video (`/v/$id`) necesita todo el ancho: usa `SidebarPanelLayout` (la barra siempre como panel) y pone
  `<SidebarToggle />` (☰, solo el dueño) en su cabecera.
- Las carpetas llevan `data-drop-folder`: la biblioteca escucha ahí cuando arrastrás videos para moverlos.

## Resultados por video

En la revisión de escritorio elegí **Más opciones → Resultados**. En el celular buscá **Este video → Resultados**, debajo de los comentarios. Subí hasta cinco capturas de las estadísticas, o el archivo CSV que exporta la red: sale un pedido `results`, Claude lee los números y los ves junto a la captura para corregirlos y guardarlos. Nada queda guardado hasta que confirmás. También podés cargarlos a mano, solo los que tengas. En **Más campos** están los de anuncios, la campaña, la audiencia, el período y la retención por segundo.

Cada medición conserva qué significa:

- **Publicación.** Red, cuenta, enlace o identificador y día en que se publicó. Pasan solos a la medición siguiente. Si la nueva es de otra red, otra cuenta u otro enlace, lo que era de la publicación anterior no pasa.
- **Distribución.** Orgánica, con publicidad o las dos sin separar (`organic`, `paid`, `mixed`). Los números orgánicos y los de un anuncio de la misma publicación son dos mediciones.
- **Ventana.** Sin período, los números van desde la publicación hasta el día en que se leyeron (`capturedAt`). Con `from` y `to`, solo cubren esos días. **Cargar otra medición** empieza sin los números anteriores. **Corregir la última** los trae.
- **Unidad y denominador.** La retención inicial y la finalización son porcentajes de las reproducciones. En CTR y conversión se elige sobre qué se calculan (`bases`). Un porcentaje sobre cero se rechaza.
- **Consultas y conversiones.** Pasan fuera de la red, así que cuentan para el video solo con su origen (`origins`): cómo se sabe (`kind`), la referencia que lo prueba (`reference`, sin datos personales) y cuántas lo tienen (`count`). Sin origen quedan «sin atribución», aunque hayan llegado después de publicar. Un cero no necesita origen. La conversión y el costo por cliente se muestran como se anotaron, sin comprobar de dónde vinieron.
- **Procedencia.** `source` dice si se anotó a mano (`typed`), salió de una captura (`capture`) o de un archivo (`export`).
- **Número que falta.** Cero es un número. Un campo vacío es un dato que nadie miró. `unavailable` guarda el motivo: sin permiso (`noAccess`), no corresponde (`notApplicable`) o muy pocos datos (`smallSample`).

La misma lectura guardada dos veces responde la medición que ya estaba. Una corrección o una ventana distinta se agregan sin pisar nada. Una captura tiene los números de un solo día: si volvés a mandarla otro día, corrige la medición que salió de ella (`corrects`) y el historial marca la anterior como «corregida después». Una captura vieja propone el día en que la mandaste, así que revisá la fecha. Se puede comparar con cualquier otro video medido. La aplicación no consulta ni publica en redes.

La API requiere la sesión del propietario.

```sh
curl "http://127.0.0.1:8795/api/outcomes/$VID"
```

La respuesta trae `history` de más reciente a más antigua y `comparable` con la última medición de hasta 20 videos de la biblioteca, primero los medidos hace menos. Si hay más, llega `truncated: true`. El orden no es un ranking: fijate cuánto llevaba publicado cada video al medirlo.

### Interés por frase

En Ideas, desplegá «Interés del guion» debajo del guion vinculado. En Guiones, «Interés por frase» muestra primero el motivo de la primera corrección y permite ir a la frase con Enter. En la tabla, «Original» abre el texto, la placa o la toma de esa versión y apertura. Otra pulsación lo cierra con el foco en el mismo lugar. Si editás el texto, la lectura anterior permanece en el historial y la nueva queda pendiente hasta que le corresponda un dictamen.

La tabla separa la primera lectura independiente, la lectura informada, la predicción editorial y las devoluciones individuales autorizadas. Una pausa para comparar puede merecer una prueba en el celular. Una respuesta que permite decidir puede valer la pena conservarla. Ningún juicio individual se convierte en curva, puntaje ni permiso para grabar. El [contrato de envío](../../../tools/README.md) conserva en privado las respuestas sin resumir.

### Frase por frase

Cada cita del guion se ubica en su bloque. Si atraviesa un punto, la predicción y las devoluciones aparecen en todas las frases que abarca. Si las mismas palabras se repiten en el bloque, se toma la primera coincidencia completa, como en la revisión de Slate.

Muestra en qué segundo del video se dice cada frase del guion, qué riesgo se había previsto y qué retención se midió. Por defecto sale de la última previsión, la transcripción del video y la medición elegida en el historial. Las reglas están en `comun/moments.ts` y `GET /api/forecasts/$VID/moments` da las frases sin los números. Con más de una previsión podés elegir otra. Al pedir `?forecast=<id>`, un ID ausente en ese video devuelve 404. «Original» permite abrir la frase de la versión que se usó entonces aunque el guion haya cambiado.

- **Tiempo real.** Una frase prevista a los 8 segundos que quedó a los 5 aparece a los 5, con su estimación al lado. Con «≈», el segundo se calcula dentro de un tramo de la transcripción. Sin transcripción no se deduce que falte una frase. Lo que se cortó dice «No está en el video» y lo que se improvisó, «No está en el guion».
- **Dos bandas.** «Riesgo editorial previsto» es una opinión y «Retención observada» es lo que midió la red. Se puede ocultar cada una. La tabla de abajo dice lo mismo y se recorre con el teclado.
- **Medición por intervalos.** Se muestran los segundos medidos antes y después de la frase, nunca uno intermedio. Si varias frases comparten las mismas dos muestras, el cambio se muestra una sola vez. La caída por sí sola no indica cuál fue la causa.
- **Números de otro corte.** Un video sin medir muestra solo la lectura editorial. Si el archivo cambió (`replaced`), o la medición se leyó antes de subir el archivo que está ahora (`cutSince`), la retención no se muestra.
- **Detalle.** Al elegir una frase se ven su cuadro, lo que esperabas, lo medido y otras explicaciones posibles. «Probar otra apertura» abre el guion con los otros ganchos desplegados (`#/g/<id>/hooks`). La nueva se escribe aparte. El gancho publicado y su previsión no cambian.

### Contra tus propios videos

Debajo de la última medición aparece la **mediana** de los videos que se pueden comparar. `GET /api/outcomes/$VID/reference` y `reloop.py reference <id>` dan lo mismo. Las reglas están en `comun/references.ts`:

- Tienen que coincidir la red, la cuenta, la distribución, para qué es y el formato. Lo que es del guion sale de la previsión del video. Una audiencia distinta también lo deja afuera.
- Se elige la medición de cada video más cercana en días publicados. Vale una diferencia de un día o de hasta el 25 % del tiempo mayor. Los números de un período que empezó después de publicar no cuentan.
- Hacen falta 5 videos, y 5 que tengan cada número. El tiempo medio y la finalización piden además una duración parecida. CTR y conversión, la misma base. El costo, la misma moneda.
- De las consultas y las conversiones se comparan solo las que tienen origen. En un video para vender, `sales` dice si trajo alguna (`met`), si no se sabe de dónde vinieron (`unattributed`), si no trajo (`none`) o si falta anotarlo (`unmeasured`). No depende de las reproducciones.
- Con menos no hay mediana. La respuesta dice qué le falta a este video (`missing`), cuántos quedaron afuera y por qué (`leftOut`) y en qué se diferencian los comparados (`differences`). La diferencia con la mediana no explica la causa ni pone una nota.

### Qué probar ahora

Cada conclusión separa **lo que se midió**, **hasta dónde alcanza**, **qué otra cosa puede explicarlo** y **una prueba** con lo que cambia, lo que queda igual y el número a mirar. `GET /api/evaluations/$VID` y `reloop.py evaluate <id>` dan el mismo informe, con la publicación (`source`), lo previsto antes de los números (`prediction`) y su alcance (`scope`). Las reglas están en `comun/evaluations.ts`:

- **Inicio.** Hace falta la retención a los 3 segundos. El tiempo medio o un segundo posterior no prueban una caída al inicio.
- **Desarrollo.** Compara la finalización y ubica la mayor caída entre dos segundos medidos después del 3. Solo califica el acierto de una caída prevista en una frase si esa frase cubre todo el intervalo y es la única que se oye ahí.
- **Contra tus videos.** Muestra la mediana y el rango de los videos comparables. En alcance, retención inicial y finalización, un valor entre el mínimo y el máximo, incluidos los extremos, es habitual. Solo se valora a favor o para mejorar cuando sale del rango. Sin comparables se describe lo medido, sin calificar la curva ni extrapolarla al resto del video.
- **Archivo reemplazado.** Si los números pueden ser de un archivo anterior, las cuatro conclusiones quedan sin comprobar. Corregir una medición conserva su fecha original. Para el nuevo corte hace falta otra medición. Si quedó una previsión del archivo anterior, registrá otra para el corte actual. Si ya viste los números, esa lectura es retrospectiva.
- **Ventas.** Solo en guiones para vender. Una consulta sin origen queda como desconocida.
- **Previsión.** «Acertó» o «no acertó» sale de la última previsión de ese archivo escrita antes de los números. Un análisis retrospectivo no cuenta. Un resultado habitual o sin comprobar deja la previsión sin calificar.
- **Otros cortes del guion.** Nombra todo lo que cambió. Con más de un cambio no se sabe cuál influyó. Un corte sin medir no aparece.

Es un solo video, así que nunca cambia una regla, un perfil ni un guion. «Anotar esta prueba» la guarda con lo que se sabía ese día (`POST` con `topic`, `revision`, `variable`, `control` y `signal`). No se modifica después. Si los números cambiaron, llega 409. La página conserva lo que escribiste y actualiza la conclusión para que la revises antes de volver a guardar. Enviarla dos veces deja una sola. Se borra con el video al vaciar la papelera.

Para registrar una medición, enviá `PUT` a la misma URL con la revisión leída de `history[0].revision`, o 0 para el primer registro. Los campos y sus límites están en `comun/outcomes.ts`; todos son opcionales, pero tiene que haber al menos un número o el motivo por el que falta. `retentionBySecond` arranca en el segundo 1, con `null` donde falte un dato, y `costPerCustomer` va con `currency`.

```json
{
  "revision": 0,
  "values": {
    "platform": "instagram",
    "publishedAt": "2026-12-01",
    "capturedAt": "2026-12-08",
    "source": "typed",
    "views": 1200,
    "shares": 0,
    "ctr": 1.8,
    "bases": { "ctr": "impressions" },
    "unavailable": { "reach": "noAccess" }
  }
}
```

Las capturas se suben con `POST /api/outcomes/:vid/captures` (PNG, JPG, WEBP o CSV de hasta 20 MB), que devuelve su `id`, y se leen en `/api/outcomes/:vid/captures/:id`. El pedido las lista en `captures`, el asistente informa los números en `metrics` y el `PUT` que los confirma lleva el id del pedido en `job`. La medición guarda esas capturas en `captures`. Para corregir una medición, también si cambia su fecha, mandá su revisión en `corrects`. Se borran con el video al vaciar la papelera.

Si la revisión cambió, llega 409 y hay que volver a leer antes de guardar.

### Evaluar un corte sin adelantar resultados

En el menú del video, elegí «Evaluar a ciegas» antes de abrir Resultados. El selector pide solamente identificador, título, fecha de edición, aperturas y vínculo de grabación. No trae los dictámenes ni los resultados. Los textos del guion son literales, así que usá material que no revele el resultado en el título o en la locución. Si falla el guardado, corregí o reintentá sin perder lo escrito. Al guardar se abre Resultados. Si ya había cifras o las habías visto, el juicio queda como retrospectivo.

«Lectura previa del video» permite anotar público, primer fotograma previsto, mecanismo, promesa, demostración, narrativa y valoración. Consultalos en «Notas de la evaluación». En la publicación anotá la hora local de la cuenta y describí la primera imagen observada. Al comparar cortes, revisá también público, campaña y distribución. Una diferencia no demuestra qué causó el resultado. Cargá repeticiones y comentarios espontáneos o por consigna solo cuando la fuente los distinga. El resto de los comentarios queda sin clasificar.
