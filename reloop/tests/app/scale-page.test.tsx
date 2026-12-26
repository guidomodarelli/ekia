/**
 * Variantes de video (`/scale`) in the React app, mounted for real in jsdom against a server that answers like Reloop:
 * the projects zone and its menu, a board with its sheet, videos and render queue in every state, the tabs, the
 * variant builder and «Generar con Faro», «Generar los completos», a new project waiting for Claude, and the
 * errors the person sees. No mocks of fetch, React or TanStack.
 */
import { pieceLabel } from "../../web/src/comun/scale-labels.ts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, assert, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Board, RenderJob } from "../../web/src/app/api/queries/scale.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const BOARD: Board = {
  id: "mate",
  nombre: "Mate en 30 segundos",
  campana: "Reel",
  creadora: "Guido",
  quien: "Grabó",
  resumen: "Las mejores tomas del mate.",
  carpeta: "fold0001",
  armador: true,
  modo: "cortes",
  grupos: [
    {
      id: "completo",
      nombre: "Solo cortes",
      largo: "La mejor toma de cada parte",
      como: "De acá salen las piezas.",
      donde: "Reels",
    },
  ],
  fuentes: [
    {
      id: "f1",
      nombre: "Mate en 30 segundos",
      perfume: "Mate en 30 segundos",
      archivo: "Mate · Solo cortes",
      que: "Reel",
      dur: 30,
      mini: "/thumb/c000000001",
      base: "A",
      versiones: { A: { vid: "c000000001", dur: 30 } },
      cortado: "c000000001",
      partes: [
        {
          id: "H1",
          tipo: "hook",
          t: [0, 3],
          d: 3,
          texto: "¿Sabías que el mate se ceba distinto?",
          n: 0,
          play: { A: [0, 3] },
        },
        {
          id: "H2",
          tipo: "hook",
          t: [3, 6],
          d: 3,
          texto: "Tres pasos para un mate perfecto",
          n: 1,
          play: { A: [3, 6] },
        },
        {
          id: "C1",
          tipo: "cuerpo",
          t: [6, 14],
          d: 8,
          texto: "El agua nunca hierve: ochenta grados.",
          n: 2,
          play: { A: [6, 14] },
        },
        {
          id: "CTA1",
          tipo: "cta",
          t: [14, 18],
          d: 4,
          texto: "Comentá MATE y te mando la guía.",
          n: 3,
          play: { A: [14, 18] },
          organico: true,
        },
        { id: "H3", tipo: "hook", texto: "Un gancho que falta grabar", falta: true, n: 4 },
      ],
    },
  ],
  videos: [
    {
      code: "mate_a",
      nombre: "Versión A",
      fuente: "f1",
      grupo: "completo",
      receta: ["H1", "C1", "CTA1"],
      campana: "Reel",
      vid: "c000000002",
    },
    {
      code: "mate_b",
      nombre: "Versión B lista para hacer",
      fuente: "f1",
      grupo: "completo",
      receta: ["H2", "C1", "CTA1"],
      campana: "Reel",
    },
    {
      code: "mate_c",
      nombre: "Versión C sin gancho",
      fuente: "f1",
      grupo: "completo",
      receta: ["H3", "C1", "CTA1"],
      campana: "Reel",
    },
  ],
};

const JOBS: RenderJob[] = [
  {
    id: "r000000000a",
    fuente: "f1",
    piezas: ["H2", "CTA1"],
    nombre: "Variante esperando",
    estado: "pendiente",
    creado: "2026-11-29T10:00:00.000Z",
  },
  {
    id: "r000000000b",
    fuente: "f1",
    piezas: ["H1", "CTA1"],
    nombre: "Variante en curso",
    estado: "renderizando",
    motor: "Claude",
    tomado: "2026-11-29T10:01:00.000Z",
    chat: { link: "https://claude.ai/chat/abc", nombre: "Mate" },
    creado: "2026-11-29T10:01:00.000Z",
  },
  {
    id: "r000000000c",
    fuente: "f1",
    piezas: ["H1", "C1"],
    nombre: "Variante que falló",
    estado: "error",
    error: "ffmpeg no pudo",
    creado: "2026-11-29T10:02:00.000Z",
  },
  {
    id: "r000000000d",
    fuente: "f1",
    piezas: ["H2", "C1", "CTA1"],
    nombre: "Variante hecha",
    estado: "revisar",
    vid: "c000000009",
    creado: "2026-11-29T10:03:00.000Z",
  },
];

const PROJECTS = [
  {
    id: "mate",
    nombre: "Mate en 30 segundos",
    grupo: "tus",
    oculto: false,
    carpeta: "fold0001",
    modo: "cortes",
    pedido: null,
    fuentes: 1,
  },
  {
    id: "espera",
    nombre: "Proyecto que espera a Claude",
    grupo: "clientes",
    oculto: false,
    carpeta: "fold0002",
    modo: null,
    pedido: "esperando",
    fuentes: 0,
  },
  {
    id: "oculto",
    nombre: "Proyecto oculto",
    grupo: "tus",
    oculto: true,
    carpeta: "fold0003",
    pedido: null,
    fuentes: 0,
  },
];

const WAITING: Board = {
  id: "espera",
  nombre: "Proyecto que espera a Claude",
  carpeta: "fold0002",
  armador: true,
  modo: null,
  grupos: [{ id: "completos", nombre: "Videos completos", largo: "Videos completos" }],
  fuentes: [],
  videos: [],
  pedido: {
    estado: "esperando",
    crudos: [],
    desde: "guiones",
    guion: { titulo: "Guion del mate", lineas: ["¿Sabías que…?", "Comentá MATE."], ganchos: [] },
  },
};

let reloop: FakeReloop | null = null;

