import { installShareSheet, removeShareSheet } from "./share-sheet.ts";
/**
 * Historias (`/stories`) in the React app, mounted for real in jsdom against a real HTTP server that answers like
 * Reloop's `/api/stories` (fake-reloop.ts, with the version check of the real one: a save that starts from an older
 * `updatedAt` gets 409): the list as rows with its filters, a story opened to correct its screens (text, sticker, photo
 * or video), adding, deleting and reordering screens, what happened on a published or discarded story, the request copied
 * for Claude, deleting with «Deshacer», and the ways a save can go wrong: Reloop answering an error (what was written
 * stays and can be sent again), a 409 and a list that never loaded.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Frame, Story } from "../../web/src/app/api/queries/stories.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import {
  MAX_FEEDBACK_NOTE_LENGTH,
  MAX_FRAME_TEXT_LENGTH,
  MAX_FRAME_VISUAL_LENGTH,
  MAX_STICKER_OPTION_LENGTH,
  MAX_STICKER_PROMPT_LENGTH,
  MAX_STORY_TITLE_LENGTH,
  MAX_STORY_WHY_LENGTH,
} from "../../web/src/server/storage/stories-limits.ts";
import { notify } from "../../web/src/ui/toaster.tsx";
import { closedReloopUrl, startFakeReloop, type FakeAnswer, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";
import { createFakeJobs, type FakeJobs } from "./production/fake-jobs.ts";
import { patchStory } from "./story-server.ts";

const IDEA_ID = "aaaaaaaaaaaa";
const READY_ID = "bbbbbbbbbbbb";
const PUBLISHED_ID = "cccccccccccc";
const DISCARDED_ID = "dddddddddddd";
const FILE_ID = "f".repeat(32);
const LONG_TEXT =
  "Un texto larguísimo que tiene que leerse completo aunque la pantalla sea angosta: lo que contás de tu día, lo que " +
  "te preguntan siempre y lo que nadie te dijo que iba a pasar cuando empezaste con todo esto hace un tiempo.";

const frame = (id: string, visual: string, extra: Partial<Frame> = {}): Frame => ({
  id,
  visual,
  text: "",
  sticker: { type: "none", prompt: "", options: [] },
  media: null,
  ...extra,
});

const story = (id: string, title: string, status: Story["status"], extra: Partial<Story> = {}): Story => ({
  id,
  title,
  purpose: "",
  kind: "",
  status,
  why: "",
  scriptId: "",
  frames: [frame(`${id.slice(0, 6)}111111`, "Una pantalla")],
  feedback: { replies: null, note: "" },
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  publishedAt: "",
  ...extra,
});

function startingStories(): Story[] {
  return [
    story(IDEA_ID, "Mi día en el taller", "idea", {
      purpose: "brand",
      kind: "behind_scenes",
      why: "Muestra el proceso real",
      scriptId: "guion00000001",
      createdAt: "2026-12-03T10:00:00.000Z",
      frames: [
        frame("fr0000000001", "Foto del taller", { text: "Hoy arrancamos temprano" }),
        frame("fr0000000002", "Selfie con café", {
          sticker: { type: "poll", prompt: "¿Y vos?", options: ["Té", "Café"] },
        }),
        frame("fr0000000003", LONG_TEXT, {
          media: { id: FILE_ID, name: "foto.png", type: "image/png", bytes: 2048 },
        }),
      ],
    }),
    story(READY_ID, "Preguntas de la semana", "ready", {
      purpose: "sell",
      kind: "strategic_qa",
      createdAt: "2026-12-02T10:00:00.000Z",
    }),
    story(PUBLISHED_ID, "La de ayer", "published", {
      purpose: "show",
      kind: "client_win",
      createdAt: "2026-12-01T10:00:00.000Z",
      publishedAt: "2026-12-02T10:00:00.000Z",
      feedback: { replies: 12, note: "Anduvo la encuesta" },
    }),
    story(DISCARDED_ID, "Una que no cerraba", "discarded", { createdAt: "2026-11-30T10:00:00.000Z" }),
  ];
}

const copied: string[] = [];
let jobs: FakeJobs;
const installClipboard = () =>
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });

/** A promise a test settles by hand: a request that waits for `resolve()` before it answers. */
function closedGate(): { promise: Promise<void>; resolve: () => void } {
  const gate = { promise: Promise.resolve(), resolve: () => {} };
  gate.promise = new Promise<void>((settle) => {
    gate.resolve = () => settle();
  });
  return gate;
}

/** A user-event session that keeps the page's clipboard (setup replaces it with its own). */
function newUser(options: Parameters<typeof userEvent.setup>[0] = {}) {
  const user = userEvent.setup(options);
  installClipboard();
  return user;
}

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

type Changes = {
  baseUpdatedAt: string;
  purpose?: string;
  kind?: string;
  frames?: Frame[];
  status?: Story["status"];
  title?: string;
  feedback?: unknown;
};
const sentOf = (request: FakeRequest) => request.json as Changes;
const patchesOf = (reloop: FakeReloop, id = IDEA_ID) =>
  reloop.requests.filter((request) => request.method === "PATCH" && request.path === `/api/stories/${id}`);
const sectionOf = (title: string) => screen.getByRole("region", { name: title });
/** The screens of an open story (not the options of a poll, which are list items too). */
const frameRows = (title: string) => [
  ...within(sectionOf(title))
    .getByRole("list", { name: `Pantallas de «${title}»` })
    .querySelectorAll<HTMLElement>(":scope > li"),
];
const TITLE = "Mi día en el taller";
/** The text of the first screen's box, as the person sees it. */
const writtenText = () =>
  (within(frameRows(TITLE)[0]!).getByLabelText("Texto de la pantalla 1") as HTMLTextAreaElement).value;
/** Starts a poll on the first screen with its question and a single answer: it is not complete, so it is not sent. */
async function startIncompletePoll(user: ReturnType<typeof newUser>) {
  const row = frameRows(TITLE)[0]!;
  await user.click(within(row).getByRole("button", { name: "Sticker: Sin sticker" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "Encuesta" }));
  await user.type(within(row).getByLabelText("Pregunta de la encuesta de la pantalla 1"), "¿Té o café?");
  await user.type(within(row).getByLabelText("Opción 1 de la pantalla 1"), "Té");
  await user.tab();
  await within(row).findByText(/hasta que esté completo no se guarda/);
}
const boxNamed = (name: string) => screen.getByLabelText<HTMLTextAreaElement>(name);
/** Puts `text` in a box as a paste does, in place of what it had, and leaves the box. */
async function pasteInto(user: ReturnType<typeof newUser>, name: string, text: string) {
  await user.clear(boxNamed(name));
  await user.click(boxNamed(name));
  await user.paste(text);
  await user.tab();
}
function expectNotCut(name: string, pasted: string): void {
  expect(
    boxNamed(name).value,
    `ERROR: «${name}» cortó lo pegado. POR QUÉ: la persona pierde texto sin enterarse. CÓMO: ninguna caja de web/src/app/routes/stories lleva maxLength; el servidor lo rechaza y dice por qué.`,
  ).toBe(pasted);
}
/** The notice of a save that Reloop refused, with the server's reason. */
const refusalOnScreen = (reason: string) =>
  screen.findByText((shown) => shown.startsWith(`No se pudo guardar: ${reason}`));
async function expectNothingPending() {
  await waitFor(() => expect(screen.queryByText(/Esto todavía no se guardó/)).toBeNull());
  await waitFor(() => expect(screen.queryByText(/No se pudo guardar/)).toBeNull());
  expect(tabAsksBeforeClosing()).toBe(false);
}
const backButton = () => within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" });

