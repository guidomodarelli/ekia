/**
 * The library (`/biblioteca`) in the React app, mounted for real in jsdom against a server that answers like Reloop: the views
 * (home, folder, search, status filter), squares and list, the selection with its bulk actions (and the status lock
 * while Claude has a video), pin, move, delete with «Deshacer», the trash, folders, Claude atento per video and the
 * errors the person sees. No mocks of fetch, React or TanStack. The menus are Radix's: they open on the pointer, so
 * they are opened with `user-event` (a real pointer down, up and click), not a bare `click` event.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ATTENTIVE_POLL_MS } from "../../web/src/attentive-dock/store.ts";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { notify } from "../../web/src/ui/toaster.tsx";
import { startFakeReloop, type FakeReloop, type FakeRequest, type FakeRoutes } from "./fake-reloop.ts";
import { installShareSheet, removeShareSheet } from "./share-sheet.ts";

const libraryError =
  "ERROR: La biblioteca perdió su título o enlace de regreso. POR QUÉ: La persona debe reconocer la colección y volver al listado completo. CÓMO: Revisá el título y las migas de navegación en library-page.tsx.";

const NOW = Date.now();
const ago = (hours: number) => new Date(NOW - hours * 3600_000).toISOString();

const VIDEOS = [
  { vid: "a000000001", title: "Reel del lunes", created: ago(1), status: "review", folder: "reels", duration: 68 },
  { vid: "a000000002", title: "Reel del martes", created: ago(2), status: null, folder: "reels", views: 3 },
  { vid: "a000000003", title: "Suelto fijado", created: ago(3), status: "approved", pinnedAt: ago(1) },
  { vid: "a000000004", title: "Suelto sin estado", created: ago(4), status: null },
];
const FOLDERS = [
  { id: "reels", name: "Reels" },
  { id: "podcast", name: "Podcast" },
];

let reloop: FakeReloop | null = null;

/** Starts a fake Reloop with the library's routes; `extra` adds or replaces routes. */
async function startLibraryReloop(extra: FakeRoutes = {}): Promise<FakeReloop> {
  reloop = await startFakeReloop({
    "GET /api/me": { status: 200, body: { email: "local", name: "Guido Modarelli" } },
    "GET /api/videos": { status: 200, body: VIDEOS },
    "GET /api/folders": { status: 200, body: FOLDERS },
    "GET /api/storage": { status: 200, body: { bytes: 1024 ** 3 * 1.2, limit: 10 * 1024 ** 3 } },
    "GET /api/watch": { status: 200, body: { enabled: true, listening: true, videos: {} } },
    "POST /api/videos/bulk": { status: 200, body: { ok: true, n: 1 } },
    ...extra,
  });
  return reloop;
}

function mountAt(path: string, server: FakeReloop) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: server.baseUrl })} />);
  return router;
}

const bulkCalls = (server: FakeReloop): FakeRequest["json"][] =>
  server.requests.filter((request) => request.path === "/api/videos/bulk").map((request) => request.json);

afterEach(async () => {
  notify.clear(); // Sonner keeps its notices in the module: the next test starts without them
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  await reloop?.stop();
  reloop = null;
});