/** Starts a fake Reloop with Variantes de video's routes; `extra` adds or replaces routes. */
async function startScaleReloop(extra: FakeRoutes = {}): Promise<FakeReloop> {
  let jobs = [...JOBS];
  reloop = await startFakeReloop({
    "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
    "GET /api/watch": { status: 200, body: { enabled: false, listening: false, videos: {} } },
    "GET /api/videos": {
      status: 200,
      body: [
        {
          vid: "c000000002",
          title: "Mate · versión A",
          created: "2026-11-28T10:00:00Z",
          status: "review",
          folder: "fold0001",
          comments: 2,
        },
        {
          vid: "c000000009",
          title: "Variante hecha",
          created: "2026-11-29T11:00:00Z",
          status: "review",
          folder: "fold0001",
        },
      ],
    },
    "GET /api/folders": {
      status: 200,
      body: [
        { id: "fold0001", name: "Mate" },
        { id: "fold0002", name: "Espera" },
        { id: "libre001", name: "Podcast" },
      ],
    },
    "GET /api/storage": { status: 200, body: { bytes: 1024, limit: 10 * 1024 ** 3 } },
    "GET /api/scale": { status: 200, body: PROJECTS },
    "GET /api/scale/mate": { status: 200, body: BOARD },
    "GET /api/scale/espera": { status: 200, body: WAITING },
    "GET /api/scale/mate/render": () => ({ status: 200, body: { trabajos: jobs } }),
    "GET /api/scale-helper": { status: 200, body: { alive: false } },
    "GET /api/styles": { status: 200, body: { styles: [{ v: "reel", n: "Reel" }] } },
    "POST /api/scale/mate/render": (request) => {
      const body = request.json as {
        fuente: string;
        piezas?: string[];
        lote?: { codigo: string; piezas: string[]; nombre: string }[];
      };
      if (body.lote) {
        const created = body.lote.map((item, index): RenderJob => ({
          id: `r00000001${index}0`,
          fuente: body.fuente,
          piezas: item.piezas,
          codigo: item.codigo,
          nombre: item.nombre,
          estado: "pendiente",
          creado: "2026-11-29T12:00:00.000Z",
        }));
        jobs = [...jobs, ...created];
        return { status: 200, body: { trabajos: created, creados: created.length, omitidos: [] } };
      }
      const created: RenderJob = {
        id: "r00000000ff",
        fuente: body.fuente,
        piezas: body.piezas ?? [],
        nombre: `Variante · ${(body.piezas ?? []).map(pieceLabel).join(" + ")}`,
        estado: "pendiente",
        creado: "2026-11-29T12:00:00.000Z",
      };
      jobs = [...jobs, created];
      return { status: 200, body: { trabajo: created } };
    },
    "POST /api/scale/mate/render/r000000000c/retry": () => {
      jobs = jobs.map((job) => {
        if (job.id !== "r000000000c") return job;
        const { error: _error, ...rest } = job;
        return { ...rest, estado: "pendiente" };
      });
      return { status: 200, body: { trabajo: jobs.find((job) => job.id === "r000000000c") } };
    },
    "POST /api/scale/mate/render/r000000000c/delete": () => {
      jobs = jobs.filter((job) => job.id !== "r000000000c");
      return { status: 200, body: { trabajo: null } };
    },
    ...extra,
  });
  return reloop;
}

function mountAt(path: string, server: FakeReloop) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: server.baseUrl })} />);
  return router;
}

const sent = (server: FakeReloop, method: string, path: string) =>
  server.requests
    .filter((request) => request.method === method && request.path === path)
    .map((request) => request.json);

afterEach(async () => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  await reloop?.stop();
  reloop = null;
});

