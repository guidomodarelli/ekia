/**
 * The sidebar every page with it shares (the library, Guiones, Estudio, Variantes de video), mounted for real with a
 * page that is not the library: the library with its folders and counts, the other sections, the storage, and on a
 * narrow screen a button that opens it as a panel. The API is a real HTTP server that answers like Reloop.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { afterAll, afterEach, assert, beforeAll, describe, expect, it } from "vitest";
import { restoreTheme } from "../../web/src/app/lib/theme.ts";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ApiProvider } from "../../web/src/app/api/api-context.tsx";
import { createAppQueryClient } from "../../web/src/app/api/query-client.ts";
import { SidebarLayout } from "../../web/src/app/components/sidebar-layout.tsx";
import { TooltipProvider } from "../../web/src/ui/tooltip.tsx";
import { startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

const libraryPathError =
  "ERROR: El menú no enlaza a la biblioteca o a la carpeta elegida. POR QUÉ: Los accesos laterales deben abrir la colección correcta sin pasar por Hoy. CÓMO: Revisá los destinos de app-sidebar.tsx.";

/** Sets the window's width (the sidebar is a column from 768 px, a panel under it) and tells the page. */
function setViewportWidth(width: number) {
  act(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    window.dispatchEvent(new Event("resize"));
  });
}

/** A page that is not the library, the way Variantes de video uses the layout. */
function mountScalePage(baseUrl: string) {
  const rootRoute = createRootRoute();
  const scaleRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/scale",
    component: () => (
      <SidebarLayout sidebar={{ active: "scale" }} header={<span>Cabecera de la página</span>}>
        <h1>Variantes de video</h1>
      </SidebarLayout>
    ),
  });
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/biblioteca",
    component: () => <p>Biblioteca</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([scaleRoute, libraryRoute]),
    history: createMemoryHistory({ initialEntries: ["/scale"] }),
  });
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <ApiProvider client={createApiClient({ baseUrl })}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return router;
}

/** The library with a folder open: the sidebar marks that folder as the current page. */
function mountLibraryFolder(baseUrl: string, folderId: string | null) {
  const rootRoute = createRootRoute();
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/biblioteca",
    component: () => (
      <SidebarLayout sidebar={{ active: "library", currentFolderId: folderId ?? null }} header={<span>Cabecera</span>}>
        <h1>Carpeta</h1>
      </SidebarLayout>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([libraryRoute]),
    history: createMemoryHistory({ initialEntries: [folderId ? `/biblioteca?carpeta=${folderId}` : "/biblioteca"] }),
  });
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <ApiProvider client={createApiClient({ baseUrl })}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
}