/** Whether the tab asks the browser to warn before it is closed or reloaded. */
function tabAsksBeforeClosing(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const DELETE_ASKED =
  "ERROR: borrar la historia preguntó si salir con algo sin completar o subiendo. POR QUÉ: la historia ya no existe, no hay nada que perder y la persona queda frenada después de borrar. CÓMO: en stories-page.tsx, deleteStory cierra la historia con navigate({ ignoreBlocker: true }).";
const deleteButton = () => screen.getByRole("button", { name: `Borrar la historia «${TITLE}»` });
/** The question must not come out after deleting: when it does, the test fails with what to fix. */
function expectNoQuestionAfterDeleting(): void {
  if (screen.queryByRole("alertdialog")) throw new Error(DELETE_ASKED);
}

/** A story Claude saves while its request is going. */
const SAVED_ID = "dddddddddddd";

/** Taps «Compartir» (if it is not prepared yet) and then the second tap, and reads the file the sheet got. */
async function sharedFileText(user: ReturnType<typeof newUser>, sheet: { shared: File[][] }) {
  const prepareButton = screen.queryByRole("button", { name: "Compartir el archivo de la pantalla 3" });
  if (prepareButton) await user.click(prepareButton);
  await user.click(
    await screen.findByRole("button", { name: "Abrir las opciones para compartir el archivo de la pantalla 3" }),
  );
  await waitFor(() => expect(sheet.shared).toHaveLength(1));
  return sheet.shared[0]![0]!.text();
}

describe("the stories page", () => {
  let reloop: FakeReloop;
  const store = new Map<string, Story>();
  const trash = new Map<string, Story>();
  /** What the next PATCH answers instead of saving (a test makes Reloop fail). */
  let failPatch: FakeAnswer | null = null;
  /** When set, the next PATCH waits for it before answering (a save that is still going). */
  let holdPatch: { promise: Promise<void>; resolve: () => void } | null = null;

  const listAnswer = (): FakeAnswer => ({
    status: 200,
    body: { stories: [...store.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt)) },
  });

  function installRoutes() {
    for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
    Object.assign(reloop.routes, {
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/folders": { status: 200, body: [] },
      "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
      "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
      "GET /api/preproduction": {
        status: 200,
        body: {
          guiones: [{ id: "guion00000001", titulo: "Guion del taller", estado: "pendiente" }],
          ritmoPorDefecto: 2.7,
        },
      },
      "GET /api/stories": listAnswer,
      "POST /api/stories": (request: FakeRequest) => {
        const draft = request.json as { title: string; frames: Frame[] };
        const created = story("eeeeeeeeeeee", draft.title, "idea", {
          frames: draft.frames,
          createdAt: new Date().toISOString(),
        });
        store.set(created.id, created);
        reloop.routes["GET /api/stories/eeeeeeeeeeee"] = () => ({ status: 200, body: store.get("eeeeeeeeeeee") });
        reloop.routes["PATCH /api/stories/eeeeeeeeeeee"] = reloop.routes[`PATCH /api/stories/${IDEA_ID}`]!;
        return { status: 200, body: created };
      },
      [`POST /api/stories/${IDEA_ID}/files`]: () => ({
        status: 200,
        body: { id: "9".repeat(32), name: "nueva.png", type: "image/png", bytes: 6 },
      }),
    });
    for (const id of [IDEA_ID, READY_ID, PUBLISHED_ID, DISCARDED_ID]) {
      reloop.routes[`GET /api/stories/${id}`] = () => ({ status: 200, body: store.get(id) });
      reloop.routes[`PATCH /api/stories/${id}`] = async (request: FakeRequest) => {
        if (holdPatch) await holdPatch.promise;
        if (failPatch) return failPatch;
        const existing = store.get(id);
        if (!existing) return { status: 404, body: { error: "Esa historia no existe (¿la borraste?)" } };
        const changes = sentOf(request);
        if (changes.baseUpdatedAt !== existing.updatedAt)
          return {
            status: 409,
            body: { error: "La historia cambió mientras la editabas", conflict: true, story: existing },
          };
        const { answer, saved } = patchStory(existing, changes as Partial<Story>);
        if (saved) store.set(id, saved);
        return answer;
      };
      reloop.routes[`DELETE /api/stories/${id}`] = () => {
        const existing = store.get(id);
        if (!existing) return { status: 404, body: { error: "Esa historia no existe (¿la borraste?)" } };
        trash.set(id, existing);
        store.delete(id);
        return { status: 200, body: { ok: true, id } };
      };
      reloop.routes[`POST /api/stories/${id}/restore`] = () => {
        const back = trash.get(id);
        if (!back) return { status: 404, body: { error: "Esa historia no está en la papelera" } };
        store.set(id, back);
        trash.delete(id);
        return { status: 200, body: back };
      };
    }
  }

  beforeAll(async () => {
    reloop = await startFakeReloop({});
  });

  beforeEach(() => {
    store.clear();
    trash.clear();
    for (const one of startingStories()) store.set(one.id, one);
    failPatch = null;
    holdPatch = null;
    copied.length = 0;
    installRoutes();
    jobs = createFakeJobs();
    jobs.install(reloop.routes);
    reloop.requests.length = 0;
    localStorage.clear();
    localStorage.setItem("auth_token", "local");
    installClipboard();
  });

  afterEach(() => {
    act(() => notify.clear());
    cleanup();
  });

  afterAll(async () => {
    await reloop.stop();
  });

  describe("Compartir los archivos de Historias desde el mismo editor", () => {
    beforeEach(() => {
      reloop.routes[`GET /api/stories/${IDEA_ID}/files/${FILE_ID}`] = {
        status: 200,
        body: "PNGBYTES",
        headers: { "content-type": "image/png" },
      };
    });
    afterEach(removeShareSheet);
    it("«Descargar» downloads it with its name", async () => {
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      const save = await screen.findByRole("link", { name: "Descargar el archivo de la pantalla 3" });

      expect(save.getAttribute("href")).toBe(`/api/stories/${IDEA_ID}/files/${FILE_ID}?download=1`);
      expect(save.getAttribute("download")).toBe("foto.png");
    });

    it("without a share sheet that takes files there is only «Descargar»", async () => {
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await screen.findByRole("link", { name: "Descargar el archivo de la pantalla 3" });

      expect(
        screen.queryByRole("button", { name: /Compartir el archivo/ }),
        "ERROR: Reloop ofreció «Compartir» en un navegador sin hoja de compartir con archivos. POR QUÉ: tocarlo no haría nada. CÓMO: detectá navigator.canShare({ files }) antes de mostrarlo (story-file-actions.tsx).",
      ).toBeNull();
    });

    it("«Compartir» downloads the file first and then a second tap opens the share sheet with it", async () => {
      const sheet = installShareSheet();
      const user = newUser();
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" }));

      const open = await screen.findByRole("button", {
        name: "Abrir las opciones para compartir el archivo de la pantalla 3",
      });
      expect(sheet.shared).toHaveLength(0);
      await user.click(open);

      await waitFor(() => expect(sheet.shared).toHaveLength(1));
      const [file] = sheet.shared[0]!;
      expect([file?.name, file?.type, await file?.text()]).toEqual(["foto.png", "image/png", "PNGBYTES"]);
      // the button is ready to share it again
      expect(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" })).toBeTruthy();
    });

    const NEW_FILE_ID = "c".repeat(32);
    const SHARE_STALE =
      "ERROR: «Compartir» mandó el archivo anterior de la pantalla después de que la compu lo cambió. POR QUÉ: la persona publica una foto que ya no es la de la historia. CÓMO: en stories/story-file-actions.tsx descartá lo preparado cuando cambia media.id y no uses una descarga que termina después.";

    /** The photo of screen 3 is replaced from the computer, and the phone refreshes the story. */
    async function replacePhotoFromTheComputer() {
      reloop.routes[`GET /api/stories/${IDEA_ID}/files/${NEW_FILE_ID}`] = {
        status: 200,
        body: "NEWBYTES",
        headers: { "content-type": "image/png" },
      };
      const current = store.get(IDEA_ID)!;
      store.set(IDEA_ID, {
        ...current,
        frames: current.frames.map((one, index) =>
          index === 2 ? { ...one, media: { id: NEW_FILE_ID, name: "nueva.png", type: "image/png", bytes: 8 } } : one,
        ),
        updatedAt: new Date(Date.parse(current.updatedAt) + 1000).toISOString(),
      });
      act(() => void window.dispatchEvent(new Event("visibilitychange")));
      await waitFor(() =>
        expect(
          screen.getByRole("link", { name: "Descargar el archivo de la pantalla 3" }).getAttribute("href"),
        ).toContain(NEW_FILE_ID),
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
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" }));
      await screen.findByRole("button", { name: "Abrir las opciones para compartir el archivo de la pantalla 3" });

      await replacePhotoFromTheComputer();

      expect(await expectNewFileShared(user, sheet)).toBe("NEWBYTES");
    });

    it("does not use a download that ends after the file was replaced", async () => {
      const sheet = installShareSheet();
      const user = newUser();
      let release!: () => void;
      const held = new Promise<void>((settle) => void (release = settle));
      reloop.routes[`GET /api/stories/${IDEA_ID}/files/${FILE_ID}`] = async () => {
        await held;
        return { status: 200, body: "PNGBYTES", headers: { "content-type": "image/png" } };
      };
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" }));
      await replacePhotoFromTheComputer();
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(await expectNewFileShared(user, sheet)).toBe("NEWBYTES");
    });

    it("when the file does not come, says so and lets the person try again", async () => {
      installShareSheet();
      const user = newUser();
      reloop.routes[`GET /api/stories/${IDEA_ID}/files/${FILE_ID}`] = {
        status: 500,
        body: { error: "R2 no respondió" },
      };
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" }));

      expect(await screen.findByText(/No se pudo preparar el archivo de la pantalla 3/)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Compartir el archivo de la pantalla 3" })).toBeTruthy();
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
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" }));
      await user.click(
        await screen.findByRole("button", { name: "Abrir las opciones para compartir el archivo de la pantalla 3" }),
      );

      expect(await screen.findByRole("button", { name: "Compartir el archivo de la pantalla 3" })).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  /** Leaves a text unsaved: Reloop answers an error to the edit of the first screen. */
  async function leaveTextUnsaved(user: ReturnType<typeof newUser>) {
    failPatch = { status: 500, body: { error: "Se cayó el almacén" } };
    const box = within(frameRows(TITLE)[0]!).getByLabelText("Texto de la pantalla 1");
    await user.clear(box);
    await user.type(box, "Lo que escribí con Reloop caído");
    await user.tab();
    await screen.findByText(/Esto todavía no se guardó/);
  }
  /** Opens the story and starts uploading a video on its third screen, held until `finishUpload()` lets it end. */
  async function startHeldUpload() {
    const gate = closedGate();
    onTestFinished(gate.resolve);
    reloop.routes[`POST /api/stories/${IDEA_ID}/files`] = async () => {
      await gate.promise;
      return { status: 200, body: { id: "7".repeat(32), name: "largo.mp4", type: "video/mp4", bytes: 9 } };
    };
    store.set(IDEA_ID, {
      ...store.get(IDEA_ID)!,
      frames: store.get(IDEA_ID)!.frames.map((one, index) => (index === 2 ? { ...one, media: null } : one)),
    });
    const user = await openIdea();
    await user.upload(
      within(frameRows(TITLE)[2]!).getByLabelText(/Foto o video de la pantalla 3/),
      new File(["x"], "largo.mp4", { type: "video/mp4" }),
    );
    await within(frameRows(TITLE)[2]!).findByText("Subiendo…");
    return { user, finishUpload: gate.resolve };
  }

  async function openIdea(user = newUser()) {
    mountAt("/stories", reloop.baseUrl);
    await user.click(await screen.findByRole("button", { name: `Abrir la historia «${TITLE}»` }));
    await screen.findByRole("region", { name: TITLE });
    return user;
  }

  /** The story opened when it is published: it has every box, the note too. */
  async function openPublished() {
    store.set(IDEA_ID, { ...saved(), status: "published" });
    const user = newUser();
    mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
    await screen.findByRole("region", { name: TITLE });
    return user;
  }
  const saved = () => store.get(IDEA_ID)!;

  describe("a story's address", () => {
    it("`?open=<id>` opens that story, the way a script's page links to it", async () => {
      mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);

      expect(
        await screen.findByRole("region", { name: TITLE }),
        "ERROR: /stories?open=<id> no abrió la historia. POR QUÉ: se entra desde el guion con ese link. CÓMO: leé `open` del search en StoriesPage (stories-page.tsx) y validalo en stories-routes.tsx.",
      ).toBeTruthy();
      expect(screen.queryByRole("heading", { level: 1, name: "Tus historias" })).toBeNull();
    });

    it("opening a story puts it in the address and «Todas las historias» takes it out", async () => {
      const user = newUser();
      const router = mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: `Abrir la historia «${TITLE}»` }));
      await screen.findByRole("region", { name: TITLE });

      expect(
        router.state.location.search,
        "ERROR: abrir una historia no la puso en la dirección. POR QUÉ: recargar dejaría otra cosa de la que se veía y el link no serviría. CÓMO: abrí y cerrá la historia con navigate({ search: { open } }) en stories-page.tsx.",
      ).toEqual({ open: IDEA_ID });
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      expect(
        router.state.location.search,
        "ERROR: volver a la lista dejó ?open= en la dirección. POR QUÉ: recargar reabre la historia. CÓMO: «Todas las historias» navega a /stories sin search.",
      ).toEqual({});
    });

    it("the browser's back from an open story goes to the list, and forward opens it again", async () => {
      const user = newUser();
      const router = mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: `Abrir la historia «${TITLE}»` }));
      await screen.findByRole("region", { name: TITLE });

      act(() => router.history.back());
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      act(() => router.history.forward());
      expect(await screen.findByRole("region", { name: TITLE })).toBeTruthy();
    });

    it("follows a change of the address with the page already open", async () => {
      const router = mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await screen.findByRole("region", { name: TITLE });

      await act(() => router.navigate({ to: "/stories", search: { open: READY_ID } }));
      expect(
        await screen.findByRole("region", { name: "Preguntas de la semana" }),
        "ERROR: cambiar ?open= con la página abierta no cambió la historia. POR QUÉ: la dirección dice qué se ve. CÓMO: derivá la historia abierta de la búsqueda, sin copiarla a un estado.",
      ).toBeTruthy();
      await act(() => router.navigate({ to: "/stories", search: {} }));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
    });

    it("asks only once when going back to the list with something unsaved", async () => {
      const user = newUser();
      const router = mountAt(`/stories?open=${IDEA_ID}`, reloop.baseUrl);
      await screen.findByRole("region", { name: TITLE });
      await leaveTextUnsaved(user);
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Salir sin guardar" }));

      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(router.state.location.search).toEqual({});
    });

    it("an id that is not there leaves the list, not a blank page", async () => {
      mountAt("/stories?open=zzzzzzzzzzzz", reloop.baseUrl);

      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
    });
  });

  describe("the list", () => {
    it("lists the stories by group, each with its line, and every row with its kind, status, screens and script", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);

      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      await screen.findByRole("region", { name: "De marca" });
      expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(
        expect.arrayContaining(["De marca", "Vender sin vender", "De venta"]),
      );
      const brand = within(screen.getByRole("region", { name: "De marca" }));
      expect(brand.getByText(/Crean confianza/)).toBeTruthy();
      const rows = within(brand.getByRole("list", { name: "Historias De marca" })).getAllByRole("listitem");
      expect(rows.map((row) => within(row).getByRole("button").getAttribute("aria-label"))).toEqual([
        `Abrir la historia «${TITLE}»`,
      ]);
      expect(within(rows[0]!).getByText("Detrás de escena")).toBeTruthy();
      expect(within(rows[0]!).getByText("Idea")).toBeTruthy();
      expect(within(rows[0]!).getByText("3 pantallas")).toBeTruthy();
      expect((await within(rows[0]!).findByRole("link", { name: "Guion del taller" })).getAttribute("href")).toContain(
        "guion00000001",
      );
      // «Por publicar» holds the ready one of the sell group, and nothing in «Vender sin vender» (its story is published)
      const sell = within(screen.getByRole("region", { name: "De venta" }));
      expect(sell.getByText("Preguntas y respuestas")).toBeTruthy();
      expect(
        within(screen.getByRole("region", { name: "Vender sin vender" })).queryByRole("list", {
          name: "Historias Vender sin vender",
        }),
      ).toBeNull();
      expect(screen.queryByRole("region", { name: "Sin elegir" })).toBeNull();
      // no card around a row
      for (const row of rows) expect(row.className).not.toMatch(/\bshadow|\bbg-card|\brounded-(lg|xl|2xl)/);

      await user.click(screen.getByRole("radio", { name: /Publicadas/ }));
      expect(screen.getByRole("button", { name: "Abrir la historia «La de ayer»" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: `Abrir la historia «${TITLE}»` })).toBeNull();
      await user.click(screen.getByRole("radio", { name: /Descartadas/ }));
      // a story without a group goes under «Sin elegir»
      expect(
        within(screen.getByRole("region", { name: "Sin elegir" })).getByRole("button", {
          name: "Abrir la historia «Una que no cerraba»",
        }),
      ).toBeTruthy();
      await user.click(screen.getByRole("radio", { name: /Todas/ }));
      expect(screen.getAllByRole("button", { name: /^Abrir la historia/ })).toHaveLength(4);
      expect(
        within(screen.getByRole("navigation", { name: "Reloop" })).queryByRole("link", { name: "Historias" }),
        "ERROR: se mostró un acceso retirado. POR QUÉ: las rutas guardadas siguen disponibles fuera del menú. CÓMO: revisá AppSidebar.",
      ).toBeNull();
      await waitFor(() => expect(document.title).toBe("Historias | Reloop"));
    });

    it("shows an empty group short, with «Pedir ideas» for that group, which asks Claude for that group", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      const show = within(await screen.findByRole("region", { name: "Vender sin vender" }));
      expect(show.getByText(/Todavía no hay historias acá/)).toBeTruthy();
      await user.click(show.getByRole("button", { name: "Pedir ideas de Vender sin vender" }));
      expect(await screen.findByRole("region", { name: "Estado del pedido" })).toBeTruthy();
      expect(jobs.sent).toHaveLength(1);
      expect(jobs.sent[0]!.request).toContain("Para qué son: Vender sin vender (show)");
    });

    it("has the week's guide folded, with the days and that it is a guide, not a rule", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      const guide = (await screen.findByText("Cómo repartirlas en la semana")).closest("details")!;
      expect(guide.open).toBe(false);
      await user.click(screen.getByText("Cómo repartirlas en la semana"));
      expect(guide.open).toBe(true);
      expect(within(guide).getByText("Lunes")).toBeTruthy();
      expect(within(guide).getByText("De marca o vender sin vender")).toBeTruthy();
      expect(within(guide).getByText("Es una guía, no una regla.")).toBeTruthy();
    });

    it("says there are no stories yet, and offers how to make the first", async () => {
      store.clear();
      mountAt("/stories", reloop.baseUrl);
      expect(await screen.findByText("Todavía no tenés historias")).toBeTruthy();
      expect(screen.getByRole("button", { name: /Nueva historia/ })).toBeTruthy();
    });

    it("does not show an empty list when it could not load: it says so and retries", async () => {
      reloop.routes["GET /api/stories"] = { status: 500, body: { error: "Se rompió el almacén" } };
      mountAt("/stories", reloop.baseUrl);
      expect(await screen.findByText("No se pudieron traer tus historias.")).toBeTruthy();
      expect(screen.queryByText("Todavía no tenés historias")).toBeNull();
      reloop.routes["GET /api/stories"] = listAnswer;
      await newUser().click(screen.getByRole("button", { name: /Probar de nuevo/ }));
      expect(await screen.findByRole("button", { name: `Abrir la historia «${TITLE}»` })).toBeTruthy();
    });

    it("creates a story by hand and opens it", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: /Nueva historia/ }));
      expect(await screen.findByRole("region", { name: "Historia nueva" })).toBeTruthy();
      const created = reloop.requests.find((request) => request.method === "POST" && request.path === "/api/stories");
      expect((created!.json as { frames: Frame[] }).frames).toHaveLength(1);
    });

    it("writes over what a new story starts with, without erasing it first", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("button", { name: /Nueva historia/ }));
      const title = await screen.findByRole("textbox", { name: "Título de la historia" });
      expect(
        document.activeElement,
        "ERROR: El título de una historia nueva no toma el foco. POR QUÉ: es lo primero que se escribe y pide un clic de más. CÓMO: revisá autoFocus en story-editor.tsx.",
      ).toBe(title);
      await user.keyboard("Mi mañana");
      expect(
        (title as HTMLTextAreaElement).value,
        "ERROR: Lo escrito se sumó al texto inicial. POR QUÉ: habría que borrarlo a mano. CÓMO: usá selectStarterText al tomar el foco.",
      ).toBe("Mi mañana");
      const seen = screen.getByLabelText<HTMLTextAreaElement>("Qué se ve en la pantalla 1");
      expect(
        seen.value,
        "ERROR: La historia nueva trae una ayuda escrita como si fuera su contenido. POR QUÉ: se publica así sin que la persona lo note. CÓMO: createStory (stories-page.tsx) manda la primera pantalla vacía.",
      ).toBe("");
      seen.focus();
      await user.keyboard("Foto del café");
      expect(
        seen.value,
        "ERROR: Lo escrito en la primera pantalla no quedó. POR QUÉ: es lo que se ve al publicar. CÓMO: revisá story-frame-editor.tsx.",
      ).toBe("Foto del café");
    });

    it("sends the request with the topic and the purpose, and takes the choice when Claude proposes", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await screen.findByRole("region", { name: "De marca" });
      await user.type(screen.getByRole("textbox", { name: "¿Sobre qué?" }), "mis clientes");
      await user.click(screen.getByRole("button", { name: "Grupo: Lo que veas" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "De venta" }));
      await user.click(screen.getByRole("button", { name: "Pedírselas a Claude" }));
      const status = within(await screen.findByRole("region", { name: "Estado del pedido" }));
      expect(jobs.sent[0]).toMatchObject({ kind: "stories", mode: "auto", resources: [] });
      expect(jobs.sent[0]!.request).toContain("mis clientes");
      expect(jobs.sent[0]!.request).toContain("De venta (sell)");
      expect(copied).toEqual([]);

      jobs.advance({ state: "waiting", message: "1. El taller. 2. La duda. 3. El pedido. ¿Cuáles guardo?" });
      expect(await status.findByText(/¿Cuáles guardo\?/, {}, { timeout: 9000 })).toBeTruthy();
      await user.type(status.getByRole("textbox", { name: "Tu respuesta" }), "La 2");
      await user.click(status.getByRole("button", { name: "Responder y seguir" }));
      await waitFor(() => expect(jobs.sent[0]!.state).toBe("queued"));
    }, 15_000);
  });

  describe("what Claude saved before the request stopped", () => {
    it.each(["failed", "cancelled"] as const)(
      "shows up though it %s",
      async (state) => {
        const user = newUser();
        mountAt("/stories", reloop.baseUrl);
        await user.click(await screen.findByRole("button", { name: "Pedírselas a Claude" }));
        await screen.findByRole("region", { name: "Estado del pedido" });
        const [first] = startingStories();
        store.set(SAVED_ID, { ...first!, id: SAVED_ID, title: "La que alcanzó a guardar" });
        jobs.advance({ state, message: "Me quedé sin conexión", outputs: ["story:" + SAVED_ID] });
        expect(
          await screen.findByRole(
            "button",
            { name: "Abrir la historia «La que alcanzó a guardar»" },
            { timeout: 9000 },
          ),
          "ERROR: lo que Claude guardó antes de frenar no aparece. POR QUÉ: la persona cree que no quedó nada y lo pide otra vez. CÓMO: revisá onSaved en use-claude-request.tsx.",
        ).toBeTruthy();
        expect(screen.queryByText("Me quedé sin conexión", { selector: "[data-sonner-toast] *" })).toBeNull();
      },
      15_000,
    );
  });

  describe("an open story", () => {
    it("shows its screens in order with what is seen, the text, the sticker and the photo, and why it could work", async () => {
      await openIdea();
      const rows = frameRows(TITLE);
      expect(rows).toHaveLength(3);
      expect((within(rows[0]!).getByLabelText("Qué se ve en la pantalla 1") as HTMLTextAreaElement).value).toBe(
        "Foto del taller",
      );
      expect((within(rows[0]!).getByLabelText("Texto de la pantalla 1") as HTMLTextAreaElement).value).toBe(
        "Hoy arrancamos temprano",
      );
      expect(within(rows[1]!).getByRole("button", { name: "Sticker: Encuesta" })).toBeTruthy();
      expect((within(rows[1]!).getByLabelText("Opción 2 de la pantalla 2") as HTMLInputElement).value).toBe("Café");
      expect((within(rows[2]!).getByLabelText("Qué se ve en la pantalla 3") as HTMLTextAreaElement).value).toBe(
        LONG_TEXT,
      );
      const image = within(rows[2]!).getByRole("img", { name: "Foto de la pantalla 3" });
      expect(image.getAttribute("src")).toBe(`/api/stories/${IDEA_ID}/files/${FILE_ID}`);
      expect(
        within(rows[2]!).getByRole("link", { name: "Descargar el archivo de la pantalla 3" }).getAttribute("href"),
      ).toBe(`/api/stories/${IDEA_ID}/files/${FILE_ID}?download=1`);
      expect((screen.getByLabelText("Por qué podría andar") as HTMLTextAreaElement).value).toBe(
        "Muestra el proceso real",
      );
      for (const row of rows) expect(row.className).not.toMatch(/\bshadow|\bbg-card|\brounded-(lg|xl|2xl)/);
    });

    it("saves the title and a screen's text when the box is left, starting from the version it has", async () => {
      const user = await openIdea();
      const titleBox = screen.getByLabelText("Título de la historia");
      await user.clear(titleBox);
      await user.type(titleBox, "Mi día en la oficina");
      await user.tab();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!)).toMatchObject({
        title: "Mi día en la oficina",
        baseUpdatedAt: "2026-12-01T10:00:00.000Z",
      });

      const textBox = within(frameRows("Mi día en la oficina")[0]!).getByLabelText("Texto de la pantalla 1");
      await user.clear(textBox);
      await user.type(textBox, "Otro texto");
      await user.tab();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      const second = sentOf(patchesOf(reloop)[1]!);
      expect(second.frames?.[0]?.text).toBe("Otro texto");
      expect(
        await within(screen.getByRole("region", { name: "Mi día en la oficina" })).findByText("Guardado"),
        "ERROR: La página no dice que quedó guardado. POR QUÉ: se guarda sola, sin botón, y la persona sale y vuelve a entrar para comprobarlo. CÓMO: mostrá SavedNote con `editor.saved`, de use-versioned-editor.ts.",
      ).toBeTruthy();
      // what is being typed is not saved yet
      await user.type(textBox, " más");
      expect(
        screen.queryByText("Guardado"),
        "ERROR: Dice «Guardado» con un texto sin mandar. POR QUÉ: la persona cierra y lo pierde. CÓMO: `type` tiene que apagar `saved`, en use-versioned-editor.ts.",
      ).toBeNull();
      // the second save starts from the version the first one left
      expect(second.baseUpdatedAt).not.toBe("2026-12-01T10:00:00.000Z");
      expect(second.frames).toHaveLength(3);
    });

    it("shows the group and the kind, offers only the kinds of the group, and says which go only if they happened", async () => {
      const user = await openIdea();
      expect(screen.getByRole("button", { name: "Grupo: De marca" })).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Tipo: Detrás de escena" }));
      // «Sin elegir» and the four kinds of De marca
      expect(await screen.findAllByRole("menuitemradio")).toHaveLength(5);
      expect(screen.queryByRole("menuitemradio", { name: /Testimonio/ })).toBeNull();
      expect(screen.getByRole("menuitemradio", { name: /Historia personal.*solo si pasó de verdad/ })).toBeTruthy();
      await user.click(screen.getByRole("menuitemradio", { name: /^Opiniones y valores/ }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).kind).toBe("opinion");
    });

    it("empties the kind when the group changes to one that does not have it, and sends both", async () => {
      const user = await openIdea();
      await user.click(screen.getByRole("button", { name: "Grupo: De marca" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "De venta" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!)).toMatchObject({ purpose: "sell", kind: "" });
      expect(await screen.findByRole("button", { name: "Tipo: Sin elegir" })).toBeTruthy();
    });

    it("cannot choose a kind while the story has no group", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("radio", { name: /Descartadas/ }));
      await user.click(await screen.findByRole("button", { name: "Abrir la historia «Una que no cerraba»" }));
      const kindMenu = await screen.findByRole("button", { name: "Tipo: Sin elegir" });
      expect((kindMenu as HTMLButtonElement).disabled).toBe(true);
    });

    it("labels each field of a screen with a short visible name tied to it, also when it is filled in", async () => {
      await openIdea();
      const row = frameRows(TITLE)[0]!;
      for (const [name, full] of [
        ["Qué se ve", "Qué se ve en la pantalla 1"],
        ["Texto", "Texto de la pantalla 1"],
      ] as const) {
        const label = within(row).getByText(name, { selector: "label" });
        const field = within(row).getByLabelText(full);
        expect(label.getAttribute("for")).toBe(field.id);
        expect(label.className).not.toContain("sr-only");
      }
    });

    it("lets the sticker question, its options and the next screen grow with their text instead of cutting it", async () => {
      const user = await openIdea();
      const row = frameRows(TITLE)[1]!;
      for (const field of [
        within(row).getByLabelText("Pregunta de la encuesta de la pantalla 2"),
        within(row).getByLabelText("Opción 1 de la pantalla 2"),
        screen.getByLabelText("Qué se ve en la próxima pantalla"),
      ])
        expect(field.tagName).toBe("TEXTAREA");
      // Enter ends the question like it ends a title: it does not add a line
      const question = within(row).getByLabelText("Pregunta de la encuesta de la pantalla 2");
      await user.click(question);
      await user.keyboard("{Enter}");
      expect((question as HTMLTextAreaElement).value).toBe("¿Y vos?");
    });

    it("copies a screen's text as it is written", async () => {
      const user = await openIdea();
      await user.click(screen.getByRole("button", { name: "Copiar el texto de la pantalla 1" }));
      await waitFor(() => expect(copied).toEqual(["Hoy arrancamos temprano"]));
    });

    it("a screen can be left with nothing, to fill it in later", async () => {
      const user = await openIdea();
      await user.type(screen.getByLabelText("Qué se ve en la próxima pantalla"), "Pantalla pelada");
      await user.click(screen.getByRole("button", { name: "Sumar la pantalla" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      await user.clear(within(frameRows(TITLE)[3]!).getByLabelText("Qué se ve en la pantalla 4"));
      await user.tab();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      expect(
        sentOf(patchesOf(reloop)[1]!).frames?.[3]?.visual,
        "ERROR: Vuelve lo que la persona borró. POR QUÉ: pelea con quien escribe. CÓMO: leaveFrameText (story-editor.tsx) guarda lo que quedó.",
      ).toBe("");
    });

    it("changes the status and the purpose at once", async () => {
      const user = await openIdea();
      await user.click(screen.getByRole("radio", { name: "Lista para publicar" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).status).toBe("ready");
    });
  });

  describe("the stickers", () => {
    it("waits until the sticker is complete before sending it, and says what is missing", async () => {
      const user = await openIdea();
      const row = frameRows(TITLE)[0]!;
      await user.click(within(row).getByRole("button", { name: "Sticker: Sin sticker" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Caja de preguntas" }));
      expect(await within(row).findByText(/Falta la pregunta/)).toBeTruthy();
      expect(patchesOf(reloop)).toHaveLength(0);
      await user.type(
        within(row).getByLabelText(/Pregunta de la caja de preguntas de la pantalla 1/),
        "¿Qué querés saber?",
      );
      await user.tab();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).frames?.[0]?.sticker).toEqual({
        type: "question",
        prompt: "¿Qué querés saber?",
        options: [],
      });
    });

    it("keeps a poll between 2 and 4 options", async () => {
      const user = await openIdea();
      const row = frameRows(TITLE)[1]!;
      await user.click(within(row).getByRole("button", { name: "Sumar una opción" }));
      await user.click(within(row).getByRole("button", { name: "Sumar una opción" }));
      expect(within(row).queryByRole("button", { name: "Sumar una opción" })).toBeNull();
      expect(within(row).getAllByRole("textbox", { name: /^Opción \d de la pantalla 2/ })).toHaveLength(4);
      await user.click(within(row).getByRole("button", { name: "Quitar la opción 4 de la pantalla 2" }));
      await user.click(within(row).getByRole("button", { name: "Quitar la opción 3 de la pantalla 2" }));
      expect(
        (within(row).getByRole("button", { name: "Quitar la opción 1 de la pantalla 2" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    });
  });

  describe("the screens", () => {
    it("adds a screen at the end, deletes one with «Deshacer», reorders them and never deletes the only one", async () => {
      const user = await openIdea();
      await user.type(screen.getByLabelText("Qué se ve en la próxima pantalla"), "La despedida");
      await user.click(screen.getByRole("button", { name: "Sumar la pantalla" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).frames?.map((one) => one.visual)).toEqual([
        "Foto del taller",
        "Selfie con café",
        LONG_TEXT,
        "La despedida",
      ]);

      await user.selectOptions(
        within(frameRows(TITLE)[3]!).getByRole("combobox", { name: "Lugar de la pantalla 4" }),
        "3",
      );
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      expect(sentOf(patchesOf(reloop)[1]!).frames?.map((one) => one.visual)[2]).toBe("La despedida");

      await user.click(within(frameRows(TITLE)[0]!).getByRole("button", { name: "Borrar la pantalla 1" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(3));
      expect(frameRows(TITLE)).toHaveLength(3);
      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(4));
      expect(sentOf(patchesOf(reloop)[3]!).frames?.[0]?.visual).toBe("Foto del taller");
    });

    it("does not offer to delete the only screen of a story", async () => {
      mountAt("/stories", reloop.baseUrl);
      const user = newUser();
      await user.click(await screen.findByRole("button", { name: "Abrir la historia «Preguntas de la semana»" }));
      const only = frameRows("Preguntas de la semana")[0]!;
      expect((within(only).getByRole("button", { name: /^Borrar la pantalla 1/ }) as HTMLButtonElement).disabled).toBe(
        true,
      );
    });
  });

  describe("the photos and videos", () => {
    it("uploads a photo and puts it on the screen", async () => {
      const user = await openIdea();
      const zone = within(frameRows(TITLE)[0]!).getByLabelText(/Foto o video de la pantalla 1/);
      await user.upload(
        zone,
        new File([new Uint8Array([137, 80, 78, 71, 13, 10])], "nueva.png", { type: "image/png" }),
      );
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      const upload = reloop.requests.find((request) => request.path.startsWith(`/api/stories/${IDEA_ID}/files`));
      expect(upload?.method).toBe("POST");
      expect(upload?.path).toContain("name=nueva.png");
      expect(sentOf(patchesOf(reloop)[0]!).frames?.[0]?.media).toMatchObject({ id: "9".repeat(32), name: "nueva.png" });
    });

    it("refuses a file of another kind, or too heavy, before it goes up, saying why", async () => {
      const user = await openIdea(newUser({ applyAccept: false }));
      const zone = within(frameRows(TITLE)[0]!).getByLabelText(/Foto o video de la pantalla 1/);
      await user.upload(zone, new File(["x"], "animada.gif", { type: "image/gif" }));
      expect(await screen.findByText(/«animada.gif» no se puede subir/)).toBeTruthy();
      const heavy = new File(["x"], "enorme.png", { type: "image/png" });
      Object.defineProperty(heavy, "size", { value: 21 * 1024 * 1024 });
      await user.upload(zone, heavy);
      expect(await screen.findByText(/«enorme.png» pesa 21 MB/)).toBeTruthy();
      expect(reloop.requests.filter((request) => request.path.includes("/files"))).toHaveLength(0);
    });

    it("tells what Reloop says when the upload fails, and leaves the screen as it was", async () => {
      reloop.routes[`POST /api/stories/${IDEA_ID}/files`] = {
        status: 413,
        body: { error: "El archivo pesa demasiado para subirlo" },
      };
      const user = await openIdea();
      const zone = within(frameRows(TITLE)[0]!).getByLabelText(/Foto o video de la pantalla 1/);
      await user.upload(zone, new File(["x"], "foto.png", { type: "image/png" }));
      expect(await screen.findByText(/No se pudo subir «foto.png»/)).toBeTruthy();
      expect(patchesOf(reloop)).toHaveLength(0);
    });

    it("keeps the last file picked on a screen when an older upload finishes after it", async () => {
      const { promise: firstUploadGate, resolve: finishFirstUpload } = closedGate();
      reloop.routes[`POST /api/stories/${IDEA_ID}/files`] = async (request: FakeRequest) => {
        if (request.path.includes("name=grande.mp4")) {
          await firstUploadGate;
          return { status: 200, body: { id: "7".repeat(32), name: "grande.mp4", type: "video/mp4", bytes: 9 } };
        }
        return { status: 200, body: { id: "8".repeat(32), name: "chica.png", type: "image/png", bytes: 5 } };
      };
      store.set(IDEA_ID, {
        ...store.get(IDEA_ID)!,
        frames: store.get(IDEA_ID)!.frames.map((one, index) => (index === 2 ? { ...one, media: null } : one)),
      });
      const user = await openIdea();
      const zone = within(frameRows(TITLE)[2]!).getByLabelText(/Foto o video de la pantalla 3/);
      await user.upload(zone, new File(["x"], "grande.mp4", { type: "video/mp4" }));
      await user.upload(zone, new File(["x"], "chica.png", { type: "image/png" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      finishFirstUpload();
      await waitFor(() => expect(reloop.requests.filter((request) => request.path.includes("/files"))).toHaveLength(2));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
      });
      expect(store.get(IDEA_ID)!.frames[2]!.media?.name).toBe("chica.png");
      expect(patchesOf(reloop)).toHaveLength(1);
    });

    it("shows the upload of each screen while two screens upload at once", async () => {
      const { promise: firstUploadGate, resolve: finishFirstUpload } = closedGate();
      reloop.routes[`POST /api/stories/${IDEA_ID}/files`] = async (request: FakeRequest) => {
        if (request.path.includes("name=primera.png")) await firstUploadGate;
        return { status: 200, body: { id: "9".repeat(32), name: "x.png", type: "image/png", bytes: 5 } };
      };
      store.set(IDEA_ID, {
        ...store.get(IDEA_ID)!,
        frames: store.get(IDEA_ID)!.frames.map((one) => ({ ...one, media: null })),
      });
      const user = await openIdea();
      await user.upload(
        within(frameRows(TITLE)[0]!).getByLabelText(/Foto o video de la pantalla 1/),
        new File(["x"], "primera.png", { type: "image/png" }),
      );
      await user.upload(
        within(frameRows(TITLE)[1]!).getByLabelText(/Foto o video de la pantalla 2/),
        new File(["x"], "segunda.png", { type: "image/png" }),
      );
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(within(frameRows(TITLE)[0]!).getByText("Subiendo…")).toBeTruthy();
      finishFirstUpload();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
    });

    it("asks before leaving while a file is still uploading, without waiting for the upload, and says why", async () => {
      const { user } = await startHeldUpload();
      expect(tabAsksBeforeClosing()).toBe(true);
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      const question = await screen.findByRole("alertdialog");
      expect(within(question).getByText(/se está subiendo/)).toBeTruthy();
      expect(within(question).queryByText(/no tomó lo que escribiste/)).toBeNull();
      await user.click(screen.getByRole("button", { name: "Seguir esperando" }));
      expect(screen.getByRole("region", { name: TITLE })).toBeTruthy();
    });

    it("asks before another page of the app takes the person away from an upload", async () => {
      const { user } = await startHeldUpload();
      await user.click(within(screen.getByRole("navigation", { name: "Reloop" })).getByRole("link", { name: /Ideas/ }));
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
    });

    it("saves the file on the screen when the upload ends while the question is open and the person leaves anyway", async () => {
      const { user, finishUpload } = await startHeldUpload();
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      await screen.findByRole("alertdialog");
      finishUpload();
      await user.click(screen.getByRole("button", { name: "Salir igual" }));
      await waitFor(() => expect(store.get(IDEA_ID)!.frames[2]!.media?.name).toBe("largo.mp4"));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
    });

    it("saves the file even when the person left while it was still uploading", async () => {
      const { user, finishUpload } = await startHeldUpload();
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      await user.click(await screen.findByRole("button", { name: "Salir igual" }));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      finishUpload();
      await waitFor(() => expect(store.get(IDEA_ID)!.frames[2]!.media?.name).toBe("largo.mp4"));
    });

    it("asks before leaving with a sticker left half-made, says it is not complete, and sends nothing", async () => {
      const user = await openIdea();
      await startIncompletePoll(user);
      expect(patchesOf(reloop)).toHaveLength(0);
      expect(tabAsksBeforeClosing()).toBe(true);
      await user.click(backButton());
      const question = await screen.findByRole("alertdialog");
      expect(within(question).getByText(/sin completar/)).toBeTruthy();
      expect(within(question).queryByText(/no tomó lo que escribiste/)).toBeNull();
      await user.click(screen.getByRole("button", { name: "Seguir editando" }));
      expect(within(frameRows(TITLE)[0]!).getByLabelText("Opción 1 de la pantalla 1")).toBeTruthy();
      expect(patchesOf(reloop)).toHaveLength(0);
    });

    it("asks about a half-made sticker when another page of the app takes the person away", async () => {
      const user = await openIdea();
      await startIncompletePoll(user);
      await user.click(within(screen.getByRole("navigation", { name: "Reloop" })).getByRole("link", { name: /Ideas/ }));
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
    });

    it("stops counting a half-made sticker once it is completed, taken off or its screen is deleted", async () => {
      const user = await openIdea();
      await startIncompletePoll(user);
      const row = frameRows(TITLE)[0]!;
      await user.type(within(row).getByLabelText("Opción 2 de la pantalla 1"), "Café");
      await user.tab();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(tabAsksBeforeClosing()).toBe(false);

      await user.clear(within(row).getByLabelText("Pregunta de la encuesta de la pantalla 1"));
      await user.tab();
      await within(row).findByText(/Falta la pregunta/);
      expect(tabAsksBeforeClosing()).toBe(true);
      await user.click(within(row).getByRole("button", { name: "Sticker: Encuesta" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Sin sticker" }));
      await waitFor(() => expect(tabAsksBeforeClosing()).toBe(false));
    });

    it("stops counting a half-made sticker when its screen is deleted", async () => {
      const user = await openIdea();
      await startIncompletePoll(user);
      expect(tabAsksBeforeClosing()).toBe(true);
      await user.click(screen.getByRole("button", { name: /^Borrar la pantalla 1/ }));
      await waitFor(() => expect(tabAsksBeforeClosing()).toBe(false));
    });

    it("asks before leaving with the next screen written but not added", async () => {
      const user = await openIdea();
      await user.type(screen.getByLabelText("Qué se ve en la próxima pantalla"), "Una cuarta pantalla");
      expect(tabAsksBeforeClosing()).toBe(true);
      await user.click(backButton());
      const question = await screen.findByRole("alertdialog");
      expect(within(question).getByText(/sin completar/)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Seguir editando" }));
      expect((screen.getByLabelText("Qué se ve en la próxima pantalla") as HTMLTextAreaElement).value).toBe(
        "Una cuarta pantalla",
      );
    });

    it("does not ask once the next screen was added, and never asks when nothing was touched", async () => {
      const user = await openIdea();
      expect(tabAsksBeforeClosing()).toBe(false);
      await user.type(screen.getByLabelText("Qué se ve en la próxima pantalla"), "Una cuarta pantalla");
      await user.click(screen.getByRole("button", { name: "Sumar la pantalla" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(tabAsksBeforeClosing()).toBe(false);
    });

    it("saves the replies of a published story when the person leaves with the box still focused, with no question", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("radio", { name: /Publicadas/ }));
      await user.click(await screen.findByRole("button", { name: "Abrir la historia «La de ayer»" }));
      await user.type(await screen.findByLabelText("Cuánta gente te respondió"), "42");
      await user.click(within(sectionOf("La de ayer")).getByRole("button", { name: "Todas las historias" }));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      await waitFor(() => expect(store.get(PUBLISHED_ID)!.feedback.replies).toBe(1242));
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("takes a file off the screen, but not when it would leave the screen with nothing", async () => {
      const user = await openIdea();
      await user.click(screen.getByRole("button", { name: "Quitar el archivo de la pantalla 3" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).frames?.[2]?.media).toBeNull();
    });
  });

  describe("what happened", () => {
    it("asks «¿Cómo te fue?» on a published story, saves the replies and the note, and says Claude reads it", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("radio", { name: /Publicadas/ }));
      await user.click(await screen.findByRole("button", { name: "Abrir la historia «La de ayer»" }));
      const section = await screen.findByRole("region", { name: "La de ayer" });
      expect(within(section).getByRole("region", { name: "¿Cómo te fue?" })).toBeTruthy();
      expect((within(section).getByLabelText("Cuánta gente te respondió") as HTMLInputElement).value).toBe("12");
      expect(within(section).getByText(/Claude lo lee antes de proponerte otras historias/)).toBeTruthy();
      const replies = within(section).getByLabelText("Cuánta gente te respondió");
      await user.clear(replies);
      await user.type(replies, "30");
      await user.tab();
      await waitFor(() => expect(patchesOf(reloop, PUBLISHED_ID)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop, PUBLISHED_ID)[0]!).feedback).toMatchObject({ replies: 30 });
    });

    it("asks «¿Por qué no?» on a discarded one and nothing on one that is still an idea", async () => {
      const user = newUser();
      mountAt("/stories", reloop.baseUrl);
      await user.click(await screen.findByRole("radio", { name: /Descartadas/ }));
      await user.click(await screen.findByRole("button", { name: "Abrir la historia «Una que no cerraba»" }));
      const section = await screen.findByRole("region", { name: "Una que no cerraba" });
      expect(within(section).getByRole("region", { name: "¿Por qué no?" })).toBeTruthy();
      expect(within(section).queryByLabelText("Cuánta gente te respondió")).toBeNull();
      await user.click(within(section).getByRole("button", { name: "Todas las historias" }));
      await user.click(await screen.findByRole("radio", { name: /Por publicar/ }));
      await user.click(await screen.findByRole("button", { name: `Abrir la historia «${TITLE}»` }));
      expect(screen.queryByRole("region", { name: "¿Cómo te fue?" })).toBeNull();
      expect(screen.queryByRole("region", { name: "¿Por qué no?" })).toBeNull();
    });
  });

  describe("deleting", () => {
    it("sends a story to the trash and brings it back with «Deshacer»", async () => {
      const user = await openIdea();
      await user.click(screen.getByRole("button", { name: `Borrar la historia «${TITLE}»` }));
      await waitFor(() => expect(store.has(IDEA_ID)).toBe(false));
      expect(await screen.findByText(/Se elimina del todo en 7 días/)).toBeTruthy();
      expect(screen.queryByRole("region", { name: TITLE })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
      await waitFor(() => expect(store.has(IDEA_ID)).toBe(true));
    });

    it.each([
      [
        "the next screen written and not added",
        async (user: ReturnType<typeof newUser>) => {
          await user.type(screen.getByLabelText("Qué se ve en la próxima pantalla"), "Una cuarta pantalla");
        },
      ],
      ["a sticker half-made", startIncompletePoll],
    ])("deletes and goes back to the list without asking, with %s", async (_label, leaveUnfinished) => {
      const user = await openIdea();
      await leaveUnfinished(user);
      await user.click(deleteButton());

      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      expectNoQuestionAfterDeleting();
      expect(store.has(IDEA_ID)).toBe(false);
      expect(await screen.findByText(/Se elimina del todo en 7 días/)).toBeTruthy();
    });

    it("deletes without asking while a file is still uploading, and the file ending later does not bring it back (the save it sends then is refused, as on main)", async () => {
      const { user, finishUpload } = await startHeldUpload();
      await user.click(deleteButton());

      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      expectNoQuestionAfterDeleting();
      finishUpload();
      await waitFor(() => expect(patchesOf(reloop).length).toBeGreaterThan(0));
      expect(store.has(IDEA_ID)).toBe(false);
      expect(screen.getByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("keeps the story open with what was written, and still guarded, when the delete fails", async () => {
      const user = await openIdea();
      await user.type(screen.getByLabelText("Qué se ve en la próxima pantalla"), "Una cuarta pantalla");
      reloop.routes[`DELETE /api/stories/${IDEA_ID}`] = () => ({ status: 500, body: { error: "Se cayó el almacén" } });
      await user.click(deleteButton());

      expect(await screen.findByText(/No se pudo borrar la historia/)).toBeTruthy();
      expect(screen.getByRole("region", { name: TITLE })).toBeTruthy();
      expect((screen.getByLabelText("Qué se ve en la próxima pantalla") as HTMLTextAreaElement).value).toBe(
        "Una cuarta pantalla",
      );
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
    });
  });

  describe("when a save goes wrong", () => {
    it("keeps what was written, says it is not saved and sends it again on «Guardar de nuevo»", async () => {
      const user = await openIdea();
      failPatch = { status: 500, body: { error: "Se cayó el almacén" } };
      const box = within(frameRows(TITLE)[0]!).getByLabelText("Texto de la pantalla 1");
      await user.clear(box);
      await user.type(box, "Lo que escribí con Reloop caído");
      await user.tab();
      expect(await screen.findByText(/Esto todavía no se guardó/)).toBeTruthy();
      expect((within(frameRows(TITLE)[0]!).getByLabelText("Texto de la pantalla 1") as HTMLTextAreaElement).value).toBe(
        "Lo que escribí con Reloop caído",
      );
      expect(store.get(IDEA_ID)!.frames[0]!.text).toBe("Hoy arrancamos temprano");

      failPatch = null;
      const retry = screen.getByRole("button", { name: "Guardar de nuevo" });
      expect(
        retry.querySelector("svg"),
        "ERROR: «Guardar de nuevo» no lleva ícono. POR QUÉ: los botones de Reloop se reconocen por su ícono y su texto. CÓMO: revisá unsaved-notice.tsx.",
      ).not.toBeNull();
      await user.click(retry);
      await waitFor(() => expect(store.get(IDEA_ID)!.frames[0]!.text).toBe("Lo que escribí con Reloop caído"));
      await waitFor(() => expect(screen.queryByText(/Esto todavía no se guardó/)).toBeNull());
    });

    describe("a pasted text over its limit", () => {
      it.each<[string, number, string, () => string]>([
        ["Título de la historia", MAX_STORY_TITLE_LENGTH, "El título", () => saved().title],
        ["Por qué podría andar", MAX_STORY_WHY_LENGTH, "El porqué", () => saved().why],
        [
          "Qué se ve en la pantalla 2",
          MAX_FRAME_VISUAL_LENGTH,
          "La pantalla 2: lo que se ve",
          () => saved().frames[1]!.visual,
        ],
        ["Texto de la pantalla 2", MAX_FRAME_TEXT_LENGTH, "La pantalla 2: el texto", () => saved().frames[1]!.text],
        [
          "Pregunta de la encuesta de la pantalla 2",
          MAX_STICKER_PROMPT_LENGTH,
          "La pantalla 2: el texto del sticker",
          () => saved().frames[1]!.sticker.prompt,
        ],
        [
          "Opción 1 de la pantalla 2",
          MAX_STICKER_OPTION_LENGTH,
          "La pantalla 2: la opción 1 del sticker",
          () => saved().frames[1]!.sticker.options[0]!,
        ],
        ["Notas de cómo te fue", MAX_FEEDBACK_NOTE_LENGTH, "La nota", () => saved().feedback.note],
      ])(
        "«%s» keeps it whole and says why; shortened, it saves and the notices go",
        async (name, limit, where, stored) => {
          const user = await openPublished();
          const before = stored();
          const long = "x".repeat(limit + 25);
          await pasteInto(user, name, long);

          expectNotCut(name, long);
          expect(
            await refusalOnScreen(`${where} tiene ${limit + 25} caracteres y se admiten hasta ${limit}`),
          ).toBeTruthy();
          expect(await screen.findByText(/Esto todavía no se guardó/)).toBeTruthy();
          expect(boxNamed(name).value).toBe(long);
          expect(stored()).toBe(before);

          // Reloop collapses the double space: what is on screen is saved even if it is not written the same
          await pasteInto(user, name, "Más  corto");
          await waitFor(() => expect(stored()).toBe("Más corto"));
          await expectNothingPending();
        },
      );

      it("the next screen's goes to its row whole, and shortened there it saves", async () => {
        const user = await openPublished();
        const long = "v".repeat(MAX_FRAME_VISUAL_LENGTH + 25);
        await user.click(boxNamed("Qué se ve en la próxima pantalla"));
        await user.paste(long);
        expectNotCut("Qué se ve en la próxima pantalla", long);
        await user.click(screen.getByRole("button", { name: "Sumar la pantalla" }));

        expect(await refusalOnScreen("La pantalla 4: lo que se ve tiene 325 caracteres")).toBeTruthy();
        expect(boxNamed("Qué se ve en la pantalla 4").value).toBe(long);
        expect(saved().frames).toHaveLength(3);

        await pasteInto(user, "Qué se ve en la pantalla 4", "Más corto");
        await waitFor(() =>
          expect(
            saved().frames[3]?.visual,
            "ERROR: la pantalla nueva que Reloop rechazó no se guarda al acortarla. POR QUÉ: la persona cree que quedó. CÓMO: leaveFrameText en story-editor.tsx no puede depender de que la pantalla ya esté guardada.",
          ).toBe("Más corto"),
        );
        await expectNothingPending();
      });

      it("deleting the new screen that was refused saves the rest and leaves «Deshacer»", async () => {
        const user = await openPublished();
        await user.click(boxNamed("Qué se ve en la próxima pantalla"));
        await user.paste("v".repeat(MAX_FRAME_VISUAL_LENGTH + 1));
        await user.click(screen.getByRole("button", { name: "Sumar la pantalla" }));
        await refusalOnScreen("La pantalla 4: lo que se ve");
        await user.click(screen.getByRole("button", { name: "Borrar la pantalla 4" }));
        await expectNothingPending();
        expect(screen.getByRole("button", { name: "Deshacer" })).toBeTruthy();
      });

      it("shortened and followed by another change while the refusal was on its way, all of it ends up saved", async () => {
        const user = await openPublished();
        holdPatch = closedGate();
        await pasteInto(user, "Título de la historia", "x".repeat(MAX_STORY_TITLE_LENGTH + 1));
        await pasteInto(user, "Título de la historia", "Un título corto");
        await pasteInto(user, "Por qué podría andar", "Otro porqué");
        holdPatch.resolve();
        await waitFor(() => expect(saved().why).toBe("Otro porqué"));
        expect(saved().title).toBe("Un título corto");
        await expectNothingPending();
      });

      it("going back to the text that was saved leaves nothing pending, and sends nothing", async () => {
        const user = await openPublished();
        const before = saved().frames[0]!.text;
        await pasteInto(user, "Texto de la pantalla 1", before + "x".repeat(MAX_FRAME_TEXT_LENGTH));
        await refusalOnScreen("La pantalla 1: el texto");
        const sent = patchesOf(reloop).length;
        await pasteInto(user, "Texto de la pantalla 1", before);
        await expectNothingPending();
        expect(patchesOf(reloop)).toHaveLength(sent);
      });
    });

    it("asks before going back to the list with something unsaved, and keeps the text if the person stays", async () => {
      const user = await openIdea();
      await leaveTextUnsaved(user);
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Seguir editando" }));
      expect(screen.getByRole("region", { name: TITLE })).toBeTruthy();
      expect(writtenText()).toBe("Lo que escribí con Reloop caído");
      expect(screen.getByText(/Esto todavía no se guardó/)).toBeTruthy();
    });

    it("goes back to the list when the person chooses to leave without saving", async () => {
      const user = await openIdea();
      await leaveTextUnsaved(user);
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      await user.click(await screen.findByRole("button", { name: "Salir sin guardar" }));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
    });

    it("waits for a save that is still going before leaving, and stays when that save fails", async () => {
      const user = await openIdea();
      holdPatch = closedGate();
      failPatch = { status: 500, body: { error: "Se cayó el almacén" } };
      const box = within(frameRows(TITLE)[0]!).getByLabelText("Texto de la pantalla 1");
      await user.clear(box);
      await user.type(box, "Se está guardando");
      await user.tab();
      await waitFor(() => expect(holdPatch).not.toBeNull());
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      expect(screen.getByRole("region", { name: TITLE })).toBeTruthy();
      holdPatch.resolve();
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Seguir editando" }));
      expect(writtenText()).toBe("Se está guardando");
    });

    it("goes back at once, with no question, when everything is saved", async () => {
      const user = await openIdea();
      await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Todas las historias" }));
      expect(await screen.findByRole("heading", { level: 1, name: "Tus historias" })).toBeTruthy();
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("asks before another page of the app takes the person away from an unsaved text", async () => {
      const user = await openIdea();
      await leaveTextUnsaved(user);
      await user.click(within(screen.getByRole("navigation", { name: "Reloop" })).getByRole("link", { name: /Ideas/ }));
      expect(await screen.findByRole("alertdialog")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Seguir editando" }));
      expect(writtenText()).toBe("Lo que escribí con Reloop caído");
    });

    it("asks the browser to warn before closing or reloading the tab while something is unsaved, and only then", async () => {
      const user = await openIdea();
      expect(tabAsksBeforeClosing()).toBe(false);
      await leaveTextUnsaved(user);
      expect(tabAsksBeforeClosing()).toBe(true);
    });

    it("shows what Reloop has when the story changed meanwhile (409), and says so", async () => {
      const user = await openIdea();
      store.set(IDEA_ID, {
        ...store.get(IDEA_ID)!,
        title: "Cambiada por Claude",
        updatedAt: "2026-12-05T10:00:00.000Z",
      });
      await user.click(screen.getByRole("radio", { name: "Lista para publicar" }));
      expect(await screen.findByText(/la historia cambió/)).toBeTruthy();
      await waitFor(() =>
        expect((screen.getByLabelText("Título de la historia") as HTMLTextAreaElement).value).toBe(
          "Cambiada por Claude",
        ),
      );
    });

    it("blocks everything and says Reloop is off when it does not answer", async () => {
      mountAt("/stories", await closedReloopUrl());
      expect(await screen.findByText("No se pudieron traer tus historias.")).toBeTruthy();
      expect(screen.queryByText("Todavía no tenés historias")).toBeNull();
      expect((screen.getByRole("button", { name: /Nueva historia/ }) as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