describe("library: views", () => {
  it("shows the home with its count, filters, folders and sections, and names the tab", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);

    expect(await screen.findByRole("heading", { level: 1, name: "Tus videos" })).toBeTruthy();
    expect(await screen.findByText("4 VIDEOS")).toBeTruthy();
    expect(
      within(screen.getByRole("main")).queryByText("Biblioteca"),
      "ERROR: La Biblioteca vuelve a repetir su nombre arriba del título. POR QUÉ: el menú ya lo marca y corre los videos hacia abajo. CÓMO: revisá `kicker` en library-model.ts y library-page.tsx.",
    ).toBeNull();
    const filters = screen.getByRole("group", { name: "Filtrar por estado" });
    expect(within(filters).getByRole("button", { name: /Revisar\s*1/ })).toBeTruthy();
    expect(within(filters).getByRole("button", { name: /Sin estado\s*2/ })).toBeTruthy();
    const folderList = await screen.findByRole("list", { name: "Carpetas" });
    expect(within(folderList).getByRole("link", { name: /Reels/ }).textContent).toContain("2 videos");
    expect(screen.getByRole("heading", { name: /Fijados/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Sin carpeta/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Suelto fijado/ }).getAttribute("href")).toBe("/v/a000000003");
    await waitFor(() => expect(document.title, `${libraryError}`).toBe("Biblioteca | Reloop"));
  });

  it("names each video's status in words on its square", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);

    const pinned = await screen.findByRole("link", { name: /Suelto fijado/ });
    expect(pinned.textContent).toContain("Aprobado");
    expect(pinned.textContent).not.toContain("approved");
  });

  it("opens a folder from the URL, with breadcrumbs, its actions and the folder marked in the sidebar", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca?carpeta=reels", server);

    expect(await screen.findByRole("heading", { level: 1, name: "Reels" })).toBeTruthy();
    const crumbs = screen.getByRole("navigation", { name: "Ruta de la carpeta" });
    expect(within(crumbs).getByRole("link", { name: "Biblioteca" }).getAttribute("href"), `${libraryError}`).toBe(
      "/biblioteca",
    );
    expect(screen.getByRole("button", { name: "Renombrar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Borrar carpeta" })).toBeTruthy();
    const sidebar = screen.getByRole("navigation", { name: "Reloop" });
    expect(within(sidebar).getByRole("link", { name: /Reels/ }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: /Reel del lunes/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Suelto fijado/ })).toBeNull();
    await waitFor(() => expect(document.title).toBe("Reels | Reloop"));
  });

  it("filters by status into the URL and searches in every folder", async () => {
    const server = await startLibraryReloop();
    const router = mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    fireEvent.click(screen.getByRole("button", { name: /Revisar\s*1/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ estado: "review" }));
    expect(await screen.findByText("1 VIDEO")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Reel del lunes/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Todos/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar en todas las carpetas" }), {
      target: { value: "martes" },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "“martes”" })).toBeTruthy();
    expect(screen.getByText("1 RESULTADO")).toBeTruthy();
  });

  it("offers the grid/list switch only where there are videos to lay out (not on a page of folders only)", async () => {
    const inFolders = VIDEOS.filter((video) => video.folder);
    const server = await startLibraryReloop({ "GET /api/videos": { status: 200, body: inFolders } });
    mountAt("/biblioteca", server);
    await screen.findByText(`${inFolders.length} VIDEOS`);
    expect(
      screen.queryByRole("radiogroup", { name: "Cómo ver los videos" }),
      `ERROR: la Biblioteca muestra el selector cuadrados/lista en una página sin videos sueltos. POR QUÉ: las carpetas siempre van en filas, así que el selector cambia y no pasa nada («no funciona», 29/11/2026). CÓMO: en library-page.tsx, mostrá el SegmentedControl solo si view.sections tiene alguna sección.`,
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Revisar\s*1/ }));
    expect(await screen.findByRole("radiogroup", { name: "Cómo ver los videos" })).toBeTruthy();
  });

  it("waits for the folders before laying out the videos, so a video in a folder never shows as a loose one", async () => {
    let releaseFolders: (() => void) | undefined;
    const foldersHeld = new Promise<void>((resolve) => {
      releaseFolders = () => resolve();
    });
    const server = await startLibraryReloop({
      "GET /api/folders": async () => {
        await foldersHeld;
        return { status: 200, body: FOLDERS };
      },
    });
    mountAt("/biblioteca", server);
    await waitFor(() =>
      expect(
        server.requests.some((request) => request.path === "/api/videos"),
        "ERROR: la Biblioteca no pidió los videos (GET /api/videos) mientras esperaba las carpetas. POR QUÉ: las dos listas se piden a la vez; si una espera a la otra, la página tarda el doble en cargar. CÓMO: en library-page.tsx, dejá la consulta `videos` sin depender de `folders`.",
      ).toBe(true),
    );
    await new Promise((resolve) => setTimeout(resolve, 150)); // the videos answer well within this

    expect(
      screen.queryByRole("link", { name: /Reel del lunes/ }),
      `ERROR: la Biblioteca dibuja un video de una carpeta como suelto mientras llegan las carpetas. POR QUÉ: sin la lista de carpetas no se sabe cuál es cuál, y la pantalla salta (y muestra el selector cuadrados/lista) cuando llegan. CÓMO: en library-page.tsx, no armes la vista hasta que cargaron los videos y las carpetas.`,
    ).toBeNull();
    expect(
      screen.queryByRole("radiogroup", { name: "Cómo ver los videos" }),
      "ERROR: la Biblioteca muestra el selector cuadrados/lista mientras llegan las carpetas. POR QUÉ: todavía no se sabe si hay videos sueltos para acomodar, y el selector puede desaparecer cuando llegan. CÓMO: en library-page.tsx, dejá `videoList` vacía mientras `folders.isPending`.",
    ).toBeNull();

    releaseFolders?.();
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: /Suelto fijado/ }),
        "ERROR: la Biblioteca no muestra los videos sueltos después de que llegaron las carpetas. POR QUÉ: la persona se queda sin ver sus videos. CÓMO: en library-page.tsx, `videoList` tiene que tomar `videos.data` apenas `folders` deja de estar pendiente.",
      ).toBeTruthy(),
    );
    expect(
      screen.queryByRole("link", { name: /Reel del lunes/ }),
      "ERROR: la Biblioteca muestra como suelto un video de una carpeta, con las carpetas ya cargadas. POR QUÉ: en el inicio ese video va solo dentro de su carpeta. CÓMO: en library-page.tsx, pasale a `libraryView` las carpetas que llegaron (`folderList`).",
    ).toBeNull();
  });

  it("shows the list view with its columns, sorts by a column and remembers the choice", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca?carpeta=reels", server);
    await screen.findByRole("heading", { level: 1, name: "Reels" });

    const viewSwitch = screen.getByRole("radiogroup", { name: "Cómo ver los videos" });
    fireEvent.click(within(viewSwitch).getByRole("radio", { name: "Ver en lista" }));
    const table = await screen.findByRole("grid");
    expect(within(table).getAllByRole("row").length).toBe(3); // header + 2 videos
    expect(localStorage.getItem("library_view")).toBe("lista");

    fireEvent.click(within(table).getByRole("button", { name: "Nombre" }));
    await waitFor(() => {
      const names = within(screen.getByRole("grid"))
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent);
      expect(names[0]).toContain("Reel del lunes");
      expect(names[1]).toContain("Reel del martes");
    });
    expect(JSON.parse(localStorage.getItem("library_sort") ?? "{}")).toEqual({ k: "nom", d: 1 });
  });

  it("says why it is empty", async () => {
    const server = await startLibraryReloop({
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/folders": { status: 200, body: [] },
    });
    mountAt("/biblioteca", server);

    expect(await screen.findByRole("heading", { name: "Todavía no hay videos" })).toBeTruthy();
  });

  it("tells the person when Reloop cannot give the library", async () => {
    const server = await startLibraryReloop({
      "GET /api/videos": { status: 500, body: { error: "R2 no respondió" } },
    });
    mountAt("/biblioteca", server);

    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudo cargar la biblioteca.");
    expect(notice.textContent).toContain("Reloop respondió: R2 no respondió (error 500).");
  });
});

