/**
 * The Studio (`/studio`, stories and carousels) in the React app, mounted for real in jsdom against a real HTTP server
 * that answers like Reloop's `/api/studio/*` (fake-reloop.ts): asking Claude for a piece from each source (the
 * request goes to the queue and its piece opens when it is ready), the captures that go up to Reloop, the pieces of each
 * tab, and a piece slide by slide (comments with marks, versions, «Hacer de nuevo», «Aprobar») with the address of the old
 * page (`/studio#/pieza/<id>`).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent, type UserEvent } from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { notify } from "../../web/src/ui/toaster.tsx";
import { installFakeMicrophone } from "./fake-microphone.ts";
import { startFakeReloop, type FakeAnswer, type FakeReloop, type FakeRequest, type FakeRoutes } from "./fake-reloop.ts";
import { createFakeJobs, type FakeJob } from "./production/fake-jobs.ts";

const CAROUSEL = "e1111111111";
const STORIES = "e2222222222";
const REDO = "e3333333333";

const LONG_COMMENT =
  "La segunda línea del título queda muy pegada al borde de abajo y en el celu se corta la última palabra; probá achicar la letra un punto o subir todo el bloque.";

const slide = (archivo: string, extra: Record<string, unknown> = {}) => ({ archivo, mime: "image/jpeg", ...extra });

type Piece = Record<string, unknown> & { id: string; comentarios: Record<string, unknown>[] };

function carousel(): Piece {
  return {
    id: CAROUSEL,
    tipo: "carrusel",
    titulo: "Cinco errores al editar",
    estado: "revisar",
    version: 2,
    copy: "Guardalo para la próxima.\n\n¿Cuál te pasa más?",
    trabajando: null,
    placas: [
      slide("a1a1a1a1a1", { n: 1 }),
      slide("a2a2a2a2a2", { n: 2 }),
      slide("a3a3a3a3a3", { n: 3, a_mano: "un sticker de encuesta" }),
    ],
    versiones: [
      { version: 1, placas: [slide("b1b1b1b1b1", { n: 1 })] },
      { version: 2, placas: [slide("a1a1a1a1a1"), slide("a2a2a2a2a2"), slide("a3a3a3a3a3")] },
    ],
    comentarios: [
      {
        id: "c1",
        version: 2,
        placa: 1,
        name: "Guido",
        color: "#22C55E",
        text: LONG_COMMENT,
        draw: [],
        resuelto: false,
      },
      {
        id: "c2",
        version: 2,
        placa: 1,
        name: "Guido",
        color: "#22C55E",
        text: "",
        draw: [{ tool: "rect", color: "#EF4444", x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.4 }],
        resuelto: false,
      },
      { id: "c3", version: 1, placa: 1, name: "Guido", text: "El gancho", resuelto: true, resuelto_en: 2 },
      { id: "c4", version: 2, placa: 3, name: "Guido", text: "Sacá el emoji", resuelto: false },
    ],
  };
}

const row = (piece: Piece | Record<string, unknown>) => ({
  id: piece["id"],
  tipo: piece["tipo"],
  titulo: piece["titulo"],
  estado: piece["estado"],
  version: piece["version"],
  n: (piece["placas"] as unknown[] | undefined)?.length ?? 0,
  portada: "a1a1a1a1a1",
  trabajando: !!piece["trabajando"],
});

const STORIES_ROW = {
  id: STORIES,
  tipo: "historias",
  titulo: "Detrás de escena",
  estado: "revisar",
  version: 1,
  n: 4,
  portada: null,
  trabajando: false,
};
const REDO_ROW = { ...STORIES_ROW, id: REDO, tipo: "carrusel", titulo: "Tres herramientas", estado: "hacer_de_nuevo" };

/** The list when the stories are approved and only the carousel waits for a review. */
const onlyCarouselToReview = () => ({
  status: 200,
  body: {
    piezas: [
      { ...STORIES_ROW, id: CAROUSEL, tipo: "carrusel", titulo: "Cinco errores al editar" },
      { ...STORIES_ROW, estado: "aprobado" },
    ],
  },
});

const VIDEOS = [
  { vid: "f1f1f1f1f1", title: "Mi podcast 12" },
  { vid: "f2f2f2f2f2", title: "Reel del lunes" },
];

