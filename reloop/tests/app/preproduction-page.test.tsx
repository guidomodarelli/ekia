/**
 * Guiones (`/preproduction`) in the React app, mounted for real in jsdom against a server that answers like Reloop: the
 * idea (written, with the length sheet) and the request sent to Claude, the new script opening by itself, «Tus
 * guiones» with its statuses, selection and delete with «Deshacer», the open script (hooks, lines, final question,
 * edits that save themselves, the 409 when Claude saved first), «Copiar guion», «Ya lo grabé», «Leer mientras grabo»
 * and Reloop off. No mocks of fetch, React or TanStack.
 */
import { MAX_PHRASE_COMMENT_LENGTH } from "../../web/src/comun/script-review.ts";
import { EMPTY_RESOURCES } from "../../web/src/server/storage/script-resources.ts";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { notify } from "../../web/src/ui/toaster.tsx";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { closedReloopUrl, startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";
import { createFakeJobs, type FakeJobs } from "./production/fake-jobs.ts";
import { installFakeMicrophone } from "./fake-microphone.ts";

const OPEN_ID = "20261128-120000";
const RECORDED_ID = "20261127-090000";

const SCRIPT = {
  id: OPEN_ID,
  titulo: "Cómo edito un reel en <em>10 minutos</em>",
  idea: "Contar cómo edito un reel rápido con Claude",
  recursos: EMPTY_RESOURCES,
  descripcion: "",
  ganchos: [{ dice: "Esto <em>cambia</em> todo." }],
  variantes: [{ dice: "Nadie te cuenta este truco." }],
  partes: [{ texto: "Primera línea del guion." }, { texto: "Segunda línea. Con dos frases." }],
  cierre: "¿Y vos cuánto tardás?",
  cierres_extra: ["¿Probaste editar así?"],
  segundos: 30,
  estado: "por grabar",
  editado: 100,
};

/** A script with shots: how to record the hook (3), the extra hook, the second line and the final question. */
const SHOTS_ID = "20261130-100000";
const SCRIPT_WITH_SHOTS = {
  ...SCRIPT,
  id: SHOTS_ID,
  pedido: { tipo: "pregunta" },
  titulo: "Guion con tomas",
  ganchos: [
    {
      dice: "Esto <em>cambia</em> todo. Mirá.",
      tomas: [
        { dice: "Esto cambia todo", plano: "medio", movimiento: "camina_hacia_camara" },
        { dice: "Mirá", plano: "medio", movimiento: "acercamiento" },
        { plano: "pantalla" },
      ],
    },
  ],
  variantes: [{ dice: "Nadie te cuenta este truco.", tomas: [{ plano: "primer_plano", movimiento: "en_mano" }] }],
  partes: [
    { texto: "Primera línea del guion." },
    { texto: "Segunda línea. Con dos frases.", tomas: [{ plano: "medio", postura: "sentado", lugar: "sillón" }] },
  ],
  cierre_tomas: [{ plano: "primer_plano", angulo: "tres_cuartos" }],
};

/** A script whose one line ends with a whip: the fast move the viewer shows in slow motion. */
const WHIP_ID = "20261130-110000";
const SCRIPT_WITH_WHIP = {
  ...SCRIPT,
  id: WHIP_ID,
  titulo: "Guion con barrido",
  partes: [{ texto: "Y para cerrar, un giro rápido.", tomas: [{ plano: "medio", movimiento: "barrido" }] }],
};
const SLOW_MOTION_NOTICE = "En cámara lenta para que veas cómo se hace: al grabar, este giro es rápido.";

/** The camera next to each phrase of {@link SCRIPT_WITH_SHOTS} that opens the viewer on its first shot. */
const CAMERAS = {
  hook: "Ver cómo grabar el gancho: 3 tomas",
  extraHook: "Ver cómo grabar el gancho 2: 1 toma",
  line2: "Ver cómo grabar la línea 2: 1 toma",
  closing: "Ver cómo grabar la pregunta final: 1 toma",
} as const;

const SUMMARIES = [
  {
    id: OPEN_ID,
    titulo: SCRIPT.titulo,
    segundos: 30,
    palabras: 20,
    ganchos: 2,
    estado: "por grabar",
    creado: 1,
    intencion: "vender",
    forma: "oferta",
    pedido: "comenta",
  },
  {
    id: RECORDED_ID,
    titulo: "Un guion ya grabado",
    segundos: 45,
    palabras: 60,
    ganchos: 1,
    estado: "grabado",
    creado: 0,
  },
];

/** What a test copied: jsdom has no clipboard (Chromium and WebKit do), so this stand-in records what the page wrote. */
let copied: string[] = [];
let jobs: FakeJobs;
/** What the page scrolled to: jsdom has no layout, so it has no `scrollIntoView` either (Chromium and WebKit do). */
let shown: Element[] = [];

function baseRoutes(): FakeRoutes {
  return {
    "GET /api/videos": { status: 200, body: [] },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/scale": { status: 200, body: [] },
    "GET /api/preproduction": { status: 200, body: { guiones: SUMMARIES, ritmo: { valor: 2 }, ritmoPorDefecto: 2.7 } },
    [`GET /api/preproduction/scripts/${OPEN_ID}`]: { status: 200, body: SCRIPT },
    [`POST /api/preproduction/scripts/${OPEN_ID}`]: (request) => ({
      status: 200,
      body: { ...SCRIPT, ...(request.json as object), editado: 101 },
    }),
    [`GET /api/preproduction/scripts/${SHOTS_ID}`]: { status: 200, body: SCRIPT_WITH_SHOTS },
    [`POST /api/preproduction/scripts/${SHOTS_ID}`]: { status: 200, body: { ...SCRIPT_WITH_SHOTS, editado: 101 } },
    [`GET /api/preproduction/scripts/${WHIP_ID}`]: { status: 200, body: SCRIPT_WITH_WHIP },
    ...Object.fromEntries(
      [OPEN_ID, SHOTS_ID, WHIP_ID].map((id) => [
        `GET /api/preproduction/scripts/${id}/chat`,
        { status: 200, body: { messages: [] } },
      ]),
    ),
  };
}

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

function pull(target: HTMLElement) {
  fireEvent.touchStart(target, { touches: [{ clientX: 120, clientY: 35 }] });
  fireEvent.touchMove(target, { touches: [{ clientX: 125, clientY: 282 }] });
  fireEvent.touchEnd(target);
}

function listRequestsOf(reloop: FakeReloop): number {
  return reloop.requests.filter((request) => request.path === "/api/preproduction").length;
}

function bodiesOf(reloop: FakeReloop, method: string, path: string): Record<string, unknown>[] {
  return reloop.requests
    .filter((request) => request.method === method && request.path === path)
    .map((request) => request.json as Record<string, unknown>);
}

/** What `copyText` writes to: jsdom has no clipboard, and `userEvent.setup()` replaces any stand-in with its own. */
const installClipboard = () =>
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });

/** A user of the page whose copies still land in `copied`. */
function userWithClipboard() {
  const user = userEvent.setup();
  installClipboard();
  return user;
}

/** The page's jsdom (Vitest's jsdom environment shares it as `jsdom`): to move the page to another origin. */
const pageDom = () => (globalThis as unknown as { jsdom: { reconfigure(options: { url: string }): void } }).jsdom;

/** What `hasWebGL()` looks for before it tries a context: the `WebGL2RenderingContext` class. */
function WebGL2ContextStandIn(): void {}

/**
 * jsdom has no WebGL (Chromium and WebKit do), so the camera viewer never goes past «no WebGL» in a test. The narrowest
 * stand-in: a canvas that answers `webgl2` with a context that has nothing, only so `hasWebGL()` says yes and the viewer
 * goes on to load its 3D. Only for a test where the model fails to load, which happens before anything draws.
 *
 * @returns how to undo it.
 */
function pretendWebGL(): () => void {
  const canvas = HTMLCanvasElement.prototype;
  const getContext = canvas.getContext;
  const hadWebGL = "WebGL2RenderingContext" in globalThis;
  Object.assign(globalThis, { WebGL2RenderingContext: WebGL2ContextStandIn });
  canvas.getContext = function (this: HTMLCanvasElement, kind: string, ...options: unknown[]) {
    return kind === "webgl2" ? { getExtension: () => null } : getContext.call(this, kind, ...options);
  } as typeof canvas.getContext;
  return () => {
    canvas.getContext = getContext;
    if (!hadWebGL) delete (globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext;
  };
}

/** A phrase of the open script and what sits right next to it (its shots), by the phrase's name. */
const phraseOf = (name: string) => screen.getByRole("textbox", { name }).parentElement!;

/** Types in one of the script's editable lines and leaves it, the way the person does. */
function editLine(line: HTMLElement, html: string): void {
  line.focus();
  line.innerHTML = html;
  fireEvent.input(line);
  fireEvent.focusOut(line);
}

/** The server as the page's saves find it: a save answers with the whole script as it was left, only after the test releases it. */
function holdSaves(routes: FakeRoutes, script: object, failFirst = false) {
  let server = script;
  const releases: (() => void)[] = [];
  let count = 0;
  routes[`POST /api/preproduction/scripts/${OPEN_ID}`] = async (request) => {
    const number = ++count;
    await new Promise<void>((release) => releases.push(release));
    if (failFirst && number === 1) return { status: 500, body: { error: "R2 no respondió" } };
    server = { ...server, ...(request.json as object), editado: 100 + number };
    return { status: 200, body: server };
  };
  return { releases };
}
/** Selects the summary. */
async function openSettings(): Promise<void> {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Resumen" }), { button: 0 });
  await screen.findByRole("tab", { name: "Resumen", selected: true });
}
/** Picks an option of «Más acciones» of the script. */
async function pickAction(name: string): Promise<void> {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Más acciones" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}
/** Shows what is folded under the hook or the closing, by its button. */
async function unfold(name: string): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name }));
}
const pedidoButton = () => screen.getByRole("button", { name: /^Pedido:/ });

/** Reads the visible comparison without unfolding or committing a hook. */
function durationRows() {
  const table = screen.queryByRole("table", { name: "Duración por versión" });
  return (
    table &&
    within(table)
      .getAllByRole<HTMLTableRowElement>("row")
      .map((row) => Array.from(row.cells, (cell) => cell.textContent))
  );
}

const TIMING_GUIDE =
  "POR QUÉ: cada video lleva un solo gancho y comparte cuerpo y cierre. CÓMO: medí lo que está en pantalla en script-editor.tsx, incluso con los ganchos plegados.";

const REQUEST_GUIDE =
  "POR QUÉ: Claude recibe solo lo que la persona pidió. CÓMO: revisá los pedidos de script-text.ts.";
const RANGE_GUIDE =
  "POR QUÉ: cada referencia define dos límites. CÓMO: revisá durationRange y wordRange en script-text.ts.";
const LENGTH_GUIDE =
  "POR QUÉ: la duración libre no fija un objetivo. CÓMO: distinguí el cero de una preferencia ausente en preproduction-page.tsx y length-picker.tsx.";