describe("SidebarLayout", () => {
  let reloop: FakeReloop;

  beforeAll(async () => {
    reloop = await startFakeReloop({
      "GET /api/videos": {
        status: 200,
        body: [
          { vid: "a000000001", created: "2026-11-01T00:00:00Z", folder: "reels" },
          { vid: "a000000002", created: "2026-11-01T00:00:00Z", folder: "acme" },
          { vid: "a000000003", created: "2026-11-01T00:00:00Z" },
        ],
      },
      "GET /api/folders": {
        status: 200,
        body: [
          { id: "reels", name: "Reels" },
          { id: "clientes", name: "Clientes" },
          { id: "acme", name: "Acme", parent: "clientes" },
        ],
      },
      "GET /api/storage": { status: 200, body: { bytes: 300 * 1024 ** 2, limit: 10 * 1024 ** 3 } },
    });
  });

  afterEach(() => {
    cleanup();
    setViewportWidth(1024);
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.removeProperty("color-scheme");
    delete (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL;
  });

  afterAll(async () => {
    await reloop.stop();
  });

  it("lists the library with its root folders and counts, and the other sections, marking the current one", async () => {
    mountScalePage(reloop.baseUrl);
    const nav = await screen.findByRole("navigation", { name: "Reloop" });

    const library = await within(nav).findByRole("link", { name: /^Biblioteca\s*3$/ }); // once the videos arrive
    expect(library.getAttribute("href"), `${libraryPathError}`).toBe("/biblioteca");
    const reels = await within(nav).findByRole("link", { name: /Reels/ });
    expect(reels.getAttribute("href"), `${libraryPathError}`).toBe("/biblioteca?carpeta=reels");
    expect(reels.textContent).toContain("1");
    expect((await within(nav).findByRole("link", { name: /Clientes/ })).textContent).toContain("1"); // with Acme's
    expect(within(nav).queryByRole("link", { name: /Acme/ })).toBeNull(); // only the open folder's branch unfolds

    expect(within(nav).getByRole("link", { name: "Guiones" }).getAttribute("href"), `${libraryPathError}`).toBe(
      "/preproduction#/all",
    );
    expect(
      within(nav).queryByRole("link", { name: /Estudio|Variantes de video|Historias|Series/ }),
      `${libraryPathError}`,
    ).toBeNull();
    expect(library.getAttribute("aria-current")).toBeNull();
  });

  async function openAppearanceSettings() {
    restoreTheme();
    mountScalePage(reloop.baseUrl);
    return screen.findByRole("banner");
  }

  it("arranca en modo oscuro y alterna el tema con un clic desde la barra superior", async () => {
    const issue =
      "ERROR: Falta el cambio de tema en la barra superior. POR QUÉ: Se usa sin abrir Configuración. CÓMO: Revisá ThemeToggle y el tema inicial.";
    const header = await openAppearanceSettings();
    expect(document.documentElement.classList.contains("dark"), `${issue}`).toBe(true);
    const toggle = within(header).getByRole("button", { name: "Cambiar a modo claro" });
    fireEvent.click(toggle);
    expect(document.documentElement.classList.contains("dark"), `${issue}`).toBe(false);
    expect(toggle.getAttribute("aria-label"), `${issue}`).toBe("Cambiar a modo oscuro");
    expect(localStorage.getItem("theme"), `${issue}`).toBe("light");
    expect(screen.queryByRole("button", { name: "Configuración" }), `${issue}`).toBeNull();
    expect(screen.queryByRole("switch", { name: "Modo oscuro" }), `${issue}`).toBeNull();
    cleanup();
    document.documentElement.classList.add("dark");
    const reopened = await openAppearanceSettings();
    expect(document.documentElement.classList.contains("dark"), `${issue}`).toBe(false);
    fireEvent.click(within(reopened).getByRole("button", { name: "Cambiar a modo oscuro" }));
    expect(document.documentElement.classList.contains("dark"), `${issue}`).toBe(true);
  });

  it("muestra el espacio usado en la barra sin desplegar nada, con el límite solo en la nube", async () => {
    const issue =
      "ERROR: Falta el almacenamiento a la vista. POR QUÉ: Tiene que poder consultarse sin abrir un desplegable. CÓMO: Revisá el pie de AppSidebar.";
    mountScalePage(reloop.baseUrl);
    const cloud = within(await screen.findByRole("navigation")).getByRole("region", { name: "Almacenamiento" });
    expect(await within(cloud).findByText("300 MB de 10 GB"), `${issue}`).toBeTruthy();
    expect(within(cloud).getByRole("progressbar"), `${issue}`).toBeTruthy();
    cleanup();

    (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL = 1;
    mountScalePage(reloop.baseUrl);
    const local = within(await screen.findByRole("navigation")).getByRole("region", { name: "Almacenamiento" });
    expect(await within(local).findByText("300 MB en tu compu"), `${issue}`).toBeTruthy();
    expect(within(local).queryByRole("progressbar"), `${issue}`).toBeNull();
  });

  it("permite volver a medir el espacio desde el pie si la primera consulta falla", async () => {
    const issue =
      "ERROR: No se recuperó la medición. POR QUÉ: Un fallo puntual no debe dejar el espacio oculto. CÓMO: Revisá el reintento de StorageFooter.";
    const route = "GET /api/storage";
    const available = reloop.routes[route]!;
    reloop.routes[route] = { status: 503, body: { error: "No se pudo calcular el espacio" } };
    try {
      mountScalePage(reloop.baseUrl);
      const retry = await screen.findByRole("button", { name: "Volver a medir el almacenamiento" });
      expect(screen.getByRole("region", { name: "Almacenamiento" }).textContent, `${issue}`).toContain(
        "No se pudo medir",
      );
      reloop.routes[route] = available;
      fireEvent.click(retry);
      expect(await screen.findByText("300 MB de 10 GB"), `${issue}`).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Volver a medir el almacenamiento" }), `${issue}`).toBeNull();
    } finally {
      reloop.routes[route] = available;
    }
  });

  it("is a column on the computer, without the header's menu button", async () => {
    mountScalePage(reloop.baseUrl);
    await screen.findByRole("navigation", { name: "Reloop" });
    expect(screen.queryByRole("button", { name: "Abrir el menú" })).toBeNull();
  });

  it("opens as a panel from the header's button on a narrow screen, and closes with Escape and with a link", async () => {
    setViewportWidth(375);
    const router = mountScalePage(reloop.baseUrl);
    const toggle = await screen.findByRole("button", { name: "Abrir el menú" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("navigation", { name: "Reloop" })).toBeNull(); // hidden until opened

    fireEvent.click(toggle);
    const panel = await screen.findByRole("dialog", { name: "Menú de Reloop" });
    expect(panel.hasAttribute("data-modal-open")).toBe(true); // the video page's shortcuts do not run under it
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("Cerrar el menú");

    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Menú de Reloop" })).toBeNull());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    const nav = await screen.findByRole("navigation", { name: "Reloop" });
    fireEvent.click(await within(nav).findByRole("link", { name: /Reels/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ carpeta: "reels" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Menú de Reloop" })).toBeNull());
  });

  it("marks only the open folder as the current page, not the library above it", async () => {
    mountLibraryFolder(reloop.baseUrl, "reels");
    const navigation = await screen.findByRole("navigation", { name: "Reloop" });
    const folder = await within(navigation).findByRole("link", { name: /Reels/ });
    await screen.findByText("Carpeta");
    const current = within(navigation)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent?.trim());
    assert.deepEqual(
      current,
      [folder.textContent?.trim()],
      "ERROR: con una carpeta abierta la barra lateral marca más de un ítem como página actual. POR QUÉ: la persona " +
        "no sabe dónde está y un lector de pantalla anuncia dos páginas actuales. CÓMO: el <Link> de TanStack pone su " +
        'propio aria-current cuando su ruta coincide; en app-sidebar.tsx el de «Biblioteca» (to="/biblioteca") coincide con ' +
        "cualquier /biblioteca?carpeta=…: que solo cuente como activo sin carpeta.",
    );
  });

  it("marks only «Biblioteca» as the current page at the library's start, not the logo", async () => {
    mountLibraryFolder(reloop.baseUrl, null);
    const navigation = await screen.findByRole("navigation", { name: "Reloop" });
    await within(navigation).findByRole("link", { name: /Reels/ });
    const current = within(navigation)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent?.trim());
    expect(current).toEqual(["Biblioteca3"]);
  });
});