describe("scale: projects", () => {
  it("without projects says how to start, with «+ Nuevo proyecto»", async () => {
    const server = await startScaleReloop({ "GET /api/scale": { status: 200, body: [] } });
    mountAt("/scale", server);

    expect(await screen.findByRole("heading", { level: 1, name: "Todavía no armaste ningún proyecto" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Nuevo proyecto" })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe("Variantes de video | Reloop"));
  });

  it("opens the project of ?p=, marks it in its group and the sidebar's section", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);

    expect(await screen.findByRole("heading", { level: 1, name: "Mate en 30 segundos" })).toBeTruthy();
    const zone = screen.getByRole("region", { name: "Proyectos" });
    const yours = within(zone).getByRole("group", { name: "Tus videos" });
    expect(within(yours).getByRole("button", { name: "Mate en 30 segundos" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(within(yours).queryByRole("button", { name: "Proyecto oculto" })).toBeNull();
    const clients = within(zone).getByRole("group", { name: "Clientes" });
    expect(within(clients).getByRole("button", { name: /^Proyecto que espera a Claude/ })).toBeTruthy();
    expect(
      within(screen.getByRole("navigation", { name: "Reloop" })).queryByRole("link", { name: "Variantes de video" }),
      "ERROR: se mostró un acceso retirado. POR QUÉ: las rutas guardadas siguen disponibles fuera del menú. CÓMO: revisá AppSidebar.",
    ).toBeNull();
  });

  it("a group without projects shows only while a project is dragged, as the place to drop it", async () => {
    const mine = { id: "mate", nombre: "Mate en 30 segundos", grupo: "tus" };
    const server = await startScaleReloop({ "GET /api/scale": { status: 200, body: [mine] } });
    mountAt("/scale?p=mate", server);
    const zone = await screen.findByRole("region", { name: "Proyectos" });
    const project = await within(zone).findByRole("button", { name: "Mate en 30 segundos" });
    expect(
      within(zone).queryByRole("group", { name: "Clientes" }),
      "ERROR: Variantes de video muestra un grupo sin proyectos. POR QUÉ: es una fila que no dice ni hace nada. CÓMO: revisá qué grupos se listan en project-zone.tsx.",
    ).toBeNull();

    fireEvent.dragStart(project, { dataTransfer: { setData: () => undefined, effectAllowed: "" } });
    expect(
      await within(zone).findByRole("group", { name: "Clientes" }),
      "ERROR: No hay dónde soltar un proyecto para pasarlo a Clientes. POR QUÉ: arrastrarlo era una forma de moverlo. CÓMO: mostrá los grupos vacíos mientras se arrastra, en project-zone.tsx.",
    ).toBeTruthy();
  });

  it("«Ver todo» shows the hidden ones and the library folders that are not projects yet", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);
    const toggle = await screen.findByRole("switch", { name: "Ver todo" });
    fireEvent.click(toggle);

    expect(await screen.findByRole("button", { name: "Proyecto oculto" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Podcast/ })).toBeTruthy();
    expect(localStorage.getItem("scale_show_all")).toBe("1");
  });

  it("hides, renames and deletes a project from its ⋯ menu", async () => {
    let board = { ...BOARD };
    const server = await startScaleReloop({
      "PATCH /api/scale/mate": (request) => {
        board = { ...board, ...(request.json as Partial<Board>) };
        return {
          status: 200,
          body: {
            ok: true,
            tablero: {
              id: "mate",
              nombre: board.nombre,
              grupo: "tus",
              oculto: !!board.oculto,
              modo: "cortes",
              estilo: null,
              pedido: null,
            },
          },
        };
      },
      "DELETE /api/scale/mate": { status: 200, body: { ok: true } },
    });
    mountAt("/scale?p=mate", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Mate en 30 segundos" });

    await user.click(screen.getByRole("button", { name: "Opciones de Mate en 30 segundos" }));
    await user.click(await screen.findByRole("menuitem", { name: "Ocultar del panel" }));
    await waitFor(() => expect(sent(server, "PATCH", "/api/scale/mate")).toEqual([{ oculto: true }]));
    expect(await screen.findByText('Oculto. Lo ves con "Ver todo"')).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Opciones de Mate en 30 segundos" }));
    await user.click(await screen.findByRole("menuitem", { name: "Cambiar el nombre" }));
    const field = await screen.findByRole("textbox", { name: "Nombre del proyecto" });
    await user.clear(field);
    await user.type(field, "Mate nuevo");
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(sent(server, "PATCH", "/api/scale/mate").at(-1)).toEqual({ nombre: "Mate nuevo" }));

    await user.click(screen.getByRole("button", { name: /Opciones de Mate/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Eliminar" }));
    await user.click(await screen.findByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(server.requests.some((request) => request.method === "DELETE")).toBe(true));
  });

  it("shows the person why the projects did not load", async () => {
    const server = await startScaleReloop({ "GET /api/scale": { status: 500, body: { error: "R2 no responde" } } });
    mountAt("/scale", server);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("No se pudieron cargar tus proyectos");
    expect(alert.textContent).toContain("R2 no responde");
  });
});

describe("scale: the board", () => {
  it("shows the progress, the sheet and every video with its state, and the queue in each state", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);

    const progress = await screen.findByRole("region", { name: "Listo para distribuir" });
    expect(within(progress).getByText(/0 de 3/)).toBeTruthy();
    const sheet = await screen.findByRole("list", { name: "Piezas de Mate · Solo cortes" });
    expect(within(sheet).getAllByRole("listitem")).toHaveLength(5);
    expect(within(sheet).getByText(/Falta · Un gancho que falta grabar/)).toBeTruthy();

    const videos = screen.getByRole("list", { name: "Videos de Mate en 30 segundos" });
    await within(videos).findByRole("listitem", { name: /^Variante esperando/ }); // the queue arrives after the board
    const row = (name: RegExp) => within(videos).getByRole("listitem", { name });
    expect(within(row(/^Versión A/)).getByText("Para revisar")).toBeTruthy();
    expect(within(row(/^Versión C sin gancho/)).getByText("Sin hacer")).toBeTruthy();
    expect(within(row(/^Variante esperando/)).getByText("Espera a Faro")).toBeTruthy();
    expect(within(row(/^Variante en curso/)).getByText("En proceso")).toBeTruthy();
    expect(
      within(row(/^Variante en curso/))
        .getByRole("link", { name: /Ir al chat/ })
        .getAttribute("href"),
    ).toBe("https://claude.ai/chat/abc");
    expect(within(row(/^Variante que falló/)).getByText("No salió")).toBeTruthy();
    expect(
      within(row(/^Variante hecha/))
        .getByRole("link", { name: "Revisar →" })
        .getAttribute("href"),
    ).toBe("/v/c000000009");
  });

  it("shows the videos before how much is ready, without explaining how to use the board", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);
    const videos = await screen.findByRole("list", { name: "Videos de Mate en 30 segundos" });
    const progress = screen.getByRole("region", { name: "Listo para distribuir" });
    expect(
      videos.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING,
      "ERROR: el avance quedó antes que los videos. POR QUÉ: empuja lo principal fuera de la pantalla. CÓMO: revisá el orden de BoardView en board-view.tsx.",
    ).toBeTruthy();
    expect(screen.queryByText(/Pasá el mouse|Cuenta los videos de esa carpeta/)).toBeNull();
  });

  const deliveryDiagnosis =
    "ERROR: el tablero confunde una entrega anterior con un video disponible. POR QUÉ: después de borrarlo se debe poder generar de nuevo una sola vez. CÓMO: cruzá la biblioteca y los pedidos activos en scale-model.ts y video-row.tsx.";

  it("offers the original recipe again after deleting a board video and shows the new request in progress", async () => {
    const delivered = { ...JOBS[3]!, codigo: "mate_a", vid: "c000000002", piezas: BOARD.videos[0]!.receta };
    const server = await startScaleReloop({
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/scale/mate/render": { status: 200, body: { trabajos: [delivered] } },
    });
    mountAt("/scale?p=mate", server);
    const row = await screen.findByRole("listitem", { name: "Versión A" });
    fireEvent.click(within(row).getByRole("button", { name: "Versión A" }));
    const generate = within(row).queryByRole("button", { name: "Generar con Faro" });
    assert.isNotNull(generate, deliveryDiagnosis);
    assert.isNull(within(row).queryByRole("link"), deliveryDiagnosis);
    fireEvent.click(generate);
    await within(row).findByText("Espera a Faro");
    assert.deepEqual(
      sent(server, "POST", "/api/scale/mate/render"),
      [{ fuente: "f1", lote: [{ codigo: "mate_a", piezas: ["H1", "C1", "CTA1"], nombre: "Versión A" }] }],
      deliveryDiagnosis,
    );
    const tabs = screen.getByRole("group", { name: "Filtrar videos" });
    fireEvent.click(within(tabs).getByRole("button", { name: /En proceso/ }));
    assert.isNotNull(screen.queryByRole("listitem", { name: "Versión A" }), deliveryDiagnosis);
  });

  it("replaces the broken review link of a custom variant with the action to regenerate it", async () => {
    const job = JOBS[3]!;
    const path = `/api/scale/mate/render/${job.id}/retry`;
    const server = await startScaleReloop({
      "GET /api/videos": { status: 200, body: [] },
      ["POST " + path]: { status: 200, body: { trabajo: { ...job, estado: "pendiente", vid: undefined } } },
    });
    mountAt("/scale?p=mate", server);
    const row = await screen.findByRole("listitem", { name: "Variante hecha" });
    fireEvent.click(within(row).getByRole("button", { name: "Variante hecha" }));
    assert.isNull(within(row).queryByRole("link", { name: /Revisar/ }), deliveryDiagnosis);
    const regenerate = within(row).getByRole("button", { name: "Volver a generar" });
    fireEvent.click(regenerate);
    fireEvent.click(regenerate);
    await within(row).findByText("Espera a Faro");
    assert.deepEqual(
      sent(server, "POST", path),
      [{ vid: job.vid }],
      "ERROR: el pedido no identifica el video borrado o se mandó dos veces. POR QUÉ: otra pantalla puede haberlo pedido. CÓMO: enviá su vid al regenerar en scale-controller.tsx.",
    );
  });

  it("keeps the board and retries a failed check for replacements on another device", async () => {
    const status = "GET /api/scale-helper?board=mate";
    const queue = "GET /api/scale/mate/render";
    const job = JOBS[3]!;
    const server = await startScaleReloop({
      "GET /api/videos": { status: 200, body: [] },
      [queue]: { status: 200, body: { trabajos: [job], queueVersion: "original" } },
      [status]: { status: 500, body: { error: "No se pudo consultar la cola" } },
    });
    mountAt("/scale?p=mate", server);
    const again = await screen.findByRole("button", { name: "Probar de nuevo" });
    const diagnosis =
      "ERROR: no se pudo recuperar el pedido de otra pantalla. POR QUÉ: un error de actualización no debe ocultar el tablero ni dejarlo desactualizado. CÓMO: revisá syncError y la versión de la cola en scale-controller.tsx.";
    const row = screen.queryByRole("listitem", { name: "Variante hecha" });
    assert.isNotNull(row, diagnosis);
    server.routes[status] = { status: 200, body: { alive: false, queueVersion: "pedido" } };
    server.routes[queue] = {
      status: 200,
      body: { trabajos: [{ ...job, vid: undefined, estado: "aclaude" }], queueVersion: "pedido" },
    };
    fireEvent.click(again);
    await within(row).findByText("Espera a Faro");
    assert.isNull(screen.queryByRole("button", { name: "Probar de nuevo" }), diagnosis);
  });

  it.each(["/api/videos", "/api/scale/mate/render"])("does not treat an unavailable %s as a deletion", async (path) => {
    const server = await startScaleReloop({ ["GET " + path]: { status: 500, body: { error: "Sin respuesta" } } });
    mountAt("/scale?p=mate", server);
    const again = await screen.findByRole("button", { name: "Probar de nuevo" });
    assert.isNull(screen.queryByRole("button", { name: /Generar los completos/ }), deliveryDiagnosis);
    server.routes["GET " + path] = { status: 200, body: path === "/api/videos" ? [] : { trabajos: [] } };
    fireEvent.click(again);
    assert.isNotNull(await screen.findByRole("listitem", { name: "Versión A" }), deliveryDiagnosis);
  });

  it("asks for a video that was not made from its own row, and keeps the variant being built", async () => {
    const receta = ["C1", "CTA1"]; // a combination nobody asked for yet
    const videosOfBoard = BOARD.videos.map((video) => (video.code === "mate_b" ? { ...video, receta } : video));
    const server = await startScaleReloop({
      "GET /api/scale/mate": { status: 200, body: { ...BOARD, videos: videosOfBoard } },
    });
    localStorage.setItem("scale_draft_mate_f1", JSON.stringify([{ id: "H1" }]));
    mountAt("/scale?p=mate", server);
    const videos = await screen.findByRole("list", { name: "Videos de Mate en 30 segundos" });
    await within(videos).findByRole("listitem", { name: /^Variante esperando/ });
    const open = (name: string) => {
      const row = within(videos).getByRole("listitem", { name: new RegExp(`^${name}`) });
      fireEvent.click(within(row).getByRole("button", { name: new RegExp(name) }));
      return row;
    };
    const incomplete = open("Versión C sin gancho");
    expect(
      within(incomplete).queryByRole("button", { name: "Generar con Faro" }),
      "ERROR: ofrece renderizar un video al que le falta una pieza. POR QUÉ: Claude no lo puede hacer. CÓMO: usá renderAllPlan en video-row.tsx.",
    ).toBeNull();
    const ready = open("Versión B lista para hacer");
    fireEvent.click(await within(ready).findByRole("button", { name: "Generar con Faro" }));

    await waitFor(() =>
      expect(sent(server, "POST", "/api/scale/mate/render")).toEqual([
        {
          fuente: "f1",
          lote: [{ codigo: "mate_b", piezas: receta, nombre: "Versión B lista para hacer" }],
        },
      ]),
    );
    expect(await within(ready).findByText("Espera a Faro")).toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem("scale_draft_mate_f1") ?? "[]"),
      "ERROR: pedir un video vació el armador. POR QUÉ: la persona pierde la variante que estaba armando. CÓMO: revisá renderVideo en scale-controller.tsx.",
    ).toEqual([{ id: "H1" }]);
  });

  it("filters by tab and remembers it", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);
    const tabs = await screen.findByRole("group", { name: "Filtrar videos" });
    fireEvent.click(await within(tabs).findByRole("button", { name: /En proceso\s*2/ }));

    const videos = await screen.findByRole("list", { name: "Videos de Mate en 30 segundos" });
    await waitFor(() => expect(within(videos).getAllByRole("listitem")).toHaveLength(2));
    expect(localStorage.getItem("scale_filter")).toBe("renderizando");
  });

  it("retries and discards a request that failed", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);
    const videos = await screen.findByRole("list", { name: "Videos de Mate en 30 segundos" });
    const failed = await within(videos).findByRole("listitem", { name: /^Variante que falló/ });
    fireEvent.click(within(failed).getByRole("button", { name: /Variante que falló/ }));
    expect(await within(failed).findByText("No salió: ffmpeg no pudo.")).toBeTruthy();
    fireEvent.click(within(failed).getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(sent(server, "POST", "/api/scale/mate/render/r000000000c/retry")).toHaveLength(1));

    const again = await within(videos).findByRole("listitem", { name: /^Variante que falló/ });
    fireEvent.click(within(again).getByRole("button", { name: /Variante que falló/ }));
    fireEvent.click(await within(again).findByRole("button", { name: "Descartar" }));
    await waitFor(() => expect(within(videos).queryByRole("listitem", { name: /^Variante que falló/ })).toBeNull());
  });
});

