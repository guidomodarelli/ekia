/**
 * «Historias para acompañarlo» in the tabs of a script (`/preproduction#/g/<id>`), mounted for real in jsdom against a server
 * that answers like Reloop's `/api/stories`: the stories whose `scriptId` is the script (the script keeps nothing), each
 * with its group, kind, status and screens (what is seen, the text with «Copiar texto», the sticker, the file), the link to
 * edit it on Historias, creating one already linked, asking Claude for them, and the three states of the list: loading,
 * the error with its retry (never shown as empty) and empty. No mocks.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Frame, Story } from "../../web/src/app/api/queries/stories.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { notify } from "../../web/src/ui/toaster.tsx";
import { startFakeReloop, type FakeAnswer, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";
import { createFakeJobs, type FakeJobs } from "./production/fake-jobs.ts";

const SCRIPT_ID = "20261208-100000";
const OTHER_STORY_ID = "bbbbbbbbbbbb";
const STORY_ID = "aaaaaaaaaaaa";
const PHOTO_ID = "a".repeat(32);
const VIDEO_ID = "b".repeat(32);
const SECTION = "Historias para acompañarlo";
const LONG_TEXT =
  "Un texto larguísimo que tiene que leerse completo aunque la pantalla sea angosta: lo que contás de tu día, lo que " +
  "te preguntan siempre y lo que nadie te dijo que iba a pasar cuando empezaste con todo esto hace un tiempo.";

const SCRIPT = {
  id: SCRIPT_ID,
  titulo: "Cómo edito un reel",
  idea: "Idea",
  ganchos: [{ dice: "Primer gancho del guion." }],
  elegido: 0,
  variantes: [],
  partes: [{ texto: "Una línea." }],
  cierre: "¿Y vos?",
  segundos: 30,
  estado: "por grabar",
  editado: 100,
};

const frame = (id: string, extra: Partial<Frame> = {}): Frame => ({
  id,
  visual: "",
  text: "",
  sticker: { type: "none", prompt: "", options: [] },
  media: null,
  ...extra,
});

const story = (id: string, title: string, extra: Partial<Story> = {}): Story => ({
  id,
  title,
  purpose: "brand",
  kind: "behind_scenes",
  status: "idea",
  why: "",
  scriptId: SCRIPT_ID,
  frames: [frame("fr0000000001", { visual: "Una pantalla" })],
  feedback: { replies: null, note: "" },
  createdAt: "2026-12-03T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
  publishedAt: "",
  ...extra,
});

const TALLER = story(STORY_ID, "Mi día en el taller", {
  status: "ready",
  frames: [
    frame("fr0000000001", { visual: "Foto del taller", text: "Hoy arrancamos temprano\nCon café" }),
    frame("fr0000000002", {
      visual: LONG_TEXT,
      sticker: { type: "poll", prompt: "¿Y vos?", options: ["Té", "Café"] },
      media: { id: PHOTO_ID, name: "foto.png", type: "image/png", bytes: 2048 },
    }),
    frame("fr0000000003", {
      text: "El final",
      media: { id: VIDEO_ID, name: "video.mp4", type: "video/mp4", bytes: 4 * 1024 * 1024 },
    }),
  ],
});

let reloop: FakeReloop;
let copied: string[] = [];
let jobs: FakeJobs;
let storiesAnswer: (request: FakeRequest) => FakeAnswer | Promise<FakeAnswer>;

function openScript(): ReturnType<typeof createAppRouter> {
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [`/preproduction#/g/${SCRIPT_ID}`] }),
  });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
  return router;
}

function newUser() {
  const user = userEvent.setup();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  return user;
}

/** An answer the test settles when it wants (what the page does while the list is still on its way). */
function heldAnswer(): { promise: Promise<FakeAnswer>; resolve: (answer: FakeAnswer) => void } {
  let resolve!: (answer: FakeAnswer) => void;
  const promise = new Promise<FakeAnswer>((settle) => void (resolve = settle));
  return { promise, resolve };
}

