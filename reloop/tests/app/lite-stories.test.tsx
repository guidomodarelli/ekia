/**
 * The stories in Reloop Lite (the phone), mounted for real in jsdom against a server that answers like Reloop's
 * `/api/stories`: where the person PUBLISHES them. The «Historias» tab with the ones left to publish, the stories of a
 * script on its page (`/lite/g/<id>`), and a story (`/lite/h/<id>`) with every screen to see its photo or video, copy its
 * text and save or share its file (the share sheet with files when the browser has it, a download when it does not),
 * marking it as published and writing how many answered and what worked. Loading, empty and the error with its retry
 * are different things (a list that did not load is never shown as empty), and a save that fails keeps what was written.
 * No mocks: the share sheet is the browser's, so the test gives the page a `navigator.share` of its own, as a phone does.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createBrowserHistory, createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, assert, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Frame, Story } from "../../web/src/app/api/queries/stories.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { MAX_FEEDBACK_NOTE_LENGTH } from "../../web/src/server/storage/stories-limits.ts";
import { notify } from "../../web/src/ui/toaster.tsx";
import { startFakeReloop, type FakeAnswer, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";
import { patchStory } from "./story-server.ts";

const SCRIPT_ID = "20261208-100000";
const IDEA_ID = "aaaaaaaaaaaa";
const PUBLISHED_ID = "cccccccccccc";
const READY_ID = "bbbbbbbbbbbb";
const PHOTO_ID = "a".repeat(32);
const VIDEO_ID = "b".repeat(32);
const TITLE = "Mi día en el taller";
const LONG_TEXT =
  "Un texto larguísimo que tiene que leerse completo aunque la pantalla sea angosta: lo que contás de tu día, lo que " +
  "te preguntan siempre y lo que nadie te dijo que iba a pasar cuando empezaste con todo esto hace un tiempo.";

const SCRIPT = {
  id: SCRIPT_ID,
  titulo: "Cómo edito un reel",
  ganchos: [{ dice: "Primer gancho." }],
  elegido: 0,
  partes: [{ texto: "Una línea." }],
  cierre: "¿Y vos?",
  estado: "por grabar",
  editado: 1,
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
  why: "Muestra el proceso real",
  scriptId: "",
  frames: [frame("fr0000000001", { visual: "Una pantalla" })],
  feedback: { replies: null, note: "" },
  createdAt: "2026-12-03T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
  publishedAt: "",
  ...extra,
});

const startingStories = (): Story[] => [
  story(IDEA_ID, TITLE, {
    scriptId: SCRIPT_ID,
    frames: [
      frame("fr0000000001", { visual: "Foto del taller", text: "Hoy arrancamos temprano\nCon café" }),
      frame("fr0000000002", {
        visual: LONG_TEXT,
        text: LONG_TEXT,
        sticker: { type: "poll", prompt: "¿Y vos?", options: ["Té", "Café"] },
        media: { id: PHOTO_ID, name: "foto.png", type: "image/png", bytes: 2048 },
      }),
      frame("fr0000000003", {
        text: "El final",
        media: { id: VIDEO_ID, name: "video.mp4", type: "video/mp4", bytes: 4 * 1024 * 1024 },
      }),
    ],
  }),
  story(READY_ID, "Preguntas de la semana", {
    status: "ready",
    purpose: "sell",
    kind: "strategic_qa",
    createdAt: "2026-12-02T10:00:00.000Z",
  }),
  story(PUBLISHED_ID, "La de ayer", {
    status: "published",
    purpose: "show",
    kind: "client_win",
    createdAt: "2026-12-01T10:00:00.000Z",
    feedback: { replies: 12, note: "Anduvo la encuesta" },
  }),
];

/** Moves a story's `updatedAt` forward like the server. */
const laterThan = (previous: string): string => {
  const now = new Date().toISOString();
  return now > previous ? now : new Date(Date.parse(previous) + 1).toISOString();
};

type Changes = {
  baseUpdatedAt: string;
  status?: Story["status"];
  feedback?: { replies?: number | null; note?: string };
};

let reloop: FakeReloop;
let store: Map<string, Story>;
let copied: string[] = [];
let listAnswer: (request: FakeRequest) => FakeAnswer | Promise<FakeAnswer>;
let patchAnswer: ((request: FakeRequest) => FakeAnswer | null) | null;

function mountAt(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
  return router;
}

/** Whether the tab asks the browser to warn before it is closed or reloaded. */
function tabAsksBeforeClosing(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** The pull of the page on a computer: the mouse goes down on the page, moves down and lets go past the line. */
function pullDownToRefresh(): void {
  fireEvent.mouseDown(document.body, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.mouseMove(window, { buttons: 1, clientX: 100, clientY: 400 });
  fireEvent.mouseUp(window);
}

function newUser() {
  const user = userEvent.setup();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  return user;
}

const patchesOf = (id = IDEA_ID) =>
  reloop.requests.filter((request) => request.method === "PATCH" && request.path === `/api/stories/${id}`);

/** What a phone gives a page: a share sheet that takes files. Removed after each test. */
function installShareSheet(accepts: (files: File[]) => boolean = () => true): { shared: File[][] } {
  const shared: File[][] = [];
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    value: (data: { files?: File[] }) => accepts(data.files ?? []),
  });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (data: { files?: File[] }) => void shared.push(data.files ?? []),
  });
  return { shared };
}
const removeShareSheet = () => {
  Reflect.deleteProperty(navigator, "canShare");
  Reflect.deleteProperty(navigator, "share");
};