/** The pieces as Reloop keeps them, changed by each call the page makes (like the real server). */
function studioRoutes(pieces: Map<string, Piece>): FakeRoutes {
  const answer = (id: string) => {
    const piece = pieces.get(id);
    return piece ? { status: 200, body: { pieza: piece } } : { status: 404, body: { error: "Esa pieza no existe" } };
  };
  return {
    "GET /api/videos": { status: 200, body: VIDEOS },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/studio/pieces": () => ({
      status: 200,
      body: { piezas: [row(pieces.get(CAROUSEL)!), STORIES_ROW, REDO_ROW] },
    }),
    [`GET /api/studio/piece/${CAROUSEL}`]: () => answer(CAROUSEL),
    [`PATCH /api/studio/piece/${CAROUSEL}`]: (request: FakeRequest) => {
      const piece = pieces.get(CAROUSEL)!;
      Object.assign(piece, request.json);
      return answer(CAROUSEL);
    },
    [`POST /api/studio/piece/${CAROUSEL}/comment`]: (request: FakeRequest) => {
      const piece = pieces.get(CAROUSEL)!;
      const body = request.json as Record<string, unknown>;
      piece.comentarios = [
        ...piece.comentarios,
        { id: "nuevo", version: piece["version"], color: "#22C55E", resuelto: false, ...body },
      ];
      return answer(CAROUSEL);
    },
    [`DELETE /api/studio/piece/${CAROUSEL}/comment?cid=c1`]: () => {
      const piece = pieces.get(CAROUSEL)!;
      piece.comentarios = piece.comentarios.filter((comment) => comment["id"] !== "c1");
      return answer(CAROUSEL);
    },
    [`POST /api/studio/piece/${CAROUSEL}/revert`]: () => {
      const piece = pieces.get(CAROUSEL)!;
      piece["version"] = 3;
      piece["placas"] = [slide("b1b1b1b1b1", { n: 1 })];
      piece["versiones"] = [...(piece["versiones"] as unknown[]), { version: 3, placas: piece["placas"] }];
      return answer(CAROUSEL);
    },
    "POST /api/upload/open": { status: 200, body: { uploadId: "subida-1" } },
    "PUT /api/upload/part": { status: 200, body: { partNumber: 1, etag: "etag-1" } },
    "POST /api/upload/finish": { status: 200, body: { url: "http://reloop/v/x" } },
  };
}

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

function requestsTo(reloop: FakeReloop, method: string, pathStart: string): FakeRequest[] {
  return reloop.requests.filter((request) => request.method === method && request.path.startsWith(pathStart));
}

/** A notice at the bottom of the screen (Sonner's, `ui/toaster.tsx`) that says `text`. */
async function toastSaying(text: string): Promise<HTMLElement> {
  return screen.findByText(text, { selector: "[data-sonner-toast] *" });
}

/**
 * The top bar of the shared layout: the first `header` of the page (jsdom also calls the piece's own header a banner,
 * although it is inside `main`).
 */
const topBar = (): HTMLElement => screen.getAllByRole("banner")[0]!;

/** The page looks at a request in course every few seconds. */
const POLL_WAIT = { timeout: 8000 };
/** The person comes back to the window: the page asks Reloop again. */
const refocus = () => act(() => void window.dispatchEvent(new Event("visibilitychange")));

/** A request already in the queue. */
const job = (values: Partial<FakeJob>): FakeJob => ({
  id: "pedido",
  projectId: "project:pedido",
  request: "Un pedido",
  kind: "carousel",
  mode: "auto",
  resources: [],
  state: "queued",
  revision: 1,
  message: "",
  outputs: [],
  ...values,
});

/** Claude's next version, with these slides; the page asks again when the person comes back to its window. */
async function newVersionArrives(pieces: Map<string, Piece>, slides: string[]): Promise<void> {
  const piece = pieces.get(CAROUSEL)!;
  const placas = slides.map((file, index) => slide(file, { n: index + 1 }));
  Object.assign(piece, {
    version: 3,
    placas,
    versiones: [...(piece["versiones"] as unknown[]), { version: 3, placas }],
  });
  refocus();
  await screen.findByRole("option", { name: "Versión 3 (la última)" });
}
const commentBox = (number: number) =>
  screen.getByRole("textbox", { name: `Tu comentario sobre la placa ${number}` }) as HTMLTextAreaElement;

/** How much a button stands out: `default` is the main action. */
const look = (name: string) => screen.getByRole("button", { name }).getAttribute("data-variant");