const storiesTab = () => screen.findByRole("tab", { name: /^Historias/ });
/** The stories after selecting their tab. */
async function sectionOf(): Promise<HTMLElement> {
  fireEvent.mouseDown(await storiesTab(), { button: 0 });
  return await screen.findByRole("region", { name: SECTION });
}
/** Shows the screens of the story. */
async function unfoldScreens(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: "Ver las pantallas de «Mi día en el taller»" }));
}
const storiesRequestsOf = () =>
  reloop.requests.filter((request) => request.method === "GET" && request.path.startsWith("/api/stories"));

describe("Historias para acompañarlo", () => {
  beforeAll(async () => {
    reloop = await startFakeReloop({});
  });
  beforeEach(() => {
    for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
    storiesAnswer = () => ({ status: 200, body: { stories: [TALLER] } });
    Object.assign(reloop.routes, {
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/folders": { status: 200, body: [] },
      "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
      "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
      "GET /api/scale": { status: 200, body: [] },
      "GET /api/preproduction": { status: 200, body: { guiones: [], ritmo: { valor: 2 }, ritmoPorDefecto: 2.7 } },
      [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: { status: 200, body: SCRIPT },
      "GET /api/stories": (request: FakeRequest) => storiesAnswer(request),
    });
    jobs = createFakeJobs();
    jobs.install(reloop.routes);
    reloop.requests.length = 0;
    copied = [];
    localStorage.clear();
    localStorage.setItem("auth_token", "local");
  });
  afterEach(() => {
    act(() => notify.clear());
    cleanup();
  });
  afterAll(async () => {
    await reloop.stop();
  });

  it("asks only for the stories of this script", async () => {
    openScript();
    await sectionOf();
    await screen.findByText("Mi día en el taller");

    expect(
      storiesRequestsOf().map((request) => request.path),
      "ERROR: la sección pidió historias que no son del guion. POR QUÉ: el guion no guarda nada, el vínculo es el scriptId de cada historia. CÓMO: usá storiesOfScriptQuery (api/queries/stories.ts).",
    ).toEqual([`/api/stories?scriptId=${SCRIPT_ID}`]);
  });

  describe("on the script they are the last tab", () => {
    it("the last one, with how many there are, and nothing of them until it is opened", async () => {
      openScript();
      expect(
        (await screen.findByRole("tab", { name: /^Historias\s*1$/ })).textContent,
        "ERROR: Falta la cantidad de historias. POR QUÉ: se consulta antes de entrar a la pestaña. CÓMO: mostrá el recuento de la lista del guion.",
      ).toBe("Historias1");
      const tabs = within(screen.getByRole("tablist", { name: "Partes del guion" })).getAllByRole("tab");
      expect(
        tabs.at(-1),
        "ERROR: Cambió el orden de las historias. POR QUÉ: complementan el guion. CÓMO: dejá Historias como última pestaña.",
      ).toBe(await storiesTab());
      expect(screen.queryByText("Mi día en el taller")).toBeNull();
      await within(await sectionOf()).findByText("Mi día en el taller");
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(
        storiesRequestsOf(),
        "ERROR: abrir el panel volvió a pedir las historias que el guion ya había traído. POR QUÉ: hay dos lecturas de lo mismo y pueden mostrar cosas distintas. CÓMO: script-editor.tsx las lee y se las pasa a ScriptStoriesSection.",
      ).toHaveLength(1);
    });

    it("a list that takes long or fails neither delays the script nor shows its error on it", async () => {
      const held = heldAnswer();
      storiesAnswer = () => held.promise;
      openScript();
      expect(await screen.findByRole("textbox", { name: "Gancho" })).toBeTruthy();
      await waitFor(() => expect(storiesRequestsOf()).toHaveLength(1));
      held.resolve({ status: 500, body: { error: "R2 no respondió" } });
      storiesAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(await within(await sectionOf()).findByRole("alert")).toBeTruthy();
    });

    it("inside, a story starts folded, also when it is the only one", async () => {
      openScript();
      const section = within(await sectionOf());
      await section.findByText("Mi día en el taller");
      expect(section.queryByRole("list")).toBeNull();
      await unfoldScreens();
      expect(section.getByRole("list", { name: "Pantallas de «Mi día en el taller»" })).toBeTruthy();
    });
  });

  describe("with stories", () => {
    it("shows each one with its title, group, kind and status", async () => {
      openScript();
      const section = within(await sectionOf());
      const row = (await section.findByRole("article", { name: "Mi día en el taller" })) as HTMLElement;
      expect(within(row).getByText("De marca")).toBeTruthy();
      expect(within(row).getByText("Detrás de escena")).toBeTruthy();
      expect(within(row).getByText("Lista para publicar")).toBeTruthy();
      expect(within(row).getByText("3 pantallas")).toBeTruthy();
    });

    it("shows every screen in order: what is seen, the text as written, the sticker and the file", async () => {
      openScript();
      const section = within(await sectionOf());
      await unfoldScreens();
      const screens = within(
        await section.findByRole("list", { name: "Pantallas de «Mi día en el taller»" }),
      ).getAllByRole("listitem");
      expect(screens).toHaveLength(3);
      expect(within(screens[0]!).getByText("Foto del taller")).toBeTruthy();
      expect(within(screens[0]!).getByText(/Hoy arrancamos temprano/).textContent).toBe(
        "Hoy arrancamos temprano\nCon café",
      );
      // the long text reads in full (nothing cut)
      expect(within(screens[1]!).getByText(LONG_TEXT)).toBeTruthy();
      expect(within(screens[1]!).getByText("Encuesta: ¿Y vos? (Té / Café)")).toBeTruthy();
      const photo = within(screens[1]!).getByRole("img", { name: "Foto de la pantalla 2" });
      expect(photo.getAttribute("src")).toBe(`/api/stories/${STORY_ID}/files/${PHOTO_ID}`);
      expect(
        within(screens[1]!).getByRole("link", { name: "Ver el archivo de la pantalla 2" }).getAttribute("href"),
      ).toBe(`/api/stories/${STORY_ID}/files/${PHOTO_ID}`);
      const download = within(screens[1]!).getByRole("link", { name: "Descargar el archivo de la pantalla 2" });
      expect(download.getAttribute("href")).toBe(`/api/stories/${STORY_ID}/files/${PHOTO_ID}?download=1`);
      expect(download.getAttribute("download")).toBe("foto.png");
      const video = within(screens[2]!).getByLabelText("Video de la pantalla 3");
      expect(video.getAttribute("src")).toBe(`/api/stories/${STORY_ID}/files/${VIDEO_ID}`);
      expect(within(screens[2]!).getByText("video.mp4 · 4,0 MB")).toBeTruthy();
      // it is a reading view: nothing to type in
      expect(section.queryAllByRole("textbox")).toHaveLength(0);
    });

    it("«Copiar texto» copies the text of that screen as it is written", async () => {
      const user = newUser();
      openScript();
      const section = within(await sectionOf());
      await unfoldScreens();
      await user.click(await section.findByRole("button", { name: "Copiar el texto de la pantalla 1" }));

      await waitFor(() => expect(copied).toEqual(["Hoy arrancamos temprano\nCon café"]));
      // a screen with no text has nothing to copy
      expect(section.queryByRole("button", { name: "Copiar el texto de la pantalla 2" })).toBeNull();
    });

    it("opens the story on Historias to edit it", async () => {
      openScript();
      const section = within(await sectionOf());
      const link = await section.findByRole("link", { name: "Abrir «Mi día en el taller» en Historias" });
      expect(link.getAttribute("href")).toBe(`/stories?open=${STORY_ID}`);
    });

    it("a story's section is not wrapped in a card", async () => {
      openScript();
      const row = await within(await sectionOf()).findByRole("article", { name: "Mi día en el taller" });
      expect(
        row.className,
        "ERROR: la historia del guion está en una card. POR QUÉ: AGENTS.md pide «Sin cards»: filas y espacio, no cajas. CÓMO: sacá borde, sombra y fondo del artículo en script-stories-section.tsx.",
      ).not.toMatch(/\bshadow|\bbg-card|\brounded-(lg|xl|2xl)|(?<![-\w])border(?![-\w])/);
    });
  });

  describe("without stories", () => {
    it("is short: one line and the two ways to get one", async () => {
      storiesAnswer = () => ({ status: 200, body: { stories: [] } });
      openScript();
      const section = within(await sectionOf());

      expect(await section.findByText("Todavía no hay historias para este guion.")).toBeTruthy();
      expect(section.getByRole("button", { name: "Crear una historia para este guion" })).toBeTruthy();
      expect(section.getByRole("button", { name: "Pedirle historias a Claude" })).toBeTruthy();
      expect(section.queryByRole("list")).toBeNull();
    });
  });

  describe("while it loads and when it fails", () => {
    it("says it is loading and does not say there are none", async () => {
      const held = heldAnswer();
      storiesAnswer = () => held.promise;
      openScript();
      const section = within(await sectionOf());

      expect(await section.findByLabelText("Cargando las historias del guion")).toBeTruthy();
      expect(section.queryByText("Todavía no hay historias para este guion.")).toBeNull();
      held.resolve({ status: 200, body: { stories: [TALLER] } });
      expect(await section.findByText("Mi día en el taller")).toBeTruthy();
    });

    it("a list that did not load is an error with «Probar de nuevo», never an empty list", async () => {
      const user = newUser();
      storiesAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      openScript();
      const section = within(await sectionOf());

      const notice = await section.findByRole("alert");
      expect(notice.textContent).toContain("No se pudieron traer las historias del guion.");
      expect(notice.textContent).toContain("R2 no respondió");
      expect(
        section.queryByText("Todavía no hay historias para este guion."),
        "ERROR: una lista que no cargó se mostró como vacía. POR QUÉ: la persona creería que no hay historias y haría otras. CÓMO: separá isError de la lista vacía en script-stories-section.tsx.",
      ).toBeNull();

      storiesAnswer = () => ({ status: 200, body: { stories: [TALLER] } });
      await user.click(section.getByRole("button", { name: "Probar de nuevo" }));
      expect(await section.findByText("Mi día en el taller")).toBeTruthy();
      expect(section.queryByRole("alert")).toBeNull();
    });
  });

  describe("when a refresh fails with the stories already on screen", () => {
    it("keeps the stories and shows the error above them", async () => {
      storiesAnswer = () => ({ status: 200, body: { stories: [TALLER] } });
      openScript();
      const section = within(await sectionOf());
      await section.findByText("Mi día en el taller");

      storiesAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      act(() => void window.dispatchEvent(new Event("visibilitychange")));

      expect((await section.findByRole("alert")).textContent).toContain(
        "No se pudieron traer las historias del guion.",
      );
      if (!section.queryByText("Mi día en el taller"))
        throw new Error(
          "ERROR: fallar la actualización escondió las historias que ya estaban en pantalla. POR QUÉ: parece que el guion no tiene ninguna. CÓMO: en script-stories-section.tsx mostrá el error junto a la lista si hay stories.data.",
        );
      expect(section.getByText("Mi día en el taller")).toBeTruthy();
    });
  });

  describe("creating and asking", () => {
    it("«Crear una historia para este guion» creates one already linked and opens it on Historias", async () => {
      const user = newUser();
      storiesAnswer = () => ({ status: 200, body: { stories: [] } });
      reloop.routes["POST /api/stories"] = (request: FakeRequest) => ({
        status: 200,
        body: story(OTHER_STORY_ID, (request.json as { title: string }).title),
      });
      const router = openScript();
      const section = within(await sectionOf());
      await user.click(await section.findByRole("button", { name: "Crear una historia para este guion" }));

      await waitFor(() => expect(router.state.location.pathname).toBe("/stories"));
      expect(router.state.location.search).toEqual({ open: OTHER_STORY_ID });
      const created = reloop.requests.find((request) => request.method === "POST" && request.path === "/api/stories")
        ?.json as { scriptId?: string; frames: unknown[] };
      expect(
        created.scriptId,
        "ERROR: la historia creada desde el guion no quedó vinculada. POR QUÉ: el vínculo es solo su scriptId. CÓMO: mandá scriptId en el POST de script-stories-section.tsx.",
      ).toBe(SCRIPT_ID);
      expect(created.frames).toHaveLength(1);
    });

    it("when Reloop refuses to create it, says why and stays on the script", async () => {
      const user = newUser();
      storiesAnswer = () => ({ status: 200, body: { stories: [] } });
      reloop.routes["POST /api/stories"] = { status: 500, body: { error: "R2 no respondió" } };
      const router = openScript();
      const section = within(await sectionOf());
      await user.click(await section.findByRole("button", { name: "Crear una historia para este guion" }));

      expect(await screen.findByText(/No se pudo crear la historia: R2 no respondió/)).toBeTruthy();
      expect(router.state.location.pathname).toBe("/preproduction");
    });

    it("«Pedirle historias a Claude» asks for the stories of this script and shows where the request stands", async () => {
      const user = newUser();
      openScript();
      const section = within(await sectionOf());
      await user.click(await section.findByRole("button", { name: "Pedirle historias a Claude" }));

      expect(await section.findByRole("region", { name: "Estado del pedido" })).toBeTruthy();
      expect(jobs.sent[0]).toMatchObject({
        kind: "stories",
        resources: [`script:${SCRIPT_ID}`],
        projectId: `script:${SCRIPT_ID}`,
      });
      expect(jobs.sent[0]!.request).toContain("Cómo edito un reel");
    });

    it("asks again after leaving the first request, as a new one", async () => {
      const user = newUser();
      openScript();
      const section = within(await sectionOf());
      const ask = await section.findByRole("button", { name: "Pedirle historias a Claude" });
      await user.click(ask);
      await user.click(await section.findByRole("button", { name: "Cancelar pedido" }));
      await waitFor(() => expect(section.queryByRole("region", { name: "Estado del pedido" })).toBeNull());
      await user.click(ask);
      await waitFor(() =>
        expect(
          jobs.sent,
          "ERROR: pedir de nuevo devolvió el pedido viejo. POR QUÉ: Claude no lo hace. CÓMO: soltá la clave en use-send-job.ts cuando Reloop lo toma.",
        ).toHaveLength(2),
      );
    });

    it("keeps the answer being written when going to another tab of the script and back", async () => {
      const user = newUser();
      jobs.sent.push({
        id: "cd34cd34cd34cd34cd34cd34",
        projectId: `script:${SCRIPT_ID}`,
        request: "Armame historias",
        kind: "stories",
        mode: "auto",
        resources: [`script:${SCRIPT_ID}`],
        state: "waiting",
        revision: 2,
        message: "¿Cuál te gusta?",
        outputs: [],
      });
      openScript();
      await user.type(await within(await sectionOf()).findByRole("textbox", { name: "Tu respuesta" }), "La segunda");
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Guion" }), { button: 0 });
      await waitFor(() => expect(screen.queryByRole("textbox", { name: "Tu respuesta" })).toBeNull());
      const answer = await within(await sectionOf()).findByRole<HTMLTextAreaElement>("textbox", {
        name: "Tu respuesta",
      });
      expect(
        answer.value,
        "ERROR: se perdió la respuesta a medio escribir. POR QUÉ: esconder no es perder (AGENTS.md). CÓMO: guardala fuera del panel, en job-panel.tsx.",
      ).toBe("La segunda");
      await user.click(screen.getByRole("button", { name: "Responder y seguir" }));
      await waitFor(() => expect(jobs.sent[0]!.state).toBe("queued"));
    });

    it("brings the stories Claude finished while another tab of the script was open", async () => {
      const user = newUser();
      openScript();
      await user.click(await within(await sectionOf()).findByRole("button", { name: "Pedirle historias a Claude" }));
      await waitFor(() => expect(jobs.sent).toHaveLength(1));
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Guion" }), { button: 0 });
      await waitFor(() => expect(screen.queryByRole("region", { name: SECTION })).toBeNull());

      storiesAnswer = () => ({ status: 200, body: { stories: [TALLER] } });
      jobs.advance({ state: "completed", message: "Quedó la historia", outputs: [`story:${STORY_ID}`] });
      expect(await screen.findByText("Quedó la historia", {}, { timeout: 9000 })).toBeTruthy();
      expect(
        await within(await sectionOf()).findByText("Mi día en el taller"),
        "ERROR: la historia terminada no aparece. POR QUÉ: la persona cree que Claude no la hizo. CÓMO: seguí el pedido desde script-editor.tsx, que no se desmonta al cambiar de pestaña.",
      ).toBeTruthy();
    }, 15_000);
  });
});
