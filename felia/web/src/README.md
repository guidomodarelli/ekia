# web/src

- `comun.ts`, `attentive-dock.ts`: scripts clásicos (IIFE) compilados a `/comun.js` (va primero en el `<head>`) y
  `/claude-atento.js`.
- `app/`: la app de Felia, en React 19 con React Compiler, TanStack Router y TanStack Query. La sirven
  `web/felia-app.html` (en las rutas de `public/app-routes.json`) y `web/404.html` (cualquier otra dirección).
- `ui/`: los componentes compartidos, sobre [ReUI](https://reui.io/) (AGENTS.md, «Librería de componentes»).
- `attentive-dock/`: el botón flotante de «Claude atento» (DOM plano; la app lo monta desde `AppLayout`).

## Los componentes (`ui/`)

`ui/reui/` es el código de ReUI y shadcn, instalado con el CLI (`bunx shadcn@4.23.1 add @reui/<nombre> --path
web/src/ui/reui`, desde `felia/`, con el Bun del kit; `components.json` tiene el registro `@reui` y el estilo
`radix-nova`). Solo lo importan los componentes de `ui/`; las páginas usan esos (un test lo controla:
`tests/ui/component-boundary.test.ts`). Al sumar uno con el CLI, el CLI quiere escribir variables en `ui/theme.css`:
dejá las de Felia.

| Archivo              | Qué trae                                                                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme.css`          | Tailwind v4, los tokens de Felia (`ink`, `paper`, `line`, `brand`, `status-*`, `stage-*`), los de ReUI, las capas `--layer-*` y las variantes de estado (`data-open:`, `data-checked:`… leen el `data-state` de Radix). |
| `button.tsx`         | `Button` (`secondary` por defecto, `primary`, `ink`, `ghost`, `destructive`, `record`; `compact`, `icon`) e `IconButton` (`tooltipSide`).                                                                               |
| `fields.tsx`         | `TextInput`, `AutoGrowTextarea`, `SelectField` (el select nativo), `Checkbox`, `Switch`, `Slider`, `Label`.                                                                                                             |
| `dialog.tsx`         | `Dialog` (centrado) y `Sheet` (desde un borde: las hojas del celu, paneles).                                                                                                                                            |
| `confirm-dialog.tsx` | `ConfirmDialog` y `useConfirm()`: `await confirm({ title, confirmLabel })` en lugar de `window.confirm`.                                                                                                                |
| `prompt-dialog.tsx`  | `useNamePrompt()`: `await askName({ title, confirmLabel, check })` pide un nombre (con el chequeo antes de cerrar).                                                                                                     |
| `popover.tsx`        | `Popover`/`PopoverContent` y el menú: `Menu`, `MenuTrigger`, `MenuContent`, `MenuItem`, `MenuSub`…                                                                                                                      |
| `tooltip.tsx`        | `Tooltip` (`label` sobre un hijo que toma ref).                                                                                                                                                                         |
| `toaster.tsx`        | `notify.info`, `notify.error` (queda hasta cerrarlo), `notify.undoable` («Deshacer») y `useRaisedNotices`.                                                                                                              |
| `notice.tsx`         | `Notice`: un aviso dentro de la página, con una línea de color a la izquierda (no una caja).                                                                                                                            |
| `status.tsx`         | `StatusDot` y `StatusBadge`: el estado de revisión con su color (`review`, `redo`, `rejected`, `approved`…).                                                                                                            |
| `empty-state.tsx`    | `EmptyState`: lo que dice una lista vacía.                                                                                                                                                                              |
| `tabs.tsx`           | `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` y `SegmentedControl` (una opción entre pocas).                                                                                                                         |
| `sidebar.tsx`        | El marco de la barra lateral: columna en la compu, panel en el celu (`SidebarFrame`, `SidebarItem`…).                                                                                                                   |
| `feedback.tsx`       | `ProgressBar`, `Spinner`, `Kbd`, `Separator`.                                                                                                                                                                           |
| `choice-group.tsx`   | `ChoiceGroup`: una opción entre pocas, cada una con título y explicación (sobre el radio group de shadcn).                                                                                                              |
| `file-drop-zone.tsx` | `FileDropZone`: soltar o elegir archivos (los crudos de un proyecto, las capturas del Estudio).                                                                                                                         |

Un arreglo de cómo se ve algo va en su componente de `ui/` y llega a todas las páginas. En la página queda solo lo
del contexto (un margen, dónde va). Sin cards: lo que flota (diálogos, menús, avisos) tiene superficie propia; lo
demás se agrupa con espacio, títulos y líneas finas.

## La app (`app/`)

| Carpeta / archivo  | Qué va                                                                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`         | La entrada: importa `ui/theme.css` y monta `FeliaApp` con el historial del navegador.                                                                                                                                                                                                     |
| `felia-app.tsx`    | Query, el cliente de la API y el router, en ese orden.                                                                                                                                                                                                                                    |
| `router.tsx`       | El árbol de rutas y el límite de error por defecto. Cada página suma su ruta acá.                                                                                                                                                                                                         |
| `routes/<página>/` | Una carpeta por página: `*-routes.tsx` con `createRoute`, sus componentes y su lógica pura.                                                                                                                                                                                               |
| `components/`      | Lo de la app que comparten las páginas: `AppLayout`, `ApiErrorNotice`, `NotFoundPage`, `AppSidebar`, `SidebarLayout`, `ClaudeAttentiveProvider` (`useAttentiveResponse`, `useAttentiveStore`), `useProjectDialogs` y los íconos de Felia (`icons.tsx`; los genéricos, de `lucide-react`). |
| `api/`             | `api-client.ts` (la única forma de llamar a `/api/*`, sin React), `api-messages.ts`, `query-client.ts`, `api-context.tsx` (`useApi()`) y `queries/` (un `queryOptions` por recurso).                                                                                                      |
| `lib/`             | Lo que usan varias páginas y no es un componente: `dictation.ts` con `use-dictation.ts`, `share.ts`, `load-classic-script.ts`, `video-upload.ts` (subir un video: el grabador y los crudos de un proyecto) y `raw-videos.ts`.                                                             |

Convenciones:

- **Estilos**: clases de Tailwind con los tokens de `ui/theme.css` (`bg-paper`, `text-ink`, `border-line`, `font-serif`
  para los títulos). Sin CSS modules ni colores sueltos: si un color se repite, va como token. `svh` para altos atados
  al viewport, prefijos `-webkit-` con la propiedad estándar al lado (AGENTS.md, «Chromium y WebKit»). Lo que flota
  usa las capas `z-(--layer-*)`, nunca un `z-index` propio.
- **API**: nunca `fetch` directo a `/api`. El cliente es el tipado de Hono (`hc`) del propio servidor (`AppType` de
  `web/src/server/app.ts`): `api.call(api.rpc.api.meta[":vid"].$get({ param: { vid } }))`. Una ruta, un método, un
  param, una query o un campo del body que no coincide con el servidor no compila, y la respuesta trae el tipo que arma
  el servidor (los tipos de dominio están en `web/src/server/storage/*.ts` y `routes/*.ts`). Los cuerpos crudos (el
  audio del dictado, las partes de un video, la miniatura) van con `{ init: { body } }`. `useQuery(miQuery(useApi()))`
  para leer y `useMutation` para escribir. Toda falla (Felia apagada, un error, una respuesta que no es JSON) llega
  como `ApiError` con `userMessage`: mostrala con `<ApiErrorNotice title="No se pudo …" error={…} />` o
  `notify.error(reasonForPerson(error))`.
- **React Compiler** (el nativo de Oxc: `@vitejs/plugin-react` con `compiler` y `oxc-transform-react`, sin Babel; ver
  `vite-plugins/react-app.ts`) memoiza los componentes y hooks al compilar: no hace falta `useMemo`/`useCallback` a
  mano. Escribí componentes puros (nada de mutar props ni leer refs mientras se renderiza, ni `++` sobre una variable
  del módulo); el compilador saltea lo que no cumple y lo avisa (`compiler.reportDiagnostics`).
  `tests/react-compiler.test.ts` corre el mismo compilador sobre cada archivo de `app/` y `ui/` y falla con el motivo.
- **Links**: `<Link to>` entre rutas de la app; un botón con forma de link es `<Button asChild><Link …/></Button>`.
- **Claude atento**: lo pone `AppLayout`. Para leer qué hace Claude con un video, `useAttentiveResponse()` (la misma
  respuesta de `GET /api/watch` que el botón flotante) y, después de un cambio, `useAttentiveStore().refresh()`.
- **Confirmar**: `const confirm = useConfirm(); if (!(await confirm({ title, confirmLabel }))) return;`.
- **Avisos**: `notify.info("Fijado arriba")`, `notify.undoable("Video en la papelera", deshacer)`, `notify.error(…)`.
- **Varias URLs, un marco**: una página con subrutas (Lite: `/lite`, `/lite/guiones`, `/lite/v/$id`, `/lite/g/$id`) las
  cuelga de una ruta sin `path` (`createRoute({ id: "lite", component: LiteShell })`). Cada URL va en
  `app-routes.json`; la ruta sin `path` no.
- **Tests**: `felia/tests/app/*.test.tsx` con React Testing Library en jsdom, contra `startFakeFelia` (un servidor HTTP
  real que contesta como el servidor de `web/src/server`), nunca mockeando `fetch`, React ni TanStack. `tests/setup/jsdom-layout.ts` da lo
  que jsdom no tiene (`matchMedia` según `innerWidth`, lo que Radix llama). Los de `ui/` en `tests/ui/`.

## Páginas con barra lateral

La biblioteca (`/`), Guiones, Estudio y Contenido a escala comparten la barra izquierda (`components/app-sidebar.tsx`)
a través de `components/sidebar-layout.tsx`:

```tsx
<SidebarLayout sidebar={{ active: "scale" }} header={<MisControles />}>
  <main>…</main>
</SidebarLayout>
```

- `active`: `"library" | "preproduction" | "studio" | "scale"`. La biblioteca pasa además `currentFolderId` y
  `libraryActions` (Nueva carpeta y Papelera).
- En menos de 768 px la barra se esconde y el primer botón de la cabecera («Abrir el menú») la abre como panel; un link,
  tocar afuera o Escape la cierran. Abierta como panel, marca `data-modal-open` y los atajos del video no corren.
- El video (`/v/$id`) necesita todo el ancho: usa `SidebarPanelLayout` (la barra siempre como panel) y pone
  `<SidebarToggle />` (☰, solo el dueño) en su cabecera.
- Las carpetas llevan `data-drop-folder`: la biblioteca escucha ahí cuando arrastrás videos para moverlos.