describe("scale: the builder", () => {
  it("builds a variant by tapping the sheet, checks it and sends it to Claude", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=mate", server);
    const sheet = await screen.findByRole("list", { name: "Piezas de Mate · Solo cortes" });
    for (const label of ["Gancho 1", "Cuerpo 1", "Cierre 1"])
      fireEvent.click(within(sheet).getByRole("button", { name: new RegExp(`^${label} `) }));

    const builder = screen.getByRole("region", { name: "Armá una variante" });
    const lane = within(builder).getByRole("list", { name: "Piezas de la variante" });
    await waitFor(() => expect(within(lane).getAllByRole("listitem")).toHaveLength(3));
    expect(within(builder).getByText("3 piezas · ≈ 15 s")).toBeTruthy();
    expect(within(builder).getByText(/Esta combinación ya se hizo: "Versión A"/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("scale_draft_mate_f1") ?? "[]")).toEqual([
      { id: "H1" },
      { id: "C1" },
      { id: "CTA1" },
    ]);

    fireEvent.click(within(lane).getByRole("button", { name: "Sacar Gancho 1" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Gancho 2 / }));
    await waitFor(() => expect(within(lane).getAllByRole("listitem")).toHaveLength(3));
    fireEvent.click(within(builder).getByRole("button", { name: /Generar con Faro/ }));

    await waitFor(() =>
      expect(sent(server, "POST", "/api/scale/mate/render")).toEqual([
        { fuente: "f1", piezas: ["C1", "CTA1", "H2"], estilo: "" },
      ]),
    );
    const videos = screen.getByRole("list", { name: "Videos de Mate en 30 segundos" });
    const row = await within(videos).findByRole("listitem", { name: /^Variante · Cuerpo 1 \+ Cierre 1 \+ Gancho 2/ });
    expect(within(row).getByText("Espera a Faro")).toBeTruthy();
    expect(within(lane).queryAllByRole("listitem")).toHaveLength(0);
    expect(within(builder).getByText(/Mandado a Faro/)).toBeTruthy();
  });

  it("does not offer a duplicate batch while waiting for the queue", async () => {
    const diagnosis =
      "ERROR: se puede pedir una combinación ya hecha. POR QUÉ: la cola puede llegar después del tablero. CÓMO: en scale-controller.tsx esperá la biblioteca y la cola antes de decidir qué generar.";
    let release!: () => void;
    const server = await startScaleReloop({
      "GET /api/scale/mate/render": () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, body: { trabajos: JOBS } });
        }),
    });
    mountAt("/scale?p=mate", server);
    await waitFor(() => assert.isFunction(release, diagnosis));
    const batch = { name: /Generar los completos/ };
    const offeredEarly = screen.queryByRole("button", batch);
    release();
    await screen.findByRole("listitem", { name: "Variante hecha" });
    assert.isNull(offeredEarly, diagnosis);
    assert.isNull(screen.queryByRole("button", batch), diagnosis);
  });

  it("sends «Generar los completos» after confirming, with what stays out", async () => {
    // In this case version B has not already been delivered under the name «Variante hecha».
    const server = await startScaleReloop({
      "GET /api/scale/mate/render": { status: 200, body: { trabajos: JOBS.filter((job) => !job.vid) } },
    });
    mountAt("/scale?p=mate", server);
    fireEvent.click(await screen.findByRole("button", { name: /Generar los completos\s*1/ }));

    const dialog = await screen.findByRole("dialog", { name: /¿Seguro que querés generar 1 video\?/ });
    expect(within(dialog).getByText(/Versión B lista para hacer/)).toBeTruthy();
    expect(within(dialog).getByText(/1 que ya está hecho/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, estoy de acuerdo" }));

    await waitFor(() =>
      expect(sent(server, "POST", "/api/scale/mate/render")).toEqual([
        {
          fuente: "f1",
          lote: [{ codigo: "mate_b", piezas: ["H2", "C1", "CTA1"], nombre: "Versión B lista para hacer" }],
        },
      ]),
    );
    // the confirmation is a modal: the page is reachable again once it closes after sending
    const videos = await screen.findByRole("list", { name: "Videos de Mate en 30 segundos" });
    const row = within(videos).getByRole("listitem", { name: /^Versión B lista para hacer/ });
    expect(await within(row).findByText("Espera a Faro")).toBeTruthy();
  });

  it("shows a refused render in the builder's check", async () => {
    const server = await startScaleReloop({
      "POST /api/scale/mate/render": { status: 429, body: { error: "Ya hay 40 videos esperando a Claude" } },
    });
    // C1 + CTA1 was never made nor queued: H2 + CTA1 is the queued «Variante esperando», and once the jobs load, sending it
    // only says «Ya está en la cola» instead of reaching the server, so the test would depend on how fast they load
    mountAt("/scale?p=mate", server);
    const sheet = await screen.findByRole("list", { name: "Piezas de Mate · Solo cortes" });
    fireEvent.click(within(sheet).getByRole("button", { name: /^Cuerpo 1 / }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Cierre 1 / }));
    const builder = screen.getByRole("region", { name: "Armá una variante" });
    fireEvent.click(await within(builder).findByRole("button", { name: /Generar con Faro/ }));

    expect(await within(builder).findByText(/Ya hay 40 videos esperando a Claude/)).toBeTruthy();
  });
});