describe("Guiones", () => {
  let reloop: FakeReloop;
  let routes: FakeRoutes;

  beforeAll(async () => {
    routes = baseRoutes();
    reloop = await startFakeReloop(routes);
  });

  beforeEach(() => {
    for (const key of Object.keys(routes)) delete routes[key];
    Object.assign(routes, baseRoutes());
    reloop.requests.length = 0;
    jobs = createFakeJobs();
    jobs.install(routes);
    copied = [];
    shown = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    installClipboard();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("auth_token", "local");
  });

  afterEach(() => {
    act(() => notify.clear());
    cleanup();
  });

  afterAll(async () => {
    await reloop.stop();
  });

  it("asks «¿Para qué es?» and «Formato» (Claude proposes by default) and sends what was chosen with its exact value", async () => {
    const user = userWithClipboard();
    mountAt("/preproduction#/all", reloop.baseUrl);
    const idea = await screen.findByRole("textbox", { name: "Tu idea" });
    const intentButton = screen.getByRole("button", { name: "¿Para qué es?: Que Faro proponga" });
    expect(screen.getByRole("button", { name: "Formato: Que Faro proponga" })).toBeTruthy();

    // nothing chosen: the request asks Claude to propose and to say which it chose
    fireEvent.input(idea, { target: { value: "Cómo grabo tres reels en una tarde con el celu" } });
    const send = screen.getByRole("button", { name: "Pedírselo a Faro" });
    await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
    expect(
      send.textContent,
      "ERROR: El botón que pide el guion es solo una flecha. POR QUÉ: la persona llega con el pedido escrito y no sabe que falta mandarlo. CÓMO: en idea-composer.tsx mostrá el texto cuando hay algo para pedir.",
    ).toBe("Pedírselo");
    fireEvent.click(send);
    await waitFor(() => expect(jobs.sent).toHaveLength(1));
    expect(jobs.sent[0]).toMatchObject({ kind: "script", mode: "auto", resources: [] });
    expect(jobs.sent[0]!.request).toContain("Para qué es: sin elegir");
    expect(jobs.sent[0]!.request).toContain("Formato: sin elegir");
    expect(copied).toEqual([]);

    // the intention, one of four: it stays in the button and in the browser
    await user.click(intentButton);
    await user.click(await screen.findByRole("menuitemradio", { name: "Enseñar" }));
    expect(screen.getByRole("button", { name: "¿Para qué es?: Enseñar" })).toBeTruthy();
    expect(localStorage.getItem("preproduction_intent")).toBe("educar");

    // the formats: the ones for that intention first, then all the others (22 in all, none hidden)
    await user.click(screen.getByRole("button", { name: "Formato: Que Faro proponga" }));
    const suggested = await screen.findByRole("group", { name: "Sugeridos para enseñar" });
    expect(within(suggested).getByRole("menuitemradio", { name: /^Paso a paso/ })).toBeTruthy();
    expect(within(suggested).getByRole("menuitemradio", { name: /^Tip rápido/ })).toBeTruthy();
    expect(within(suggested).queryByRole("menuitemradio", { name: /^Reto/ })).toBeNull();
    const others = screen.getByRole("group", { name: "Los demás formatos" });
    expect(within(others).getByRole("menuitemradio", { name: /Mi error más grande/ })).toBeTruthy();
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(1 + 23);
    // similar ones say what tells them apart
    expect(within(others).getByText("Un error tuyo: qué te costó y qué cambió.")).toBeTruthy();
    expect(within(suggested).getByText("Un error que comete mucha gente.")).toBeTruthy();
    await user.click(within(others).getByRole("menuitemradio", { name: /Mi error más grande/ }));
    expect(localStorage.getItem("preproduction_shape")).toBe("error_propio");

    fireEvent.input(idea, { target: { value: "Cómo grabo tres reels en una tarde con el celu" } });
    fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));
    await waitFor(() => expect(jobs.sent).toHaveLength(2));
    expect(jobs.sent[1]!.request).toContain("Para qué es: Enseñar (intencion educar)");
    expect(jobs.sent[1]!.request).toContain("Formato: Mi error más grande (forma error_propio)");
  });

  it("remembers the choices after a reload, and goes back to «Que Faro proponga» from the menu", async () => {
    const user = userWithClipboard();
    localStorage.setItem("preproduction_intent", "inspirar");
    localStorage.setItem("preproduction_shape", "caso");
    mountAt("/preproduction#/all", reloop.baseUrl);
    await user.click(await screen.findByRole("button", { name: "Formato: Caso real" }));
    await user.click(await screen.findByRole("menuitemradio", { name: /^Que Faro proponga/ }));
    expect(screen.getByRole("button", { name: "Formato: Que Faro proponga" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "¿Para qué es?: Inspirar" })).toBeTruthy();
    expect(localStorage.getItem("preproduction_shape")).toBeNull();
  });

  it("lists each script with what it is for and its format, and a script from before them with neither", async () => {
    mountAt("/preproduction#/all", reloop.baseUrl);
    const list = await screen.findByRole("list", { name: "Tus guiones" });
    expect(
      screen.getByRole("link", { name: "Series" }).querySelector("svg[aria-hidden=true]"),
      "ERROR: falta el icono de Series. POR QUÉ: identifica el acceso. CÓMO: revisá preproduction-page.tsx.",
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Series" }).getAttribute("href")).toBe("/series");
    expect(
      within(list).getByRole("button", { name: /Vender Oferta 25–35 s · 20 palabras con G1 · 2 ganchos/ }),
      "ERROR: falta identificar el recuento de G1. POR QUÉ: la lista solo trae sus palabras. CÓMO: aclará a qué versión corresponden en script-list.tsx.",
    ).toBeTruthy();
    expect(
      within(list).queryByRole("button", { name: /Un guion ya grabado\s*37–53 s · 60 palabras/ }),
      `ERROR: falta el rango sin formato. ${RANGE_GUIDE}`,
    ).toBeTruthy();
  });

  it("identifies a free duration in the list instead of displaying zero seconds", async () => {
    routes["GET /api/preproduction"] = {
      status: 200,
      body: { guiones: [{ ...SUMMARIES[0], segundos: 0 }] },
    };
    mountAt("/preproduction#/all", reloop.baseUrl);
    const list = await screen.findByRole("list", { name: "Tus guiones" });

    expect(
      within(list).getByRole("button", { name: /Vender Oferta Duración libre · 20 palabras con G1 · 2 ganchos/ }),
      "ERROR: la lista mostró una duración ficticia. POR QUÉ: cero significa libre. CÓMO: revisá metaOf en script-list.tsx.",
    ).toBeTruthy();
  });

  describe("the three decisions of the open script", () => {
    const SOLD = {
      ...SCRIPT,
      intencion: "vender",
      forma: "oferta",
      pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" },
      cierre: "Comentá GUIA y te la mando.",
      cierres_extra: [],
    };
    beforeEach(() => {
      routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: SOLD };
      routes[`POST /api/preproduction/scripts/${OPEN_ID}`] = (request) => ({
        status: 200,
        body: { ...SOLD, ...(request.json as object), editado: 101 },
      });
    });

    it("indica la pestaña vigente para completar una palabra clave", async () => {
      routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = {
        status: 200,
        body: { ...SOLD, pedido: { tipo: "comenta", palabra: "", que: "Guía en PDF" } },
      };
      mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
      fireEvent.mouseDown(await screen.findByRole("tab", { name: /Para compartir/ }), { button: 0 });
      expect(screen.getByText(/Sin elegir.*se escribe/).textContent, `${reviewFailure}`).toContain("Resumen");
    });
    it("shows them and corrects each one on the page", async () => {
      const user = userWithClipboard();
      mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
      await openSettings();
      const decisions = await screen.findByRole("group", { name: "Para qué es, formato y pedido" });
      expect(within(decisions).getByRole("button", { name: "Para qué es: Vender" })).toBeTruthy();
      expect(within(decisions).getByRole("button", { name: "Formato: Oferta" })).toBeTruthy();
      expect(within(decisions).getByRole("button", { name: "Pedido: Que comente una palabra clave" })).toBeTruthy();
      expect((screen.getByRole("textbox", { name: "Palabra clave" }) as HTMLInputElement).value).toBe("GUIA");

      await user.click(within(decisions).getByRole("button", { name: "Para qué es: Vender" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Enseñar" }));
      await waitFor(() =>
        expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toEqual({
          intencion: "educar",
          editado_base: 100,
        }),
      );
      await user.click(within(decisions).getByRole("button", { name: "Formato: Oferta" }));
      await user.click(await screen.findByRole("menuitemradio", { name: /Lo que aprendí/ }));
      await waitFor(() =>
        expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toMatchObject({
          forma: "aprendizajes",
        }),
      );
    });

    describe("when the page refreshes while a text field of the script has the focus", () => {
      const NEWER = { ...SOLD, pedido: { tipo: "comenta", palabra: "OTRA", que: "la guía en PDF" }, editado: 200 };

      async function typeInKeywordWithoutLeaving(user: ReturnType<typeof userWithClipboard>) {
        mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
        await openSettings();
        const keyword = (await screen.findByRole("textbox", { name: "Palabra clave" })) as HTMLInputElement;
        await user.click(keyword);
        await user.type(keyword, "2");
        routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: NEWER };
        const listsBefore = listRequestsOf(reloop);
        document.dispatchEvent(new Event("visibilitychange"));
        await waitFor(() => expect(listRequestsOf(reloop)).toBeGreaterThan(listsBefore)); // the refresh ran
        return keyword;
      }

      it("keeps what the person is typing in «Palabra clave»", async () => {
        const user = userWithClipboard();
        const keyword = await typeInKeywordWithoutLeaving(user);

        expect(keyword.isConnected).toBe(true);
        expect(keyword.value).toBe("GUIA2");
        expect(
          reloop.requests.filter(
            (request) => request.method === "GET" && request.path === `/api/preproduction/scripts/${OPEN_ID}`,
          ),
        ).toHaveLength(1);
      });

      it("conserva los detalles abiertos al llegar otra versión del mismo guion", async () => {
        mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
        const label = "Detalles del guion";
        fireEvent.click(await screen.findByRole("button", { name: label }));
        routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: NEWER };
        document.dispatchEvent(new Event("visibilitychange"));
        await waitFor(() =>
          expect(
            (screen.getByRole("textbox", { name: "Palabra clave" }) as HTMLInputElement).value,
            `${reviewFailure}`,
          ).toBe("OTRA"),
        );
        expect(screen.getByRole("button", { name: label }).getAttribute("aria-expanded"), `${reviewFailure}`).toBe(
          "true",
        );
      });

      it("on leaving the field, a newer version from Claude wins and says so, as with a line", async () => {
        const user = userWithClipboard();
        routes[`POST /api/preproduction/scripts/${OPEN_ID}`] = {
          status: 409,
          body: { error: "El guion cambió mientras lo editabas", conflicto: true },
        };
        await typeInKeywordWithoutLeaving(user);

        await user.tab();

        expect(await screen.findByText(/Mientras editabas, el guion cambió/)).toBeTruthy();
        await waitFor(() =>
          expect((screen.getByRole("textbox", { name: "Palabra clave" }) as HTMLInputElement).value).toBe("OTRA"),
        );
      });

      it("does refresh the script, with the settings tab selected, when the focus is on a button and not in a field", async () => {
        const user = userWithClipboard();
        mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
        await openSettings();
        await user.click(screen.getByRole("tab", { name: "Resumen" }));
        routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: NEWER };

        document.dispatchEvent(new Event("visibilitychange"));

        await waitFor(() =>
          expect((screen.getByRole("textbox", { name: "Palabra clave" }) as HTMLInputElement).value).toBe("OTRA"),
        );
      });
    });

    it("calls the last line by what the script asks: a closing, a closing phrase or a final question", async () => {
      const user = userWithClipboard();
      mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
      expect(await screen.findByRole("textbox", { name: "Cierre" })).toBeTruthy();
      expect(screen.queryByRole("textbox", { name: "Pregunta final" })).toBeNull();

      await openSettings();
      // the script stays mounted alongside the summary
      await user.click(screen.getByRole("button", { name: /^Pedido:/ }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Sin pedido" }));
      await waitFor(() =>
        expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toEqual({
          pedido: { tipo: "ninguno", palabra: "", que: "" },
          editado_base: 100,
        }),
      );
      const closing = await screen.findByRole("textbox", { name: "Frase final", hidden: true });
      expect(closing.getAttribute("data-placeholder")).toMatch(/se puede dejar vacía/);
      expect(screen.queryByRole("textbox", { name: "Palabra clave" })).toBeNull();

      await user.click(screen.getByRole("button", { name: /^Pedido:/ }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Pregunta para comentar" }));
      expect(await screen.findByRole("textbox", { name: "Pregunta final", hidden: true })).toBeTruthy();
    });

    it("saves the keyword when it loses the focus", async () => {
      const user = userWithClipboard();
      mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
      await openSettings();
      const keyword = await screen.findByRole("textbox", { name: "Palabra clave" });
      await user.clear(keyword);
      await user.type(keyword, "PLANTILLA");
      await user.tab();
      await waitFor(() =>
        expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toMatchObject({
          pedido: { tipo: "comenta", palabra: "PLANTILLA", que: "la guía en PDF" },
        }),
      );
    });

    describe("with a save still in flight", () => {
      it("keeps the newer choice when the answer of an older save arrives", async () => {
        const user = userWithClipboard();
        const { releases } = holdSaves(routes, SOLD);
        mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
        await openSettings();
        await user.click(await screen.findByRole("button", { name: "Para qué es: Vender" }));
        await user.click(await screen.findByRole("menuitemradio", { name: "Enseñar" }));
        await waitFor(() => expect(releases).toHaveLength(1));
        // meanwhile (the first save has not answered): the request becomes «mensaje»
        await user.click(pedidoButton());
        await user.click(await screen.findByRole("menuitemradio", { name: /^Que escriba por privado/ }));
        expect(pedidoButton().getAttribute("aria-label")).toBe("Pedido: Que escriba por privado");

        releases[0]!(); // the answer of the intention's save says «comenta»: it must not undo the newer choice
        await waitFor(() => expect(releases).toHaveLength(2));
        expect(pedidoButton().getAttribute("aria-label")).toBe("Pedido: Que escriba por privado");
        expect(screen.getByRole("button", { name: "Para qué es: Enseñar" })).toBeTruthy();

        releases[1]!();
        await waitFor(() =>
          expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toMatchObject({
            pedido: { tipo: "mensaje" },
          }),
        );
        // leaving the keyword field saves «mensaje», not the «comenta» an old answer brought back
        const keyword = await screen.findByRole("textbox", { name: "Palabra clave" });
        await user.click(keyword);
        await user.tab();
        await waitFor(() => expect(releases).toHaveLength(3));
        expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toMatchObject({
          pedido: { tipo: "mensaje" },
        });
        releases[2]!();
      });

      it("a save that fails does not undo a newer choice that is still being saved", async () => {
        const user = userWithClipboard();
        const { releases } = holdSaves(routes, SOLD, true);
        mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
        await openSettings();
        await user.click(await screen.findByRole("button", { name: "Para qué es: Vender" }));
        await user.click(await screen.findByRole("menuitemradio", { name: "Enseñar" }));
        await waitFor(() => expect(releases).toHaveLength(1));
        await user.click(pedidoButton());
        await user.click(await screen.findByRole("menuitemradio", { name: /^Que escriba por privado/ }));

        releases[0]!(); // the intention's save fails
        expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
        await waitFor(() => expect(releases).toHaveLength(2));
        expect(pedidoButton().getAttribute("aria-label")).toBe("Pedido: Que escriba por privado");
        releases[1]!();
        await waitFor(() => expect(pedidoButton().getAttribute("aria-label")).toBe("Pedido: Que escriba por privado"));
      });
    });
  });

  it("leaves the closing neutral when no request was selected", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await openSettings();
    const decisions = await screen.findByRole("group", { name: "Para qué es, formato y pedido" });
    expect(
      within(decisions)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Para qué es: Sin elegir", "Formato: Sin elegir", "Pedido: Sin elegir"]);
    expect(screen.getByRole("textbox", { name: "Cierre", hidden: true })).toBeTruthy();
  });

  it("shows the page in the shared sidebar, the list with its statuses and names the tab", async () => {
    mountAt("/preproduction#/all", reloop.baseUrl);

    expect(await screen.findByRole("heading", { level: 1, name: "Tu próximo guion" })).toBeTruthy();
    const sidebar = screen.getByRole("navigation", { name: "Reloop" });
    const scriptsLink = within(sidebar).getByRole("link", { name: /Guiones/ });
    expect(scriptsLink.getAttribute("href")).toBe("/preproduction#/all");
    expect(scriptsLink.getAttribute("aria-current")).toBe("page");
    const list = await screen.findByRole("list", { name: "Tus guiones" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("1 por grabar")).toBeTruthy();
    expect(within(list).getByText("Por grabar")).toBeTruthy();
    expect(within(list).getByText("Grabado")).toBeTruthy();
    expect(
      within(list).queryByRole("button", { name: /37–53 s · 60 palabras\s*Grabado/ }),
      `ERROR: falta el rango en la lista. ${RANGE_GUIDE}`,
    ).toBeTruthy();
    // the big hint is for who has no scripts yet
    expect(screen.queryByText("Contá tu idea abajo")).toBeNull();
    await waitFor(() => expect(document.title).toBe("Guiones | Reloop"));
  });

  describe("«Crear guion» from an idea (Ideas)", () => {
    const IDEA_ID = "aaaaaaaaaaaa";
    const IDEA = {
      id: IDEA_ID,
      title: "🤖 Pedido vago vs. pedido claro",
      body:
        "## 💡 La idea\n- Un **pedido vago** contra uno claro\n\n## 🎬 Cómo se vería\n- El vago *come* papas fritas\n" +
        "- Texto en pantalla: [¿cuál sos?](https://example.com)\n\n## ❓ Preguntas para vos\n1. ¿Lo grabás vos?\n" +
        "2. ¿Tenés la camiseta?\n\n## ⚠️ Ojo con\n- Que no parezca una burla",
      tags: ["ia"],
      status: "new",
      raw: "",
      organizedAt: "2026-11-30T12:00:00.000Z",
      messages: [],
      links: [],
      merges: [],
      createdAt: "2026-11-30T12:00:00.000Z",
      updatedAt: "2026-11-30T12:00:00.000Z",
    };

    it("loads the composer with the idea as text for a script, and the request carries the idea's id", async () => {
      routes["GET /api/ideas"] = { status: 200, body: { ideas: [IDEA] } };
      const router = mountAt(`/preproduction?idea=${IDEA_ID}`, reloop.baseUrl);

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(idea.value).toBe(
          "Pedido vago vs. pedido claro\n\nLa idea:\n- Un pedido vago contra uno claro\n\nCómo se vería:\n" +
            "- El vago come papas fritas\n- Texto en pantalla: ¿cuál sos?\n\nOjo con:\n- Que no parezca una burla",
        ),
      );
      expect(screen.getByText(/Desde la idea «🤖 Pedido vago vs. pedido claro»/)).toBeTruthy();
      // the id stays out of the address once it is read
      await waitFor(() => expect(router.state.location.search).toEqual({}));

      fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));

      await waitFor(() => expect(jobs.sent).toHaveLength(1));
      expect(jobs.sent[0]!.request, `ERROR: se perdió el rango de la idea. ${REQUEST_GUIDE}`).toMatch(
        /^Armame un guion de 25–35 s \(30 de referencia\) con esta idea: Pedido vago vs\. pedido claro\n/,
      );
      expect(jobs.sent[0]!.request).toContain(`Sale de la idea ${IDEA_ID} de la página Ideas.`);
      expect(screen.queryByText(/Desde la idea/)).toBeNull();
    });

    it("says so when the idea is not there any more, and leaves the composer as it was", async () => {
      routes["GET /api/ideas"] = { status: 200, body: { ideas: [] } };
      mountAt(`/preproduction?idea=${IDEA_ID}`, reloop.baseUrl);

      expect(await screen.findByText("Esa idea ya no está en Ideas (¿la borraste?): contá la idea acá.")).toBeTruthy();
      expect(((await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement).value).toBe("");
    });

    it("reads the list of ideas when it arrives, not a cached one that does not have the idea yet", async () => {
      // a list read before the idea was added stays in the cache
      routes["GET /api/ideas"] = { status: 200, body: { ideas: [] } };
      const router = mountAt("/preproduction?idea=000000000000", reloop.baseUrl);
      await screen.findByText(/Esa idea ya no está en Ideas/);
      routes["GET /api/ideas"] = { status: 200, body: { ideas: [IDEA] } };
      await router.navigate({ to: "/preproduction", search: { idea: IDEA_ID } });

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(
          idea.value,
          "ERROR: Guiones importó la idea de la lista cacheada (que no la tenía). POR QUÉ: una idea recién sumada o corregida en Ideas entra con el texto viejo o dice que ya no existe. CÓMO: el efecto de ?idea en web/src/app/routes/preproduction/preproduction-page.tsx tiene que pedir la lista con fetchQuery y staleTime 0.",
        ).toContain("Pedido vago vs. pedido claro"),
      );
    });

    it("says why when the list of ideas cannot be read, and takes the idea out of the address", async () => {
      routes["GET /api/ideas"] = { status: 500, body: { error: "Falla de prueba" } };
      const router = mountAt(`/preproduction?idea=${IDEA_ID}`, reloop.baseUrl);

      await waitFor(() =>
        expect(
          screen.queryByText(
            /No se pudo traer la idea de Ideas: .*Falla de prueba \(error 500\)\. Volvé a tocar «Crear guion»\.$/,
          ),
          "ERROR: no se ve, bien escrito, el motivo de que la lista de ideas no se pudo traer. POR QUÉ: la persona toca «Crear guion» y no pasa nada. CÓMO: onIdeaUnreadable en web/src/app/routes/preproduction/preproduction-page.tsx tiene que mostrar el aviso con setNotice, sin sumar un punto al mensaje del error (ya trae el suyo).",
        ).toBeTruthy(),
      );
      await waitFor(() =>
        expect(
          router.state.location.search,
          "ERROR: ?idea quedó en la dirección después de la falla. POR QUÉ: recargar la página repetiría el pedido sin que la persona lo haya vuelto a tocar. CÓMO: onIdeaUnreadable (web/src/app/routes/preproduction/preproduction-page.tsx) tiene que navegar con search vacío.",
        ).toEqual({}),
      );
      expect(((await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement).value).toBe("");
    });
  });

  describe("«Crear guion» from an episode (Series)", () => {
    const EPISODE_ID = "e2e2e2e2e2e2";
    const SERIES = {
      id: "aaaaaaaaaaaa",
      title: "Objeciones de los clientes",
      description: "",
      episodes: [
        { id: "e1e1e1e1e1e1", topic: "«Es caro»", date: "2026-12-10", intent: "", shape: "" },
        { id: EPISODE_ID, topic: "«No tengo tiempo»", date: "2026-12-11", intent: "vender", shape: "objecion" },
      ],
      createdAt: "2026-12-08T10:00:00.000Z",
      updatedAt: "2026-12-08T10:00:00.000Z",
    };

    it("loads the composer with the episode, its intention and its format, and the request carries the episode's id", async () => {
      routes["GET /api/series"] = { status: 200, body: { series: [SERIES] } };
      const router = mountAt(`/preproduction?episode=${EPISODE_ID}`, reloop.baseUrl);

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(idea.value).toBe(
          "«No tengo tiempo»\n\nEs el episodio 2 de 2 de la serie «Objeciones de los clientes», y se entiende solo, aunque sea parte de la serie.",
        ),
      );
      expect(screen.getByText(/Desde el episodio: «No tengo tiempo»/)).toBeTruthy();
      expect(screen.getByRole("button", { name: "¿Para qué es?: Vender" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Formato: Responder una objeción" })).toBeTruthy();
      // the id stays out of the address once it is read
      await waitFor(() => expect(router.state.location.search).toEqual({}));

      fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));

      await waitFor(() => expect(jobs.sent).toHaveLength(1));
      expect(jobs.sent[0]!.request).toContain("(intencion vender)");
      expect(jobs.sent[0]!.request).toContain("(forma objecion)");
      expect(jobs.sent[0]!.request).toContain(
        `Sale del episodio ${EPISODE_ID} de la serie «Objeciones de los clientes» de la página Series.`,
      );
      expect(jobs.sent[0]!.request).not.toContain("página Ideas");
      expect(screen.queryByText(/Desde el episodio/)).toBeNull();
    });

    it("leaves «Que Faro proponga» for what the episode has not decided, whatever was chosen before", async () => {
      localStorage.setItem("preproduction_intent", "inspirar");
      localStorage.setItem("preproduction_shape", "historia");
      routes["GET /api/series"] = { status: 200, body: { series: [SERIES] } };
      mountAt("/preproduction?episode=e1e1e1e1e1e1", reloop.baseUrl);

      await screen.findByText(/Desde el episodio: «Es caro»/);
      expect(screen.getByRole("button", { name: "¿Para qué es?: Que Faro proponga" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Formato: Que Faro proponga" })).toBeTruthy();
    });

    it("says so when the episode is not there any more, and leaves the composer as it was", async () => {
      routes["GET /api/series"] = { status: 200, body: { series: [] } };
      mountAt(`/preproduction?episode=${EPISODE_ID}`, reloop.baseUrl);

      expect(
        await screen.findByText("Ese episodio ya no está en Series (¿borraste la serie?): contá la idea acá."),
      ).toBeTruthy();
      expect(((await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement).value).toBe("");
    });

    it("does not read an origin saved without its kind (the shape from before episodes)", async () => {
      localStorage.setItem("preproduction_idea_origin", JSON.stringify({ id: "abc", title: "Una idea vieja" }));
      mountAt("/preproduction#/all", reloop.baseUrl);
      await screen.findByRole("textbox", { name: "Tu idea" });
      expect(screen.queryByText(/Una idea vieja/)).toBeNull();
    });

    it("reads the list of series when it arrives, not a cached one that does not have the episode yet", async () => {
      // a list read before the episode was added stays in the cache
      routes["GET /api/series"] = { status: 200, body: { series: [] } };
      const router = mountAt("/preproduction?episode=000000000000", reloop.baseUrl);
      await screen.findByText(/Ese episodio ya no está en Series/);
      routes["GET /api/series"] = { status: 200, body: { series: [SERIES] } };
      await router.navigate({ to: "/preproduction", search: { episode: EPISODE_ID } });

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(
          idea.value,
          "ERROR: Guiones importó el episodio de la lista cacheada (que no lo tenía). POR QUÉ: un episodio recién sumado o corregido en Series no se importa nunca. CÓMO: el efecto de ?episode en web/src/app/routes/preproduction/preproduction-page.tsx tiene que pedir la lista con fetchQuery y staleTime 0.",
        ).toContain("«No tengo tiempo»"),
      );
    });

    it("says why when the list of series cannot be read, and takes the episode out of the address", async () => {
      routes["GET /api/series"] = { status: 500, body: { error: "Falla de prueba" } };
      const router = mountAt(`/preproduction?episode=${EPISODE_ID}`, reloop.baseUrl);

      await waitFor(() =>
        expect(
          screen.queryByText(
            /No se pudo traer el episodio de Series: .*Falla de prueba \(error 500\)\. Volvé a tocar «Crear guion»\.$/,
          ),
          "ERROR: no se ve, bien escrito, el motivo de que la lista de series no se pudo traer. POR QUÉ: la persona toca «Crear guion» y no pasa nada. CÓMO: onEpisodeUnreadable en web/src/app/routes/preproduction/preproduction-page.tsx tiene que mostrar el aviso con setNotice, sin sumar un punto al mensaje del error (ya trae el suyo).",
        ).toBeTruthy(),
      );
      await waitFor(() =>
        expect(
          router.state.location.search,
          "ERROR: ?episode quedó en la dirección después de la falla. POR QUÉ: recargar la página repetiría el pedido sin que la persona lo haya vuelto a tocar. CÓMO: onEpisodeUnreadable (web/src/app/routes/preproduction/preproduction-page.tsx) tiene que navegar con search vacío.",
        ).toEqual({}),
      );
      expect(((await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement).value).toBe("");
    });

    it("keeps the origin when the person goes away and comes back, and can drop it", async () => {
      routes["GET /api/series"] = { status: 200, body: { series: [SERIES] } };
      mountAt(`/preproduction?episode=${EPISODE_ID}`, reloop.baseUrl);
      await screen.findByText(/Desde el episodio/);
      cleanup();

      mountAt("/preproduction#/all", reloop.baseUrl);
      await screen.findByText(/Desde el episodio: «No tengo tiempo»/);
      fireEvent.click(screen.getByRole("button", { name: "Ya no sale de ese episodio" }));
      expect(screen.queryByText(/Desde el episodio/)).toBeNull();
    });
  });

  it("without scripts shows only the hint and the composer", async () => {
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: [], ritmoPorDefecto: 2.7 } };
    mountAt("/preproduction#/all", reloop.baseUrl);

    expect(await screen.findByText("Contá tu idea abajo")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Tus guiones" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Tu idea" })).toBeTruthy();
  });

  it("shows the default duration range and the whole words that fit each choice at the current pace", async () => {
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: SUMMARIES, ritmo: { valor: 2.3 } } };
    mountAt("/preproduction#/all", reloop.baseUrl);
    await screen.findByRole("list", { name: "Tus guiones" });
    const trigger = screen.getByRole("button", { name: "Cuánto dura el video" });
    expect(
      trigger.textContent,
      "ERROR: falta el rango inicial. POR QUÉ: 30 s es la referencia. CÓMO: mostrá los dos extremos en length-picker.tsx.",
    ).toBe("25–35 s");
    fireEvent.click(trigger);
    const picker = within(await screen.findByRole("dialog", { name: "Cuánto dura el video" }));
    const slider = picker.getByRole("slider");
    for (const [seconds, range, words] of [
      [30, "25–35 s", "58–80"],
      [15, "12–18 s", "28–41"],
      [45, "37–53 s", "86–121"],
      [60, "50–70 s", "115–161"],
      [90, "80–100 s", "184–230"],
    ] as const) {
      fireEvent.click(picker.getByRole("button", { name: `${seconds} segundos` }));
      expect(
        [
          trigger.textContent,
          picker.queryByText(range)?.textContent,
          slider.getAttribute("aria-valuenow"),
          picker.queryByText(`≈ ${words} palabras a tu ritmo`)?.textContent,
        ],
        `ERROR: el rango para ${seconds} s no coincide. POR QUÉ: las palabras estimadas deben entrar en el intervalo. CÓMO: verificá wordRange en length-picker.tsx.`,
      ).toStrictEqual([range, range, String(seconds), `≈ ${words} palabras a tu ritmo`]);
    }
  });

  it("switches a manual duration to free and back, including after reloading", async () => {
    localStorage.setItem("preproduction_seconds", "47");
    mountAt("/preproduction#/all", reloop.baseUrl);
    const trigger = await screen.findByRole("button", { name: "Cuánto dura el video" });
    fireEvent.click(trigger);
    const picker = await screen.findByRole("dialog", { name: "Cuánto dura el video" });
    const free = within(picker).queryByRole("switch", { name: "Duración libre" });
    expect(free, `ERROR: falta la opción libre. ${LENGTH_GUIDE}`).toBeTruthy();
    fireEvent.click(free!);
    expect(
      [trigger.textContent, free!.getAttribute("aria-checked"), localStorage.getItem("preproduction_seconds")],
      `ERROR: no quedó elegida la duración libre. ${LENGTH_GUIDE}`,
    ).toStrictEqual(["Libre", "true", "0"]);
    expect(
      within(picker).queryByText(/palabras a tu ritmo/),
      `ERROR: se sugirieron palabras sin objetivo. ${LENGTH_GUIDE}`,
    ).toBeNull();
    fireEvent.click(free!);
    expect(trigger.textContent, `ERROR: se perdió la duración manual. ${LENGTH_GUIDE}`).toBe("39–55 s");
    fireEvent.click(free!);
    cleanup();

    mountAt("/preproduction#/all", reloop.baseUrl);
    const reopened = await screen.findByRole("button", { name: "Cuánto dura el video" });
    expect(reopened.textContent, `ERROR: se perdió la duración libre al reabrir. ${LENGTH_GUIDE}`).toBe("Libre");
    fireEvent.click(reopened);
    fireEvent.click(await screen.findByRole("button", { name: "45 segundos" }));
    expect(
      [reopened.textContent, localStorage.getItem("preproduction_seconds")],
      `ERROR: no se pudo volver a un tiempo fijo. ${LENGTH_GUIDE}`,
    ).toStrictEqual(["37–53 s", "45"]);
  });

  it.each([
    ["0", "Libre"],
    ["47", "39–55 s"],
  ])("keeps the explicit composer choice %s after opening a script", async (saved, display) => {
    localStorage.setItem("preproduction_seconds", saved);
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await screen.findByRole("region", { name: "Guion abierto" });
    fireEvent.click(screen.getByRole("button", { name: "Nuevo guion" }));
    const trigger = await screen.findByRole("button", { name: "Cuánto dura el video" });

    expect(trigger.textContent, `ERROR: abrir un guion cambió la selección. ${LENGTH_GUIDE}`).toBe(display);
  });

  it("asks for a new script without imposing a time when the duration is free", async () => {
    localStorage.setItem("preproduction_seconds", "0");
    mountAt("/preproduction#/all", reloop.baseUrl);
    await screen.findByRole("list", { name: "Tus guiones" });
    const idea = await screen.findByRole("textbox", { name: "Tu idea" });
    fireEvent.input(idea, { target: { value: "Cómo revisar una factura antes de pagarla" } });
    fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));

    await waitFor(() => expect(jobs.sent).toHaveLength(1));
    expect(jobs.sent[0]!.request, `ERROR: el pedido nuevo fijó un tiempo. ${REQUEST_GUIDE}`).toMatch(
      /^Armame un guion de duración libre con esta idea: Cómo revisar una factura antes de pagarla\n/,
    );
  });

  it("sends the request with the chosen length, takes the choices there and opens the new script when it is done", async () => {
    const router = mountAt("/preproduction#/all", reloop.baseUrl);
    const idea = await screen.findByRole("textbox", { name: "Tu idea" });

    fireEvent.input(idea, { target: { value: "Muy corta" } });
    fireEvent.keyDown(idea, { key: "Enter" });
    expect(await screen.findByText("Contá un poco más de la idea: con dos o tres frases alcanza.")).toBeTruthy();
    expect(jobs.sent).toEqual([]);

    // «Cuánto dura» opens right at its button, as a popover anchored to it (not a modal layer far from it): the page
    // stays usable around it, and the bar gets the focus
    const lengthButton = screen.getByRole("button", { name: "Cuánto dura el video" });
    fireEvent.click(lengthButton);
    const picker = await screen.findByRole("dialog", { name: "Cuánto dura el video" });
    expect(picker.getAttribute("data-slot")).toBe("popover-content");
    expect(picker.getAttribute("aria-modal")).toBeNull();
    expect([lengthButton.getAttribute("aria-expanded"), lengthButton.getAttribute("aria-controls")]).toEqual([
      "true",
      picker.id,
    ]);
    expect(screen.getByRole("textbox", { name: "Tu idea" })).toBeTruthy();
    // 30 s by default, one second per → (the bar is ReUI's slider: the keyboard moves it, as in the browser)
    const slider = within(picker).getByRole("slider", { name: "Cuántos segundos dura el video" });
    await waitFor(() => expect(document.activeElement).toBe(slider));
    for (let step = 0; step < 15; step++) fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(
      await within(picker).findByText("≈ 74–106 palabras a tu ritmo"),
      `ERROR: faltan las palabras para 45 s. ${RANGE_GUIDE}`,
    ).toBeTruthy();
    expect(lengthButton.textContent, `ERROR: falta el rango de 45 s. ${RANGE_GUIDE}`).toBe("37–53 s");
    // each mark under the bar sets its value with one tap, and the current one says so
    expect(within(picker).getByRole("button", { name: "45 segundos" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(picker).getByRole("button", { name: "60 segundos" }));
    await waitFor(() =>
      expect(lengthButton.textContent, `ERROR: falta el rango de 60 s. ${RANGE_GUIDE}`).toBe("50–70 s"),
    );
    expect(slider.getAttribute("aria-valuenow")).toBe("60");
    expect(
      within(picker).queryByText("≈ 100–140 palabras a tu ritmo"),
      `ERROR: faltan las palabras para 60 s. ${RANGE_GUIDE}`,
    ).toBeTruthy();
    expect(within(picker).getByRole("button", { name: "60 segundos" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(picker).getByRole("button", { name: "45 segundos" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(within(picker).getByRole("button", { name: "45 segundos" }));
    await waitFor(() =>
      expect(lengthButton.textContent, `ERROR: falta el rango de 45 s. ${RANGE_GUIDE}`).toBe("37–53 s"),
    );
    // Escape closes it and gives the focus back to its button
    fireEvent.keyDown(slider, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cuánto dura el video" })).toBeNull());
    expect(document.activeElement).toBe(lengthButton);
    expect(localStorage.getItem("preproduction_seconds")).toBe("45");

    fireEvent.input(idea, { target: { value: "Cómo grabo tres reels en una tarde con el celu" } });
    expect(localStorage.getItem("preproduction_idea")).toBe("Cómo grabo tres reels en una tarde con el celu");
    fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));

    const region = await screen.findByRole("region", { name: "Estado del pedido" });
    expect(
      shown,
      "ERROR: al mandar el pedido no se muestra su estado. POR QUÉ: en el celu queda fuera de la vista y parece que no pasó nada. CÓMO: revisá reveal en job-panel.tsx.",
    ).toEqual([region]);
    const status = within(region);
    expect(jobs.sent[0]!.request, `ERROR: falta el rango elegido. ${REQUEST_GUIDE}`).toMatch(
      /^Armame un guion de 37–53 s \(45 de referencia\) con esta idea: Cómo grabo tres reels en una tarde con el celu\n\n/,
    );
    expect((idea as HTMLTextAreaElement).value).toBe("");
    jobs.advance({ state: "waiting", message: "¿Para qué es? 1. Enseñar, la que recomiendo. 2. Vender." });
    expect(await status.findByText(/la que recomiendo/, {}, { timeout: 9000 })).toBeTruthy();
    fireEvent.change(status.getByRole("textbox", { name: "Tu respuesta" }), { target: { value: "La 1" } });
    fireEvent.click(status.getByRole("button", { name: "Responder y seguir" }));
    await waitFor(() => expect(jobs.sent[0]!.state).toBe("queued"));

    const newId = "20261129-100000";
    routes["GET /api/preproduction"] = {
      status: 200,
      body: {
        guiones: [
          {
            id: newId,
            titulo: "El guion nuevo",
            segundos: 45,
            estado: "por grabar",
            creado: 1,
          },
        ],
        ritmoPorDefecto: 2.7,
      },
    };
    routes[`GET /api/preproduction/scripts/${newId}`] = {
      status: 200,
      body: { ...SCRIPT, id: newId, titulo: "El guion nuevo", variantes: [], cierres_extra: [], segundos: 45 },
    };
    jobs.advance({ state: "completed", message: "Quedó el guion para grabar.", outputs: [`script:${newId}`] });

    expect(await screen.findByRole("heading", { level: 1, name: "El guion nuevo" }, { timeout: 9000 })).toBeTruthy();
    await waitFor(() => expect(router.state.location.hash).toBe(`/g/${newId}`));
  }, 25_000);

  it("when Reloop does not take the request, says so and keeps the idea in the box", async () => {
    routes["PUT /api/production/jobs/*"] = { status: 500, body: { error: "Se rompió el almacén" } };
    mountAt("/preproduction#/all", reloop.baseUrl);
    const idea = await screen.findByRole("textbox", { name: "Tu idea" });
    await screen.findByRole("list", { name: "Tus guiones" });
    fireEvent.input(idea, { target: { value: "Cómo grabo tres reels en una tarde con el celu" } });
    fireEvent.click(await screen.findByRole("button", { name: "Pedírselo a Faro" }));

    expect(await screen.findByText(/No se pudo mandar el pedido/)).toBeTruthy();
    expect((idea as HTMLTextAreaElement).value).toBe("Cómo grabo tres reels en una tarde con el celu");
  });

  it("dictates the idea: what is heard goes in the box and, at the end, asks to review it", async () => {
    const microphone = installFakeMicrophone();
    try {
      mountAt("/preproduction#/all", reloop.baseUrl);
      await waitFor(() =>
        expect((screen.getByRole("button", { name: "Dictar tu idea" }) as HTMLButtonElement).disabled).toBe(false),
      );

      fireEvent.click(screen.getByRole("button", { name: "Dictar tu idea" }));
      expect(await screen.findByText("Te escucho…")).toBeTruthy();
      // in the browser the live result and the click are separate tasks
      act(() => microphone.recognitions[0]!.hear("Cómo grabo tres reels en una tarde"));
      fireEvent.click(screen.getByRole("button", { name: "Terminar" }));

      const box = screen.getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement;
      await waitFor(() => expect(box.value).toBe("Cómo grabo tres reels en una tarde"));
      expect(await screen.findByText("Revisá la idea y mandala.")).toBeTruthy();
      expect(localStorage.getItem("preproduction_idea")).toBe("Cómo grabo tres reels en una tarde");
    } finally {
      microphone.uninstall();
    }
  });

  it("without a microphone says so and does not leave «tocá el cuadrado» behind", async () => {
    // jsdom has no navigator.mediaDevices: the same as a browser without a microphone
    mountAt("/preproduction#/all", reloop.baseUrl);
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Dictar tu idea" }) as HTMLButtonElement).disabled).toBe(false),
    );

    fireEvent.click(screen.getByRole("button", { name: "Dictar tu idea" }));

    expect(await screen.findByText(/micrófono/)).toBeTruthy();
    expect(screen.queryByText("Te escucho…")).toBeNull();
    expect(screen.getByRole("button", { name: "Dictar tu idea" })).toBeTruthy();
  });

  it("opens a script from its address with its hooks, lines, final question and how long it takes", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);

    expect(await screen.findByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" })).toBeTruthy();
    const script = screen.getByRole("list", { name: "Tu guion" });
    expect(within(script).getByText("G1 · Trial Reel")).toBeTruthy();
    await unfold("Otro gancho");
    expect(within(script).getByText("G2")).toBeTruthy();
    expect(within(script).getByRole("textbox", { name: "Gancho 2" })).toBeTruthy();
    expect(within(script).getByText("Primera línea del guion.")).toBeTruthy();
    expect(within(script).getByText("Cierre")).toBeTruthy();
    await unfold("Otro cierre");
    expect(within(script).getByText("¿Probaste editar así?")).toBeTruthy();
    expect(durationRows(), `ERROR: los tiempos de los dos ganchos no coinciden. ${TIMING_GUIDE}`).toStrictEqual([
      ["A tu ritmo", "Gancho", "Palabras", "Total"],
      ["G1", "1,5 s", "16", "0:08", "−17 s por debajo del rango"],
      ["G2", "2,5 s", "18", "0:09", "−16 s por debajo del rango"],
    ]);
    expect(
      screen.getByText("Rango del video 25–35 s"),
      `ERROR: falta la referencia del total. ${TIMING_GUIDE}`,
    ).toBeTruthy();
    await openSettings();
    expect(
      screen.getByRole("heading", { name: "Tu idea", level: 2 }),
      "ERROR: El resumen salta un nivel. POR QUÉ: dificulta navegar por encabezados. CÓMO: usá h2 bajo el título del guion.",
    ).toBeTruthy();
    expect(within(screen.getByRole("tabpanel", { name: "Resumen" })).getByText(/^Contar cómo edito/)).toBeTruthy();
  });

  it("estimates the single opening without inventing a target for a free script", async () => {
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 200,
      body: { ...SCRIPT, segundos: 0, variantes: [] },
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const script = await screen.findByRole("region", { name: "Guion abierto" });

    expect(
      within(script).queryByText("16 palabras · dura ≈ 0:08 a tu ritmo"),
      `ERROR: el resumen inventó una duración pedida. ${TIMING_GUIDE}`,
    ).toBeTruthy();
    expect(script.textContent, `ERROR: se mostró un desvío sin objetivo. ${TIMING_GUIDE}`).not.toMatch(
      /pediste|del rango|rango \d/,
    );
  });

  it("estimates the alternatives without a target or deviations for a free script", async () => {
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: { ...SCRIPT, segundos: 0 } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const script = await screen.findByRole("region", { name: "Guion abierto" });

    expect(durationRows()?.slice(1), `ERROR: el guion libre tiene desvíos. ${TIMING_GUIDE}`).toStrictEqual([
      ["G1", "1,5 s", "16", "0:08", ""],
      ["G2", "2,5 s", "18", "0:09", ""],
    ]);
    expect(script.textContent, `ERROR: apareció un objetivo ficticio. ${TIMING_GUIDE}`).not.toMatch(
      /pediste|Rango del video/,
    );
  });

  it("shows only the simple length for a single hook and an empty extra row", async () => {
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: { ...SCRIPT, variantes: [] } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await unfold("Sumar más ganchos");
    fireEvent.click(screen.getByRole("button", { name: "Gancho extra" }));

    expect(
      screen.queryByText("16 palabras · dura ≈ 0:08 a tu ritmo"),
      `ERROR: cambió el resumen de un guion con un gancho. ${TIMING_GUIDE}`,
    ).toBeTruthy();
    expect(screen.queryByText("Rango 25–35 s"), `ERROR: falta el rango de un solo gancho. ${RANGE_GUIDE}`).toBeTruthy();
    expect(screen.queryByText("−17 s"), `ERROR: falta la diferencia con el rango. ${TIMING_GUIDE}`).toBeTruthy();
    expect(durationRows(), `ERROR: se comparó un gancho vacío. ${TIMING_GUIDE}`).toBeNull();
  });

  it("compares the chosen hook and two alternatives without combining them, even before an edit saves", async () => {
    const script = {
      ...SCRIPT,
      ganchos: [{ dice: "¿Qué pasó? Mirá el detalle." }],
      variantes: [{ dice: "Mirá." }, { dice: "¿Te pasó también? Mirá cómo lo resolví paso a paso." }],
      partes: [
        { texto: "Revisá cada línea de la factura y compará el número de la primera página con el del mes pasado." },
      ],
      cierre: "¿Te sirvió?",
      segundos: 15,
    };
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: script };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const fold = await screen.findByRole("button", { name: "Otros 2 ganchos" });

    expect(durationRows(), `ERROR: el tiempo de alguna versión es incorrecto. ${TIMING_GUIDE}`).toStrictEqual([
      ["A tu ritmo", "Gancho", "Palabras", "Total"],
      ["G1", "2,5 s", "26", "0:13", ""],
      ["G2", "0,5 s", "22", "0:11", "−1 s por debajo del rango"],
      ["G3", "5 s", "31", "0:16", ""],
    ]);
    expect(screen.queryByText("Quedó corto"), `ERROR: una versión afecta el aviso general. ${TIMING_GUIDE}`).toBeNull();
    fireEvent.click(fold);
    const second = screen.getByRole("textbox", { name: "Gancho 2" });
    second.innerHTML =
      "¿Qué cambió? Ahora podés comparar cada importe y <em>revisar</em> el detalle en casa paso a paso.";
    fireEvent.input(second);

    expect(durationRows()?.[2], `ERROR: G2 no se actualizó al escribir. ${TIMING_GUIDE}`).toStrictEqual([
      "G2",
      "8 s",
      "37",
      "0:19",
      "+0,5 s por encima del rango",
    ]);
    expect(
      bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`),
      `ERROR: el cálculo disparó un guardado. ${TIMING_GUIDE}`,
    ).toStrictEqual([]);
    const body = screen.getByRole("textbox", { name: "Línea 1" });
    body.textContent = "Un ejemplo.";
    fireEvent.input(body);
    const closing = screen.getByRole("textbox", { name: "Cierre" });
    closing.textContent = "¿Lo probaste hoy?";
    fireEvent.input(closing);

    expect(
      durationRows()?.slice(1),
      `ERROR: no se actualizó el cuerpo o el cierre de todas las versiones. ${TIMING_GUIDE}`,
    ).toStrictEqual([
      ["G1", "2,5 s", "10", "0:05", "−7 s por debajo del rango"],
      ["G2", "8 s", "21", "0:11", "−1,5 s por debajo del rango"],
      ["G3", "5 s", "15", "0:08", "−4,5 s por debajo del rango"],
    ]);
  });

  it("keeps both directions visible when differences would round to zero", async () => {
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: SUMMARIES, ritmo: { valor: 2.3 } } };
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 200,
      body: {
        ...SCRIPT,
        ganchos: [{ dice: "Mirá." }],
        variantes: [{ dice: "Detalle. ".repeat(38) }],
        partes: [{ texto: "dato ".repeat(83) }],
        cierre: "Guardalo.",
        segundos: 45,
      },
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await screen.findByRole("region", { name: "Guion abierto" });

    expect(
      durationRows()?.slice(1),
      "ERROR: se perdió un desvío de menos de una décima. POR QUÉ: redondearía a cero. CÓMO: indicá el lado y el límite más cercano en script-durations.tsx.",
    ).toStrictEqual([
      ["G1", "0,4 s", "85", "<0:37", "↓ <0,1 s por debajo del rango"],
      ["G2", "16,5 s", "122", ">0:53", "↑ <0,1 s por encima del rango"],
    ]);
  });

  it("saves an edited line by itself, sending the version it had", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const line = await screen.findByText("Primera línea del guion.");

    editLine(line, "Primera línea <em>cambiada</em>.");

    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`)).toEqual([
        {
          gancho: "Esto <em>cambia</em> todo.",
          partes: ["Primera línea <em>cambiada</em>.", "Segunda línea. Con dos frases."],
          cierre: "¿Y vos cuánto tardás?",
          editado_base: 100,
        },
      ]),
    );
  });

  it("when Claude saved first, shows the current version instead of overwriting it", async () => {
    routes[`POST /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 409,
      body: { error: "El guion cambió mientras lo editabas", conflicto: true },
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const line = await screen.findByText("Primera línea del guion.");
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 200,
      body: { ...SCRIPT, partes: [{ texto: "Lo que escribió Claude." }], editado: 200 },
    };

    editLine(line, "Mi cambio.");

    expect(await screen.findByText(/Mientras editabas, el guion cambió/)).toBeTruthy();
    expect(await screen.findByText("Lo que escribió Claude.")).toBeTruthy();
  });

  const reviewFailure =
    "ERROR: La revisión perdió la marca. POR QUÉ: Cada frase tiene una opinión y un comentario propios. CÓMO: Revisá el guardado por versión en script-editor.tsx.";

  it("mantiene la vista rápida en la lista y reúne estado, tiempos e idea en el lateral del guion", async () => {
    const issue =
      "ERROR: Falta la vista rápida. POR QUÉ: La intención y el formato deben identificarse sin abrir ajustes. CÓMO: Revisá el resumen compartido y la decisión actual.";
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, intencion: "educar", forma: "antes_despues", estado: "en revisión" };
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: [{ ...draft, ganchos: 2 }] } };
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = { status: 200, body: { ...draft, intencion: "inspirar", editado: 101 } };
    const user = userWithClipboard();
    mountAt("/preproduction#/all", reloop.baseUrl);
    const list = within(await screen.findByRole("list", { name: "Tus guiones" }));
    expect(list.getByText("Enseñar"), `${issue}`).toBeTruthy();
    expect(list.getByText("Antes y después"), `${issue}`).toBeTruthy();
    await user.click(list.getByRole("button", { name: /Cómo edito un reel/ }));

    const summary = within(await screen.findByRole("complementary", { name: "Resumen del guion" }));
    await user.click(summary.getByRole("button", { name: "Detalles del guion" }));
    expect(summary.getByText("Enseñar"), `${issue}`).toBeTruthy();
    expect(summary.getByText("Antes y después"), `${issue}`).toBeTruthy();
    expect(summary.getByText(SCRIPT.idea), `${issue}`).toBeTruthy();
    expect(summary.getByText("En revisión"), `${issue}`).toBeTruthy();
    expect(summary.getByRole("table", { name: "Duración por versión" }), `${issue}`).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Tu guion" })).queryByText(SCRIPT.idea), `${issue}`).toBeNull();
    await openSettings();
    await user.click(screen.getByRole("button", { name: "Para qué es: Enseñar" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Inspirar" }));
    await user.click(screen.getByRole("tab", { name: "Resumen" }));
    const edited = within(await screen.findByRole("complementary", { name: "Resumen del guion" }));
    expect(edited.getByText("Inspirar"), `${issue}`).toBeTruthy();
    expect(edited.queryByText("Enseñar"), `${issue}`).toBeNull();
  });

  it("conserva el comentario en edición durante la actualización del guion", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    routes[`GET ${path}`] = { status: 200, body: { ...SCRIPT, estado: "en revisión" } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Comentar la línea 1" }));
    const field = screen.getByRole("textbox", { name: "Comentario sobre la línea 1" });
    fireEvent.change(field, { target: { value: "Mostrar el resultado." } });
    const before = listRequestsOf(reloop);
    routes[`GET ${path}`] = { status: 200, body: { ...SCRIPT, estado: "en revisión", editado: 201 } };
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(listRequestsOf(reloop), `${reviewFailure}`).toBeGreaterThan(before));
    expect(
      reloop.requests.filter((request) => request.path === path),
      `${reviewFailure}`,
    ).toHaveLength(1);
    expect(document.activeElement, `${reviewFailure}`).toBe(field);
  });

  it.each(["Escape", "Cancelar"])(
    "aplica al cerrar el comentario con %s la versión que llegó mientras tenía el foco",
    async (action) => {
      const path = `/api/preproduction/scripts/${OPEN_ID}`;
      const original = { ...SCRIPT, estado: "en revisión" };
      routes[`GET ${path}`] = { status: 200, body: original };
      mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
      const trigger = await screen.findByRole("button", { name: "Comentar la línea 1" });
      let release!: () => void;
      routes[`GET ${path}`] = async () => {
        await new Promise<void>((done) => {
          release = done;
        });
        return { status: 200, body: { ...original, titulo: "Actualizado desde otra pestaña", editado: 201 } };
      };
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() => expect(release, `${reviewFailure}`).toBeTypeOf("function"));
      fireEvent.click(trigger);
      const field = await screen.findByRole("textbox", { name: "Comentario sobre la línea 1" });
      release();
      await userWithClipboard().type(field, "Falta la demostración.");
      await waitFor(() => expect(document.activeElement, `${reviewFailure}`).toBe(field));
      if (action === "Escape") fireEvent.keyDown(field, { key: "Escape" });
      else {
        const cancel = screen.getByRole("button", { name: "Cancelar" });
        cancel.focus();
        fireEvent.click(cancel);
      }
      expect(
        await screen.findByRole("heading", { name: "Actualizado desde otra pestaña" }),
        `${reviewFailure}`,
      ).toBeTruthy();
      fireEvent.click(await screen.findByRole("button", { name: "Comentar la línea 1" }));
      expect(
        (await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Comentario sobre la línea 1" })).value,
        `${reviewFailure}`,
      ).toBe(action === "Escape" ? "Falta la demostración." : "");
    },
  );

  it("impide abrir el comentario de una frase hasta que se confirme su voto", async () => {
    const revised = {
      ...SCRIPT,
      estado: "en revisión",
      phraseReviews: { "body-1": { comment: "Falta el beneficio." } },
    };
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = { status: 200, body: revised };
    const pending = holdSaves(routes, revised);
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Me gusta la línea 1" }));
    await waitFor(() => expect(pending.releases, `${reviewFailure}`).toHaveLength(1));
    try {
      expect(
        screen.getByRole("button", { name: "Editar comentario sobre la línea 1" }).getAttribute("aria-disabled"),
        `${reviewFailure}`,
      ).toBe("true");
    } finally {
      pending.releases[0]!();
    }
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Editar comentario sobre la línea 1" }).getAttribute("aria-disabled"),
        `${reviewFailure}`,
      ).toBe("false"),
    );
  });

  it("permite consultar un comentario guardado sin conexión", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    routes[`GET ${path}`] = {
      status: 200,
      body: { ...SCRIPT, estado: "en revisión", phraseReviews: { "body-1": { comment: "Falta el beneficio." } } },
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const trigger = await screen.findByRole("button", { name: "Editar comentario sobre la línea 1" });
    routes["GET /api/preproduction"] = { status: 503, body: { error: "Sin conexión" } };
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Me gusta la línea 1" }).getAttribute("aria-disabled"),
        `${reviewFailure}`,
      ).toBe("true"),
    );
    fireEvent.click(trigger);
    const field = screen.queryByRole<HTMLTextAreaElement>("textbox", { name: "Comentario sobre la línea 1" });
    expect(field?.value, `${reviewFailure}`).toBe("Falta el beneficio.");
    expect(field?.readOnly, `${reviewFailure}`).toBe(true);
  });

  it("abre un comentario de revisión fuera del guion y solo descarta el borrador al cancelar", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    routes[`GET ${path}`] = { status: 200, body: { ...SCRIPT, estado: "en revisión" } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const trigger = await screen.findByRole("button", { name: "Comentar la línea 1" });
    const line = phraseOf("Línea 1").parentElement!;
    const label = "Comentario sobre la línea 1";
    const comment = () =>
      within(screen.getByRole("dialog", { name: label })).getByRole<HTMLTextAreaElement>("textbox", { name: label });
    fireEvent.click(trigger);
    expect(line.contains(comment()), `${reviewFailure}`).toBe(false);
    expect(document.activeElement, `${reviewFailure}`).toBe(comment());
    fireEvent.change(comment(), { target: { value: "Falta el resultado." } });
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded"), `${reviewFailure}`).toBe("false");
    fireEvent.click(trigger);
    expect(comment().value, `${reviewFailure}`).toBe("Falta el resultado.");
    fireEvent.keyDown(comment(), { key: "Escape" });
    await waitFor(() => expect(trigger.getAttribute("aria-expanded"), `${reviewFailure}`).toBe("false"));
    fireEvent.click(trigger);
    expect(comment().value, `${reviewFailure}`).toBe("Falta el resultado.");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(trigger);
    expect(comment().value, `${reviewFailure}`).toBe("");
    expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toStrictEqual([]);
  });

  it("no asocia el voto de revisión a la frase anterior si falló el autoguardado", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión" };
    routes[`GET ${path}`] = { status: 200, body: draft };
    const pending = holdSaves(routes, draft, true);
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    editLine(await screen.findByText("Primera línea del guion."), "Este es el resultado.");
    await waitFor(() => expect(pending.releases, `${reviewFailure}`).toHaveLength(1));
    routes[`POST ${path}`] = { status: 503, body: { error: "No se guardó la frase." } };
    fireEvent.click(screen.getByRole("button", { name: "Me gusta la línea 1" }));
    pending.releases[0]!();
    await screen.findByText(/Lo que escribiste sigue acá sin guardar/);
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toHaveLength(1);
    routes[`POST ${path}`] = (request) => {
      const sent = request.json as { phraseReview?: unknown };
      const body = { ...draft, partes: [{ texto: "Este es el resultado." }, SCRIPT.partes[1]] };
      return {
        status: 200,
        body: sent.phraseReview
          ? { ...body, editado: 102, phraseReviews: { "body-1": { vote: "up" } } }
          : { ...body, editado: 101 },
      };
    };
    fireEvent.click(retry);
    await waitFor(() => expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toHaveLength(3));
    expect(bodiesOf(reloop, "POST", path)[2], `${reviewFailure}`).toStrictEqual({
      phraseReview: { id: "body-1", vote: "up" },
      editado_base: 101,
    });
  });

  it("recuerda los filtros de grabación y marca como nuevo solo el guion reciente sin abrir", async () => {
    const list = [{ ...SUMMARIES[0], creado: Math.floor(Date.now() / 1000) }, SUMMARIES[1]];
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: list } };
    const issue =
      "ERROR: El filtro se perdió o vuelve a aparecer el mismo guion como nuevo. POR QUÉ: El teléfono y la compu comparten la lista. CÓMO: Conservá el filtro y recordá los guiones abiertos en este navegador.";
    mountAt("/preproduction#/all", reloop.baseUrl);
    expect(await screen.findByText("Nuevo"), `${issue}`).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "1 grabado" }));
    expect(screen.queryByText("Nuevo"), `${issue}`).toBeNull();
    cleanup();
    mountAt("/preproduction#/all", reloop.baseUrl);
    expect((await screen.findByRole("button", { name: "1 grabado" })).getAttribute("aria-pressed"), `${issue}`).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "1 por grabar" }));
    fireEvent.click(screen.getByText("Nuevo"));
    await screen.findByRole("button", { name: "Leer mientras grabo" });
    cleanup();
    mountAt("/preproduction#/all", reloop.baseUrl);
    await screen.findByRole("list", { name: "Tus guiones" });
    expect(screen.queryByText("Nuevo"), `${issue}`).toBeNull();
    expect(screen.queryByText("Un guion ya grabado"), `${issue}`).toBeNull();
  });
  it("actualiza la lista al tirar hacia abajo sin alterar lo escrito en un campo", async () => {
    const title = "Nuevo desde la computadora";
    const issue =
      "ERROR: El gesto de actualizar no trajo el guion. POR QUÉ: Se puede crear desde otra pantalla. CÓMO: Invalidá las consultas activas solo al tirar desde el inicio de la lista.";
    mountAt("/preproduction#/all", reloop.baseUrl);
    const list = await screen.findByRole("list", { name: "Tus guiones" });
    const requests = listRequestsOf(reloop);
    routes["GET /api/preproduction"] = {
      status: 200,
      body: { guiones: [...SUMMARIES, { ...SUMMARIES[0], id: SHOTS_ID, titulo: title }] },
    };

    const idea = screen.getByRole("textbox", { name: "Tu idea" });
    fireEvent.change(idea, { target: { value: "Trabajo en curso" } });
    pull(idea);
    expect(listRequestsOf(reloop), `${issue}`).toBe(requests);
    pull(list);
    expect(await screen.findByText(title), `${issue}`).toBeTruthy();
    expect(screen.getByDisplayValue("Trabajo en curso"), `${issue}`).toBeTruthy();
  });

  it("filtra los guiones en revisión sin contarlos como listos para grabar", async () => {
    const draft = { ...SUMMARIES[0], id: SHOTS_ID, titulo: "Para revisar", estado: "en revisión" };
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: [...SUMMARIES, draft] } };
    mountAt("/preproduction#/all", reloop.baseUrl);

    expect(await screen.findByText("1 por grabar"), `${reviewFailure}`).toBeTruthy();
    const filters = ["1 por grabar", "En revisión 1", "1 grabado"].map((name) => screen.getByRole("button", { name }));
    expect(
      filters.map((button) => button.querySelectorAll('svg[aria-hidden="true"]').length),
      "ERROR: Falta el ícono de un filtro de guiones. POR QUÉ: Debe acompañar el texto sin repetir el nombre al lector de pantalla. CÓMO: Mostrá un ícono decorativo por estado.",
    ).toEqual([1, 1, 1]);
    const onlyReviews = screen.getByRole("button", { name: "En revisión 1" });
    fireEvent.click(onlyReviews);
    expect(screen.queryByText("Un guion ya grabado"), `${reviewFailure}`).toBeNull();
    expect(screen.getByText("Para revisar"), `${reviewFailure}`).toBeTruthy();
    fireEvent.click(onlyReviews);
    expect(screen.getByText("Un guion ya grabado"), `${reviewFailure}`).toBeTruthy();
  });

  it("entra en revisión, marca una línea y vuelve a Por grabar sin exigir los demás votos", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    routes[`POST ${path}`] = (request) => {
      const sent = request.json as { estado?: string; phraseReview?: object };
      return {
        status: 200,
        body: {
          ...SCRIPT,
          estado: sent.estado ?? "en revisión",
          editado: 100 + bodiesOf(reloop, "POST", path).length,
          phraseReviews: sent.phraseReview ? { "body-1": { vote: "up" } } : {},
        },
      };
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await pickAction("Pasar a revisión");

    const button = await screen.findByRole("button", { name: "Me gusta la línea 1" });
    expect(screen.queryByRole("button", { name: "Ya lo grabé" }), `${reviewFailure}`).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute("aria-pressed"), `${reviewFailure}`).toBe("true"));
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", path)[1], `${reviewFailure}`).toStrictEqual({
        editado_base: 101,
        phraseReview: { id: "body-1", vote: "up" },
      }),
    );
    await unfold("Otro gancho");
    expect(screen.getByRole("button", { name: "No me gusta el gancho 2" }), `${reviewFailure}`).toBeTruthy();
    await unfold("Otro cierre");
    expect(screen.getByRole("button", { name: "Comentar el cierre 2" }), `${reviewFailure}`).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Listo para grabar" }));
    expect(await screen.findByRole("button", { name: "Leer mientras grabo" }), `${reviewFailure}`).toBeTruthy();
    expect(bodiesOf(reloop, "POST", path).at(-1), `${reviewFailure}`).toStrictEqual({
      estado: "por grabar",
      editado_base: 102,
    });
    expect(screen.queryByRole("button", { name: "Me gusta la línea 1" }), `${reviewFailure}`).toBeNull();
  });

  it("bloquea la aprobación de una frase vacía en revisión y enfoca la línea faltante", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión" };
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = { status: 200, body: { ...draft, editado: 101 } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const line = await screen.findByText("Primera línea del guion.");
    editLine(line, "");
    fireEvent.click(screen.getByRole("button", { name: "Listo para grabar" }));
    await screen.findByText(/Completá la línea 1 antes de aprobar/);
    expect(document.activeElement, `${reviewFailure}`).toBe(line);
    expect(
      bodiesOf(reloop, "POST", path).some((body) => body.estado),
      `${reviewFailure}`,
    ).toBe(false);
  });

  it("lleva el borrador del gancho a su nueva posición en revisión sin mezclar aperturas repetidas", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const duplicate = { dice: SCRIPT.ganchos[0]!.dice };
    const draft = { ...SCRIPT, estado: "en revisión", variantes: [...SCRIPT.variantes, duplicate] };
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = { status: 200, body: { ...draft, variantes: [duplicate], editado: 101 } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await unfold("Otros 2 ganchos");
    const opener = screen.getByRole("button", { name: "Comentar el gancho 3" });
    fireEvent.click(opener);
    fireEvent.change(screen.getByRole("textbox", { name: "Comentario sobre el gancho 3" }), {
      target: { value: "Cambiá solo esta alternativa." },
    });
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Quitar el gancho 2" }));
    await waitFor(() => expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toHaveLength(1));
    fireEvent.click(await screen.findByRole("button", { name: "Comentar el gancho 2" }));
    const comment = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Comentario sobre el gancho 2" });
    expect(comment.value, `${reviewFailure}`).toBe("Cambiá solo esta alternativa.");
    expect(screen.queryByRole("textbox", { name: "Comentario sobre el gancho" }), `${reviewFailure}`).toBeNull();
    fireEvent.keyDown(comment, { key: "Escape" });
  });

  it("conserva el borrador de un cierre en revisión cuando se elige como principal", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión" };
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = {
      status: 200,
      body: { ...draft, cierre: SCRIPT.cierres_extra[0], cierres_extra: [SCRIPT.cierre], editado: 101 },
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await unfold("Otro cierre");
    const button = screen.getByRole("button", { name: "Comentar el cierre 2" });
    fireEvent.click(button);
    const text = "Describir la demostración.";
    fireEvent.change(screen.getByRole("textbox", { name: "Comentario sobre el cierre 2" }), {
      target: { value: text },
    });
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Elegir" }));
    await screen.findByText("Cierre reordenado.");
    fireEvent.click(await screen.findByRole("button", { name: "Comentar el cierre" }));
    const comment = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Comentario sobre el cierre" });
    expect(comment.value, `${reviewFailure}`).toBe(text);
    expect(screen.queryByRole("textbox", { name: "Comentario sobre el cierre 2" }), `${reviewFailure}`).toBeNull();
    fireEvent.keyDown(comment, { key: "Escape" });
  });

  it("mantiene la revisión si el cambio de frase en curso falla antes de aprobar", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión" };
    routes[`GET ${path}`] = { status: 200, body: draft };
    const pending = holdSaves(routes, draft, true);
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    editLine(await screen.findByText("Primera línea del guion."), "Así llega la consulta.");
    await waitFor(() => expect(pending.releases, `${reviewFailure}`).toHaveLength(1));
    routes[`POST ${path}`] = { status: 200, body: { ...draft, estado: "por grabar", editado: 101 } };
    const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Listo para grabar" });
    fireEvent.click(approve);
    pending.releases[0]!();
    await screen.findByText(/Lo que escribiste sigue acá sin guardar/);
    await waitFor(() => expect(approve.disabled, `${reviewFailure}`).toBe(false));
    expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toHaveLength(1);
    expect(screen.getByText("Así llega la consulta."), `${reviewFailure}`).toBeTruthy();
  });

  it("al editar una frase en revisión deja de mostrar el voto y el comentario de su versión anterior", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const comment = "Me gusta esta comparación.";
    const draft = {
      ...SCRIPT,
      estado: "en revisión",
      phraseReviews: {
        "body-1": { vote: "up", comment },
        "body-2": { vote: "down" },
      },
    };
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = { status: 503, body: { error: "No se guardó la frase." } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Editar comentario sobre la línea 1" }));
    expect(screen.getByDisplayValue(comment), `${reviewFailure}`).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    editLine(screen.getByText("Primera línea del guion."), "Otra propuesta para el inicio.");
    expect(screen.queryByRole("button", { name: "Editar comentario sobre la línea 1" }), `${reviewFailure}`).toBeNull();
    await screen.findByText(/No se guardó la frase\./);
    expect(
      screen.getByRole("button", { name: "Me gusta la línea 1" }).getAttribute("aria-pressed"),
      `${reviewFailure}`,
    ).toBe("false");
    expect(
      screen.getByRole("button", { name: "No me gusta la línea 2" }).getAttribute("aria-pressed"),
      `${reviewFailure}`,
    ).toBe("true");
    expect(screen.queryByRole("button", { name: "Editar comentario sobre la línea 1" }), `${reviewFailure}`).toBeNull();
  });

  it("conserva el comentario largo en revisión hasta que entre en el límite, incluso al usar el teclado", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión" };
    routes[`GET ${path}`] = { status: 200, body: draft };
    const valid = "a".repeat(MAX_PHRASE_COMMENT_LENGTH);
    const oversized = valid + "b";
    routes[`POST ${path}`] = {
      status: 200,
      body: { ...draft, editado: 101, phraseReviews: { "hook-1": { comment: valid } } },
    };
    const user = userEvent.setup();
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Comentar el gancho" }));
    const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comentario sobre el gancho" });
    await user.paste(oversized);
    expect(input.value, `${reviewFailure}`).toBe(oversized);
    expect(screen.getByRole("alert").textContent, `${reviewFailure}`).toContain(
      `se admiten hasta ${MAX_PHRASE_COMMENT_LENGTH}`,
    );
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Guardar comentario" }).disabled,
      `${reviewFailure}`,
    ).toBe(true);
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toHaveLength(0);
    fireEvent.change(input, { target: { value: valid } });
    expect(screen.queryByRole("alert"), `${reviewFailure}`).toBeNull();
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    fireEvent.click(await screen.findByRole("button", { name: "Editar comentario sobre el gancho" }));
    expect(screen.getByDisplayValue(valid), `${reviewFailure}`).toBeTruthy();
    expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toStrictEqual([
      { editado_base: 100, phraseReview: { id: "hook-1", comment: valid } },
    ]);
  });

  it("retorna el foco al comentario después de guardarlo con el teclado", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión" };
    const comment = "Mejor el segundo ejemplo.";
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = {
      status: 200,
      body: { ...draft, editado: 101, phraseReviews: { "hook-1": { comment } } },
    };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Comentar el gancho" }));
    const input = screen.getByRole("textbox", { name: "Comentario sobre el gancho" });
    fireEvent.change(input, { target: { value: comment } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    const trigger = await screen.findByRole("button", { name: "Editar comentario sobre el gancho" });
    await waitFor(() => expect(document.activeElement, `${reviewFailure}`).toBe(trigger));
    expect(screen.queryByText(comment), `${reviewFailure}`).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByDisplayValue(comment), `${reviewFailure}`).toBeTruthy();
  });

  it("mantiene el comentario de revisión ante un error y permite reintentarlo sin perder el voto", async () => {
    const path = `/api/preproduction/scripts/${OPEN_ID}`;
    const draft = { ...SCRIPT, estado: "en revisión", phraseReviews: { "hook-1": { vote: "down" } } };
    const comment = "Arrancaría por el resultado.";
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = { status: 503, body: { error: "No se pudo guardar el comentario." } };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Comentar el gancho" }));
    const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comentario sobre el gancho" });
    fireEvent.change(input, { target: { value: comment } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar comentario" }));

    const retry = await screen.findByRole("button", { name: "Reintentar" });
    expect(input.value, `${reviewFailure}`).toBe(comment);
    routes[`POST ${path}`] = {
      status: 200,
      body: { ...draft, editado: 101, phraseReviews: { "hook-1": { vote: "down", comment } } },
    };
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Comentario sobre el gancho" }), `${reviewFailure}`).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Editar comentario sobre el gancho" }));
    expect(screen.getByDisplayValue(comment), `${reviewFailure}`).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "No me gusta el gancho" }).getAttribute("aria-pressed"),
      `${reviewFailure}`,
    ).toBe("true");
    expect(bodiesOf(reloop, "POST", path), `${reviewFailure}`).toStrictEqual(
      Array.from({ length: 2 }, () => ({ editado_base: 100, phraseReview: { id: "hook-1", comment } })),
    );
  });

  it("marks it as recorded and back, and the list follows", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const row = await screen.findByRole("group", { name: "Acciones del guion" });
    const issue =
      "ERROR: Hay acciones de más en Guiones. POR QUÉ: desplazan el texto. CÓMO: reservá dos acciones y el menú en ScriptActions.";
    expect(within(row).getAllByRole("button"), `${issue}`).toHaveLength(3);
    await pickAction("Ya lo grabé");

    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toEqual({
        estado: "grabado",
        editado_base: 100,
      }),
    );
    expect(await screen.findByRole("button", { name: "Crear variantes" }), `${issue}`).toBeTruthy();
    expect(within(row).getAllByRole("button"), `${issue}`).toHaveLength(3);
    fireEvent.keyDown(screen.getByRole("button", { name: "Más acciones" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Volver a Por grabar" }), `${issue}`).toBeTruthy();
    await waitFor(() =>
      expect(reloop.requests.filter((request) => request.path === "/api/preproduction").length).toBeGreaterThan(1),
    );
  });

  it("copies the script with its hooks numbered, the body once and the final question", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await pickAction("Copiar guion");

    await waitFor(() =>
      expect(copied).toEqual([
        [
          "GANCHO 1\n\nEsto cambia todo.",
          "GANCHO 2\n\nNadie te cuenta este truco.",
          "GUION (igual para los 2)\n\nPrimera línea del guion.\n\nSegunda línea.\n\nCon dos frases.",
          "¿Y vos cuánto tardás?",
        ].join("\n\n\n"),
      ]),
    );
    expect(await screen.findByText("Copiado: 2 ganchos + guion")).toBeTruthy();
  });

  it("removes an extra hook, adds one written by hand and picks another final question", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await unfold("Otro gancho");
    fireEvent.click(await screen.findByRole("button", { name: "Quitar el gancho 2" }));
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toEqual({
        variantes: [],
        editado_base: 100,
      }),
    );

    fireEvent.click(await screen.findByRole("button", { name: "Gancho extra" }));
    const newHook = await screen.findByRole("textbox", { name: "Gancho 2" });
    editLine(newHook, "Mi gancho nuevo");
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)?.["variantes"]).toEqual([
        { dice: "Mi gancho nuevo" },
      ]),
    );

    routes[`POST /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 200,
      body: { ...SCRIPT, cierre: SCRIPT.cierres_extra[0], cierres_extra: [SCRIPT.cierre], editado: 102 },
    };
    await unfold("Otro cierre");
    fireEvent.click(screen.getByRole("button", { name: "Elegir" }));
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toMatchObject({
        moveOption: { group: "closing", from: 1, to: 0 },
      }),
    );
    expect(await screen.findByText("Cierre reordenado.")).toBeTruthy();
    expect(durationRows()?.slice(1), `ERROR: no se contó el cierre elegido. ${TIMING_GUIDE}`).toStrictEqual([
      ["G1", "1,5 s", "15", "0:08", "−17,5 s por debajo del rango"],
      ["G2", "1,5 s", "15", "0:08", "−17,5 s por debajo del rango"],
    ]);
  });

  it("asks for another hook from the script, shows it when it is done and stays on the script", async () => {
    const router = mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await unfold("Otro gancho");
    fireEvent.click(screen.getByRole("button", { name: "Pedirle otro a Faro" }));

    expect(await screen.findByRole("region", { name: "Estado del pedido" })).toBeTruthy();
    expect(jobs.sent[0]).toMatchObject({
      kind: "script",
      resources: [`script:${OPEN_ID}`],
      request: "Escribí otro gancho para mi guion «Cómo edito un reel en 10 minutos».",
    });
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 200,
      body: { ...SCRIPT, editado: 300, titulo: "Con el gancho nuevo" },
    };
    jobs.advance({ state: "completed", message: "Sumé un gancho.", outputs: [`script:${OPEN_ID}`] });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Con el gancho nuevo" }, { timeout: 9000 }),
    ).toBeTruthy();
    expect(router.state.location.hash).toBe(`/g/${OPEN_ID}`);
    expect(screen.queryByRole("region", { name: "Estado del pedido" })).toBeNull();
  }, 15_000);

  it("asks for another version from the script and opens it when it is done", async () => {
    const router = mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await pickAction("Otra versión");
    await waitFor(() => expect(jobs.sent).toHaveLength(1));
    expect(jobs.sent[0]!.request, `ERROR: cambió el pedido de otra versión. ${REQUEST_GUIDE}`).toBe(
      "Escribí otra versión de mi guion «Cómo edito un reel en 10 minutos»: otro gancho, otro orden y otros ejemplos, con la misma idea.",
    );
    jobs.advance({ state: "completed", message: "Quedó otra versión.", outputs: [`script:${SHOTS_ID}`] });
    await waitFor(() => expect(router.state.location.hash).toBe(`/g/${SHOTS_ID}`), { timeout: 9000 });
  }, 15_000);

  it("a script that finishes while another one is open does not take the person away: the notice says it is ready", async () => {
    const router = mountAt("/preproduction#/all", reloop.baseUrl);
    const idea = await screen.findByRole("textbox", { name: "Tu idea" });
    const list = await screen.findByRole("list", { name: "Tus guiones" });
    fireEvent.input(idea, { target: { value: "Cómo grabo tres reels en una tarde con el celu" } });
    fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));
    await waitFor(() => expect(jobs.sent).toHaveLength(1));
    fireEvent.click(within(list).getByRole("button", { name: /^Cómo edito un reel/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Estado del pedido" })).toBeNull();

    jobs.advance({ state: "completed", message: "Quedó el guion nuevo.", outputs: [`script:${SHOTS_ID}`] });
    expect(await screen.findByText("Quedó el guion nuevo.", {}, { timeout: 9000 })).toBeTruthy();
    expect(router.state.location.hash).toBe(`/g/${OPEN_ID}`);
  }, 15_000);

  it("offers to open the script's project in Variantes de video when it has one", async () => {
    routes["GET /api/scale"] = { status: 200, body: [{ id: "proyecto1", nombre: "X", guion: OPEN_ID }] };
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);

    expect(await screen.findByRole("button", { name: /Abrir variantes/ })).toBeTruthy();
  });

  it("«Abrir variantes» goes to the script's project", async () => {
    routes["GET /api/scale"] = { status: 200, body: [{ id: "proyecto1", nombre: "X", guion: OPEN_ID }] };
    const router = mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);

    fireEvent.click(await screen.findByRole("button", { name: /Abrir variantes/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/scale"));
    expect(router.state.location.search).toEqual({ p: "proyecto1" });
  });

  it("«Crear variantes» creates the project with the script and goes to it", async () => {
    routes["POST /api/scale"] = {
      status: 200,
      body: { id: "como-edito-ab12", carpeta: "f0000001", crudosCarpeta: "c1" },
    };
    const router = mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);

    await pickAction("Crear variantes");
    const dialog = await screen.findByRole("dialog", { name: "Creá variantes de este guion" });
    expect(within(dialog).getByText("Primera línea del guion.", { exact: false })).toBeTruthy();
    expect((within(dialog).getByRole("textbox", { name: "Nombre del proyecto" }) as HTMLInputElement).value).toBe(
      "Cómo edito un reel en 10 minutos",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cargar la grabación después" }));

    await waitFor(() => expect(router.state.location.search).toEqual({ p: "como-edito-ab12", elegir: true }));
    expect(bodiesOf(reloop, "POST", "/api/scale")).toEqual([
      {
        nombre: "Cómo edito un reel en 10 minutos",
        grupo: "tus",
        desde: "guiones",
        guion: {
          id: OPEN_ID,
          titulo: "Cómo edito un reel en 10 minutos",
          lineas: [
            "Esto cambia todo.",
            "Primera línea del guion.",
            "Segunda línea. Con dos frases.",
            "¿Y vos cuánto tardás?",
          ],
          ganchos: ["Nadie te cuenta este truco."],
        },
        subiendo: false,
      },
    ]);
  });

  it("selects several scripts, deletes them and brings them back with «Deshacer»", async () => {
    routes["POST /api/preproduction/delete"] = { status: 200, body: { ok: true, borrados: 2, guiones: [] } };
    routes["POST /api/preproduction/restore"] = { status: 200, body: { ok: true, restaurados: 2, guiones: SUMMARIES } };
    mountAt("/preproduction#/all", reloop.baseUrl);
    const list = await screen.findByRole("list", { name: "Tus guiones" });

    const checks = within(list).getAllByRole("checkbox", { name: "Elegir este guion" });
    fireEvent.click(checks[0]!);
    fireEvent.click(checks[1]!);
    const bar = await screen.findByRole("toolbar", { name: "Guiones seleccionados" });
    expect(within(bar).getByText("2 guiones seleccionados")).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Ninguno" })).toBeTruthy();

    fireEvent.click(within(bar).getByRole("button", { name: "Borrar" }));
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", "/api/preproduction/delete")).toEqual([{ ids: [OPEN_ID, RECORDED_ID] }]),
    );
    expect(await screen.findByText("Borraste 2 guiones. Se eliminan del todo en 7 días.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("list", { name: "Tus guiones" })).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", "/api/preproduction/restore")).toEqual([{ ids: [OPEN_ID, RECORDED_ID] }]),
    );
    expect(await screen.findByText("Volvieron 2 guiones.")).toBeTruthy();
    expect(await screen.findByRole("list", { name: "Tus guiones" })).toBeTruthy();
  });

  it("deletes one script from its trash button in the list", async () => {
    routes["POST /api/preproduction/delete"] = {
      status: 200,
      body: { ok: true, borrados: 1, guiones: [SUMMARIES[1]] },
    };
    mountAt("/preproduction#/all", reloop.baseUrl);
    const list = await screen.findByRole("list", { name: "Tus guiones" });

    fireEvent.click(within(list).getAllByRole("button", { name: "Borrar este guion" })[0]!);

    expect(await screen.findByText("Borraste el guion. Se elimina del todo en 7 días.")).toBeTruthy();
    expect(bodiesOf(reloop, "POST", "/api/preproduction/delete")).toEqual([{ ids: [OPEN_ID] }]);
    await waitFor(() => expect(screen.queryByText("Cómo edito un reel en 10 minutos")).toBeNull());
  });

  it("says which script could not be opened", async () => {
    mountAt("/preproduction#/g/20261101-000000", reloop.baseUrl);

    expect(await screen.findByText(/No se pudo abrir el guion/)).toBeTruthy();
    expect(screen.getByText(/Ruta desconocida/)).toBeTruthy();
  });

  it("follows the address to another script, and says so if it cannot open it", async () => {
    const router = mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" });

    await router.navigate({ to: "/preproduction", hash: "/g/20261101-000000" });

    expect(await screen.findByText(/No se pudo abrir el guion/)).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" })).toBeNull();
  });

  it("frena la lectura si otra pantalla devuelve el guion a revisión", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const start = await screen.findByRole("button", { name: "Leer mientras grabo" });
    routes[`GET /api/preproduction/scripts/${OPEN_ID}`] = {
      status: 200,
      body: { ...SCRIPT, estado: "en revisión", editado: 101 },
    };
    fireEvent.click(start);
    await screen.findByRole("button", { name: "Listo para grabar" });
    expect(
      screen.queryByRole("dialog", { name: "Leer mientras grabo" }),
      "ERROR: Se abrió una versión en revisión. POR QUÉ: Falta aprobarla. CÓMO: Volvé a verificar el estado al iniciar la lectura.",
    ).toBeNull();
  });

  it("verifica el guion después de pedir la lectura aunque haya una actualización en curso", async () => {
    const issue =
      "ERROR: El lector reutilizó una consulta anterior. POR QUÉ: El guion volvió a revisión después de iniciarla. CÓMO: Pedí una versión nueva al tocar Leer mientras grabo.";
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const start = await screen.findByRole("button", { name: "Leer mientras grabo" });
    const path = `GET /api/preproduction/scripts/${OPEN_ID}`;
    let refreshing = false;
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    routes[path] = async () => {
      refreshing = true;
      await waiting;
      return { status: 200, body: SCRIPT };
    };
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() => expect(refreshing, `${issue}`).toBe(true));
      routes[path] = { status: 200, body: { ...SCRIPT, estado: "en revisión", editado: 101 } };
      fireEvent.click(start);
      await screen.findByRole("button", { name: "Listo para grabar" });
    } finally {
      release();
    }
    expect(screen.queryByRole("dialog", { name: "Leer mientras grabo" }), `${issue}`).toBeNull();
  });

  it("no empieza a leer sin comprobar la versión del guion y deja reintentar", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    const start = await screen.findByRole("button", { name: "Leer mientras grabo" });
    const path = `GET /api/preproduction/scripts/${OPEN_ID}`;
    routes[path] = { status: 503, body: { error: "Sin conexión" } };
    fireEvent.click(start);
    await screen.findByText(/No se pudo verificar el guion/);
    expect(
      screen.queryByRole("dialog", { name: "Leer mientras grabo" }),
      "ERROR: La lectura usó un guion desactualizado. POR QUÉ: No se pudo leer el estado. CÓMO: Mantené el editor hasta que se recupere la conexión.",
    ).toBeNull();
    routes[path] = { status: 200, body: SCRIPT };
    fireEvent.click(start);
    await screen.findByRole("dialog", { name: "Leer mientras grabo" });
  });

  it("permite leer con desplazamiento automático sin micrófono y ajustar el ritmo", async () => {
    const issue =
      "ERROR: El teleprónter no muestra el guion completo. POR QUÉ: En el celular se necesita leer sin micrófono ni teclado. CÓMO: Abrí el texto automático desde el lector y verificá sus controles.";
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Leer mientras grabo" }));
    const startScroll = await screen.findByRole("button", { name: "Desplazamiento automático" });
    fireEvent.click(startScroll);
    const reader = within(await screen.findByRole("dialog", { name: "Leer mientras grabo" }));
    const phrases = reader.getByRole("button", { name: "Por frases" });
    const done = reader.getByRole("button", { name: "Listo" });
    expect(
      [startScroll, phrases, done].map((button) => button.querySelectorAll('svg[aria-hidden="true"]').length),
      "ERROR: Falta un ícono del lector. POR QUÉ: Los controles de lectura necesitan una referencia visual sin duplicar su nombre accesible. CÓMO: Agregá un ícono decorativo al lado de cada etiqueta.",
    ).toEqual([1, 1, 1]);
    expect(reader.getByText("Nadie te cuenta este truco."), `${issue}`).toBeTruthy();
    expect(reader.getByText("Primera línea del guion."), `${issue}`).toBeTruthy();
    expect(reader.getByText("¿Y vos cuánto tardás?"), `${issue}`).toBeTruthy();
    fireEvent.click(reader.getByRole("button", { name: "Más rápido" }));
    expect(await screen.findByText("Más rápido"), `${issue}`).toBeTruthy();
    fireEvent.click(done);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Leer mientras grabo" }), `${issue}`).toBeNull());
  });

  it("reads the script while recording: the steps, each sentence, and the end", async () => {
    localStorage.setItem("reading_tutorial_seen", "visto");
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Leer mientras grabo" }));

    const reader = await screen.findByRole("dialog", { name: "Leer mientras grabo" });
    expect(within(reader).getByText("Reloop te va diciendo el guion")).toBeTruthy();
    fireEvent.click(within(reader).getByRole("button", { name: "Ver cómo funciona" }));
    expect(await within(reader).findByText(/Poné la compu al costado de la cámara/)).toBeTruthy();
    fireEvent.click(within(reader).getByRole("button", { name: "Siguiente" }));
    fireEvent.click(within(reader).getByRole("button", { name: "Siguiente" }));
    fireEvent.click(within(reader).getByRole("button", { name: "Siguiente" }));
    fireEvent.click(await within(reader).findByRole("button", { name: "Empezar" }));

    expect(await within(reader).findByText("Gancho 1 de 2")).toBeTruthy();
    expect(within(reader).getByText("Decila y pasá con →")).toBeTruthy();
    fireEvent.click(within(reader).getByRole("button", { name: "Siguiente →" }));
    expect(await within(reader).findByText("Gancho 2 de 2")).toBeTruthy();
    // 2 hooks + 3 sentences of the body + the final question
    for (let step = 0; step < 5; step++) fireEvent.click(within(reader).getByRole("button", { name: "Siguiente →" }));
    expect(await within(reader).findByText("¡Listo, terminaste!")).toBeTruthy();

    fireEvent.click(within(reader).getByRole("button", { name: "Marcar como grabado" }));
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${OPEN_ID}`).at(-1)).toMatchObject({
        estado: "grabado",
      }),
    );
    fireEvent.click(await within(reader).findByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Leer mientras grabo" })).toBeNull());
  });

  it("each phrase with shots has one camera next to it, however many shots it has; without shots, nothing", async () => {
    mountAt(`/preproduction#/g/${OPEN_ID}`, reloop.baseUrl);
    await screen.findByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" });
    expect(screen.queryAllByRole("button", { name: /^Ver cómo grabar/ })).toEqual([]);
    expect(screen.queryByRole("button", { name: "Ver movimiento de cámara" })).toBeNull();
    cleanup();

    mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
    const script = await screen.findByRole("list", { name: "Tu guion" });
    await unfold("Otro gancho");
    const cameras = within(script)
      .getAllByRole("button", { name: /^Ver cómo grabar/ })
      .map((button) => button.getAttribute("aria-label"));
    expect(cameras).toEqual([CAMERAS.hook, CAMERAS.extraHook, CAMERAS.line2, CAMERAS.closing]);
    // each one next to its phrase, only the camera: the detail is in the viewer
    expect(within(phraseOf("Gancho")).getByRole("button", { name: CAMERAS.hook }).textContent).toBe("");
    expect(within(phraseOf("Línea 2")).getByRole("button", { name: CAMERAS.line2 }).textContent).toBe("");
    expect(within(phraseOf("Gancho 2")).getByRole("button", { name: CAMERAS.extraHook })).toBeTruthy();
    expect(within(phraseOf("Pregunta final")).getByRole("button", { name: CAMERAS.closing })).toBeTruthy();
    expect(within(script).queryByText(/plano medio|sillón/i)).toBeNull();
    // the line without shots has none, and the button at the end of the script is gone
    expect(within(phraseOf("Línea 1")).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ver movimiento de cámara" })).toBeNull();
  });

  it("tapping a phrase to edit it does not open the camera viewer", async () => {
    mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
    const line = await screen.findByRole("textbox", { name: "Línea 2" });
    fireEvent.click(line);
    line.focus();
    expect(document.activeElement).toBe(line);
    expect(screen.queryByRole("dialog", { name: "Movimiento de cámara" })).toBeNull();
  });

  it("editing a line or an extra hook keeps their shots: the extra hooks go back with theirs", async () => {
    mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
    await unfold("Otro gancho");
    editLine(await screen.findByRole("textbox", { name: "Gancho 2" }), "Nadie te cuenta <em>este</em> truco.");
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${SHOTS_ID}`).at(-1)?.["variantes"]).toEqual([
        { dice: "Nadie te cuenta <em>este</em> truco.", tomas: [{ plano: "primer_plano", movimiento: "en_mano" }] },
      ]),
    );
    // the hook and the lines go as their texts: the server changes only the text and keeps their shots
    editLine(screen.getByRole("textbox", { name: "Línea 2" }), "Segunda línea cambiada.");
    await waitFor(() =>
      expect(bodiesOf(reloop, "POST", `/api/preproduction/scripts/${SHOTS_ID}`).at(-1)).toMatchObject({
        partes: ["Primera línea del guion.", "Segunda línea cambiada."],
      }),
    );
  });

  it("the camera viewer without WebGL says so and still tells how to record each shot, with the keyboard", async () => {
    // jsdom has no WebGL: like a browser without it, the viewer shows the instructions without the 3D
    mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: CAMERAS.hook }));

    const viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
    expect(within(viewer).getByText(/Este navegador no puede mostrar la simulación en 3D/)).toBeTruthy();
    expect(within(viewer).getByText("Gancho · toma 1 de 3")).toBeTruthy();
    expect(
      within(viewer).getByText(
        "Entrá caminando hacia la cámara desde unos 3 pasos y frená en plano medio. El celu queda quieto en el trípode.",
      ),
    ).toBeTruthy();
    expect(within(viewer).getByText("Esto cambia todo").tagName).toBe("MARK");
    expect(within(viewer).getByText("Toma 1 de 6")).toBeTruthy();

    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    expect(await within(viewer).findByText("Gancho · toma 2 de 3")).toBeTruthy();
    expect(within(viewer).getByText(/el acercamiento lo hacés en la edición, sin mover el celu/)).toBeTruthy();
    fireEvent.click(within(viewer).getByRole("button", { name: "Toma anterior" }));
    expect(await within(viewer).findByText("Gancho · toma 1 de 3")).toBeTruthy();

    // it starts playing (no reduced motion here); the space bar pauses and plays
    expect(within(viewer).getByRole("button", { name: "Pausar" })).toBeTruthy();
    fireEvent.keyDown(viewer, { key: " " });
    expect(await within(viewer).findByRole("button", { name: "Reproducir" })).toBeTruthy();

    fireEvent.keyDown(viewer, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Movimiento de cámara" })).toBeNull());
  });

  it("the button next to a phrase opens the viewer on that phrase's first shot, not on the first of the script", async () => {
    const motion = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({ ...motion(query), matches: query.includes("prefers-reduced-motion") }) as MediaQueryList;
    try {
      mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
      fireEvent.click(await screen.findByRole("button", { name: CAMERAS.line2 }));
      let viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
      expect(within(viewer).getByText("Línea 2")).toBeTruthy();
      expect(within(viewer).getByText("Toma 5 de 6")).toBeTruthy();
      expect(within(viewer).getByText(/Sentado/)).toBeTruthy();
      expect(within(viewer).getByText("Sillón")).toBeTruthy();
      expect(within(viewer).getByRole("button", { name: "Reproducir" })).toBeTruthy();
      // from there, the other shots as always
      fireEvent.keyDown(viewer, { key: "ArrowRight" });
      expect(await within(viewer).findByText("Toma 6 de 6")).toBeTruthy();
      fireEvent.keyDown(viewer, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Movimiento de cámara" })).toBeNull());

      // a phrase with several shots: it opens on its first one and the others are reached from there
      fireEvent.click(screen.getByRole("button", { name: CAMERAS.hook }));
      viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
      expect(within(viewer).getByText("Gancho · toma 1 de 3")).toBeTruthy();
      fireEvent.click(within(viewer).getByRole("button", { name: "Toma siguiente" }));
      expect(await within(viewer).findByText("Gancho · toma 2 de 3")).toBeTruthy();
      expect(within(viewer).getByText("Toma 2 de 6")).toBeTruthy();
      fireEvent.keyDown(viewer, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Movimiento de cámara" })).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: CAMERAS.closing }));
      viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
      expect(within(viewer).getByText("Toma 6 de 6")).toBeTruthy();
    } finally {
      window.matchMedia = motion;
    }
  });

  it("the viewer's bar moves through the shot like a video's: the time shown changes, the shot does not", async () => {
    const motion = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({ ...motion(query), matches: query.includes("prefers-reduced-motion") }) as MediaQueryList;
    try {
      mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
      fireEvent.click(await screen.findByRole("button", { name: CAMERAS.line2 }));
      const viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
      const bar = within(viewer).getByRole("slider", { name: "Momento de la toma" });
      expect(bar.getAttribute("aria-valuetext")).toMatch(/^0,0 de \d+,\d s$/);
      const seconds = bar.getAttribute("aria-valuetext")!.split(" de ")[1] ?? "";

      bar.focus();
      for (let press = 0; press < 4; press++) fireEvent.keyDown(bar, { key: "ArrowRight" });
      await waitFor(() => expect(bar.getAttribute("aria-valuetext")).toBe(`1,0 de ${seconds}`));
      // the arrows on the bar move the time: the shot is the same, and paused it stays paused
      expect(within(viewer).getByText("Toma 5 de 6")).toBeTruthy();
      expect(within(viewer).getByRole("button", { name: "Reproducir" })).toBeTruthy();
      fireEvent.keyDown(bar, { key: "End" });
      await waitFor(() =>
        expect(bar.getAttribute("aria-valuetext")).toBe(`${seconds.replace(" s", "")} de ${seconds}`),
      );
      fireEvent.keyDown(bar, { key: "Home" });
      await waitFor(() => expect(bar.getAttribute("aria-valuetext")).toBe(`0,0 de ${seconds}`));
      expect(within(viewer).getByText("Toma 5 de 6")).toBeTruthy();
      // next to the bar, like a video's: the second it is in over the whole of what it shows (the bar says it to the
      // screen reader, so this one is only for the eyes)
      const total = Math.round(Number(seconds.replace(" s", "").replace(",", ".")));
      const counter = within(viewer).getByText(`0 / ${total} s`);
      expect(counter.closest("[aria-hidden='true']")).toBeTruthy();
      for (let press = 0; press < 8; press++) fireEvent.keyDown(bar, { key: "ArrowRight" });
      await waitFor(() => expect(counter.textContent).toBe(`2 / ${total} s`));
      fireEvent.keyDown(bar, { key: "End" });
      await waitFor(() => expect(counter.textContent).toBe(`${total} / ${total} s`));
      fireEvent.keyDown(bar, { key: "Home" });
      await waitFor(() => expect(counter.textContent).toBe(`0 / ${total} s`));
      // the space bar on it still plays, as everywhere in the viewer
      fireEvent.keyDown(bar, { key: " " });
      expect(await within(viewer).findByRole("button", { name: "Pausar" })).toBeTruthy();
    } finally {
      window.matchMedia = motion;
    }
  });

  it("a whip goes in slow motion: the viewer says so while it plays slowly, and only then", async () => {
    const motion = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({ ...motion(query), matches: query.includes("prefers-reduced-motion") }) as MediaQueryList;
    try {
      mountAt(`/preproduction#/g/${WHIP_ID}`, reloop.baseUrl);
      fireEvent.click(await screen.findByRole("button", { name: "Ver cómo grabar la línea 1: 1 toma" }));
      const viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
      expect(within(viewer).queryByText(SLOW_MOTION_NOTICE)).toBeNull();
      const bar = within(viewer).getByRole("slider", { name: "Momento de la toma" });
      // the whip is at the end of the shot: there, the viewer goes slowly and says why
      bar.focus();
      fireEvent.keyDown(bar, { key: "End" });
      expect(await within(viewer).findByText(SLOW_MOTION_NOTICE)).toBeTruthy();
      expect(bar.getAttribute("aria-valuetext")).toMatch(/en cámara lenta$/);
      fireEvent.keyDown(bar, { key: "Home" });
      await waitFor(() => expect(within(viewer).queryByText(SLOW_MOTION_NOTICE)).toBeNull());
    } finally {
      window.matchMedia = motion;
    }
  });

  it("when the mannequin's model does not load, the viewer says so, logs why and still tells how to record each shot", async () => {
    const restoreWebGL = pretendWebGL();
    // the page's own origin is Reloop's (here the fake one), where the viewer asks for the model: it answers 404, like a
    // Reloop compiled without it
    const startUrl = window.location.href;
    pageDom().reconfigure({ url: `${reloop.baseUrl}/preproduction` });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      mountAt(`/preproduction#/g/${SHOTS_ID}`, reloop.baseUrl);
      fireEvent.click(await screen.findByRole("button", { name: CAMERAS.hook }));

      const viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
      expect(await within(viewer).findByText("No se pudo cargar el maniquí de la simulación en 3D.")).toBeTruthy();
      expect(within(viewer).getByText(/Reloop respondió 404 al pedir el maniquí\./)).toBeTruthy();
      expect(within(viewer).queryByText(/le falta WebGL/)).toBeNull();
      expect(within(viewer).getByText("Gancho · toma 1 de 3")).toBeTruthy();
      expect(reloop.requests.map((request) => `${request.method} ${request.path}`)).toContain(
        "GET /models/mannequin.glb",
      );
      expect(errors).toHaveBeenCalledWith(
        expect.stringMatching(/^camera-viewer:start .*GET http:\/\/127\.0\.0\.1:\d+\/models\/mannequin\.glb → 404/),
        expect.any(Error),
      );
    } finally {
      errors.mockRestore();
      pageDom().reconfigure({ url: startUrl });
      restoreWebGL();
    }
  });

  it("when Reloop goes off with the page open, says so and keeps the list it had", async () => {
    const goingOff = await startFakeReloop(baseRoutes());
    mountAt("/preproduction#/all", goingOff.baseUrl);
    await screen.findByRole("list", { name: "Tus guiones" });
    await goingOff.stop();

    document.dispatchEvent(new Event("visibilitychange"));

    expect(await screen.findByText(/Reloop está apagado\./)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Tus guiones" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Dictar tu idea" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("with Reloop off says so, disables what needs it and connects again by itself", async () => {
    mountAt("/preproduction#/all", await closedReloopUrl());

    expect(await screen.findByText(/Reloop está apagado\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Dictar tu idea" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Contá tu idea abajo")).toBeNull();
  });
});