describe("the Studio", () => {
  let reloop: FakeReloop;
  /** The pieces Reloop keeps; each test starts from the carousel. */
  const pieces = new Map<string, Piece>();
  /** What the page copied: jsdom has no clipboard (Chromium and WebKit do), so this stands in for it. */
  const copied: string[] = [];
  /** Claude's queue: what the page asked for. */
  let jobs = createFakeJobs();
  /** The person, with user-event (`applyAccept: false`: the page itself filters what is not an image). */
  let user: UserEvent;

  beforeAll(async () => {
    reloop = await startFakeReloop(studioRoutes(pieces));
    // jsdom has no layout: the narrowest stand-in for the browser API the marks layer measures with.
    globalThis.ResizeObserver ??= class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  });

  beforeEach(() => {
    pieces.clear();
    pieces.set(CAROUSEL, carousel());
    Object.assign(reloop.routes, studioRoutes(pieces));
    jobs = createFakeJobs();
    jobs.install(reloop.routes);
    const submit = reloop.routes["PUT /api/production/jobs/*"] as (request: FakeRequest) => FakeAnswer;
    reloop.routes["PUT /api/production/jobs/*"] = (request: FakeRequest) => {
      // and takes the one it is asked to redo
      if ((request.json as { projectId: string }).projectId === "piece:" + CAROUSEL)
        pieces.get(CAROUSEL)!["estado"] = "hacer_de_nuevo";
      return submit(request);
    };
    const queue = reloop.routes["PATCH /api/production/jobs/*"] as (request: FakeRequest) => FakeAnswer;
    reloop.routes["PATCH /api/production/jobs/*"] = (request: FakeRequest) => {
      // Reloop frees the piece of a canceled redo (tests/server/production-jobs.test.ts)
      if ((request.json as { action: string }).action === "cancel")
        Object.assign(pieces.get(CAROUSEL)!, { estado: "revisar", trabajando: null });
      return queue(request);
    };
    reloop.requests.length = 0;
    copied.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("auth_token", "local");
    localStorage.setItem("reviewer_name", "Guido");
    user = userEvent.setup({ applyAccept: false });
    // jsdom has no clipboard (Chromium and WebKit do), and user-event's own stub would keep what was copied to itself:
    // this one, put after it, records what the page wrote.
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
  });

  afterEach(() => {
    act(() => notify.clear());
    cleanup();
  });

  afterAll(async () => {
    await reloop.stop();
  });

  it("opens on the stories tab with the sidebar marking the Studio, and remembers the tab", async () => {
    const router = mountAt("/studio", reloop.baseUrl);

    const title = await screen.findByRole("heading", { level: 1, name: "¿Qué historia diseñamos?" });
    expect(screen.getByRole("tab", { name: "Placas para historias" }).getAttribute("aria-selected")).toBe("true");
    // the tabs are the first thing in the page, above its title (in the top bar they went unnoticed, 29/11/2026)
    const tabs = within(screen.getByRole("main")).getByRole("tablist", { name: "Qué armás" });
    expect(tabs.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(topBar()).queryByRole("tablist")).toBeNull();
    expect(
      within(screen.getByRole("navigation", { name: "Reloop" })).queryByRole("link", { name: "Estudio" }),
      "ERROR: se mostró un acceso retirado. POR QUÉ: las rutas guardadas siguen disponibles fuera del menú. CÓMO: revisá AppSidebar.",
    ).toBeNull();
    expect(await screen.findByRole("link", { name: /Detrás de escena/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Cinco errores/ })).toBeNull(); // a carousel

    await user.click(screen.getByRole("tab", { name: "Carruseles" }));

    expect(await screen.findByRole("heading", { level: 1, name: "¿Qué carrusel hacemos?" })).toBeTruthy();
    const carouselLink = await screen.findByRole("link", { name: /Cinco errores al editar/ });
    expect(carouselLink.getAttribute("href")).toBe(`/studio#/pieza/${CAROUSEL}`);
    expect(carouselLink.textContent).toContain("Revisar");
    expect(carouselLink.textContent).toContain("v2 · 3 placas");
    expect(screen.getByRole("link", { name: /Tres herramientas/ }).textContent).toContain("Hacer de nuevo");
    expect(localStorage.getItem("studio_mode")).toBe("carrusel");
    expect(router.state.location.pathname).toBe("/studio");

    await user.click(carouselLink);

    expect(await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" })).toBeTruthy();
    expect(router.state.location.hash).toBe(`/pieza/${CAROUSEL}`);
    expect(screen.queryByText("Esta parte de Reloop falló.")).toBeNull();
  });

  it("opens on the tab with a piece to review when the remembered one has none, and stays where the person goes", async () => {
    reloop.routes["GET /api/studio/pieces"] = onlyCarouselToReview();
    mountAt("/studio", reloop.baseUrl);

    expect(await screen.findByRole("link", { name: /Cinco errores al editar/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Carruseles" }).getAttribute("aria-selected")).toBe("true");
    await user.click(screen.getByRole("tab", { name: "Placas para historias" }));
    expect(await screen.findByRole("link", { name: /Detrás de escena/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Placas para historias" }).getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the remembered tab when it holds an idea half written", async () => {
    reloop.routes["GET /api/studio/pieces"] = onlyCarouselToReview();
    localStorage.setItem("studio_draft_historias", "Mi mañana en el taller");
    mountAt("/studio", reloop.baseUrl);

    expect(await screen.findByRole("link", { name: /Detrás de escena/ })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement).value).toBe(
      "Mi mañana en el taller",
    );
  });

  it("says when there are no pieces yet, and when Reloop could not list them", async () => {
    reloop.routes["GET /api/studio/pieces"] = { status: 200, body: { piezas: [] } };
    mountAt("/studio", reloop.baseUrl);
    expect(await screen.findByText("Todavía no diseñaste placas para historias.")).toBeTruthy();
    cleanup();

    reloop.routes["GET /api/studio/pieces"] = {
      status: 500,
      body: { error: "Algo falló en el Estudio: probá de nuevo" },
    };
    mountAt("/studio", reloop.baseUrl);
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudieron traer tus piezas.");
    expect(notice.textContent).toContain("Reloop respondió: Algo falló en el Estudio: probá de nuevo (error 500).");
  });

  it("asks Claude from one of your videos, and opens the piece when it is ready", async () => {
    localStorage.setItem("studio_mode", "carrusel");
    const router = mountAt("/studio", reloop.baseUrl);
    const videoPicker = await screen.findByRole("combobox", { name: "El video" });
    await screen.findByRole("option", { name: "Mi podcast 12" });
    expect(screen.getByRole("option", { name: "Reel del lunes" })).toBeTruthy();

    expect(screen.getByRole("button", { name: "Dictar tu idea" })).toBeTruthy();
    await user.selectOptions(videoPicker, "f1f1f1f1f1");
    await user.type(screen.getByRole("textbox", { name: "Tu idea" }), "lo del final");
    await user.click(await screen.findByRole("button", { name: "Pedírselo a Claude" }));

    expect(await screen.findByText("En espera")).toBeTruthy();
    expect(jobs.sent).toHaveLength(1);
    expect(jobs.sent[0]).toMatchObject({
      kind: "carousel",
      resources: ["video:f1f1f1f1f1"],
      request: 'Armame un carrusel con mi video "Mi podcast 12". Lo que quiero: lo del final',
    });
    expect(copied).toEqual([]);
    expect(localStorage.getItem("studio_video")).toBe("f1f1f1f1f1");
    await waitFor(() =>
      expect((screen.getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement).value).toBe(""),
    );

    jobs.advance({ state: "completed", message: "Quedó tu carrusel.", outputs: [`piece:${CAROUSEL}`] });
    expect(await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" }, POLL_WAIT)).toBeTruthy();
    expect(router.state.location.hash).toBe(`/pieza/${CAROUSEL}`);
  }, 15_000);

  it("keeps the idea and the captures when Reloop could not take the request", async () => {
    reloop.routes["PUT /api/production/jobs/*"] = { status: 500, body: { error: "R2 no respondió" } };
    sessionStorage.setItem("studio_captures_historias", JSON.stringify(["a1a1a1a1a1"]));
    localStorage.setItem("studio_source_historias", "inspirado");
    mountAt("/studio", reloop.baseUrl);
    await user.type(await screen.findByRole("textbox", { name: "Tu idea" }), "mi rutina");
    await user.click(await screen.findByRole("button", { name: "Pedírselo a Claude" }));

    expect(await screen.findByText(/No se pudo mandar el pedido/, { selector: "[data-sonner-toast] *" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement).value).toBe("mi rutina");
    expect(document.querySelector('img[src="/raw/a1a1a1a1a1"]')).toBeTruthy();
  });

  it("each tab follows its own request, and redoing a piece stays with that piece", async () => {
    jobs.sent.push(
      job({ id: "carrusel-en-curso", kind: "carousel", request: "Un carrusel sobre luz" }),
      job({ id: "pieza-de-nuevo", kind: "carousel", resources: [`piece:${CAROUSEL}`], request: "Hacé de nuevo" }),
    );
    mountAt("/studio", reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "¿Qué historia diseñamos?" });
    await waitFor(() => expect(requestsTo(reloop, "GET", "/api/production/jobs")).not.toHaveLength(0));
    expect(screen.queryByRole("region", { name: "Estado del pedido" })).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Carruseles" }));
    const status = await screen.findByRole("region", { name: "Estado del pedido" });
    expect(within(status).getByRole("heading", { name: "Armar un carrusel" })).toBeTruthy();
  });

  it("from a topic asks for a little more, and Enter sends it", async () => {
    mountAt("/studio", reloop.baseUrl);
    await user.click(await screen.findByRole("radio", { name: /De un tema/ }));
    const idea = screen.getByRole("textbox", { name: "Tu idea" });
    await waitFor(() => expect(idea.getAttribute("placeholder")).toBe("De qué querés hablar…"));
    expect(screen.getByRole("radio", { name: /De un tema/ }).getAttribute("aria-checked")).toBe("true");

    await user.type(idea, "edición{Enter}");
    expect(await toastSaying("Contá un poco más: con una o dos frases alcanza.")).toBeTruthy();
    expect(jobs.sent).toEqual([]);
    expect(localStorage.getItem("studio_draft_historias")).toBe("edición"); // the draft stays

    await user.clear(idea);
    await user.type(idea, "cómo edito un reel en diez minutos{Enter}");
    await waitFor(() =>
      expect(jobs.sent).toMatchObject([
        {
          kind: "storySlides",
          resources: [],
          request: "Armame una secuencia de historias sobre esto: cómo edito un reel en diez minutos",
        },
      ]),
    );
    expect(localStorage.getItem("studio_source_historias")).toBe("tema");
  });

  it("uploads the captures of another creator hidden in Reloop and names them in the request", async () => {
    mountAt("/studio", reloop.baseUrl);
    await user.click(await screen.findByRole("radio", { name: /Inspiradas en otro creador/ }));
    const picker = (await screen.findByLabelText(/Arrastrá las capturas acá/)) as HTMLInputElement;
    const capture = new File([new Uint8Array([1, 2, 3])], "captura.png", { type: "image/png" });
    const notAnImage = new File(["hola"], "notas.txt", { type: "text/plain" });

    await user.upload(picker, [capture, notAnImage]);

    expect(await toastSaying("Listo: Claude las va a mirar.")).toBeTruthy();
    const [opened] = requestsTo(reloop, "POST", "/api/upload/open");
    const id = /vid=([a-f0-9]{10})/.exec(opened!.path)?.[1];
    expect(opened!.path).toBe(`/api/upload/open?vid=${id}&type=image%2Fpng&hidden=1`);
    expect(requestsTo(reloop, "PUT", "/api/upload/part")[0]!.body).toBe("\u0001\u0002\u0003");
    expect(requestsTo(reloop, "POST", "/api/upload/finish")[0]!.json).toEqual({
      vid: id,
      uploadId: "subida-1",
      parts: [{ partNumber: 1, etag: "etag-1" }],
      kind: "v",
    });
    expect(document.querySelector(`img[src="/raw/${id}"]`)).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem("studio_captures_historias") ?? "[]")).toEqual([id]);

    await user.type(screen.getByRole("textbox", { name: "De quién es" }), "@otra");
    await user.type(screen.getByRole("textbox", { name: "Tu idea" }), "mi rutina");
    await user.click(await screen.findByRole("button", { name: "Pedírselo a Claude" }));
    await waitFor(() => expect(jobs.sent).toHaveLength(1));
    expect(jobs.sent[0]!.request).toBe(
      `Armame una secuencia de historias inspirada en otro creador (@otra). Capturas de referencia: ${id}. Mi tema: mi rutina`,
    );
    await waitFor(() => expect(sessionStorage.getItem("studio_captures_historias")).toBeNull());
    expect(document.querySelector(`img[src="/raw/${id}"]`)).toBeNull();
  });

  it("shows a piece slide by slide with its comments, the post text and what to add in Instagram", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);

    expect(await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "‹ Estudio" }).getAttribute("href")).toBe("/studio#/");
    expect(screen.getAllByRole("tab", { name: /^Placa \d$/ })).toHaveLength(3);
    expect(screen.getByText("Placa 1 de 3")).toBeTruthy();
    expect(screen.getByText(LONG_COMMENT)).toBeTruthy();
    expect(screen.getByText("(solo marcas)")).toBeTruthy();
    expect(screen.getByText(/1 marca$/)).toBeTruthy();
    expect(screen.getByText(/lo arregló Claude/)).toBeTruthy(); // fixed in this version
    expect(screen.getByText("3 comentarios sin pedir.")).toBeTruthy();
    expect(screen.getByText(/¿Cuál te pasa más\?/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Copiar el texto" }));
    await waitFor(() => expect(copied).toEqual(["Guardalo para la próxima.\n\n¿Cuál te pasa más?"]));

    await user.click(screen.getByRole("tab", { name: "Placa 3" }));
    expect(await screen.findByText("Placa 3 de 3 · en Instagram le sumás: un sticker de encuesta")).toBeTruthy();
    expect(screen.getByText("Sacá el emoji")).toBeTruthy();
    expect(screen.queryByText(LONG_COMMENT)).toBeNull();
  });

  it("a text over the image that is too long stays in its field with why, and goes once it is shorter", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    const tools = await screen.findByRole("toolbar", { name: "Herramientas para marcar" });
    await user.click(within(tools).getByRole("button", { name: "Texto" }));
    fireEvent.pointerDown(document.querySelector("[data-marks-layer]")!, { clientX: 0, clientY: 0, button: 0 });
    const field = (await screen.findByPlaceholderText("Escribí y Enter")) as HTMLInputElement;
    await user.click(field);
    await user.paste("m".repeat(230));
    expect(field.value.length, "ERROR: el campo cortó lo pegado").toBe(230);
    await user.keyboard("{Enter}");
    expect(
      await toastSaying(
        "El texto escrito sobre la imagen tiene 230 caracteres y se admiten hasta 200: acortá el texto.",
      ),
    ).toBeTruthy();
    expect(field.isConnected && field.value.length).toBe(230);

    // the comment waits for it: it would go without the text
    await user.click(screen.getByRole("button", { name: "Guardar comentario" }));
    expect(requestsTo(reloop, "POST", `/api/studio/piece/${CAROUSEL}/comment`)).toHaveLength(0);
    expect(field.isConnected && field.value.length).toBe(230);

    await user.clear(field);
    await user.type(field, "corto{Enter}");
    expect(screen.queryByPlaceholderText("Escribí y Enter")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Guardar comentario" }));
    await waitFor(() =>
      expect(requestsTo(reloop, "POST", `/api/studio/piece/${CAROUSEL}/comment`).at(-1)?.json).toMatchObject({
        draw: [{ tool: "text", text: "corto" }],
      }),
    );
  });

  it("saves a comment with a text mark, and does not let you leave the slide with one unsaved", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" });

    await user.click(screen.getByRole("button", { name: "Guardar comentario" }));
    expect(await toastSaying("Escribí qué cambiarías o marcá la placa.")).toBeTruthy();

    const textTool = within(screen.getByRole("toolbar", { name: "Herramientas para marcar" })).getByRole("button", {
      name: "Texto",
    });
    await user.click(textTool);
    await waitFor(() => expect(textTool.getAttribute("aria-pressed")).toBe("true"));
    const layer = document.querySelector<SVGSVGElement>("[data-marks-layer]");
    expect(layer).toBeTruthy();
    fireEvent.pointerDown(layer!, { clientX: 0, clientY: 0, button: 0 });
    const textField = await screen.findByPlaceholderText("Escribí y Enter");
    await user.type(textField, "más grande{Enter}");

    await user.click(screen.getByRole("tab", { name: "Placa 2" }));
    expect(await toastSaying("Guardá el comentario de esta placa antes de pasar a otra (o borralo).")).toBeTruthy();
    expect(screen.getByText("Placa 1 de 3")).toBeTruthy();

    await user.type(screen.getByRole("textbox", { name: "Tu comentario sobre la placa 1" }), "El título, más grande");
    await user.click(screen.getByRole("button", { name: "Guardar comentario" }));

    expect(await toastSaying("Comentario guardado.")).toBeTruthy();
    const [saved] = requestsTo(reloop, "POST", `/api/studio/piece/${CAROUSEL}/comment`);
    expect(saved!.json).toEqual({
      placa: 1,
      text: "El título, más grande",
      draw: [{ tool: "text", color: "#EF4444", x1: 0, y1: 0, x2: 0, y2: 0, text: "más grande" }],
      name: "Guido",
    });
    expect(await screen.findByText("El título, más grande")).toBeTruthy();
    expect(screen.getByText("4 comentarios sin pedir.")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Tu comentario sobre la placa 1" }) as HTMLTextAreaElement).value).toBe(
      "",
    );

    await user.click(screen.getByRole("tab", { name: "Placa 2" }));
    expect(await screen.findByText("Placa 2 de 3")).toBeTruthy();
  });

  describe("a new version from Claude while a comment is being written", () => {
    it("keeps the text, the marks and the slide, says so, and the comment goes to that slide", async () => {
      mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
      await user.click(await screen.findByRole("tab", { name: "Placa 2" }));
      const tools = await screen.findByRole("toolbar", { name: "Herramientas para marcar" });
      await user.click(within(tools).getByRole("button", { name: "Texto" }));
      fireEvent.pointerDown(document.querySelector("[data-marks-layer]")!, { clientX: 0, clientY: 0, button: 0 });
      await user.type(await screen.findByPlaceholderText("Escribí y Enter"), "acá{Enter}");
      await user.type(commentBox(2), "Achicá la letra");

      await newVersionArrives(pieces, ["d1d1d1d1d1", "d2d2d2d2d2", "d3d3d3d3d3"]);
      expect(
        (screen.getByRole("textbox", { name: /^Tu comentario sobre la placa/ }) as HTMLTextAreaElement).value,
        "ERROR: llegó una versión nueva y se perdió el comentario que se estaba escribiendo. POR QUÉ: es texto de la persona y no está en ningún otro lado. CÓMO: onNewVersion en piece-view.tsx no limpia el borrador ni cambia de placa si hay algo sin guardar.",
      ).toBe("Achicá la letra");

      expect(
        await toastSaying("Llegó la versión 3. Tu comentario sigue acá sin guardar: fijate si todavía va y guardalo."),
      ).toBeTruthy();
      expect(screen.getByText("Placa 2 de 3")).toBeTruthy();
      expect(commentBox(2).value).toBe("Achicá la letra");
      await user.click(screen.getByRole("button", { name: "Guardar comentario" }));
      await toastSaying("Comentario guardado.");
      expect(requestsTo(reloop, "POST", `/api/studio/piece/${CAROUSEL}/comment`).at(-1)?.json).toMatchObject({
        placa: 2,
        text: "Achicá la letra",
        draw: [{ tool: "text", text: "acá" }],
      });
    });

    it("when its slide is gone, keeps the comment on the first one and says it", async () => {
      mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
      await user.click(await screen.findByRole("tab", { name: "Placa 3" }));
      await user.type(commentBox(3), "Sacá esto");

      await newVersionArrives(pieces, ["d1d1d1d1d1"]);

      expect(
        await toastSaying(
          "Llegó la versión 3 y ya no tiene la placa 3. Tu comentario quedó en la placa 1 sin guardar: fijate si todavía va.",
        ),
      ).toBeTruthy();
      expect(commentBox(1).value).toBe("Sacá esto");
    });

    it("while dictating, before the first words, it stays on its slide", async () => {
      const microphone = installFakeMicrophone();
      try {
        mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
        await user.click(await screen.findByRole("tab", { name: "Placa 2" }));
        await user.click(screen.getByRole("button", { name: "Dictar" }));
        await screen.findByRole("button", { name: "Terminar" });
        await newVersionArrives(pieces, ["d1d1d1d1d1", "d2d2d2d2d2"]);
        expect(screen.getByText("Placa 2 de 2")).toBeTruthy();
      } finally {
        cleanup();
        microphone.uninstall();
      }
    });

    it("with nothing written, goes to the first slide of the new one", async () => {
      mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
      await user.click(await screen.findByRole("tab", { name: "Placa 2" }));
      await newVersionArrives(pieces, ["d1d1d1d1d1", "d2d2d2d2d2"]);
      expect(await toastSaying("Llegó la versión 3: revisala.")).toBeTruthy();
      expect(screen.getByText("Placa 1 de 2")).toBeTruthy();
    });
  });

  it("does not let you look at another version with a comment unsaved: it would end up on another slide", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await user.click(await screen.findByRole("tab", { name: "Placa 2" }));
    const box = screen.getByRole("textbox", { name: "Tu comentario sobre la placa 2" }) as HTMLTextAreaElement;
    await user.type(box, "Achicá la letra");
    await user.selectOptions(screen.getByRole("combobox", { name: "Versión" }), "1");
    expect(await toastSaying("Guardá el comentario de esta placa antes de pasar a otra (o borralo).")).toBeTruthy();
    expect(screen.getByText("Placa 2 de 3")).toBeTruthy();
    expect(box.isConnected && box.value).toBe("Achicá la letra");
  });

  it("deletes a comment", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByText(LONG_COMMENT);

    await user.click(screen.getAllByRole("button", { name: "Borrar" })[0]!);

    await waitFor(() => expect(screen.queryByText(LONG_COMMENT)).toBeNull());
    expect(requestsTo(reloop, "DELETE", `/api/studio/piece/${CAROUSEL}/comment?cid=c1`)).toHaveLength(1);
  });

  it("«Hacer de nuevo» needs a comment, asks Claude and shows how it goes, and canceling puts it back in review", async () => {
    pieces.get(CAROUSEL)!.comentarios = [];
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" });

    await user.click(screen.getByRole("button", { name: "Hacer de nuevo" }));
    expect(await toastSaying("Dejá al menos un comentario, así Claude sabe qué cambiar.")).toBeTruthy();
    expect(requestsTo(reloop, "PATCH", `/api/studio/piece/${CAROUSEL}`)).toHaveLength(0);
    expect(jobs.sent).toEqual([]);

    pieces.get(CAROUSEL)!.comentarios = carousel().comentarios;
    cleanup();
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByText("3 comentarios sin pedir.");
    await user.click(screen.getByRole("button", { name: "Pedir los cambios" }));

    expect(await screen.findByText("En espera")).toBeTruthy();
    expect(jobs.sent).toMatchObject([
      {
        kind: "carousel",
        resources: [`piece:${CAROUSEL}`],
        request: 'Hacé de nuevo "Cinco errores al editar" con mis comentarios.',
      },
    ]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Aprobar" })).toBeNull());
    expect(copied).toEqual([]);

    await user.click(await screen.findByRole("button", { name: "Cancelar pedido" }));
    expect(await screen.findByRole("button", { name: "Aprobar" })).toBeTruthy();
  });

  it("canceling a redo Claude had already started does not leave the piece as if Claude were on it", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await user.click(await screen.findByRole("button", { name: "Pedir los cambios" }));
    await screen.findByText("En espera");
    pieces.get(CAROUSEL)!["trabajando"] = { que: "Rehaciendo la placa 1" }; // what `studio.py start` writes

    await user.click(await screen.findByRole("button", { name: "Cancelar pedido" }));
    expect(await screen.findByRole("button", { name: "Aprobar" })).toBeTruthy();
    expect(
      screen.queryByText("Claude está trabajando."),
      "ERROR: La pieza dice que Claude trabaja después de cancelar. POR QUÉ: nadie la está rehaciendo. CÓMO: al terminar el pedido, volvé a leer la pieza, que Reloop ya liberó (onSaved en piece-view.tsx).",
    ).toBeNull();
  });

  it("while the request to redo is on its way, the piece cannot be approved", async () => {
    const queue = reloop.routes["PUT /api/production/jobs/*"] as (request: FakeRequest) => FakeAnswer;
    const gate: { open?: () => void } = {};
    const held = new Promise<void>((resolve) => (gate.open = resolve));
    reloop.routes["PUT /api/production/jobs/*"] = async (request: FakeRequest) => {
      await held;
      return queue(request);
    };
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await user.click(await screen.findByRole("button", { name: "Pedir los cambios" }));
    const approve = screen.getByRole("button", { name: "Aprobar" }) as HTMLButtonElement;
    const wasDisabled = approve.disabled;
    gate.open?.();
    await screen.findByText("En espera");
    expect(
      wasDisabled,
      "ERROR: Se puede aprobar mientras se manda «Hacer de nuevo». POR QUÉ: el pedido pisaría la aprobación. CÓMO: deshabilitá «Aprobar» con claude.sending.",
    ).toBe(true);
  });

  it("a piece left to redo without a request can be asked for again", async () => {
    pieces.get(CAROUSEL)!["estado"] = "hacer_de_nuevo";
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await user.click(await screen.findByRole("button", { name: "Pedírselo a Claude" }));
    expect(await screen.findByText("En espera")).toBeTruthy();
    expect(jobs.sent).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Pedírselo a Claude" })).toBeNull();
  });

  it("when the request to redo could not be sent, the piece stays in review", async () => {
    reloop.routes["PUT /api/production/jobs/*"] = { status: 500, body: { error: "R2 no respondió" } };
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await user.click(await screen.findByRole("button", { name: "Pedir los cambios" }));
    expect(await screen.findByText(/No se pudo mandar el pedido/, { selector: "[data-sonner-toast] *" })).toBeTruthy();
    expect(requestsTo(reloop, "PATCH", `/api/studio/piece/${CAROUSEL}`)).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Pedir los cambios" })).toBeTruthy();
  });

  it("offers first what the piece needs: to redo it with comments, to approve it without them", async () => {
    const nextStepError =
      "ERROR: El botón principal no es el próximo paso. POR QUÉ: aprobar con comentarios los deja sin hacer. CÓMO: revisá las variantes de «Hacer de nuevo» y «Aprobar» en piece-view.tsx.";
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByText("3 comentarios sin pedir.");
    expect([look("Pedir los cambios"), look("Aprobar")], `${nextStepError}`).toEqual(["default", "outline"]);
    cleanup();
    pieces.get(CAROUSEL)!["comentarios"] = [];
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByRole("button", { name: "Hacer de nuevo" });
    expect([look("Hacer de nuevo"), look("Aprobar")], `${nextStepError}`).toEqual(["outline", "default"]);
  });

  it("«Aprobar» leaves it approved, ready to download", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" });

    await user.click(screen.getByRole("button", { name: "Aprobar" }));

    expect(await screen.findByRole("button", { name: "Descargar todo" })).toBeTruthy();
    expect(
      screen.getByText(/^Aprobada con 3 comentarios sin pedir\. Para que Claude haga los cambios, volvé a Revisar\./),
      "ERROR: Se aprueba con cambios sin pedir y nadie lo dice. POR QUÉ: la persona cree que Claude los va a hacer. CÓMO: revisá el pie de la pieza aprobada en piece-view.tsx.",
    ).toBeTruthy();
    expect(requestsTo(reloop, "PATCH", `/api/studio/piece/${CAROUSEL}`).map((request) => request.json)).toEqual([
      { estado: "aprobado" },
    ]);
  });

  it("shows an older version without commenting, and going back to it makes a new one", async () => {
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    const versions = await screen.findByRole("combobox", { name: "Versión" });
    expect(screen.getByRole("option", { name: "Versión 2 (la última)" })).toBeTruthy();

    await user.selectOptions(versions, "1");

    expect(await screen.findByRole("heading", { name: "Estás viendo la versión 1" })).toBeTruthy();
    expect(screen.getAllByRole("tab", { name: /^Placa \d$/ })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Guardar comentario" })).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "Herramientas para marcar" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Volver a la versión 1" }));

    expect(await toastSaying("Listo: volviste a esa versión.")).toBeTruthy();
    expect(requestsTo(reloop, "POST", `/api/studio/piece/${CAROUSEL}/revert`)[0]!.json).toEqual({ version: 1 });
    expect(await screen.findByRole("option", { name: "Versión 3 (la última)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar comentario" })).toBeTruthy();
  });

  it("says when Claude is working on the piece, and when the piece is gone", async () => {
    pieces.get(CAROUSEL)!["trabajando"] = { que: "Rehaciendo la placa 2" };
    mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    expect(await screen.findByText("Claude está trabajando.")).toBeTruthy();
    expect(screen.getByText(/Rehaciendo la placa 2/)).toBeTruthy();
    expect(screen.getAllByText("Claude trabajando").length).toBeGreaterThan(0);
    cleanup();

    mountAt("/studio#/pieza/e9999999999", reloop.baseUrl);
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("Esa pieza ya no está.");
    expect(screen.getByRole("link", { name: "‹ Estudio" })).toBeTruthy();
  });

  it("a piece leaves the tabs out, and the header's «Estudio» goes back to the home of the piece's tab", async () => {
    const router = mountAt(`/studio#/pieza/${CAROUSEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "Cinco errores al editar" });
    expect(screen.queryByRole("tab", { name: "Placas para historias" })).toBeNull();

    await user.click(within(topBar()).getByRole("link", { name: "Estudio" }));

    expect(await screen.findByRole("heading", { level: 1, name: "¿Qué carrusel hacemos?" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Carruseles" }).getAttribute("aria-selected")).toBe("true");
    expect(router.state.location.hash).toBe("/");
  });
});