const refusal = (field: string, length: number, max: number) =>
  `${field} tiene ${length} caracteres y se admiten hasta ${max}: acortá el texto`;

const draft = () => JSON.parse(localStorage.getItem("scale_draft_mate_f1") ?? "[]") as { nota?: string }[];

const covering = () => within(screen.getByRole("dialog", { name: "Vista previa de la variante" }));

describe("scale: a text over its limit", () => {
  it("keeps a new project's name in the dialog with why, and creates it once it is shorter", async () => {
    const server = await startScaleReloop({
      "POST /api/scale": (request) => {
        const { nombre } = request.json as { nombre: string };
        return nombre.length > 80
          ? { status: 400, body: { error: refusal("El nombre del proyecto", nombre.length, 80) } }
          : { status: 200, body: { id: "espera", carpeta: "fold0002", crudosCarpeta: "crudos01" } };
      },
      "PATCH /api/scale/espera": PATCHED_WAITING,
    });
    mountAt("/scale?p=mate", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Mate en 30 segundos" });
    await user.click(screen.getByRole("button", { name: "+ Nuevo proyecto" }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo proyecto" });
    const field = within(dialog).getByRole("textbox", { name: "Nombre del proyecto" }) as HTMLInputElement;
    await user.click(field);
    await user.paste("n".repeat(95));
    expect(field.value.length, "ERROR: el diálogo cortó el nombre pegado").toBe(95);
    await user.click(within(dialog).getByRole("button", { name: "Cargar la grabación después" }));
    expect(await within(dialog).findByText(refusal("El nombre del proyecto", 95, 80))).toBeTruthy();
    expect(field.value).toHaveLength(95);

    await user.clear(field);
    await user.paste("Mate del viernes");
    await user.click(within(dialog).getByRole("button", { name: "Cargar la grabación después" }));
    await waitFor(() =>
      expect(sent(server, "POST", "/api/scale").at(-1)).toMatchObject({ nombre: "Mate del viernes" }),
    );
  });

  it("refuses where the raw video is before uploading anything", async () => {
    const server = await startScaleReloop({
      "PATCH /api/scale/espera": PATCHED_WAITING,
      ...uploadRoutes("e000000001"),
    });
    mountAt("/scale?p=espera", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Proyecto que espera a Claude" });
    await user.click(screen.getByRole("button", { name: "Cargar la grabación" }));
    const dialog = await screen.findByRole("dialog", { name: "Cargá la grabación" });
    await user.upload(within(dialog).getByLabelText(/Arrastrá acá el video que grabaste/), videoFile("crudo.mov"));
    await user.click(within(dialog).getByRole("button", { name: "¿Pesa mucho? Pegá dónde está en tu compu" }));
    const path = within(dialog).getByRole("textbox", {
      name: "Dónde está la grabación en tu compu",
    }) as HTMLInputElement;
    await user.click(path);
    await user.paste("/r".repeat(160));
    await user.click(within(dialog).getByRole("button", { name: /seguir/i }));
    expect(await within(dialog).findByText(refusal("La ubicación de la grabación", 320, 300))).toBeTruthy();
    expect(path.value).toHaveLength(320);
    expect(server.requests.some((request) => request.path.startsWith("/api/upload/"))).toBe(false);
    expect(sent(server, "PATCH", "/api/scale/espera")).toEqual([]);
  });

  it("keeps the rename dialog open with why", async () => {
    await startScaleReloop({
      "PATCH /api/scale/mate": { status: 400, body: { error: refusal("El nombre del proyecto", 95, 80) } },
    });
    mountAt("/scale?p=mate", reloop!);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Mate en 30 segundos" });
    await user.click(screen.getByRole("button", { name: "Opciones de Mate en 30 segundos" }));
    await user.click(await screen.findByRole("menuitem", { name: "Cambiar el nombre" }));
    const field = (await screen.findByRole("textbox", { name: "Nombre del proyecto" })) as HTMLInputElement;
    await user.clear(field);
    await user.paste("n".repeat(95));
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect((await screen.findByRole("alert")).textContent).toContain(refusal("El nombre del proyecto", 95, 80));
    expect(field.value).toHaveLength(95);
  });

  it("keeps a part's note whole and says in the preview why the variant did not go", async () => {
    const why = refusal("La parte 1: la nota", 450, 400);
    const server = await startScaleReloop({
      "POST /api/scale/mate/render": { status: 400, body: { error: why } },
    });
    localStorage.setItem("scale_draft_mate_f1", JSON.stringify([{ id: "C1" }, { id: "CTA1" }]));
    mountAt("/scale?p=mate", server);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Ver cómo queda/ }));
    const preview = await screen.findByRole("dialog", { name: "Vista previa de la variante" });
    await user.click(within(preview).getAllByRole("button", { name: "Nota para Faro" })[0]!);
    const note = (await within(preview).findByRole("textbox", { name: /Nota para Faro/ })) as HTMLTextAreaElement;
    await user.click(note);
    await user.paste("n".repeat(450));
    expect(note.value.length, "ERROR: la caja cortó la nota pegada").toBe(450);
    await user.click(within(preview).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(draft()[0]?.nota).toHaveLength(450));

    await user.click(within(preview).getByRole("button", { name: /Generar con Faro/ }));
    await user.click(await screen.findByRole("button", { name: /Mandar|Sí/ }));
    await waitFor(() =>
      expect(
        covering().queryByText(new RegExp(why)),
        "ERROR: la vista previa no dice por qué no salió. POR QUÉ: tapa el aviso del armador. CÓMO: mostrá builderErrors en preview-dialog.tsx.",
      ).toBeTruthy(),
    );
    expect(draft()[0]?.nota).toHaveLength(450);

    // shorter: the notice goes away and it can be sent again
    await user.click(covering().getAllByRole("button", { name: "Nota para Faro" })[0]!);
    const again = await covering().findByRole("textbox", { name: /Nota para Faro/ });
    await user.clear(again);
    await user.paste("más corto");
    await user.click(covering().getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(covering().queryByText(new RegExp(why))).toBeNull());
    expect(draft()[0]?.nota).toBe("más corto");
  });
});

describe("scale: a new project", () => {
  it("shows what is missing and the script while it waits for Claude", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=espera", server);

    expect(await screen.findByRole("heading", { level: 1, name: "Proyecto que espera a Claude" })).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Qué falta" });
    const items = within(steps).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Todavía no cargaste el video que grabaste.");
    expect(within(items[0]!).getByRole("button", { name: "Cargar la grabación" })).toBeTruthy();
    expect(within(items[1]!).getByRole("button", { name: "Elegir" })).toBeTruthy();
    expect(screen.getByText("Guion del mate")).toBeTruthy();
    expect(screen.getByText(/Viene de Guiones/)).toBeTruthy();
  });

  it("conserva el progreso del proyecto que trabaja Claude si la próxima cuenta no está lista", async () => {
    const issue =
      "ERROR: Se ocultó una edición activa. POR QUÉ: El cambio de asistente solo afecta nuevos pedidos. CÓMO: Verificá el progreso del proyecto en Escala.";
    const server = await startScaleReloop({
      "GET /api/scale/espera": {
        status: 200,
        body: { ...WAITING, modo: "cortes", pedido: { ...WAITING.pedido, estado: "aclaude", crudos: ["c000000005"] } },
      },
      "GET /api/watch": {
        status: 200,
        body: {
          enabled: true,
          listening: true,
          working: true,
          workingProvider: "claude",
          provider: "codex",
          codex: "needs_authorization",
          progress: { task: WAITING.nombre },
        },
      },
    });
    mountAt("/scale?p=espera", server);
    expect(await screen.findByText(/Faro lo está haciendo ahora/), `${issue}`).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copiar pedido" }), `${issue}`).toBeNull();
  });

  it("permite copiar el pedido si falta la sesión del asistente seleccionado", async () => {
    const issue =
      "ERROR: Escala afirma que el pedido ya está en marcha. POR QUÉ: El equipo escucha pero falta la cuenta elegida. CÓMO: Revisá el estado de Faro en scale-controller.";
    const server = await startScaleReloop({
      "GET /api/scale/espera": {
        status: 200,
        body: { ...WAITING, modo: "cortes", pedido: { ...WAITING.pedido, estado: "aclaude", crudos: ["c000000005"] } },
      },
      "GET /api/watch": {
        status: 200,
        body: { enabled: true, listening: true, provider: "codex", codex: "needs_authorization" },
      },
    });
    mountAt("/scale?p=espera", server);
    expect(await screen.findByRole("button", { name: "Copiar pedido" }), `${issue}`).toBeTruthy();
    expect(screen.queryByText(/Faro ya lo tiene/), `${issue}`).toBeNull();
  });

  it("turns Faro on right there once the request is ready and nobody listens", async () => {
    const user = userEvent.setup();
    const watching = { enabled: false, listening: false, videos: {} };
    const server = await startScaleReloop({
      "GET /api/scale/espera": {
        status: 200,
        body: { ...WAITING, modo: "cortes", pedido: { ...WAITING.pedido, estado: "aclaude", crudos: ["c000000005"] } },
      },
      "GET /api/watch": () => ({ status: 200, body: { ...watching } }),
      "PUT /api/watch": () => {
        Object.assign(watching, { enabled: true, listening: true });
        return { status: 200, body: { ...watching } };
      },
    });
    mountAt("/scale?p=espera", server);

    expect(await screen.findByRole("button", { name: "Copiar pedido" })).toBeTruthy();
    expect(screen.getByText(/Listo para Faro/)).toBeTruthy();
    expect(screen.getByText("Solo cortes")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Prender Faro" }));
    expect(
      await screen.findByText(/Faro ya lo tiene/),
      "ERROR: el proyecto no se entera de que Faro quedó prendido. POR QUÉ: la persona no sabe si su pedido empezó. CÓMO: revisá request-steps.tsx y turn-on-attentive.tsx.",
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Prender Faro" })).toBeNull();
  });
});

/** A video file the person drops (its bytes do not matter: the fake Reloop keeps them). */
const videoFile = (name: string, bytes = 2_500_000) => new File([new Uint8Array(bytes)], name, { type: "video/mp4" });

/** The routes a raw video's upload goes through, for the video `vid`. */
const uploadRoutes = (vid: string): FakeRoutes => ({
  "POST /api/upload/start": { status: 200, body: { vid } },
  "POST /api/upload/open": { status: 200, body: { uploadId: "u1" } },
  "PUT /api/upload/part": { status: 200, body: { partNumber: 1, etag: "e1" } },
  "POST /api/upload/finish": { status: 200, body: { ok: true } },
});

/** What PATCH /api/scale/espera answers: the summary of the waiting project. */
const PATCHED_WAITING = {
  status: 200,
  body: {
    ok: true,
    tablero: { id: "espera", nombre: WAITING.nombre, grupo: "clientes", oculto: false, modo: null, estilo: null },
  },
};

describe("scale: the project dialogs", () => {
  it("«+ Nuevo proyecto» creates the project in its group, uploads the raw video and asks how Claude works it", async () => {
    const server = await startScaleReloop({
      "POST /api/scale": { status: 200, body: { id: "espera", carpeta: "fold0002", crudosCarpeta: "crudos01" } },
      "PATCH /api/scale/espera": PATCHED_WAITING,
      ...uploadRoutes("e000000001"),
    });
    const router = mountAt("/scale?p=mate", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Mate en 30 segundos" });

    await user.click(screen.getByRole("button", { name: "+ Nuevo proyecto" }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo proyecto" });
    expect(dialog.textContent).toContain("Combiná partes de una o más grabaciones para armar distintos videos.");
    await user.type(within(dialog).getByRole("textbox", { name: "Nombre del proyecto" }), "Mate del viernes");
    await user.click(within(dialog).getByRole("radio", { name: "Clientes" }));
    expect(within(dialog).getByRole("button", { name: "Cargar la grabación después" })).toBeTruthy();

    await user.upload(
      within(dialog).getByLabelText(/Arrastrá acá el video que grabaste/),
      videoFile(`${"c".repeat(230)}.mp4`),
    );
    expect(within(dialog).getByText(`${"c".repeat(230)}.mp4`)).toBeTruthy();
    expect(within(dialog).getByText("1 video · 3 MB")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Subir y seguir" }));

    await waitFor(() =>
      expect(sent(server, "PATCH", "/api/scale/espera")).toEqual([{ crudos: ["e000000001"], subido: true }]),
    );
    expect(sent(server, "POST", "/api/scale")).toEqual([
      { nombre: "Mate del viernes", grupo: "clientes", desde: "escala", subiendo: true },
    ]);
    expect(server.requests.find((request) => request.path === "/api/upload/start")?.json).toMatchObject({
      title: "c".repeat(200), // a file's name never stops the upload
      type: "video/mp4",
      folder: "crudos01",
    });

    // it goes to the new project, which asks how Claude works it
    const modeDialog = await screen.findByRole("dialog", { name: "¿Cómo lo trabaja Faro?" });
    expect(router.state.location.pathname).toBe("/scale");
    const ready = within(modeDialog).getByRole("button", { name: "Listo, que lo arme" });
    expect((ready as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(modeDialog).getByRole("radio", { name: "Editado con un estilo" }));
    expect((within(modeDialog).getByRole("combobox", { name: "Estilo" }) as HTMLSelectElement).value).toBe("reel");
    await user.click(ready);
    await waitFor(() =>
      expect(sent(server, "PATCH", "/api/scale/espera").at(-1)).toEqual({ modo: "estilo", estilo: "reel" }),
    );
    expect(localStorage.getItem("scale_last_style")).toBe("reel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("refuses a file that is not a video, and says which raw video did not upload", async () => {
    const server = await startScaleReloop({
      "POST /api/scale": { status: 200, body: { id: "espera", carpeta: "fold0002", crudosCarpeta: "crudos01" } },
      ...uploadRoutes("e000000001"),
      "POST /api/upload/open": { status: 500, body: { error: "No hay lugar" } },
    });
    mountAt("/scale?p=mate", server);
    const user = userEvent.setup({ applyAccept: false });
    await screen.findByRole("heading", { level: 1, name: "Mate en 30 segundos" });

    // one way to start a project: its group is chosen in the dialog
    expect(screen.queryAllByRole("button", { name: /Nuevo proyecto/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "+ Nuevo proyecto" }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo proyecto" });
    await user.click(within(dialog).getByRole("radio", { name: "Clientes" }));
    await user.type(within(dialog).getByRole("textbox", { name: "Nombre del proyecto" }), "Mate");
    const picker = within(dialog).getByLabelText(/Arrastrá acá el video que grabaste/);
    await user.upload(picker, new File(["hola"], "notas.txt", { type: "text/plain" }));
    expect(within(dialog).getByText('"notas.txt" no es un video')).toBeTruthy();

    await user.upload(picker, videoFile("crudo.mp4"));
    await user.click(within(dialog).getByRole("button", { name: "Subir y seguir" }));
    expect(await within(dialog).findByText(/No se pudo subir "crudo.mp4": No hay lugar/)).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Subir y seguir" }) as HTMLButtonElement).disabled).toBe(false);
    expect(sent(server, "PATCH", "/api/scale/espera")).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("«Cargar la grabación» takes where it is on the computer instead of uploading it, and stays on the project", async () => {
    const server = await startScaleReloop({ "PATCH /api/scale/espera": PATCHED_WAITING });
    const router = mountAt("/scale?p=espera", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Proyecto que espera a Claude" });

    await user.click(screen.getByRole("button", { name: "Cargar la grabación" }));
    const dialog = await screen.findByRole("dialog", { name: "Cargá la grabación" });
    expect(within(dialog).queryByRole("textbox", { name: "Nombre del proyecto" })).toBeNull();
    expect((within(dialog).getByRole("button", { name: "Subir y seguir" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).queryByRole("button", { name: /Pegá dónde está/ })).toBeNull();

    await user.upload(within(dialog).getByLabelText(/Arrastrá acá el video que grabaste/), videoFile("crudo.mov"));
    await user.click(within(dialog).getByRole("button", { name: "¿Pesa mucho? Pegá dónde está en tu compu" }));
    await user.click(within(dialog).getByRole("button", { name: "Sacar crudo.mov" }));
    const path = within(dialog).getByRole("textbox", { name: "Dónde está la grabación en tu compu" });
    await user.type(path, "/Users/vos/Movies/Guion del viernes");
    await user.click(within(dialog).getByRole("button", { name: "Seguir" }));

    await waitFor(() =>
      expect(sent(server, "PATCH", "/api/scale/espera")).toEqual([
        { ruta: "/Users/vos/Movies/Guion del viernes", subido: true },
      ]),
    );
    expect(sent(server, "POST", "/api/scale")).toEqual([]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.search).toEqual({ p: "espera" });
  });

  it("closes how Claude works it with «Después» without changing anything", async () => {
    const server = await startScaleReloop();
    mountAt("/scale?p=espera", server);
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1, name: "Proyecto que espera a Claude" });

    await user.click(screen.getByRole("button", { name: "Elegir" }));
    const dialog = await screen.findByRole("dialog", { name: "¿Cómo lo trabaja Faro?" });
    expect(within(dialog).getByRole("radio", { name: "Solo cortes" })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Después" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.requests.some((request) => request.method === "PATCH")).toBe(false);
  });
});
