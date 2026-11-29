# web/src

- `comun.ts`, `attentive-dock.ts`: scripts clásicos (IIFE) de las páginas viejas, compilados a `/comun.js` y
  `/claude-atento.js`.
- `app/`: la app Solid 2 con TanStack Router y TanStack Query, adonde se migran las páginas de a una.

## La app (`app/`)

| Carpeta / archivo  | Qué va                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`         | La entrada (`web/felia-app.html`): monta `FeliaApp` con el historial del navegador.                                                                                                                                                       |
| `felia-app.tsx`    | Query, el cliente de la API y el router, en ese orden.                                                                                                                                                                                    |
| `router.tsx`       | El árbol de rutas. Cada página migrada suma su ruta acá.                                                                                                                                                                                  |
| `routes/<página>/` | Una carpeta por página: `*-routes.tsx` con `createRoute`, sus componentes y su `.module.css`. `routes/app-check/` es la referencia (`/prueba-app`).                                                                                       |
| `components/`      | Lo compartido: `AppLayout` (fondo, límites de carga y de error, botón de Claude atento), `ApiErrorNotice`, `NotFoundPage`, `SidebarLayout` con `AppSidebar` y los íconos (`icons.tsx`).                                                   |
| `api/`             | `api-client.ts` (el cliente tipado `hc` y `call`: la única forma de llamar a `/api/*`), `api-messages.ts` (los mensajes para la persona), `query-client.ts`, `api-context.tsx` (`useApi()`) y `queries/` (un `queryOptions` por recurso). |
| `lib/`             | Lo que usan varias páginas y no es un componente: `dictation.ts` (dictar un comentario en Lite y en el video) y `share.ts` (el link de un video y copiarlo).                                                                              |

Convenciones:

- **Estilos**: las clases de `/tw.css` (las mismas de las páginas viejas: `bg-paper`, `text-ink`, `font-serif`,
  `btn-ink`) y un `.module.css` al lado de cada componente. Sin cards. `svh` para altos atados al viewport, prefijos
  `-webkit-` con la propiedad estándar al lado (AGENTS.md, «Chromium y WebKit»).
- **API**: nunca `fetch` directo. El cliente es el tipado de Hono (`hc`) del propio servidor (`AppType` de
  `web/src/server/app.ts`): `api.call(api.rpc.api.meta[":vid"].$get({ param: { vid } }))`. Una ruta, un método, un
  param, una query o un campo del body que no coincide con el servidor no compila, y la respuesta trae el tipo que arma
  el servidor (asignala al tipo de la página para que un campo distinto tampoco compile). Los cuerpos crudos (el audio
  del dictado, las partes de un video, la miniatura) van con `{ init: { body } }`. `useQuery(() => miQuery(useApi()))`
  para leer y `useMutation` para escribir. Toda falla (Felia apagada, un error, una respuesta que no es JSON) llega
  como `ApiError` con `userMessage`: mostrala con `<ApiErrorNotice title="No se pudo …" error={…} />`.
- **Solid 2**: el DOM se actualiza en tanda (en los tests, `await screen.findBy…` después de un evento). Leer `data` de
  una query pendiente suspende hasta el `<Loading>` del layout: preguntá antes por `isPending`/`isError`/`isSuccess`.
  `JSX` se importa de `@solidjs/web`.
- **Links**: `<Link to>` solo entre rutas de la app (TypeScript no deja otra). A una página no migrada, `<a href>`:
  recarga y el servidor sirve la vieja.
- **Claude atento**: lo pone `AppLayout`. Una página migrada no carga `/claude-atento.js`. Para leer qué hace Claude
  con un video, `useAttentiveResponse()` (la misma respuesta de `GET /api/watch` que el botón flotante) y, después de
  un cambio, `useAttentiveStore().refresh()`.
- **`routes/video/`** (`/v/$id`): la página más grande. `state/` (la meta, la reproducción y el comentario en curso,
  compartidos por contexto), `model/` (las reglas puras, con tests en `tests/app/video-model.test.ts`) y una carpeta por
  pieza: `player/`, `drawing/`, `comments/`, `transcript/`, `claude/`, `settings/`, `header/`, `help/`.
- **`routes/studio/`** (`/studio`): el Estudio. Conserva el hash de la página vieja (`#/` el inicio, `#/pieza/<id>` una
  pieza, los links que imprimen `studio.py` y `felia.py`): la página lo lee con `useLocation().hash` y navega con
  `<Link to="/studio" hash=…>`. Las reglas puras en `studio-model.ts` (tests en `tests/app/studio-model.test.ts`), las
  marcas sobre la placa en `slide-marks.tsx` (dibujan con `shapeParts` del video) y el dictado es `lib/dictation.ts`.
- **Efectos**: el segundo argumento de `createEffect` devuelve nada o una función de limpieza. Escribilo en bloque si
  llama algo que devuelve un valor: `scrollTo` de Chromium devuelve una Promise y Solid la toma como limpieza (el setup
  de Vitest la imita para que un test lo detecte).
- **Varias URLs, un marco**: una página con subrutas (Lite: `/lite`, `/lite/guiones`, `/lite/v/$id`, `/lite/g/$id`) las
  cuelga de una ruta sin `path` (`createRoute({ id: "lite", component: LiteShell })`) que pone lo que comparten. Cada
  URL va en `app-routes.json`; la ruta sin `path` no.
- **Tests**: `felia/tests/app/*.test.tsx` con `@solidjs/testing-library` en jsdom, contra `startFakeFelia` (un servidor
  HTTP real que contesta como el servidor de `web/src/server`), nunca mockeando `fetch`, Solid ni TanStack.

## Páginas con barra lateral

La biblioteca (`/`), Guiones, Estudio y Contenido a escala comparten la barra izquierda: Biblioteca con sus carpetas
(y cuántos videos tiene cada una), Guiones, Estudio, Contenido a escala y Almacenamiento. Está en
`components/app-sidebar.tsx` y se usa siempre a través de `components/sidebar-layout.tsx`:

```tsx
<SidebarLayout sidebar={{ active: "scale" }} header={<MisControles />}>
  <main>…</main>
</SidebarLayout>
```

- `active`: `"library" | "preproduction" | "studio" | "scale"`, la sección marcada. La biblioteca pasa además
  `currentFolderId` (la carpeta abierta, con su rama desplegada) y `libraryActions` (Nueva carpeta y Papelera).
- `header`: los controles de la barra de arriba de la página (la biblioteca pone la búsqueda, «Nuevo video» y la cuenta).
- En menos de 768 px la barra se esconde y el primer botón de la cabecera («Abrir el menú») la abre como panel; un link,
  tocar afuera o Escape la cierran.
- El video (`/v/$id`) necesita todo el ancho: su ☰ (solo el dueño) abre la misma barra siempre como panel, con la
  carpeta del video marcada. El panel y su botón están en `components/sidebar-panel.tsx` (`mode="narrow"` en
  `SidebarLayout`, `mode="always"` en el video); abierto, marca `data-modal-open` y los atajos del video no corren.
- La barra lee las mismas queries que la biblioteca (`api/queries/library.ts`), así que los conteos coinciden.
- Todas sus secciones ya son rutas de la app: sus links son `<Link>`.
- **`routes/scale/`** (`/scale?p=<tablero>`, Contenido a escala): las reglas puras en `scale-model.ts` (tests en
  `tests/app/scale-model.test.ts`), el estado y las acciones en `scale-controller.tsx` (por contexto, `useScale()`), y
  una pieza por archivo: la zona de proyectos, el pedido de un proyecto nuevo, el tablero, la ficha con sus flechas
  (`source-block.tsx`), el armador y su arrastre (`builder.tsx`, `builder-drag.ts`), la vista previa
  (`preview-dialog.tsx` con el reproductor en `preview-player.ts`) y el importador. Crear un proyecto y elegir cómo lo
  trabaja Claude siguen en `/proyecto.js` (`felia-project.ts`), compartido con la biblioteca y Guiones.
- **`routes/preproduction/`** (`/preproduction`, Guiones): el guion abierto va en el hash (`#/g/<id>`, lo usa
  `preproduction.py open`). Las líneas son `contenteditable`: el editor pone su HTML una vez y lo lee del DOM, y la
  página monta un editor nuevo por cada versión que llega del servidor (no mientras la persona escribe o lee).
  «Leer mientras grabo» (voz, reconocimiento y la comparación de palabras) está en `reading/`.
- Las carpetas llevan `data-drop-folder`: la biblioteca escucha ahí cuando arrastrás videos para moverlos.

## Migrar una página

1. Creá `routes/<página>/` con su ruta (`createRoute({ getParentRoute: () => rootRoute, path: "/scale", component })`)
   y sumala en `router.tsx`, con la misma URL pública de hoy (`/`, `/v/$id`, `/preproduction`, `/scale`, `/studio`,
   `/lite`).
2. Sumá `{ "path": "/scale", "title": "Contenido a escala" }` a `web/public/app-routes.json`. Desde ahí el servidor
   sirve la app en esa URL; un test de Vitest exige que la lista y el router coincidan. Para `/v/$id` el servidor ya
   arma el `<title>` y la vista previa del link desde la meta del video (`videoHead` en `web/src/server/routes/pages.ts`).
3. Pasá cada llamada de la página a un `queryOptions` en `api/queries/` y sus textos y estados a componentes.
4. Probá con `bun run dev` desde `felia/` o `python tools/felia.py dev`, que además abre el navegador (HMR para la app
   y el servidor, con sus propios datos de prueba en `felia/dev-data`), y escribí los tests en `tests/app/`.
5. Cuando la ruta anda en la app, borrá la página vieja (`web/<página>.html` y lo que solo ella usa de `web/public/`)
   en el mismo cambio.