/** Taps «Compartir» (if it is not prepared yet) and then the second tap, and reads the file the sheet got. */
async function sharedFileText(user: ReturnType<typeof newUser>, sheet: { shared: File[][] }) {
  const prepareButton = screen.queryByRole("button", { name: "Compartir el archivo de la pantalla 2" });
  if (prepareButton) await user.click(prepareButton);
  await user.click(
    await screen.findByRole("button", { name: "Abrir las opciones para compartir el archivo de la pantalla 2" }),
  );
  await waitFor(() => expect(sheet.shared).toHaveLength(1));
  return sheet.shared[0]![0]!.text();
}

/** Selects the stories tab at the end of the row. */
async function openStories(): Promise<HTMLElement> {
  const button = await screen.findByRole("tab", { name: /^Historias/ });
  expect(
    within(screen.getByRole("tablist", { name: "Partes del guion" }))
      .getAllByRole("tab")
      .at(-1),
  ).toBe(button);
  fireEvent.mouseDown(button, { button: 0 });
  return await screen.findByRole("tabpanel", { name: /^Historias/ });
}

describe("Historias in Reloop Lite", () => {
  beforeAll(async () => {
    reloop = await startFakeReloop({});
  });
  beforeEach(() => {
    store = new Map(startingStories().map((one) => [one.id, one]));
    patchAnswer = null;
    copied = [];
    listAnswer = (request) => {
      const scriptId = new URL(request.path, "http://x").searchParams.get("scriptId");
      const all = [...store.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt));
      return { status: 200, body: { stories: scriptId ? all.filter((one) => one.scriptId === scriptId) : all } };
    };
    for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
    Object.assign(reloop.routes, {
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
      "GET /api/preproduction": {
        status: 200,
        body: { ritmo: { valor: 2.5 }, guiones: [{ id: SCRIPT_ID, titulo: SCRIPT.titulo, estado: "por grabar" }] },
      },
      [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: { status: 200, body: SCRIPT },
      "GET /api/stories": (request: FakeRequest) => listAnswer(request),
      [`GET /api/stories/${IDEA_ID}/files/${PHOTO_ID}`]: {
        status: 200,
        body: "PNGBYTES",
        headers: { "content-type": "image/png" },
      },
      [`GET /api/stories/${IDEA_ID}/files/${VIDEO_ID}`]: {
        status: 200,
        body: "MP4BYTES",
        headers: { "content-type": "video/mp4" },
      },
    });
    for (const id of [IDEA_ID, READY_ID, PUBLISHED_ID]) {
      reloop.routes[`GET /api/stories/${id}`] = () => {
        const found = store.get(id);
        return found ? { status: 200, body: found } : { status: 404, body: { error: "Esa historia no existe" } };
      };
      reloop.routes[`PATCH /api/stories/${id}`] = (request: FakeRequest) => {
        const refused = patchAnswer?.(request);
        if (refused) return refused;
        const existing = store.get(id)!;
        const changes = request.json as Changes;
        if (changes.baseUpdatedAt !== existing.updatedAt)
          return { status: 409, body: { error: "La historia cambió", conflict: true, story: existing } };
        const { answer, saved } = patchStory(existing, changes as Partial<Story>);
        if (saved) store.set(id, saved);
        return answer;
      };
    }
    reloop.requests.length = 0;
    localStorage.clear();
    localStorage.setItem("auth_token", "local");
    localStorage.setItem("reviewer_name", "Guido");
  });
  afterEach(() => {
    act(() => notify.clear());
    cleanup();
    removeShareSheet();
  });
  afterAll(async () => {
    await reloop.stop();
  });

  describe("the «Historias» tab", () => {
    it("is the third tab of the bottom bar and marks itself as the current page", async () => {
      mountAt("/lite/historias");

      expect(await screen.findByRole("heading", { level: 1, name: "Historias" })).toBeTruthy();
      const tab = screen.getByRole("link", { name: "Historias" });
      expect([tab.getAttribute("href"), tab.getAttribute("aria-current")]).toEqual(["/lite/historias", "page"]);
      expect(screen.getByRole("link", { name: "Revisar" }).getAttribute("aria-current")).toBeNull();
    });

    it("is reachable from the other tabs of Lite", async () => {
      mountAt("/lite");
      expect(
        (await screen.findByRole("link", { name: "Historias" })).getAttribute("href"),
        "ERROR: la navegación de Lite no lleva a las historias por publicar. POR QUÉ: es donde se publican, desde el celu. CÓMO: sumá la pestaña en home-page.tsx.",
      ).toBe("/lite/historias");
    });

    it("lists what is left to publish (ideas and ready ones), with status, kind and how many screens, and not the published", async () => {
      mountAt("/lite/historias");

      const row = await screen.findByRole("link", { name: new RegExp(TITLE) });
      expect(row.getAttribute("href")).toBe(`/lite/h/${IDEA_ID}`);
      expect(within(row).getByText("Idea")).toBeTruthy();
      expect(within(row).getByText("Detrás de escena")).toBeTruthy();
      expect(within(row).getByText("3 pantallas")).toBeTruthy();
      const ready = screen.getByRole("link", { name: /Preguntas de la semana/ });
      expect(within(ready).getByText("Lista para publicar")).toBeTruthy();
      expect(screen.queryByRole("link", { name: /La de ayer/ })).toBeNull();
    });

    it("keeps the chosen list when returning from a published story and also shows discarded stories", async () => {
      const user = newUser();
      const diagnosis =
        "ERROR: una historia deja de ser accesible en Lite al cambiar de estado. POR QUÉ: desde el celu hay que poder consultar sus resultados. CÓMO: conservá el filtro de stories-panel.tsx al abrir y volver.";
      store.set(READY_ID, story(READY_ID, "Prueba descartada", { status: "discarded" }));
      mountAt("/lite/historias");
      await screen.findByRole("link", { name: new RegExp(TITLE) });

      const published = screen.queryByRole("radio", { name: /Publicadas\s*1/ });
      assert.isNotNull(published, diagnosis);
      await user.click(published);
      await user.click(await screen.findByRole("link", { name: /La de ayer/ }));
      assert.isNotNull(await screen.findByDisplayValue("Anduvo la encuesta"), diagnosis);
      await user.click(screen.getByRole("button", { name: "Volver" }));
      assert.isNotNull(await screen.findByRole("radio", { name: /Publicadas/, checked: true }), diagnosis);
      assert.isNull(screen.queryByRole("link", { name: new RegExp(TITLE) }), diagnosis);
      await user.click(screen.getByRole("radio", { name: /Descartadas\s*1/ }));
      assert.isNotNull(await screen.findByRole("link", { name: /Prueba descartada/ }), diagnosis);
      assert.isNull(screen.queryByRole("link", { name: /La de ayer/ }), diagnosis);
      await user.click(screen.getByRole("radio", { name: /Todas\s*3/ }));
      assert.isNotNull(await screen.findByRole("link", { name: new RegExp(TITLE) }), diagnosis);
      assert.isNotNull(screen.getByRole("link", { name: /La de ayer/ }), diagnosis);
    });

    it("keeps the archive available even without pending stories", async () => {
      const user = newUser();
      store.delete(IDEA_ID);
      store.delete(READY_ID);
      mountAt("/lite/historias");
      await screen.findByText("No tenés historias por publicar");

      await user.click(screen.getByRole("radio", { name: /Publicadas/ }));
      expect(
        await screen.findByRole("link", { name: /La de ayer/ }),
        "ERROR: el archivo desapareció al publicar la última historia. POR QUÉ: ya no se puede anotar cómo fue. CÓMO: ocultá los filtros de stories-panel.tsx solo si la lista completa está vacía.",
      ).toBeTruthy();
    });

    it("opens a story from its row", async () => {
      const router = mountAt("/lite/historias");
      fireEvent.click(await screen.findByRole("link", { name: new RegExp(TITLE) }));

      expect(await screen.findByRole("heading", { level: 1, name: TITLE })).toBeTruthy();
      expect(router.state.location.pathname).toBe(`/lite/h/${IDEA_ID}`);
    });

    it("says there is nothing to publish only when Reloop answered an empty list", async () => {
      store.clear();
      mountAt("/lite/historias");

      expect(await screen.findByText("No tenés historias por publicar")).toBeTruthy();
    });

    it("while it loads says so, and does not say there is nothing", async () => {
      let release!: (answer: FakeAnswer) => void;
      listAnswer = () => new Promise<FakeAnswer>((settle) => void (release = settle));
      mountAt("/lite/historias");

      expect(await screen.findByText("Cargando tus historias…")).toBeTruthy();
      await waitFor(() => expect(release).toBeTypeOf("function"));
      expect(screen.queryByText("No tenés historias por publicar")).toBeNull();
      release({ status: 200, body: { stories: [] } });
      expect(await screen.findByText("No tenés historias por publicar")).toBeTruthy();
    });

    it("a list that did not load is an error with «Probar de nuevo», never an empty list", async () => {
      listAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      mountAt("/lite/historias");

      const notice = await screen.findByRole("alert");
      expect(notice.textContent).toContain("No se pudieron cargar tus historias.");
      expect(
        screen.queryByText("No tenés historias por publicar"),
        "ERROR: una lista que no cargó se mostró como vacía en Lite. POR QUÉ: la persona creería que no tiene nada para publicar. CÓMO: separá isError de la lista vacía en stories-panel.tsx.",
      ).toBeNull();

      listAnswer = (request) => ({ status: 200, body: { stories: [...store.values()].filter(() => !!request) } });
      fireEvent.click(within(notice).getByRole("button", { name: "Probar de nuevo" }));
      expect(await screen.findByRole("link", { name: new RegExp(TITLE) })).toBeTruthy();
    });
  });

  describe("the list of the tab when a refresh fails", () => {
    it("keeps the stories to publish, with the error above them", async () => {
      mountAt("/lite/historias");
      await screen.findByRole("link", { name: new RegExp(TITLE) });

      listAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      act(() => void window.dispatchEvent(new Event("visibilitychange")));

      expect(await screen.findByText("No se pudieron cargar tus historias.")).toBeTruthy();
      if (!screen.queryByRole("link", { name: new RegExp(TITLE) }))
        throw new Error(
          "ERROR: fallar la actualización escondió las historias por publicar que ya estaban. POR QUÉ: la lista se actualiza sola cada pocos segundos y un corte la haría desaparecer. CÓMO: en lite/stories-panel.tsx mostrá el error junto a la lista si hay stories.data.",
        );
    });
  });

  describe("the stories of a script, on its page", () => {
    it("lists them with a link to publish each one", async () => {
      mountAt(`/lite/g/${SCRIPT_ID}`);

      const button = await screen.findByRole("tab", { name: /^Historias\s*1$/ });
      expect(button).toBeTruthy();
      expect(screen.queryByText(TITLE)).toBeNull();
      const section = within(await openStories());
      const row = await section.findByRole("link", { name: new RegExp(TITLE) });
      expect(row.getAttribute("href")).toBe(`/lite/h/${IDEA_ID}`);
      expect(section.queryByText(/Preguntas de la semana/)).toBeNull();
      expect(
        reloop.requests.some((request) => request.path === `/api/stories?scriptId=${SCRIPT_ID}`),
        "ERROR: Lite no pidió solo las historias del guion. CÓMO: usá storiesOfScriptQuery.",
      ).toBe(true);
    });

    it("shows nothing when the script has none (a script without stories opens as it always did)", async () => {
      store.get(IDEA_ID)!.scriptId = "";
      mountAt(`/lite/g/${SCRIPT_ID}`);

      await screen.findByRole("button", { name: "Leer mientras grabo" });
      await waitFor(() =>
        expect(reloop.requests.some((request) => request.path.startsWith("/api/stories"))).toBe(true),
      );
      expect(
        screen.queryByRole("tab", { name: /^Historias/ }),
        "ERROR: Hay una pestaña sin historias. POR QUÉ: no se ofrece una sección vacía en Lite. CÓMO: revisá la condición de Historias en script-extras.tsx.",
      ).toBeNull();
    });

    it("pulling the script to refresh brings its stories too, even when it had none before", async () => {
      store.get(IDEA_ID)!.scriptId = "";
      mountAt(`/lite/g/${SCRIPT_ID}`);
      await screen.findByRole("button", { name: "Leer mientras grabo" });
      await waitFor(() =>
        expect(reloop.requests.some((request) => request.path === `/api/stories?scriptId=${SCRIPT_ID}`)).toBe(true),
      );
      expect(
        screen.queryByRole("tab", { name: /^Historias/ }),
        "ERROR: Se ofrecieron historias antes de actualizar. POR QUÉ: el guion todavía no tiene ninguna. CÓMO: esperá la lista vinculada al guion.",
      ).toBeNull();

      // Claude (or the computer) links a story to the script while the phone has the page open
      store.get(IDEA_ID)!.scriptId = SCRIPT_ID;
      pullDownToRefresh();

      expect(
        await screen.findByRole("tab", { name: /^Historias/ }),
        "ERROR: actualizar el guion en Lite no trajo sus historias. POR QUÉ: la persona tira para actualizar y la historia nueva no aparece hasta salir y volver a entrar. CÓMO: en lite/script-page.tsx, el onRefresh también pide storiesKeys.ofScript(id).",
      ).toBeTruthy();
    });

    it("keeps the stories of the script, with the error above them, when a refresh fails", async () => {
      mountAt(`/lite/g/${SCRIPT_ID}`);
      const section = await openStories();
      await within(section).findByRole("link", { name: new RegExp(TITLE) });

      listAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      act(() => void window.dispatchEvent(new Event("visibilitychange")));

      expect(await within(section).findByText("No se pudieron traer las historias del guion.")).toBeTruthy();
      if (!within(section).queryByRole("link", { name: new RegExp(TITLE) }))
        throw new Error(
          "ERROR: fallar la actualización escondió las historias del guion que ya estaban. POR QUÉ: la persona no encuentra qué publicar. CÓMO: en lite/script-stories.tsx mostrá el error junto a la lista si hay stories.data.",
        );
    });

    it("when the list does not load says so with a retry, in the stories tab only", async () => {
      listAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
      mountAt(`/lite/g/${SCRIPT_ID}`);

      await screen.findByRole("tab", { name: /^Historias/ });
      expect(screen.queryByRole("alert")).toBeNull();
      const section = within(await openStories());
      expect((await section.findByRole("alert")).textContent).toContain(
        "No se pudieron traer las historias del guion.",
      );
      listAnswer = () => ({ status: 200, body: { stories: [store.get(IDEA_ID)!] } });
      fireEvent.click(section.getByRole("button", { name: "Probar de nuevo" }));
      // the stories tab stays selected while it asks again
      expect(
        screen.getByRole("tabpanel", { name: /^Historias/ }),
        "ERROR: El reintento cerró Historias. POR QUÉ: la persona necesita ver el resultado ahí mismo. CÓMO: mantené seleccionada la pestaña durante el reintento.",
      ).toBeTruthy();
      expect(await screen.findByRole("link", { name: new RegExp(TITLE) })).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("a story", () => {
    it("shows its screens in order with what is seen, the text as written, the sticker and the photo or video", async () => {
      mountAt(`/lite/h/${IDEA_ID}`);

      const screens = within(await screen.findByRole("list", { name: `Pantallas de «${TITLE}»` })).getAllByRole(
        "listitem",
      );
      expect(screens).toHaveLength(3);
      expect(within(screens[0]!).getByText("Foto del taller")).toBeTruthy();
      expect(within(screens[0]!).getByText(/Hoy arrancamos temprano/).textContent).toBe(
        "Hoy arrancamos temprano\nCon café",
      );
      // the long texts are read in full
      expect(within(screens[1]!).getAllByText(LONG_TEXT)).toHaveLength(2);
      expect(within(screens[1]!).getByText("Encuesta: ¿Y vos? (Té / Café)")).toBeTruthy();
      expect(within(screens[1]!).getByRole("img", { name: "Foto de la pantalla 2" }).getAttribute("src")).toBe(
        `/api/stories/${IDEA_ID}/files/${PHOTO_ID}`,
      );
      expect(within(screens[2]!).getByLabelText("Video de la pantalla 3").getAttribute("src")).toBe(
        `/api/stories/${IDEA_ID}/files/${VIDEO_ID}`,
      );
      // it is for publishing: nothing to type in until it is published
      expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    });

    it("a screen with nothing in it says so, instead of leaving a gap", async () => {
      store.set(READY_ID, { ...store.get(READY_ID)!, frames: [frame("fr0000000009")] });
      mountAt(`/lite/h/${READY_ID}`);
      const screens = await screen.findByRole("list", { name: "Pantallas de «Preguntas de la semana»" });
      expect(
        within(screens).queryByText("Sin completar"),
        "ERROR: Una pantalla vacía se ve como un hueco. POR QUÉ: parece que algo no cargó. CÓMO: revisá StoryFrameView (story-frame-view.tsx).",
      ).toBeTruthy();
    });

    it("says where it belongs (group, kind, status) and links to its script", async () => {
      mountAt(`/lite/h/${IDEA_ID}`);

      await screen.findByRole("list", { name: `Pantallas de «${TITLE}»` });
      expect(screen.getByText("De marca")).toBeTruthy();
      expect(screen.getByText("Detrás de escena")).toBeTruthy();
      expect(screen.getByText("Idea")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Ver el guion" }).getAttribute("href")).toBe(`/lite/g/${SCRIPT_ID}`);
    });

    it("«Copiar texto» copies that screen's text as written and says so", async () => {
      const user = newUser();
      mountAt(`/lite/h/${IDEA_ID}`);
      await user.click(await screen.findByRole("button", { name: "Copiar el texto de la pantalla 1" }));

      await waitFor(() => expect(copied).toEqual(["Hoy arrancamos temprano\nCon café"]));
      expect(await screen.findByText("Texto copiado")).toBeTruthy();
    });

    describe("the file of a screen", () => {
      it("«Guardar» downloads it with its name", async () => {
        mountAt(`/lite/h/${IDEA_ID}`);
        const save = await screen.findByRole("link", { name: "Guardar el archivo de la pantalla 2" });

        expect(save.getAttribute("href")).toBe(`/api/stories/${IDEA_ID}/files/${PHOTO_ID}?download=1`);
        expect(save.getAttribute("download")).toBe("foto.png");
      });

      it("without a share sheet that takes files there is only «Guardar»", async () => {
        mountAt(`/lite/h/${IDEA_ID}`);
        await screen.findByRole("link", { name: "Guardar el archivo de la pantalla 2" });

        expect(
          screen.queryByRole("button", { name: /Compartir el archivo/ }),
          "ERROR: Lite ofreció «Compartir» en un navegador sin hoja de compartir con archivos. POR QUÉ: tocarlo no haría nada. CÓMO: detectá navigator.canShare({ files }) antes de mostrarlo (story-file-actions.tsx).",
        ).toBeNull();
      });

      it("«Compartir» downloads the file first and then a second tap opens the share sheet with it", async () => {
        const sheet = installShareSheet();
        const user = newUser();
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" }));

        const open = await screen.findByRole("button", {
          name: "Abrir las opciones para compartir el archivo de la pantalla 2",
        });
        expect(sheet.shared).toHaveLength(0);
        await user.click(open);

        await waitFor(() => expect(sheet.shared).toHaveLength(1));
        const [file] = sheet.shared[0]!;
        expect([file?.name, file?.type, await file?.text()]).toEqual(["foto.png", "image/png", "PNGBYTES"]);
        // the button is ready to share it again
        expect(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" })).toBeTruthy();
      });

      const NEW_PHOTO_ID = "c".repeat(32);
      const SHARE_STALE =
        "ERROR: «Compartir» mandó el archivo anterior de la pantalla después de que la compu lo cambió. POR QUÉ: la persona publica una foto que ya no es la de la historia. CÓMO: en lite/story-file-actions.tsx descartá lo preparado cuando cambia media.id y no uses una descarga que termina después.";

      /** The photo of screen 2 is replaced from the computer, and the phone refreshes the story. */
      async function replacePhotoFromTheComputer() {
        reloop.routes[`GET /api/stories/${IDEA_ID}/files/${NEW_PHOTO_ID}`] = {
          status: 200,
          body: "NEWBYTES",
          headers: { "content-type": "image/png" },
        };
        const current = store.get(IDEA_ID)!;
        store.set(IDEA_ID, {
          ...current,
          frames: current.frames.map((one, index) =>
            index === 1 ? { ...one, media: { id: NEW_PHOTO_ID, name: "nueva.png", type: "image/png", bytes: 8 } } : one,
          ),
          updatedAt: laterThan(current.updatedAt),
        });
        act(() => void window.dispatchEvent(new Event("visibilitychange")));
        await waitFor(() =>
          expect(
            screen.getByRole("link", { name: "Guardar el archivo de la pantalla 2" }).getAttribute("href"),
          ).toContain(NEW_PHOTO_ID),
        );
      }
      async function expectNewFileShared(user: ReturnType<typeof newUser>, sheet: { shared: File[][] }) {
        const text = await sharedFileText(user, sheet);
        if (text !== "NEWBYTES") throw new Error(`${SHARE_STALE} (se compartió «${text}»)`);
        return text;
      }

      it("drops what was prepared when the computer replaces the file, and shares the new one", async () => {
        const sheet = installShareSheet();
        const user = newUser();
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" }));
        await screen.findByRole("button", { name: "Abrir las opciones para compartir el archivo de la pantalla 2" });

        await replacePhotoFromTheComputer();

        expect(await expectNewFileShared(user, sheet)).toBe("NEWBYTES");
      });

      it("does not use a download that ends after the file was replaced", async () => {
        const sheet = installShareSheet();
        const user = newUser();
        let release!: () => void;
        const held = new Promise<void>((settle) => void (release = settle));
        reloop.routes[`GET /api/stories/${IDEA_ID}/files/${PHOTO_ID}`] = async () => {
          await held;
          return { status: 200, body: "PNGBYTES", headers: { "content-type": "image/png" } };
        };
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" }));
        await replacePhotoFromTheComputer();
        release();
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(await expectNewFileShared(user, sheet)).toBe("NEWBYTES");
      });

      it("when the file does not come, says so and lets the person try again", async () => {
        installShareSheet();
        const user = newUser();
        reloop.routes[`GET /api/stories/${IDEA_ID}/files/${PHOTO_ID}`] = {
          status: 500,
          body: { error: "R2 no respondió" },
        };
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" }));

        expect(await screen.findByText(/No se pudo preparar el archivo de la pantalla 2/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Compartir el archivo de la pantalla 2" })).toBeTruthy();
      });

      it("closing the share sheet without choosing is not an error", async () => {
        installShareSheet();
        Object.defineProperty(navigator, "share", {
          configurable: true,
          value: async () => {
            throw new DOMException("Share canceled", "AbortError");
          },
        });
        const user = newUser();
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" }));
        await user.click(
          await screen.findByRole("button", { name: "Abrir las opciones para compartir el archivo de la pantalla 2" }),
        );

        expect(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 2" })).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
      });
    });

    describe("publishing it", () => {
      it("«Marcar como publicada» saves the status with the version it had and offers to write how it went", async () => {
        const user = newUser();
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Marcar como publicada" }));

        await waitFor(() => expect(patchesOf()).toHaveLength(1));
        expect(patchesOf()[0]!.json).toEqual({ status: "published", baseUpdatedAt: "2026-12-03T10:00:00.000Z" });
        expect(await screen.findByRole("region", { name: "¿Cómo te fue?" })).toBeTruthy();
        expect(await screen.findByRole("button", { name: "Volver a «Por publicar»" })).toBeTruthy();
        expect(screen.getByText("Publicada")).toBeTruthy();
      });

      it("saves how many answered and what worked when each box is left", async () => {
        const user = newUser();
        store.set(IDEA_ID, { ...store.get(IDEA_ID)!, status: "published" });
        mountAt(`/lite/h/${IDEA_ID}`);
        const replies = await screen.findByRole("textbox", { name: "Cuánta gente te respondió" });
        await user.type(replies, "7");
        await user.tab();
        await waitFor(() => expect(patchesOf()).toHaveLength(1));
        expect((patchesOf()[0]!.json as Changes).feedback).toEqual({ replies: 7, note: "" });

        const note = screen.getByRole("textbox", { name: "Notas de cómo te fue" });
        await user.type(note, "Anduvo la encuesta, el link no");
        await user.tab();
        await waitFor(() => expect(patchesOf()).toHaveLength(2));
        expect((patchesOf()[1]!.json as Changes).feedback).toEqual({
          replies: 7,
          note: "Anduvo la encuesta, el link no",
        });
        expect(store.get(IDEA_ID)!.feedback).toEqual({ replies: 7, note: "Anduvo la encuesta, el link no" });
      });

      it("«Volver a «Por publicar»» undoes it", async () => {
        const user = newUser();
        store.set(PUBLISHED_ID, { ...store.get(PUBLISHED_ID)! });
        mountAt(`/lite/h/${PUBLISHED_ID}`);
        await user.click(await screen.findByRole("button", { name: "Volver a «Por publicar»" }));

        await waitFor(() => expect(patchesOf(PUBLISHED_ID)).toHaveLength(1));
        expect((patchesOf(PUBLISHED_ID)[0]!.json as Changes).status).toBe("ready");
        expect(await screen.findByRole("button", { name: "Marcar como publicada" })).toBeTruthy();
      });

      it("once published it leaves the list of what is left to publish", async () => {
        const user = newUser();
        const router = mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Marcar como publicada" }));
        await screen.findByRole("region", { name: "¿Cómo te fue?" });
        await router.navigate({ to: "/lite/historias" });

        expect(await screen.findByRole("link", { name: /Preguntas de la semana/ })).toBeTruthy();
        expect(screen.queryByRole("link", { name: new RegExp(TITLE) })).toBeNull();
      });

      it("when Reloop does not take the save, says so, keeps what was written and sends it again on «Guardar de nuevo»", async () => {
        const user = newUser();
        patchAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Marcar como publicada" }));

        expect(await screen.findByText(/No se pudo guardar: .*R2 no respondió/)).toBeTruthy();
        // what the person did stays on screen, marked as not saved
        expect(await screen.findByText("Esto todavía no se guardó. Lo que escribiste sigue acá.")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Volver a «Por publicar»" })).toBeTruthy();
        expect(store.get(IDEA_ID)!.status).toBe("idea");

        patchAnswer = null;
        const retry = screen.getByRole("button", { name: "Guardar de nuevo" });
        expect(
          retry.querySelector("svg"),
          "ERROR: «Guardar de nuevo» no lleva ícono. POR QUÉ: los botones de Reloop se reconocen por su ícono y su texto. CÓMO: revisá unsaved-notice.tsx.",
        ).not.toBeNull();
        await user.click(retry);
        await waitFor(() => expect(store.get(IDEA_ID)!.status).toBe("published"));
        await waitFor(() => expect(screen.queryByText(/Esto todavía no se guardó/)).toBeNull());
      });

      it("a note that could not be saved stays in its box", async () => {
        const user = newUser();
        store.set(IDEA_ID, { ...store.get(IDEA_ID)!, status: "published" });
        patchAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
        mountAt(`/lite/h/${IDEA_ID}`);
        const note = await screen.findByRole("textbox", { name: "Notas de cómo te fue" });
        await user.type(note, "Anduvo la encuesta");
        await user.tab();

        expect(await screen.findByText(/No se pudo guardar/)).toBeTruthy();
        expect((screen.getByRole("textbox", { name: "Notas de cómo te fue" }) as HTMLTextAreaElement).value).toBe(
          "Anduvo la encuesta",
        );
      });

      it("a pasted note over its limit stays whole and says why; shortened, it saves and the notices go", async () => {
        const user = newUser();
        mountAt(`/lite/h/${PUBLISHED_ID}`);
        const note = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Notas de cómo te fue" });
        const long = "n".repeat(MAX_FEEDBACK_NOTE_LENGTH + 25);
        await user.clear(note);
        await user.click(note);
        await user.paste(long);
        await user.tab();
        expect(
          note.value,
          "ERROR: la caja cortó lo pegado. POR QUÉ: la persona pierde texto sin enterarse. CÓMO: story-feedback.tsx no lleva maxLength.",
        ).toBe(long);
        expect(await screen.findByText(/No se pudo guardar: La nota tiene 1025 caracteres/)).toBeTruthy();
        expect(await screen.findByText(/Esto todavía no se guardó/)).toBeTruthy();
        expect(note.value).toBe(long);

        await user.clear(note);
        await user.click(note);
        await user.paste("Más  corta");
        await user.tab();
        await waitFor(() => expect(store.get(PUBLISHED_ID)!.feedback.note).toBe("Más corta"));
        await waitFor(() => expect(screen.queryByText(/Esto todavía no se guardó/)).toBeNull());
        await waitFor(() => expect(screen.queryByText(/No se pudo guardar/)).toBeNull());
      });
    });

    describe("leaving with something that was not saved", () => {
      const WRITTEN = "Anduvo la encuesta";

      /** The story is published and the note could not be saved: the person has something Reloop did not take. */
      async function leaveNoteUnsaved(user: ReturnType<typeof newUser>) {
        store.set(IDEA_ID, { ...store.get(IDEA_ID)!, status: "published" });
        patchAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
        const router = mountAt(`/lite/h/${IDEA_ID}`);
        await user.type(await screen.findByRole("textbox", { name: "Notas de cómo te fue" }), WRITTEN);
        await user.tab();
        await screen.findByText("Esto todavía no se guardó. Lo que escribiste sigue acá.");
        return router;
      }
      const WARNING =
        "ERROR: Lite dejó salir de la historia con una nota sin guardar. POR QUÉ: se pierde lo que la persona escribió y Claude no la lee. CÓMO: usá el hook compartido de salida (useLeaveGuard) en story-page.tsx.";

      /** The question the page asks before leaving; if it never comes, the test fails with what to fix. */
      async function askedBeforeLeaving() {
        try {
          return await screen.findByRole("alertdialog");
        } catch (missing) {
          throw new Error(WARNING, { cause: missing });
        }
      }

      it("keeps the note, and the guard, when the refresh of the story fails, and shows that error next to it", async () => {
        const user = newUser();
        await leaveNoteUnsaved(user);
        reloop.routes[`GET /api/stories/${IDEA_ID}`] = () => ({ status: 500, body: { error: "R2 no respondió" } });
        // coming back to the page makes the app ask for the story again
        const askedBefore = reloop.requests.filter(
          (request) => request.method === "GET" && request.path === `/api/stories/${IDEA_ID}`,
        ).length;
        act(() => void window.dispatchEvent(new Event("visibilitychange")));
        await waitFor(() =>
          expect(
            reloop.requests.filter((request) => request.method === "GET" && request.path === `/api/stories/${IDEA_ID}`),
          ).toHaveLength(askedBefore + 1),
        );

        await waitFor(() =>
          expect(
            screen.queryByRole("textbox", { name: "Notas de cómo te fue" }),
            "ERROR: fallar la actualización de la historia desmontó el cuerpo con la nota sin guardar. POR QUÉ: se pierde lo escrito y la protección al salir. CÓMO: en lite/story-page.tsx, mostrá el error solo si no hay datos (story.data) y, con datos, dejá el cuerpo montado con el aviso al lado.",
          ).not.toBeNull(),
        );
        expect((screen.getByRole("textbox", { name: "Notas de cómo te fue" }) as HTMLTextAreaElement).value).toBe(
          WRITTEN,
        );
        expect(await screen.findByText("No se pudo actualizar la historia.")).toBeTruthy();
        expect(tabAsksBeforeClosing()).toBe(true);
      });

      it("without the story in memory, a failed load shows the error and its retry", async () => {
        reloop.routes[`GET /api/stories/${IDEA_ID}`] = () => ({ status: 500, body: { error: "R2 no respondió" } });
        mountAt(`/lite/h/${IDEA_ID}`);
        expect(await screen.findByText("No se pudo abrir la historia.")).toBeTruthy();
        expect(screen.queryByRole("textbox", { name: "Notas de cómo te fue" })).toBeNull();
      });

      it("«Volver» asks first, and the note stays if the person keeps editing", async () => {
        const user = newUser();
        const router = await leaveNoteUnsaved(user);
        await user.click(screen.getByRole("button", { name: "Volver" }));

        expect(await askedBeforeLeaving()).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Seguir editando" }));
        expect(router.state.location.pathname).toBe(`/lite/h/${IDEA_ID}`);
        expect((screen.getByRole("textbox", { name: "Notas de cómo te fue" }) as HTMLTextAreaElement).value).toBe(
          WRITTEN,
        );
      });

      it("leaves when the person chooses to leave without saving, asking only once", async () => {
        const user = newUser();
        const router = await leaveNoteUnsaved(user);
        await user.click(screen.getByRole("button", { name: "Volver" }));
        await user.click(await screen.findByRole("button", { name: "Salir sin guardar" }));

        await waitFor(() => expect(router.state.location.pathname).toBe("/lite/historias"));
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });

      it("a link of the page asks too", async () => {
        const user = newUser();
        const router = await leaveNoteUnsaved(user);
        await user.click(screen.getByRole("link", { name: "Ver el guion" }));
        expect(await askedBeforeLeaving()).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Seguir editando" }));
        expect(router.state.location.pathname).toBe(`/lite/h/${IDEA_ID}`);
      });

      it("the browser's back (the swipe on the phone) asks too", async () => {
        const user = newUser();
        store.set(IDEA_ID, { ...store.get(IDEA_ID)!, status: "published" });
        patchAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
        // the swipe is a real `popstate`, which only the browser's history reports (the memory one never asks the blockers)
        window.history.replaceState(null, "", "/lite/historias");
        const router = createAppRouter({ history: createBrowserHistory() });
        render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
        await act(() => router.navigate({ to: "/lite/h/$id", params: { id: IDEA_ID } }));
        await user.type(await screen.findByRole("textbox", { name: "Notas de cómo te fue" }), WRITTEN);
        await user.tab();
        await screen.findByText("Esto todavía no se guardó. Lo que escribiste sigue acá.");

        act(() => window.history.back());
        expect(await askedBeforeLeaving()).toBeTruthy();
        await user.click(screen.getByRole("button", { name: "Seguir editando" }));
        await waitFor(() => expect(router.state.location.pathname).toBe(`/lite/h/${IDEA_ID}`));
        expect(window.location.pathname).toBe(`/lite/h/${IDEA_ID}`);
      });

      it("waits for a save that is still going and asks when it fails", async () => {
        const user = newUser();
        store.set(IDEA_ID, { ...store.get(IDEA_ID)!, status: "published" });
        let release!: () => void;
        const held = new Promise<void>((settle) => void (release = settle));
        reloop.routes[`PATCH /api/stories/${IDEA_ID}`] = async () => {
          await held;
          return { status: 500, body: { error: "R2 no respondió" } };
        };
        mountAt(`/lite/h/${IDEA_ID}`);
        await user.type(await screen.findByRole("textbox", { name: "Notas de cómo te fue" }), WRITTEN);
        await user.tab();
        await user.click(screen.getByRole("button", { name: "Volver" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        release();

        expect(await askedBeforeLeaving()).toBeTruthy();
      });

      it("with everything saved it leaves at once, without a question", async () => {
        const user = newUser();
        const router = mountAt(`/lite/h/${IDEA_ID}`);
        await user.click(await screen.findByRole("button", { name: "Volver" }));

        await waitFor(() => expect(router.state.location.pathname).toBe("/lite/historias"));
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });

      it("asks the browser to warn before closing or reloading the tab, and only while something is unsaved", async () => {
        const user = newUser();
        store.set(IDEA_ID, { ...store.get(IDEA_ID)!, status: "published" });
        patchAnswer = () => ({ status: 500, body: { error: "R2 no respondió" } });
        mountAt(`/lite/h/${IDEA_ID}`);
        const note = await screen.findByRole("textbox", { name: "Notas de cómo te fue" });
        expect(tabAsksBeforeClosing()).toBe(false);
        await user.type(note, WRITTEN);
        await user.tab();
        await screen.findByText("Esto todavía no se guardó. Lo que escribiste sigue acá.");
        if (!tabAsksBeforeClosing()) throw new Error(WARNING);
      });
    });

    describe("opening it", () => {
      it("says it is loading", async () => {
        let release!: (answer: FakeAnswer) => void;
        reloop.routes[`GET /api/stories/${IDEA_ID}`] = () =>
          new Promise<FakeAnswer>((settle) => void (release = settle));
        mountAt(`/lite/h/${IDEA_ID}`);

        expect(await screen.findByText("Abriendo la historia…")).toBeTruthy();
        await waitFor(() => expect(release).toBeTypeOf("function"));
        release({ status: 200, body: store.get(IDEA_ID) });
        expect(await screen.findByRole("heading", { level: 1, name: TITLE })).toBeTruthy();
      });

      it("a story that does not open is an error with a retry", async () => {
        reloop.routes[`GET /api/stories/${IDEA_ID}`] = { status: 500, body: { error: "R2 no respondió" } };
        mountAt(`/lite/h/${IDEA_ID}`);

        const notice = await screen.findByRole("alert");
        expect(notice.textContent).toContain("No se pudo abrir la historia.");
        reloop.routes[`GET /api/stories/${IDEA_ID}`] = () => ({ status: 200, body: store.get(IDEA_ID) });
        fireEvent.click(within(notice).getByRole("button", { name: "Probar de nuevo" }));
        expect(await screen.findByRole("heading", { level: 1, name: TITLE })).toBeTruthy();
      });

      it("one that was deleted says it no longer exists", async () => {
        reloop.routes[`GET /api/stories/${IDEA_ID}`] = { status: 404, body: { error: "Esa historia no existe" } };
        mountAt(`/lite/h/${IDEA_ID}`);

        expect((await screen.findByRole("alert")).textContent).toContain("Esa historia no existe");
      });
    });
  });
});