describe("library: selection and bulk actions", () => {
  const filesError =
    "ERROR: No se pudo guardar la selección original en Fotos. POR QUÉ: El teléfono requiere un toque después de descargar todos los archivos. CÓMO: Conservá los archivos sin compartir hasta confirmar y permití reintentar.";
  it("prepara los originales de la selección y los entrega juntos al confirmar Guardar en Fotos", async () => {
    const user = userEvent.setup();
    const sheet = installShareSheet();
    const server = await startLibraryReloop({
      "GET /raw/a000000003": { status: 200, body: "original-3", headers: { "content-type": "video/mp4" } },
      "GET /raw/a000000004": { status: 200, body: "original-4", headers: { "content-type": "video/mp4" } },
    });
    mountAt("/biblioteca", server);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Seleccionar «Suelto fijado»" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Seleccionar «Suelto sin estado»" }));
    const bar = await screen.findByRole("toolbar", { name: "Videos seleccionados" });
    await user.click(within(bar).getByRole("button", { name: "Guardar en Fotos" }));
    const panel = await screen.findByRole("dialog");
    const save = await within(panel).findByRole("button", { name: "Guardar en Fotos" });
    expect(
      save.querySelector('svg[aria-hidden="true"]'),
      "ERROR: Falta el ícono para guardar en Fotos. POR QUÉ: La descarga y el guardado son acciones distintas. CÓMO: Ilustrá el destino sin cambiar la etiqueta del botón.",
    ).toBeTruthy();
    expect(sheet.shared, `${filesError}`).toHaveLength(0);
    await user.click(save);
    await waitFor(() => expect(sheet.shared, `${filesError}`).toHaveLength(1));
    const files = sheet.shared[0]!;
    expect(
      await Promise.all(files.map(async (file) => [file.name, file.type, await file.text()])),
      `${filesError}`,
    ).toStrictEqual([
      ["Suelto fijado.mp4", "video/mp4", "original-3"],
      ["Suelto sin estado.mp4", "video/mp4", "original-4"],
    ]);
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: "Videos seleccionados" }), `${filesError}`).toBeNull(),
    );
  });
  it("ofrece guardar un video y permite reintentar si la descarga falla", async () => {
    const user = userEvent.setup();
    const sheet = installShareSheet();
    const server = await startLibraryReloop({
      "GET /raw/a000000004": { status: 503, body: "Conexión interrumpida" },
    });
    mountAt("/biblioteca", server);
    await user.click(await screen.findByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
    await user.click(await screen.findByRole("menuitem", { name: "Guardar en Fotos" }));
    const panel = await screen.findByRole("dialog");
    const retry = await within(panel).findByRole("button", { name: "Probar de nuevo" });
    const download = within(panel).getByRole("link", { name: "Descargar el archivo" });
    const close = within(panel).getByRole("button", { name: "Cerrar" });
    expect(
      [retry, download, close].map((element) => element.querySelectorAll('svg[aria-hidden="true"]').length),
      "ERROR: Falta un ícono para recuperar la descarga. POR QUÉ: Hay varias opciones después del error. CÓMO: Identificá cada acción sin repetir su nombre al lector de pantalla.",
    ).toEqual([1, 1, 1]);
    expect(sheet.shared, `${filesError}`).toHaveLength(0);
    server.routes["GET /raw/a000000004"] = { status: 200, body: "reintento", headers: { "content-type": "video/mp4" } };
    await user.click(retry);
    await user.click(await within(panel).findByRole("button", { name: "Guardar en Fotos" }));
    await waitFor(() => expect(sheet.shared, `${filesError}`).toHaveLength(1));
    expect(await sheet.shared[0]?.[0]?.text(), `${filesError}`).toBe("reintento");
  });
  afterEach(removeShareSheet);
  it("deslizar el video abre la edición o pide confirmación antes de borrar", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    const tile = await screen.findByRole("link", { name: /Suelto sin estado/ });
    const issue =
      "ERROR: El gesto no abre las acciones del video. POR QUÉ: En el celular el arrastre horizontal es un acceso directo, el vertical desplaza la lista. CÓMO: Comprobá la dirección, el umbral y la confirmación.";
    function swipe(x: number, y: number) {
      const origin = { pointerType: "touch", pointerId: 1, clientX: 165, clientY: 85, button: 0 };
      fireEvent.pointerDown(tile, origin);
      fireEvent.pointerMove(tile, { ...origin, clientX: x, clientY: y });
      fireEvent.pointerUp(tile, { ...origin, clientX: x, clientY: y });
    }
    swipe(120, 285);
    expect(screen.queryByRole("dialog"), `${issue}`).toBeNull();
    swipe(5, 85);
    const form = within(await screen.findByRole("dialog", { name: "Cambiar el nombre" }));
    fireEvent.click(form.getByRole("button", { name: "Cancelar" }));
    swipe(320, 85);
    expect(await screen.findByRole("alertdialog", { name: /Borrar.*Suelto sin estado/ }), `${issue}`).toBeTruthy();
    expect(
      server.requests.filter((request) => request.method === "POST"),
      `${issue}`,
    ).toHaveLength(0);
  });
  it("permite descargar el original desde la biblioteca cuando el celular no admite compartir archivos", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    await user.click(await screen.findByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
    const original = screen.queryByRole("menuitem", { name: "Descargar video" });
    expect(
      original?.getAttribute("href"),
      "ERROR: Falta el original. POR QUÉ: En la red local por HTTP no hay hoja para compartir. CÓMO: Ofrecé la descarga directa en el mismo menú.",
    ).toBe("/raw/a000000004?download=1");
  });
  it("la pulsación larga permite compartir el link o cambiar el nombre sin abrir el video", async () => {
    const user = userEvent.setup();
    installShareSheet();
    const server = await startLibraryReloop({
      "PATCH /api/meta/a000000004": { status: 200, body: { title: "Otro nombre" } },
    });
    const error =
      "ERROR: Las acciones de video no se pueden usar con el dedo. POR QUÉ: El menú queda fuera de alcance en pantallas chicas. CÓMO: Verificá la pulsación larga, el cambio de nombre y el acceso para compartir.";
    mountAt("/biblioteca", server);
    const tile = await screen.findByRole("link", { name: /Suelto sin estado/ });
    fireEvent.pointerDown(tile, { pointerType: "touch", pointerId: 1, clientX: 65, clientY: 85, button: 0 });
    expect(await screen.findByRole("menuitem", { name: "Compartir link" }), `${error}`).toBeTruthy();
    fireEvent.pointerUp(tile, { pointerType: "touch", pointerId: 1 });
    await user.click(screen.getByRole("menuitem", { name: "Cambiar el nombre" }));
    const form = within(await screen.findByRole("dialog", { name: "Cambiar el nombre" }));
    await user.clear(form.getByRole("textbox"));
    await user.type(form.getByRole("textbox"), "Otro nombre");
    await user.click(form.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("link", { name: /Otro nombre/ }), `${error}`).toBeTruthy();
  });
  it("la respuesta del renombrado anterior deja abierto el nombre en edición", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const server = await startLibraryReloop({
      "PATCH /api/meta/a000000004": async () => {
        await waiting;
        return { status: 200, body: { title: "Primer nombre" } };
      },
    });
    mountAt("/biblioteca", server);
    async function rename(title: string, newValue: string) {
      await user.click(await screen.findByRole("button", { name: `Más opciones de «${title}»` }));
      await user.click(await screen.findByRole("menuitem", { name: "Cambiar el nombre" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Cambiar el nombre" }));
      fireEvent.change(dialog.getByRole("textbox"), { target: { value: newValue } });
      return dialog;
    }
    try {
      const first = await rename("Suelto sin estado", "Primer nombre");
      await user.click(first.getByRole("button", { name: "Guardar" }));
      await user.type(first.getByRole("textbox"), " extra");
      expect(
        (first.getByRole("textbox") as HTMLInputElement).value,
        "ERROR: El campo acepta cambios que se perderán. POR QUÉ: El nombre anterior ya se está guardando. CÓMO: Impedí editar hasta que se resuelva la operación.",
      ).toBe("Primer nombre");
      await user.click(first.getByRole("button", { name: "Cancelar" }));
      await rename("Suelto fijado", "Segundo nombre");
    } finally {
      finish();
    }
    // The active second dialog hides the first link from the accessibility tree until it closes.
    await screen.findByText("Primer nombre");
    expect(
      screen.queryByDisplayValue("Segundo nombre"),
      "ERROR: Desapareció el segundo nombre. POR QUÉ: Llegó una respuesta atrasada. CÓMO: Cerrá solo el diálogo que originó la operación.",
    ).toBeTruthy();
    const active = within(screen.getByRole("dialog", { name: "Cambiar el nombre" }));
    await user.click(active.getByRole("button", { name: "Cancelar" }));
    await screen.findByRole("link", { name: /Primer nombre/ });
  });
  it("mantiene el nombre más reciente al renombrar dos veces el mismo video", async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requests: string[] = [];
    const server = await startLibraryReloop({
      "PATCH /api/meta/a000000004": async (request) => {
        const { title } = request.json as { title: string };
        requests.push(title);
        if (requests.length === 1) await wait;
        return { status: 200, body: { title } };
      },
    });
    mountAt("/biblioteca", server);
    const message =
      "ERROR: Una respuesta anterior pisó la nueva. POR QUÉ: Se renombró el mismo video dos veces. CÓMO: Respetá el orden de envío y la última decisión de la persona.";
    async function submitName(title: string) {
      await user.click(await screen.findByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
      await user.click(await screen.findByRole("menuitem", { name: "Cambiar el nombre" }));
      const form = within(await screen.findByRole("dialog", { name: "Cambiar el nombre" }));
      fireEvent.change(form.getByRole("textbox"), { target: { value: title } });
      await user.click(form.getByRole("button", { name: "Guardar" }));
      return form;
    }
    try {
      const first = await submitName("Versión anterior");
      await waitFor(() => expect(requests, `${message}`).toHaveLength(1));
      await user.click(first.getByRole("button", { name: "Cancelar" }));
      await submitName("Versión acordada");
      expect(requests, `${message}`).toEqual(["Versión anterior"]);
    } finally {
      release();
    }
    await screen.findByRole("link", { name: /Versión acordada/ });
    expect(requests, `${message}`).toEqual(["Versión anterior", "Versión acordada"]);
  });
  it("moves the selected videos to a folder from the bulk bar", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");
    await screen.findByRole("list", { name: "Carpetas" }); // the folders arrived

    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar «Suelto fijado»" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Seleccionar «Suelto sin estado»" }));
    const bar = await screen.findByRole("toolbar", { name: "Videos seleccionados" });
    expect(bar.textContent).toContain("2 videos seleccionados");

    await user.click(within(bar).getByRole("button", { name: "Mover" }));
    await user.click(await screen.findByRole("menuitem", { name: "Podcast" }));

    expect(await screen.findByText("2 videos movidos a Podcast")).toBeTruthy();
    await waitFor(() =>
      expect(bulkCalls(server)).toEqual([{ vids: ["a000000003", "a000000004"], action: "move", value: "podcast" }]),
    );
    expect(screen.queryByRole("toolbar", { name: "Videos seleccionados" })).toBeNull();
  });

  it("closes a menu of the bulk bar with Escape and keeps the selection; a second Escape clears it", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar «Suelto sin estado»" }));
    await user.click(within(await screen.findByRole("toolbar")).getByRole("button", { name: "Estado" }));
    expect(await screen.findByRole("menu")).toBeTruthy();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(screen.getByRole("toolbar", { name: "Videos seleccionados" })).toBeTruthy();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Videos seleccionados" })).toBeNull());
  });

  it("disables the status change, with the reason, while Claude has a selected video", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop({
      "GET /api/watch": {
        status: 200,
        body: { enabled: true, listening: true, videos: { a000000004: { state: "working" } } },
      },
    });
    mountAt("/biblioteca", server);
    expect(await screen.findByText("Faro trabajando")).toBeTruthy(); // the video's line

    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar «Suelto fijado»" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Seleccionar «Suelto sin estado»" }));
    await user.click(within(await screen.findByRole("toolbar")).getByRole("button", { name: "Estado" }));

    const menu = await screen.findByRole("menu");
    expect(menu.textContent).toContain(
      "Faro está corrigiendo 1 de los 2 videos elegidos: cuando termine, podés cambiarles el estado.",
    );
    expect(within(menu).getByRole("menuitem", { name: "Aprobado" }).getAttribute("aria-disabled")).toBe("true");
    await user.click(within(menu).getByRole("menuitem", { name: "Aprobado" }));
    expect(bulkCalls(server)).toEqual([]);
  });

  it("shows Reloop's 409 and puts the status back when the server refuses the change", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop({
      "POST /api/videos/bulk": {
        status: 409,
        body: { error: "Faro está corrigiendo este video: cuando termine, podés cambiarle el estado." },
      },
    });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar «Suelto sin estado»" }));
    await user.click(within(await screen.findByRole("toolbar")).getByRole("button", { name: "Estado" }));
    await user.click(await screen.findByRole("menuitem", { name: "Rechazado" }));

    const alert = await screen.findByText(/No se pudo guardar: Reloop respondió: Faro está corrigiendo este video/);
    expect(alert.textContent).toContain("(error 409)");
    const filters = screen.getByRole("group", { name: "Filtrar por estado" });
    await waitFor(() => expect(within(filters).getByRole("button", { name: /Rechazado\s*0/ })).toBeTruthy());
  });

  it("pins a video from its menu", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    await user.click(screen.getByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
    await user.click(await screen.findByRole("menuitem", { name: "Fijar arriba" }));

    expect(await screen.findByText("Fijado arriba")).toBeTruthy();
    await waitFor(() => expect(bulkCalls(server)).toEqual([{ vids: ["a000000004"], action: "pin", value: null }]));
  });

  it("opens a video's results from its menu, without leaving the library", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop({
      "GET /api/outcomes/a000000004": { status: 200, body: { history: [], comparable: [] } },
    });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    await user.click(screen.getByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
    await user.click(await screen.findByRole("menuitem", { name: "Resultados" }));

    const results = await screen.findByRole("dialog", { name: "Resultados" });
    expect(
      await within(results).findByRole("textbox", { name: "Reproducciones" }),
      "ERROR: No se pueden cargar los números desde Biblioteca. POR QUÉ: es donde la persona los busca primero. CÓMO: revisá openResults en library-page.tsx.",
    ).toBeTruthy();
  });

  it("moves a video to a folder from its menu", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    await screen.findByRole("list", { name: "Carpetas" });

    await user.click(screen.getByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
    await user.click(await screen.findByRole("menuitem", { name: "Mover a una carpeta…" }));
    // a click without moving the pointer: jsdom has no layout, so Radix reads a move off the submenu's trigger as
    // leaving it and closes the submenu before the pointer gets there
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reels" }));

    expect(await screen.findByText("1 video movido a Reels")).toBeTruthy();
    await waitFor(() => expect(bulkCalls(server)).toEqual([{ vids: ["a000000004"], action: "move", value: "reels" }]));
  });

  it("sends a deleted video to the trash and brings it back with «Deshacer»", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    await user.click(screen.getByRole("button", { name: "Más opciones de «Suelto sin estado»" }));
    await user.click(await screen.findByRole("menuitem", { name: "Borrar" }));
    const dialog = await screen.findByRole("alertdialog", { name: "¿Borrar “Suelto sin estado”?" });
    await user.click(within(dialog).getByRole("button", { name: "Borrar" }));

    expect(await screen.findByText("Video en la papelera")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Suelto sin estado/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Deshacer" }));
    await waitFor(() =>
      expect(bulkCalls(server)).toEqual([
        { vids: ["a000000004"], action: "delete", value: null },
        { vids: ["a000000004"], action: "restore", value: null },
      ]),
    );
    expect(await screen.findByText("Video recuperado")).toBeTruthy();
  });
});

describe("library: folders, trash and Faro", () => {
  it("creates a folder with the only «Nueva carpeta», next to the folders", async () => {
    let folders = [...FOLDERS];
    const server = await startLibraryReloop({
      "GET /api/folders": () => ({ status: 200, body: folders }),
      "POST /api/folders": (request) => {
        const made = { id: "nueva1", name: (request.json as { name: string }).name };
        folders = [...folders, made];
        return { status: 200, body: made };
      },
    });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    // a single «Nueva carpeta», next to the folders: finding two would throw
    fireEvent.click(screen.getByRole("button", { name: "Nueva carpeta" }));
    const dialog = await screen.findByRole("dialog", { name: "Nueva carpeta" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "  Clientes   nuevos " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear carpeta" }));

    expect(await screen.findByText("Carpeta “Clientes nuevos” creada")).toBeTruthy();
    const folderList = screen.getByRole("list", { name: "Carpetas" });
    expect(await within(folderList).findByRole("link", { name: /Clientes nuevos/ })).toBeTruthy();
  });

  it("shows the server's reason when a folder name is taken, inside the dialog", async () => {
    const server = await startLibraryReloop({
      "POST /api/folders": { status: 409, body: { error: 'Ya tenés una carpeta "Reels" acá' } },
    });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    fireEvent.click(screen.getByRole("button", { name: "Nueva carpeta" }));
    const dialog = await screen.findByRole("dialog", { name: "Nueva carpeta" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Reels" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear carpeta" }));

    expect(await within(dialog).findByText(/Ya tenés una carpeta "Reels" acá/)).toBeTruthy();
  });

  it("lists the trash and restores a video from it", async () => {
    const server = await startLibraryReloop({
      "GET /api/trash": {
        status: 200,
        body: {
          days: 30,
          videos: [{ vid: "b000000001", title: "Borrado ayer", created: ago(30), trashedAt: ago(24), comments: 2 }],
        },
      },
    });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    const trash = screen.getByRole("button", { name: "Papelera" });
    expect(
      trash.compareDocumentPosition(screen.getByRole("link", { name: /^Biblioteca/ })) &
        Node.DOCUMENT_POSITION_PRECEDING,
      "ERROR: «Papelera» queda en el medio del menú. POR QUÉ: solo está en Biblioteca y corre las demás secciones: la persona toca una y entra a otra. CÓMO: en app-sidebar.tsx dejá libraryActions después de las secciones.",
    ).toBeTruthy();
    fireEvent.click(trash);
    const dialog = await screen.findByRole("dialog", { name: "Papelera" });
    expect(await within(dialog).findByText("Borrado ayer")).toBeTruthy();
    expect(within(dialog).getByText(/2 comentarios · se borra en 29 días/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Recuperar" }));

    await waitFor(() => expect(bulkCalls(server)).toEqual([{ vids: ["b000000001"], action: "restore", value: null }]));
    expect(await screen.findByText("Video recuperado")).toBeTruthy();
  });

  it("deletes a video from the trash for good after confirming", async () => {
    const user = userEvent.setup();
    const trashed = [{ vid: "b000000001", title: "Borrado ayer", created: ago(30), trashedAt: ago(24) }];
    // Like Reloop, the trash stops listing a video once it was purged: the page refetches the trash after the purge,
    // and a fixed answer would bring the video back over the page's own update (when it lands is up to the machine).
    const server: FakeReloop = await startLibraryReloop({
      "GET /api/trash": () => {
        const purged = bulkCalls(server).flatMap((call) => (call as { vids: string[] }).vids);
        return { status: 200, body: { days: 30, videos: trashed.filter((video) => !purged.includes(video.vid)) } };
      },
    });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    await user.click(screen.getByRole("button", { name: "Papelera" }));
    const trash = await screen.findByRole("dialog", { name: "Papelera" });
    await user.click(await within(trash).findByRole("button", { name: "Borrar del todo" }));
    const confirm = await screen.findByRole("alertdialog", { name: "¿Borrar del todo “Borrado ayer”?" });
    await user.click(within(confirm).getByRole("button", { name: "Borrar del todo" }));

    await waitFor(() => expect(bulkCalls(server)).toEqual([{ vids: ["b000000001"], action: "purge", value: null }]));
    expect(await screen.findByText("Borrado del todo")).toBeTruthy();
    expect(await screen.findByText("La papelera está vacía.")).toBeTruthy();
  });

  it("shows each video's state with Faro and links the new version", async () => {
    const server = await startLibraryReloop({
      "GET /api/watch": {
        status: 200,
        body: {
          enabled: true,
          listening: true,
          videos: { a000000003: { state: "done", newVersion: "c000000009" }, a000000004: { state: "failed" } },
        },
      },
    });
    mountAt("/biblioteca", server);

    expect(await screen.findByText("Listo de Faro")).toBeTruthy();
    expect(screen.getByText("Faro no pudo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ver la versión nueva" })).toBeTruthy();
    // the lines read the floating button's answer: one GET /api/watch for the whole tab
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(server.requests.filter((request) => request.path === "/api/watch")).toHaveLength(1);
  });

  it("shows the new version by itself when Claude finishes a video, without reloading", async () => {
    const working = { enabled: true, listening: true, videos: { a000000003: { state: "working" } } };
    const server = await startLibraryReloop({ "GET /api/watch": { status: 200, body: working } });
    mountAt("/biblioteca", server);
    await screen.findByText("4 VIDEOS");

    const newVersion = { vid: "c000000009", title: "Suelto fijado v2", created: ago(0), status: "review" };
    server.routes["GET /api/videos"] = { status: 200, body: [newVersion, ...VIDEOS] };
    server.routes["GET /api/watch"] = {
      status: 200,
      body: { ...working, videos: { a000000003: { state: "done", newVersion: newVersion.vid } } },
    };
    // Claude atento asks again while Claude works (ATTENTIVE_POLL_MS.ocupado); there is no «Actualizar» to press
    expect(
      await screen.findByText("5 VIDEOS", {}, { timeout: ATTENTIVE_POLL_MS.ocupado + 2000 }),
      `ERROR: la Biblioteca no mostró la versión nueva cuando Faro terminó. POR QUÉ: no hay botón «Actualizar» (29/11/2026): la lista se pone al día sola cuando /api/watch pasa un video a «done». CÓMO: en library-page.tsx, invalidá LIBRARY_KEYS.videos cuando un video de la respuesta de Faro pasa a «done».`,
    ).toBeTruthy();
  });

  it("deletes the open folder after confirming, and goes up to where its videos went", async () => {
    const user = userEvent.setup();
    const server = await startLibraryReloop({ "DELETE /api/folders/reels": { status: 200, body: { ok: true } } });
    const router = mountAt("/biblioteca?carpeta=reels", server);
    await screen.findByRole("heading", { level: 1, name: "Reels" });

    await user.click(screen.getByRole("button", { name: "Borrar carpeta" }));
    const dialog = await screen.findByRole("alertdialog", { name: "¿Borrar la carpeta “Reels”?" });
    expect(dialog.textContent).toContain("Los 2 videos de adentro no se borran: vuelven a la Biblioteca, sin carpeta.");
    await user.click(within(dialog).getByRole("button", { name: "Borrar carpeta" }));

    expect(await screen.findByText("Carpeta borrada")).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(server.requests.some((request) => request.method === "DELETE")).toBe(true);
  });
});

const clip = () => new File(["video"], "Mi reel.mp4", { type: "video/mp4" });
const picker = () => screen.findByLabelText("Elegir el video para subir", { selector: "input" });

describe("library: uploading a video", () => {
  const uploadRoutes: FakeRoutes = {
    "POST /api/upload/start": { status: 200, body: { vid: "a000000001" } },
    "POST /api/upload/open": { status: 200, body: { uploadId: "subida" } },
    "PUT /api/upload/part": { status: 200, body: { partNumber: 1, etag: "etag" } },
    "POST /api/upload/finish": { status: 200, body: { url: "http://reloop/v/x" } },
  };

  it("descarta una medición anterior que sigue en curso mientras se sube un video", async () => {
    const issue =
      "ERROR: Se ve una medición anterior a la subida. POR QUÉ: La primera consulta seguía en curso. CÓMO: Cancelá la lectura previa y volvé a calcular el espacio.";
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let reads = 0;
    const server = await startLibraryReloop({
      ...uploadRoutes,
      "GET /api/storage": async () => {
        const current = ++reads;
        if (current === 1) await pending;
        return { status: 200, body: { bytes: current * 2 * 1024 ** 2, limit: 10 * 1024 ** 3 } };
      },
    });
    const router = mountAt("/biblioteca", server);
    try {
      await waitFor(() => expect(reads, `${issue}`).toBe(1));
      await userEvent.upload(await picker(), clip());
      await waitFor(() => expect(router.state.location.pathname, `${issue}`).toBe("/v/a000000001"));
    } finally {
      finish();
    }
    await router.navigate({ to: "/biblioteca" });
    await waitFor(() => expect(reads, `${issue}`).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText(/2 MB (de|en)/), `${issue}`).toBeNull();
  });

  it("vuelve a medir el espacio después de subir y permite recuperarse si falla la actualización", async () => {
    const issue =
      "ERROR: El espacio usado quedó desactualizado. POR QUÉ: La subida cambió el tamaño de la biblioteca. CÓMO: Invalidá la medición y ofrecé reintentar cuando falla.";
    let measured = false;
    const server = await startLibraryReloop({
      ...uploadRoutes,
      "GET /api/storage": () => {
        if (measured) return { status: 503, body: { error: "Medición interrumpida" } };
        measured = true;
        return { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } };
      },
    });
    const router = mountAt("/biblioteca", server);
    await screen.findByText(/0 MB (de|en)/);
    await userEvent.upload(await picker(), clip());
    await waitFor(() => expect(router.state.location.pathname).toBe("/v/a000000001"));
    await router.navigate({ to: "/biblioteca" });
    const retry = await screen.findByRole("button", { name: "Volver a medir el almacenamiento" });
    expect(screen.queryByText(/0 MB (de|en)/), `${issue}`).toBeNull();
    server.routes["GET /api/storage"] = { status: 200, body: { bytes: 4 * 1024 ** 2, limit: 10 * 1024 ** 3 } };
    await userEvent.click(retry);
    expect(await screen.findByText(/4 MB (de|en)/), `${issue}`).toBeTruthy();
  });

  it("goes up to the open folder and opens it, ready to comment", async () => {
    const server = await startLibraryReloop(uploadRoutes);
    const router = mountAt("/biblioteca?carpeta=reels", server);
    await screen.findByRole("heading", { level: 1, name: "Reels" });
    expect(screen.getByRole("button", { name: "Subir video" })).toBeTruthy();

    await userEvent.upload(await picker(), clip());

    await waitFor(() => expect(router.state.location.pathname).toBe("/v/a000000001"));
    const start = server.requests.find((request) => request.path === "/api/upload/start");
    expect(start?.json).toMatchObject({ title: "Mi reel", folder: "reels" });
  });

  it("says why it did not go up, and trying again continues the same video", async () => {
    let refuses = true;
    const server = await startLibraryReloop({
      ...uploadRoutes,
      "POST /api/upload/open": () =>
        refuses ? { status: 507, body: { error: "No hay lugar" } } : { status: 200, body: { uploadId: "subida" } },
    });
    const router = mountAt("/biblioteca", server);
    await userEvent.upload(await picker(), clip());

    expect(await screen.findByText(/No se pudo subir «Mi reel.mp4»: No hay lugar/)).toBeTruthy();
    refuses = false;
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/v/a000000001"));
    expect(server.requests.filter((request) => request.path === "/api/upload/start")).toHaveLength(1);
  });

  it("after a failure another video can be chosen instead of trying the same one again", async () => {
    const server = await startLibraryReloop({
      ...uploadRoutes,
      "POST /api/upload/open": (request) =>
        request.path.includes("avi")
          ? { status: 400, body: { error: "Ese tipo de video no se puede subir" } }
          : { status: 200, body: { uploadId: "subida" } },
    });
    const router = mountAt("/biblioteca", server);
    await userEvent.upload(await picker(), new File(["video"], "viejo.avi", { type: "video/avi" }));
    expect(await screen.findByText(/No se pudo subir «viejo.avi»/)).toBeTruthy();
    const input = await picker();
    const opened = vi.spyOn(input as HTMLInputElement, "click");
    await userEvent.click(screen.getByRole("button", { name: "Elegir otro video" }));
    expect(opened).toHaveBeenCalledOnce();
    await userEvent.upload(input, clip());
    await waitFor(() => expect(router.state.location.pathname).toBe("/v/a000000001"));
  });

  it("a file that is not a video is refused before going up", async () => {
    const server = await startLibraryReloop(uploadRoutes);
    mountAt("/biblioteca", server);
    const notes = new File(["hola"], "notas.txt", { type: "text/plain" });
    await userEvent.setup({ applyAccept: false }).upload(await picker(), notes);
    expect(await screen.findByText("«notas.txt» no es un video.")).toBeTruthy();
    expect(server.requests.some((request) => request.path.startsWith("/api/upload"))).toBe(false);
  });
});

describe("library: new video", () => {
  it("asks what to record and saves it in the open folder by default", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca?carpeta=reels", server);
    await screen.findByRole("heading", { level: 1, name: "Reels" });

    fireEvent.click(screen.getByRole("button", { name: "Nuevo video" }));
    const dialog = await screen.findByRole("dialog", { name: "¿Qué grabamos?" });
    const destination = within(dialog).getByRole("combobox", { name: "Se guarda en" }) as HTMLSelectElement;
    expect(destination.value).toBe("reels");
    expect([...destination.options].map((option) => option.textContent)).toEqual([
      "Biblioteca (sin carpeta)",
      "Reels",
      "Podcast",
    ]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a title that is too long is said before recording, and goes away once it is shorter", async () => {
    const server = await startLibraryReloop();
    mountAt("/biblioteca", server);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Nuevo video" }));
    const dialog = await screen.findByRole("dialog", { name: "¿Qué grabamos?" });
    const title = within(dialog).getByRole("textbox", { name: "Título" }) as HTMLInputElement;
    await user.click(title);
    await user.paste("t".repeat(201));
    await user.keyboard("{Enter}");
    expect(
      screen.queryByRole("alert")?.textContent,
      "ERROR: «Nuevo video» dejó grabar con un título que Reloop no va a aceptar. POR QUÉ: el rechazo llegaría con el video ya grabado. CÓMO: SetupDialog en recorder.tsx lo mide antes de chooseSource.",
    ).toBe("El título tiene 201 caracteres y se admiten hasta 200: acortá el texto");
    expect(title.isConnected && title.value.length).toBe(201);
    expect(title.getAttribute("aria-invalid")).toBe("true");
    await user.clear(title);
    await user.paste("Más corto");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("library: Variantes de video", () => {
  const created = { status: 200, body: { id: "mate-ab12", carpeta: "f0000001", crudosCarpeta: "c0000001" } };

  it("«Nuevo proyecto» creates an empty project and goes to it in Variantes de video", async () => {
    const server = await startLibraryReloop({ "POST /api/scale": created });
    const router = mountAt("/biblioteca", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Tus videos" });

    await user.click(await screen.findByRole("button", { name: "Nuevo proyecto" }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo proyecto" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Nombre del proyecto" }),
      "Anuncios del viernes{Enter}",
    );

    await waitFor(() => expect(router.state.location.pathname).toBe("/scale"));
    expect(router.state.location.search).toEqual({ p: "mate-ab12", elegir: true });
    expect(server.requests.find((request) => request.path === "/api/scale")?.json).toEqual({
      nombre: "Anuncios del viernes",
      grupo: "tus",
      desde: "biblioteca",
      subiendo: false,
    });
    expect(server.requests.some((request) => request.method === "PATCH")).toBe(false);
  });

  it("«Crear variantes» turns the open folder into a project, with its name", async () => {
    const server = await startLibraryReloop({ "POST /api/scale": created });
    const router = mountAt("/biblioteca?carpeta=reels", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Reels" });

    await user.click(screen.getByRole("button", { name: "Crear variantes" }));
    const dialog = await screen.findByRole("dialog", { name: "Crear variantes con esta carpeta" });
    expect((within(dialog).getByRole("textbox", { name: "Nombre del proyecto" }) as HTMLInputElement).value).toBe(
      "Reels",
    );
    expect(within(dialog).queryByLabelText(/Arrastrá acá el video/)).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Crear proyecto" }));

    await waitFor(() => expect(router.state.location.search).toEqual({ p: "mate-ab12", elegir: true }));
    expect(server.requests.find((request) => request.path === "/api/scale")?.json).toEqual({
      nombre: "Reels",
      grupo: "tus",
      desde: "biblioteca",
      carpeta: "reels",
      subiendo: false,
    });
  });
});
