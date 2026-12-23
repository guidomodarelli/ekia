/**
 * Series (`/series`) in the React app, mounted for real in jsdom against a real HTTP server that answers like Reloop's
 * `/api/series` (fake-reloop.ts, with the version check of the real one: a save that starts from an older `updatedAt`
 * gets 409): the series as sections and their episodes as rows (day, topic, intention, format, script), correcting each
 * field, adding, deleting and reordering episodes, the request for Claude, deleting a series with «Deshacer»,
 * and the three ways a save can go wrong with two writers: a late answer over a newer change, a refresh over a field being
 * typed, and a 409 or a refused value.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  MAX_EPISODE_TOPIC_LENGTH,
  MAX_SERIES_DESCRIPTION_LENGTH,
  MAX_SERIES_TITLE_LENGTH,
} from "../../web/src/server/storage/series-limits.ts";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Episode, Series } from "../../web/src/app/api/queries/series.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { editedSeries } from "../../web/src/server/storage/series.ts";
import { ApiFailure } from "../../web/src/server/http.ts";
import { notify } from "../../web/src/ui/toaster.tsx";
import { closedReloopUrl, startFakeReloop, type FakeAnswer, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";
import { createFakeJobs, type FakeJobs } from "./production/fake-jobs.ts";

const TITLE = "Objeciones de los clientes";
const OBJECTIONS_ID = "aaaaaaaaaaaa";
const QUESTIONS_ID = "bbbbbbbbbbbb";
const LONG_TOPIC =
  "Un episodio con un tema larguísimo que tiene que leerse completo aunque la pantalla sea angosta: cuando un cliente " +
  "dice que ya probó todo y que nada le sirvió, y uno no sabe si contestarle con un caso, con una pregunta o con un " +
  "silencio incómodo de esos que duran demasiado en la videollamada.";

const episode = (id: string, topic: string, date: string, extra: Partial<Episode> = {}): Episode => ({
  id,
  topic,
  date,
  intent: "",
  shape: "",
  ...extra,
});

function startingSeries(): Series[] {
  return [
    {
      id: OBJECTIONS_ID,
      title: "Objeciones de los clientes",
      description: "Una objeción por día",
      episodes: [
        episode("e1e1e1e1e1e1", "«Es caro»", "2026-12-10", { intent: "vender", shape: "objecion" }),
        episode("e2e2e2e2e2e2", "«No tengo tiempo»", "2026-12-11"),
        episode("e3e3e3e3e3e3", LONG_TOPIC, "2026-12-12", { intent: "educar" }),
      ],
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: QUESTIONS_ID,
      title: "Preguntas frecuentes",
      description: "",
      episodes: [episode("f1f1f1f1f1f1", "¿Cuánto tarda?", "")],
      createdAt: "2026-11-30T10:00:00.000Z",
      updatedAt: "2026-11-30T10:00:00.000Z",
    },
  ];
}

/** Moves a series' `updatedAt` forward like the server (one ms at least). */
function laterThan(previous: string): string {
  const now = new Date().toISOString();
  return now > previous ? now : new Date(Date.parse(previous) + 1).toISOString();
}

const copied: string[] = [];
/** The page asks for a request in course every 5 s. */
const POLL_WAIT = { timeout: 9000 };
let jobs: FakeJobs;
const installClipboard = () =>
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

/** A promise that waits until `release` is called: a test holds a save open to answer it late. */
function aGate(): { held: Promise<void>; release: () => void } {
  const resolvers: (() => void)[] = [];
  const held = new Promise<void>((resolve) => resolvers.push(resolve));
  return { held, release: () => resolvers.forEach((resolve) => resolve()) };
}

const questionsDeleteButton = () =>
  within(sectionOf("Preguntas frecuentes")).getByRole("button", { name: "Borrar la serie «Preguntas frecuentes»" });
const secondDayBox = () => within(secondRow()).getByLabelText(/^Día del episodio/);
const secondRow = () => episodeRows("Objeciones de los clientes")[1]!;
const patchesOf = (reloop: FakeReloop, id = OBJECTIONS_ID) =>
  reloop.requests.filter((request) => request.method === "PATCH" && request.path === `/api/series/${id}`);
const deletesOf = (reloop: FakeReloop, id = QUESTIONS_ID) =>
  reloop.requests.filter((request) => request.method === "DELETE" && request.path === `/api/series/${id}`);
const sentOf = (request: FakeRequest) => request.json as Record<string, unknown> & { episodes?: Episode[] };
const sectionOf = (title: string) => screen.getByRole("region", { name: title });
const episodeRows = (title: string) =>
  within(within(sectionOf(title)).getByRole("list", { name: `Episodios de «${title}»` })).getAllByRole("listitem");
const topicOf = (row: HTMLElement) =>
  (within(row).getByRole("textbox", { name: /^Tema del episodio/ }) as HTMLTextAreaElement).value;
const dateOf = (row: HTMLElement) => (within(row).getByLabelText(/^Día del episodio/) as HTMLInputElement).value;

const boxNamed = (name: string) => within(sectionOf(TITLE)).getByRole<HTMLTextAreaElement>("textbox", { name });
async function pasteInto(user: ReturnType<typeof userEvent.setup>, name: string, text: string): Promise<void> {
  await user.clear(boxNamed(name));
  await user.click(boxNamed(name));
  await user.paste(text);
}
const refusalOnScreen = (reason: string) =>
  screen.findByText((shown) => shown.startsWith(`No se pudo guardar: ${reason}`));
async function expectNothingPending(): Promise<void> {
  await waitFor(() => expect(screen.queryByText(/Esto todavía no se guardó/)).toBeNull());
  await waitFor(() => expect(screen.queryByText(/No se pudo guardar/)).toBeNull());
}

const send = () => screen.getByRole("button", { name: "Pedírsela a Claude" });
async function writeTopic(text: string) {
  const topic = await screen.findByRole("textbox", { name: "De qué va la serie" });
  fireEvent.change(topic, { target: { value: text } });
  return topic as HTMLTextAreaElement;
}

/** A request for a series that Claude finished. */
const finished = (id: string, message: string) => ({
  id,
  projectId: "project:" + id,
  request: "Armame una serie",
  kind: "series" as const,
  mode: "auto" as const,
  resources: [],
  state: "completed" as const,
  revision: 3,
  message,
  outputs: [],
});
/** Long enough for a page that never settles to show it. */
const SETTLE_MS = 400;
/** The first read and one after each request that finished. */
const MAX_READS = 3;

describe("the series page", () => {
  let reloop: FakeReloop;
  const store = new Map<string, Series>();
  const savedSeries = () => store.get(OBJECTIONS_ID)!;
  const trash = new Map<string, Series>();
  /** What the next PATCH waits for (a test holds a save open to answer it late). */
  let holdPatch: ((request: FakeRequest) => Promise<void> | undefined) | null = null;
  let scripts: { id: string; titulo: string; estado: string; episodio_id?: string }[] = [];

  const listAnswer = (): FakeAnswer => ({
    status: 200,
    body: { series: [...store.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt)) },
  });

  function installRoutes() {
    for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
    Object.assign(reloop.routes, {
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/folders": { status: 200, body: [] },
      "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
      "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
      "GET /api/preproduction": () => ({ status: 200, body: { guiones: scripts, ritmoPorDefecto: 2.7 } }),
      "GET /api/series": listAnswer,
    });
    for (const id of [OBJECTIONS_ID, QUESTIONS_ID]) {
      reloop.routes[`GET /api/series/${id}`] = () => ({ status: 200, body: store.get(id) });
      reloop.routes[`PATCH /api/series/${id}`] = async (request: FakeRequest) => {
        await holdPatch?.(request);
        const existing = store.get(id);
        if (!existing) return { status: 404, body: { error: "Esa serie no existe (¿la borraste?)" } };
        const changes = sentOf(request) as {
          baseUpdatedAt: string;
          title?: string;
          description?: string;
          goal?: string;
          deadline?: string;
          episodes?: Episode[];
        };
        if (changes.baseUpdatedAt !== existing.updatedAt)
          return {
            status: 409,
            body: {
              error: "La serie cambió mientras la editabas (la guardó Claude u otra pestaña)",
              conflict: true,
              series: existing,
            },
          };
        const wrong = changes.episodes?.find((one) => one.topic === "VALOR PROHIBIDO");
        if (wrong)
          return {
            status: 400,
            body: { error: "El episodio 1: «topic» es obligatorio (de qué trata el episodio, en una frase)" },
          };
        try {
          // Reloop's own check of the texts (the ids of these tests are not real ones: they are left out of it)
          editedSeries(
            existing,
            { ...changes, episodes: changes.episodes?.map((one) => ({ ...one, id: undefined })) },
            new Date().toISOString(),
          );
        } catch (caught) {
          if (!(caught instanceof ApiFailure)) throw caught;
          return { status: caught.status, body: caught.body };
        }
        const saved: Series = {
          ...existing,
          ...(changes.title !== undefined ? { title: changes.title } : {}),
          ...(changes.description !== undefined ? { description: changes.description } : {}),
          ...(changes.goal !== undefined ? { goal: changes.goal } : {}),
          ...(changes.deadline !== undefined ? { deadline: changes.deadline } : {}),
          ...(changes.episodes ? { episodes: changes.episodes } : {}),
          updatedAt: laterThan(existing.updatedAt),
        };
        store.set(id, saved);
        return { status: 200, body: saved };
      };
      reloop.routes[`DELETE /api/series/${id}`] = () => {
        const existing = store.get(id);
        if (!existing) return { status: 404, body: { error: "Esa serie no existe (¿la borraste?)" } };
        trash.set(id, existing);
        store.delete(id);
        return { status: 200, body: { ok: true, id } };
      };
      reloop.routes[`POST /api/series/${id}/restore`] = () => {
        const back = trash.get(id);
        if (!back) return { status: 404, body: { error: "Esa serie no está en la papelera" } };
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
    for (const one of startingSeries()) store.set(one.id, one);
    scripts = [];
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

  describe("the list", () => {
    it("moves focus to the series picked from a project", async () => {
      mountAt("/series#series-" + QUESTIONS_ID, reloop.baseUrl);
      const section = await screen.findByRole("region", { name: "Preguntas frecuentes" });
      await waitFor(() =>
        expect(
          document.activeElement,
          "ERROR: El enlace a la serie no le dio foco. POR QUÉ: El teclado debe llegar a la sección seleccionada después de cargar. CÓMO: Revisá el fragmento de navegación en series-section.tsx.",
        ).toBe(section),
      );
    });
    it("shows each series as a section and its episodes as rows in order, with day, topic, intention and format", async () => {
      mountAt("/series", reloop.baseUrl);

      expect(await screen.findByRole("heading", { level: 1, name: "Tus series" })).toBeTruthy();
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      // the newest series first
      expect(
        within(screen.getByRole("main"))
          .getAllByRole("region")
          .map((section) => section.getAttribute("aria-label")),
      ).toEqual(["Objeciones de los clientes", "Preguntas frecuentes"]);
      const rows = episodeRows("Objeciones de los clientes");
      expect(rows.map(topicOf)).toEqual(["«Es caro»", "«No tengo tiempo»", LONG_TOPIC]);
      expect(rows.map(dateOf)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
      expect(within(rows[0]!).getByRole("button", { name: "Para qué es: Vender" })).toBeTruthy();
      expect(within(rows[0]!).getByRole("button", { name: "Formato: Responder una objeción" })).toBeTruthy();
      expect(within(rows[1]!).getByRole("button", { name: "Para qué es: Sin elegir" })).toBeTruthy();
      expect(within(rows[1]!).getByRole("button", { name: "Formato: Sin elegir" })).toBeTruthy();
      expect(
        (
          within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
            name: "Título de la serie",
          }) as HTMLInputElement
        ).value,
      ).toBe("Objeciones de los clientes");
      expect(
        (
          within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
            name: "Descripción de la serie",
          }) as HTMLTextAreaElement
        ).value,
      ).toBe("Una objeción por día");
      expect(within(sectionOf("Objeciones de los clientes")).getByText("3 episodios")).toBeTruthy();
      expect(within(sectionOf("Preguntas frecuentes")).getByText("1 episodio")).toBeTruthy();
      const sidebarLink = within(screen.getByRole("navigation", { name: "Reloop" })).getByRole("link", {
        name: /Series/,
      });
      expect([sidebarLink.getAttribute("href"), sidebarLink.getAttribute("aria-current")]).toEqual(["/series", "page"]);
      await waitFor(() => expect(document.title).toBe("Series | Reloop"));
    });

    it("never wraps a series or an episode in a card: they are plain sections and rows", async () => {
      mountAt("/series", reloop.baseUrl);
      const section = await screen.findByRole("region", { name: "Objeciones de los clientes" });
      for (const element of [section, ...episodeRows("Objeciones de los clientes")]) {
        expect(element.className).not.toMatch(/\bshadow|\bbg-card|\brounded-(lg|xl|2xl)/);
      }
    });

    it("says which episodes have a script, with its state and a link, and offers «Crear guion» to the rest", async () => {
      scripts = [
        { id: "20261209-100000", titulo: "Es <em>caro</em>", estado: "grabado", episodio_id: "e1e1e1e1e1e1" },
        { id: "20261209-110000", titulo: "Otro guion", estado: "por grabar", episodio_id: "" },
      ];
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const rows = episodeRows("Objeciones de los clientes");

      const script = await within(rows[0]!).findByRole("link", { name: "Es caro" });
      expect(script.getAttribute("href")).toBe("/preproduction#/g/20261209-100000");
      expect(within(rows[0]!).getByText("Grabado")).toBeTruthy();
      expect(within(rows[0]!).queryByRole("link", { name: "Crear guion" })).toBeNull();
      expect(within(rows[1]!).getByText("Sin guion")).toBeTruthy();
      expect(within(rows[1]!).getByRole("link", { name: "Crear guion" }).getAttribute("href")).toBe(
        "/preproduction?episode=e2e2e2e2e2e2",
      );
      expect(within(sectionOf("Objeciones de los clientes")).getByText("3 episodios · 1 con guion")).toBeTruthy();
    });

    it("shows a script that is not recorded yet as «Por grabar»", async () => {
      scripts = [{ id: "20261209-100000", titulo: "Un guion", estado: "por grabar", episodio_id: "e2e2e2e2e2e2" }];
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const row = episodeRows("Objeciones de los clientes")[1]!;
      expect(await within(row).findByText("Por grabar")).toBeTruthy();
    });

    it("reads a 15 episode series complete, each row with its own controls", async () => {
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        episodes: Array.from({ length: 15 }, (_, index) =>
          episode(
            `${String(index).padStart(2, "0")}${"c".repeat(10)}`,
            `Episodio número ${index + 1}`,
            `2026-12-${String(10 + index).padStart(2, "0")}`,
          ),
        ),
      });
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const rows = episodeRows("Objeciones de los clientes");
      expect(rows).toHaveLength(15);
      expect(topicOf(rows[14]!)).toBe("Episodio número 15");
      expect(within(sectionOf("Objeciones de los clientes")).getByText("15 episodios")).toBeTruthy();
      expect(
        within(rows[14]!)
          .getByRole("button", { name: /^Bajar el episodio/ })
          .hasAttribute("disabled"),
      ).toBe(true);
      expect(
        within(rows[0]!)
          .getByRole("button", { name: /^Subir el episodio/ })
          .hasAttribute("disabled"),
      ).toBe(true);
    });

    it("says there are none yet, and Reloop being off", async () => {
      store.clear();
      mountAt("/series", reloop.baseUrl);
      expect(await screen.findByText("Todavía no tenés series")).toBeTruthy();
      cleanup();
      mountAt("/series", await closedReloopUrl());
      expect(await screen.findByText("No se pudieron traer tus series.")).toBeTruthy();
    });
  });

  describe("«Crear guion» while a save is still going", () => {
    it("waits for the saves of that series, so Guiones imports the episode as the person just left it", async () => {
      const user = userEvent.setup();
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = () => held;

      // a new episode that Reloop has not answered yet, and «Crear guion» on it
      const next = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Tema del próximo episodio",
      });
      fireEvent.change(next, { target: { value: "«Es complicado»" } });
      fireEvent.keyDown(next, { key: "Enter" });
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado de la serie no salió. POR QUÉ: sin él no hay nada que esperar y el test no prueba el cruce. CÓMO: revisá el alta o la corrección en web/src/app/routes/series/series-section.tsx y web/src/app/lib/use-versioned-editor.ts.",
        ).toHaveLength(1),
      );
      const added = episodeRows("Objeciones de los clientes")[3]!;
      await user.click(within(added).getByRole("link", { name: "Crear guion" }));

      // nothing moves while the save is going
      await new Promise((wait) => setTimeout(wait, 150));
      expect(
        screen.queryByRole("textbox", { name: "Tu idea" }),
        "ERROR: «Crear guion» abrió Guiones antes de que terminara el guardado de la serie. POR QUÉ: Guiones lee la lista de Reloop y todavía no tiene el cambio. CÓMO: createScript (web/src/app/routes/series/series-section.tsx) tiene que esperar editor.settled() antes de navegar.",
      ).toBeNull();
      release();

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(
          idea.value,
          "ERROR: Guiones importó el episodio de una lista vieja (no está, o trae el tema anterior). POR QUÉ: la persona escribe el guion de un tema que ya no es el suyo. CÓMO: el efecto de ?episode en web/src/app/routes/preproduction/preproduction-page.tsx tiene que pedir la lista con fetchQuery y staleTime 0, no usar la del caché.",
        ).toContain("«Es complicado»"),
      );
      expect(
        screen.queryByText(/Ese episodio ya no está en Series/),
        "ERROR: Guiones importó el episodio de una lista vieja (no está, o trae el tema anterior). POR QUÉ: la persona escribe el guion de un tema que ya no es el suyo. CÓMO: el efecto de ?episode en web/src/app/routes/preproduction/preproduction-page.tsx tiene que pedir la lista con fetchQuery y staleTime 0, no usar la del caché.",
      ).toBeNull();
    });

    it("imports the topic as it was corrected, not the one the list had", async () => {
      const user = userEvent.setup();
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = () => held;

      const row = episodeRows("Objeciones de los clientes")[0]!;
      const topic = within(row).getByRole("textbox", { name: /^Tema del episodio/ });
      fireEvent.change(topic, { target: { value: "«Es carísimo»" } });
      fireEvent.blur(topic);
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado de la serie no salió. POR QUÉ: sin él no hay nada que esperar y el test no prueba el cruce. CÓMO: revisá el alta o la corrección en web/src/app/routes/series/series-section.tsx y web/src/app/lib/use-versioned-editor.ts.",
        ).toHaveLength(1),
      );
      await user.click(within(row).getByRole("link", { name: "Crear guion" }));
      release();

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(
          idea.value,
          "ERROR: Guiones importó el episodio de una lista vieja (no está, o trae el tema anterior). POR QUÉ: la persona escribe el guion de un tema que ya no es el suyo. CÓMO: el efecto de ?episode en web/src/app/routes/preproduction/preproduction-page.tsx tiene que pedir la lista con fetchQuery y staleTime 0, no usar la del caché.",
        ).toContain("«Es carísimo»"),
      );
      expect(
        idea.value,
        "ERROR: Guiones importó el episodio de una lista vieja (no está, o trae el tema anterior). POR QUÉ: la persona escribe el guion de un tema que ya no es el suyo. CÓMO: el efecto de ?episode en web/src/app/routes/preproduction/preproduction-page.tsx tiene que pedir la lista con fetchQuery y staleTime 0, no usar la del caché.",
      ).not.toContain("«Es caro»");
    });
  });

  describe("«Crear guion» with a list of series still on its way", () => {
    it("reads the list again instead of using the answer of a request that left before the episode existed", async () => {
      const { held, release } = aGate();
      let reads = 0;
      reloop.routes["GET /api/series"] = async () => {
        reads++;
        const snapshot = listAnswer();
        // the first read (the page's) leaves before the episode is added and arrives late
        if (reads === 1) await held;
        return snapshot;
      };
      const router = mountAt("/series", reloop.baseUrl);
      await waitFor(() =>
        expect(
          reads,
          "ERROR: la página no pidió la lista de series. POR QUÉ: sin ese pedido en vuelo el test no prueba nada. CÓMO: revisá seriesListQuery en web/src/app/api/queries/series.ts.",
        ).toBe(1),
      );

      // the episode is added (Reloop has it), and «Crear guion» arrives at Guiones while that old read is still going
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        episodes: [
          ...store.get(OBJECTIONS_ID)!.episodes,
          { id: "e9e9e9e9e9e9", topic: "«Es complicado»", date: "", intent: "", shape: "" },
        ],
      });
      await act(async () => {
        await router.navigate({ to: "/preproduction", search: { episode: "e9e9e9e9e9e9" } });
      });

      const idea = (await screen.findByRole("textbox", { name: "Tu idea" })) as HTMLTextAreaElement;
      await waitFor(() =>
        expect(
          idea.value,
          "ERROR: Guiones importó el episodio de la respuesta de un pedido que salió antes de que existiera (o dijo que no está). POR QUÉ: fetchQuery devuelve la promesa del pedido en vuelo de la misma clave, aunque sea vieja. CÓMO: en web/src/app/routes/preproduction/preproduction-page.tsx, cancelQueries de seriesKeys.list antes del fetchQuery de ?episode.",
        ).toContain("«Es complicado»"),
      );

      // the old answer arrives afterwards and must not take the episode out of what the app knows
      release();
      await new Promise((wait) => setTimeout(wait, 200));
      await act(async () => {
        await router.navigate({ to: "/series" });
      });
      await waitFor(() =>
        expect(
          episodeRows("Objeciones de los clientes").map(topicOf),
          "ERROR: la respuesta vieja pisó la lista con una sin el episodio. POR QUÉ: /series muestra una serie a la que le falta el episodio que la persona acaba de sumar. CÓMO: cancelQueries de seriesKeys.list descarta esa respuesta (web/src/app/routes/preproduction/preproduction-page.tsx).",
        ).toContain("«Es complicado»"),
      );
    });
  });

  describe("«Crear guion» and the person goes elsewhere meanwhile", () => {
    it("does not take the person to Guiones when the save ends after they left the page", async () => {
      const user = userEvent.setup();
      const router = mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = () => held;
      const next = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Tema del próximo episodio",
      });
      fireEvent.change(next, { target: { value: "«Es complicado»" } });
      fireEvent.keyDown(next, { key: "Enter" });
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado de la serie no salió. POR QUÉ: sin él no hay nada que esperar y el test no prueba el cruce. CÓMO: revisá addEpisode en web/src/app/routes/series/series-section.tsx.",
        ).toHaveLength(1),
      );
      await user.click(
        within(episodeRows("Objeciones de los clientes")[3]!).getByRole("link", { name: "Crear guion" }),
      );

      // while the save is going the person goes to the Library
      await act(async () => {
        void router.navigate({ to: "/" });
      });
      // the page waits for the save before it goes: a refused one would still have its text on screen
      expect(router.state.location.pathname).toBe("/series");
      release();
      await waitFor(() => expect(router.state.location.pathname).not.toBe("/series"));
      await new Promise((wait) => setTimeout(wait, 300));

      expect(
        router.state.location.pathname,
        "ERROR: «Crear guion» llevó a Guiones a una persona que ya se había ido a otra página. POR QUÉ: la arrastra a una pantalla que no pidió cuando termina un guardado. CÓMO: createScript en web/src/app/routes/series/series-section.tsx no navega si la persona ya pidió salir (leaving).",
      ).toBe("/");
    });
  });

  describe("«Crear guion» when the save it waits for is refused", () => {
    it("stays on the page and says why, instead of opening Guiones with an episode that is not there", async () => {
      const user = userEvent.setup();
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = () => held;
      const next = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Tema del próximo episodio",
      });
      fireEvent.change(next, { target: { value: "VALOR PROHIBIDO" } });
      fireEvent.keyDown(next, { key: "Enter" });
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado de la serie no salió. POR QUÉ: sin él no hay nada que esperar y el test no prueba el cruce. CÓMO: revisá el alta o la corrección en web/src/app/routes/series/series-section.tsx y web/src/app/lib/use-versioned-editor.ts.",
        ).toHaveLength(1),
      );
      await user.click(
        within(episodeRows("Objeciones de los clientes")[3]!).getByRole("link", { name: "Crear guion" }),
      );
      release();

      await waitFor(() =>
        expect(
          screen.queryByText(/No se pudo guardar: .*«topic» es obligatorio/),
          "ERROR: no se ve el motivo del guardado rechazado. POR QUÉ: la persona se queda en la página sin saber qué pasó. CÓMO: el hook web/src/app/lib/use-versioned-editor.ts avisa con notify.error en showWhatReloopHas.",
        ).toBeTruthy(),
      );
      await new Promise((wait) => setTimeout(wait, 150));
      expect(
        screen.queryByRole("textbox", { name: "Tu idea" }),
        "ERROR: «Crear guion» abrió Guiones aunque el guardado que esperaba se rechazó. POR QUÉ: el episodio no está en Reloop y la persona no ve el motivo en el lugar donde estaba. CÓMO: createScript (web/src/app/routes/series/series-section.tsx) no navega si editor.settled() da false.",
      ).toBeNull();
      expect(screen.getByRole("heading", { level: 1, name: "Tus series" })).toBeTruthy();
    });
  });

  describe("the scripts of the episodes", () => {
    it("does not say «Sin guion» nor count scripts when the scripts could not be read, and offers to try again", async () => {
      reloop.routes["GET /api/preproduction"] = { status: 500, body: { error: "Falla de prueba" } };
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });

      await waitFor(() =>
        expect(
          screen.queryByText("No se pudieron traer tus guiones."),
          "ERROR: la página no avisa que no pudo traer los guiones. POR QUÉ: sin aviso la persona cree que no hay guiones. CÓMO: mostrá el ApiErrorNotice de scriptList en web/src/app/routes/series/series-page.tsx.",
        ).toBeTruthy(),
      );
      expect(
        screen.queryByText("Sin guion"),
        "ERROR: la página dice «Sin guion», ofrece «Crear guion» o cuenta guiones sin tener la lista. POR QUÉ: afirma algo falso de un episodio que sí tiene guion. CÓMO: pasá scripts=null hasta que llegue la lista (web/src/app/routes/series/series-page.tsx, series-section.tsx y episode-row.tsx).",
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: "Crear guion" }),
        "ERROR: la página dice «Sin guion», ofrece «Crear guion» o cuenta guiones sin tener la lista. POR QUÉ: afirma algo falso de un episodio que sí tiene guion. CÓMO: pasá scripts=null hasta que llegue la lista (web/src/app/routes/series/series-page.tsx, series-section.tsx y episode-row.tsx).",
      ).toBeNull();
      expect(
        screen.queryByText(/con guion/),
        "ERROR: la página dice «Sin guion», ofrece «Crear guion» o cuenta guiones sin tener la lista. POR QUÉ: afirma algo falso de un episodio que sí tiene guion. CÓMO: pasá scripts=null hasta que llegue la lista (web/src/app/routes/series/series-page.tsx, series-section.tsx y episode-row.tsx).",
      ).toBeNull();
      // the series themselves are still there to correct
      expect(screen.getAllByRole("textbox", { name: "Título de la serie" }).length).toBeGreaterThan(0);

      scripts = [{ id: "20261209-100000", titulo: "Es caro", estado: "por grabar", episodio_id: "e1e1e1e1e1e1" }];
      reloop.routes["GET /api/preproduction"] = () => ({
        status: 200,
        body: { guiones: scripts, ritmoPorDefecto: 2.7 },
      });
      fireEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));
      await waitFor(() =>
        expect(
          screen.queryByRole("link", { name: "Es caro" }),
          "ERROR: «Probar de nuevo» o la carga no trajo los guiones a la fila. POR QUÉ: la persona no puede recuperarse de la falla. CÓMO: onRetry de scriptList en web/src/app/routes/series/series-page.tsx.",
        ).toBeTruthy(),
      );
      expect(
        screen.queryByText("No se pudieron traer tus guiones."),
        "ERROR: «Probar de nuevo» o la carga no trajo los guiones a la fila. POR QUÉ: la persona no puede recuperarse de la falla. CÓMO: onRetry de scriptList en web/src/app/routes/series/series-page.tsx.",
      ).toBeNull();
    });

    it("does not say «Sin guion» while the scripts are still loading", async () => {
      const { held, release } = aGate();
      reloop.routes["GET /api/preproduction"] = async () => {
        await held;
        return { status: 200, body: { guiones: scripts, ritmoPorDefecto: 2.7 } };
      };
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      expect(
        screen.queryByText("Sin guion"),
        "ERROR: la página dice «Sin guion», ofrece «Crear guion» o cuenta guiones sin tener la lista. POR QUÉ: afirma algo falso de un episodio que sí tiene guion. CÓMO: pasá scripts=null hasta que llegue la lista (web/src/app/routes/series/series-page.tsx, series-section.tsx y episode-row.tsx).",
      ).toBeNull();
      expect(
        screen.queryByRole("link", { name: "Crear guion" }),
        "ERROR: la página dice «Sin guion», ofrece «Crear guion» o cuenta guiones sin tener la lista. POR QUÉ: afirma algo falso de un episodio que sí tiene guion. CÓMO: pasá scripts=null hasta que llegue la lista (web/src/app/routes/series/series-page.tsx, series-section.tsx y episode-row.tsx).",
      ).toBeNull();
      release();
      await waitFor(() =>
        expect(
          screen.queryAllByRole("link", { name: "Crear guion" }).length,
          "ERROR: «Probar de nuevo» o la carga no trajo los guiones a la fila. POR QUÉ: la persona no puede recuperarse de la falla. CÓMO: onRetry de scriptList en web/src/app/routes/series/series-page.tsx.",
        ).toBeGreaterThan(0),
      );
    });

    it("keeps showing the scripts it had when a refresh fails, with the notice", async () => {
      scripts = [{ id: "20261209-100000", titulo: "Es caro", estado: "por grabar", episodio_id: "e1e1e1e1e1e1" }];
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("link", { name: "Es caro" });

      reloop.routes["GET /api/preproduction"] = { status: 500, body: { error: "Falla de prueba" } };
      await act(async () => {
        window.dispatchEvent(new Event("visibilitychange"));
      });
      await waitFor(() =>
        expect(
          screen.queryByText("No se pudieron traer tus guiones."),
          "ERROR: la página no avisa que no pudo traer los guiones. POR QUÉ: sin aviso la persona cree que no hay guiones. CÓMO: mostrá el ApiErrorNotice de scriptList en web/src/app/routes/series/series-page.tsx.",
        ).toBeTruthy(),
      );
      expect(
        screen.queryByRole("link", { name: "Es caro" }),
        "ERROR: un refresco fallido hizo desaparecer los guiones que ya se mostraban. POR QUÉ: la fila vuelve a ofrecer «Crear guion» para un episodio que ya tiene. CÓMO: usá scriptList.data (TanStack lo conserva) en web/src/app/routes/series/series-page.tsx.",
      ).toBeTruthy();
    });
  });

  describe("correcting what is on the page", () => {
    it("saves a corrected title on leaving the box, with the version it had, and not when nothing changed", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const title = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Título de la serie",
      });

      fireEvent.focus(title);
      fireEvent.blur(title);
      expect(patchesOf(reloop)).toHaveLength(0);

      fireEvent.change(title, { target: { value: "Las objeciones de mis clientes" } });
      expect(patchesOf(reloop)).toHaveLength(0);
      fireEvent.blur(title);

      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!)).toEqual({
        title: "Las objeciones de mis clientes",
        baseUpdatedAt: "2026-12-01T10:00:00.000Z",
      });
      expect(await screen.findByRole("region", { name: "Las objeciones de mis clientes" })).toBeTruthy();
    });

    it("saves the description, a topic and a day, each with the version the last save left", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const section = sectionOf("Objeciones de los clientes");

      fireEvent.change(within(section).getByRole("textbox", { name: "Descripción de la serie" }), {
        target: { value: "Nueva descripción" },
      });
      fireEvent.blur(within(section).getByRole("textbox", { name: "Descripción de la serie" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));

      const row = episodeRows("Objeciones de los clientes")[1]!;
      const topic = within(row).getByRole("textbox", { name: /^Tema del episodio/ });
      fireEvent.change(topic, { target: { value: "«No tengo tiempo» (corregido)" } });
      fireEvent.blur(topic);
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));

      fireEvent.change(within(episodeRows("Objeciones de los clientes")[1]!).getByLabelText(/^Día del episodio/), {
        target: { value: "2026-12-20" },
      });
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(3));

      const [first, second, third] = patchesOf(reloop).map(sentOf);
      expect(first).toMatchObject({ description: "Nueva descripción", baseUpdatedAt: "2026-12-01T10:00:00.000Z" });
      expect(second!.episodes![1]).toMatchObject({
        id: "e2e2e2e2e2e2",
        topic: "«No tengo tiempo» (corregido)",
        date: "2026-12-11",
      });
      expect(third!.episodes![1]).toMatchObject({ topic: "«No tengo tiempo» (corregido)", date: "2026-12-20" });
      // each save starts from the version the one before left, not from the first one
      expect(new Set([first, second, third].map((sent) => sent!.baseUpdatedAt)).size).toBe(3);
      expect(store.get(OBJECTIONS_ID)!.episodes[1]).toMatchObject({
        topic: "«No tengo tiempo» (corregido)",
        date: "2026-12-20",
      });
    });

    it("a topic left empty goes back to what it was and sends nothing", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "   " } });
      fireEvent.blur(topic);
      expect(patchesOf(reloop)).toHaveLength(0);
      await waitFor(() => expect((topic as HTMLTextAreaElement).value).toBe("«Es caro»"));
    });

    it("changes the intention and the format from their menus, each saved at once, with the suggested formats first", async () => {
      const user = userEvent.setup();
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });

      await user.click(within(secondRow()).getByRole("button", { name: "Para qué es: Sin elegir" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Educar" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).episodes![1]!.intent).toBe("educar");

      await user.click(within(secondRow()).getByRole("button", { name: "Formato: Sin elegir" }));
      expect(await screen.findByRole("group", { name: "Sugeridos para educar" })).toBeTruthy();
      await user.click(screen.getByRole("menuitemradio", { name: /^Error común/ }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      expect(sentOf(patchesOf(reloop)[1]!).episodes![1]).toMatchObject({ intent: "educar", shape: "error" });
      expect(await within(secondRow()).findByRole("button", { name: "Formato: Error común" })).toBeTruthy();
    });

    it("adds an episode from its box, one day after the last one, and keeps it with an id of its own", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const box = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Tema del próximo episodio",
      });

      fireEvent.keyDown(box, { key: "Enter" });
      expect(patchesOf(reloop)).toHaveLength(0);

      fireEvent.change(box, { target: { value: "«Ya probé y no me sirvió»" } });
      fireEvent.keyDown(box, { key: "Enter" });

      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      const sent = sentOf(patchesOf(reloop)[0]!).episodes!;
      expect(sent.map((one) => one.topic)).toEqual([
        "«Es caro»",
        "«No tengo tiempo»",
        LONG_TOPIC,
        "«Ya probé y no me sirvió»",
      ]);
      expect(sent[3]).toMatchObject({ date: "2026-12-13", intent: "", shape: "" });
      expect(sent[3]!.id).toMatch(/^[a-f0-9]{12}$/);
      const rows = episodeRows("Objeciones de los clientes");
      expect(rows).toHaveLength(4);
      expect((box as HTMLInputElement).value).toBe("");
      expect(within(sectionOf("Objeciones de los clientes")).getByText("4 episodios")).toBeTruthy();
    });

    it("moves an episode up or down: the topics change place and every day stays where it was", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });

      fireEvent.click(
        within(episodeRows("Objeciones de los clientes")[2]!).getByRole("button", { name: /^Subir el episodio/ }),
      );
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      let rows = episodeRows("Objeciones de los clientes");
      expect(rows.map(topicOf)).toEqual(["«Es caro»", LONG_TOPIC, "«No tengo tiempo»"]);
      expect(rows.map(dateOf)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);

      fireEvent.click(within(rows[0]!).getByRole("button", { name: /^Bajar el episodio/ }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      rows = episodeRows("Objeciones de los clientes");
      expect(rows.map(topicOf)).toEqual([LONG_TOPIC, "«Es caro»", "«No tengo tiempo»"]);
      expect(rows.map(dateOf)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
      expect(sentOf(patchesOf(reloop)[1]!).episodes!.map((one) => [one.id, one.date])).toEqual([
        ["e3e3e3e3e3e3", "2026-12-10"],
        ["e1e1e1e1e1e1", "2026-12-11"],
        ["e2e2e2e2e2e2", "2026-12-12"],
      ]);
    });

    it("a day typed with the keyboard shows while it is typed and saves when the person leaves the field", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });

      // typing the year: Chromium emits 0002, 0020, 0202 and 2027, one change per key
      fireEvent.keyDown(secondDayBox(), { key: "2" });
      for (const partial of ["0002-12-11", "0020-12-11", "0202-12-11", "2027-12-11"])
        fireEvent.change(secondDayBox(), { target: { value: partial } });
      expect((secondDayBox() as HTMLInputElement).value).toBe("2027-12-11");
      await new Promise((wait) => setTimeout(wait, 150));
      expect(patchesOf(reloop)).toHaveLength(0);

      fireEvent.blur(secondDayBox());
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).episodes![1]).toMatchObject({ id: "e2e2e2e2e2e2", date: "2027-12-11" });
      expect(screen.queryByText(/No se pudo guardar/)).toBeNull();
    });

    it("a day chosen in the calendar saves at once, and a half-typed day that is left goes back to the saved one", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });

      fireEvent.change(secondDayBox(), { target: { value: "2026-12-30" } });
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));

      // Chromium reports an incomplete date as an empty value with `badInput`
      Object.defineProperty(secondDayBox(), "validity", { configurable: true, value: { badInput: true } });
      fireEvent.keyDown(secondDayBox(), { key: "Backspace" });
      fireEvent.change(secondDayBox(), { target: { value: "" } });
      fireEvent.blur(secondDayBox());
      await new Promise((wait) => setTimeout(wait, 150));
      expect(patchesOf(reloop)).toHaveLength(1);
      expect((secondDayBox() as HTMLInputElement).value).toBe("2026-12-30");
    });

    describe("a pasted text over its limit", () => {
      it.each<[string, number, string, () => string]>([
        ["Descripción de la serie", MAX_SERIES_DESCRIPTION_LENGTH, "La descripción", () => savedSeries().description],
        [
          "Tema del episodio 2",
          MAX_EPISODE_TOPIC_LENGTH,
          "El episodio 2: el tema",
          () => savedSeries().episodes[1]!.topic,
        ],
      ])(
        "«%s» keeps it whole and says why; shortened, it saves and the notices go",
        async (name, max, where, stored) => {
          const user = userEvent.setup();
          mountAt("/series", reloop.baseUrl);
          await screen.findByRole("region", { name: TITLE });
          const before = stored();
          const long = "x".repeat(max + 25);
          await pasteInto(user, name, long);
          await user.tab();

          expect(
            boxNamed(name).value,
            `ERROR: «${name}» cortó lo pegado. POR QUÉ: la persona pierde texto sin enterarse. CÓMO: ninguna caja de web/src/app/routes/series lleva maxLength; el servidor lo rechaza y dice por qué.`,
          ).toBe(long);
          expect(await refusalOnScreen(`${where} tiene ${max + 25} caracteres y se admiten hasta ${max}`)).toBeTruthy();
          expect(await screen.findByText(/Esto todavía no se guardó/)).toBeTruthy();
          expect(
            screen.getByRole("button", { name: "Guardar de nuevo" }).querySelector("svg"),
            "ERROR: «Guardar de nuevo» no lleva ícono. POR QUÉ: los botones de Reloop se reconocen por su ícono y su texto. CÓMO: revisá unsaved-notice.tsx.",
          ).not.toBeNull();
          expect(boxNamed(name).value).toBe(long);
          expect(stored()).toBe(before);

          await pasteInto(user, name, "Más corto");
          await user.tab();
          await waitFor(() => expect(stored()).toBe("Más corto"));
          await expectNothingPending();
        },
      );

      it("the title too, and leaving the page asks first", async () => {
        const user = userEvent.setup();
        const router = mountAt("/series", reloop.baseUrl);
        const box = within(await screen.findByRole("region", { name: TITLE })).getByRole<HTMLTextAreaElement>(
          "textbox",
          {
            name: "Título de la serie",
          },
        );
        const long = "x".repeat(MAX_SERIES_TITLE_LENGTH + 20);
        await user.clear(box);
        await user.click(box);
        await user.paste(long);
        // the click on a link leaves the box and the page at once: the save is still going
        await act(async () => {
          fireEvent.blur(box);
          void router.navigate({ to: "/" });
        });
        expect(await refusalOnScreen("El título tiene 180 caracteres y se admiten hasta 160")).toBeTruthy();
        await user.click(await screen.findByRole("button", { name: "Seguir editando" }));
        expect(router.state.location.pathname).toBe("/series");
        expect(box.value).toBe(long);
      });

      it("the next episode's goes to its row whole, and shortened there it saves", async () => {
        const user = userEvent.setup();
        mountAt("/series", reloop.baseUrl);
        await screen.findByRole("region", { name: TITLE });
        const long = "t".repeat(MAX_EPISODE_TOPIC_LENGTH + 25);
        await pasteInto(user, "Tema del próximo episodio", long);
        expect(boxNamed("Tema del próximo episodio").value).toBe(long);
        await user.click(within(sectionOf(TITLE)).getByRole("button", { name: "Sumar el episodio" }));

        expect(await refusalOnScreen("El episodio 4: el tema tiene 325 caracteres")).toBeTruthy();
        expect(boxNamed("Tema del episodio 4").value).toBe(long);
        expect(savedSeries().episodes).toHaveLength(3);

        // nothing saved to go back to: emptied, it says what is missing and stays
        await user.clear(boxNamed("Tema del episodio 4"));
        await user.tab();
        expect(await screen.findByText(/Un episodio necesita un tema/)).toBeTruthy();

        await pasteInto(user, "Tema del episodio 4", "Más corto");
        await user.tab();
        await waitFor(() => expect(savedSeries().episodes[3]?.topic).toBe("Más corto"));
        await waitFor(() => expect(screen.queryByText(/Esto todavía no se guardó/)).toBeNull());
      });
    });

    it("deletes an episode with «Deshacer», and never the only one of a series", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });

      fireEvent.click(
        within(episodeRows("Objeciones de los clientes")[1]!).getByRole("button", { name: /^Borrar el episodio/ }),
      );
      await waitFor(() => expect(episodeRows("Objeciones de los clientes")).toHaveLength(2));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      expect(sentOf(patchesOf(reloop)[0]!).episodes!.map((one) => one.id)).toEqual(["e1e1e1e1e1e1", "e3e3e3e3e3e3"]);

      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
      await waitFor(() => expect(episodeRows("Objeciones de los clientes")).toHaveLength(3));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      expect(store.get(OBJECTIONS_ID)!.episodes.map((one) => one.id)).toEqual([
        "e1e1e1e1e1e1",
        "e2e2e2e2e2e2",
        "e3e3e3e3e3e3",
      ]);

      const onlyOne = within(episodeRows("Preguntas frecuentes")[0]!).getByRole("button", {
        name: /^Borrar el episodio/,
      });
      expect(onlyOne.hasAttribute("disabled")).toBe(true);
    });

    it("«Deshacer» of an episode puts back only that one, in its place, over what was changed after", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      fireEvent.click(
        within(episodeRows("Objeciones de los clientes")[1]!).getByRole("button", { name: /^Borrar el episodio/ }),
      );
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));

      // after the delete the person corrects the topic of another episode
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "«Es carísimo»" } });
      fireEvent.blur(topic);
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));

      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(3));
      expect(episodeRows("Objeciones de los clientes").map(topicOf)).toEqual([
        "«Es carísimo»",
        "«No tengo tiempo»",
        LONG_TOPIC,
      ]);
      expect(store.get(OBJECTIONS_ID)!.episodes.map((one) => [one.id, one.topic])).toEqual([
        ["e1e1e1e1e1e1", "«Es carísimo»"],
        ["e2e2e2e2e2e2", "«No tengo tiempo»"],
        ["e3e3e3e3e3e3", LONG_TOPIC],
      ]);
    });

    it("waits for the edit that leaving a field started before deleting, so «Deshacer» brings it back", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = () => held;

      // the person corrects a topic and, without leaving it by hand, touches «Borrar la serie»
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "«Es carísimo»" } });
      fireEvent.blur(topic);
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado del tema no salió. POR QUÉ: sin él el test no prueba el cruce con el borrado. CÓMO: revisá leaveTopic en web/src/app/routes/series/series-section.tsx.",
        ).toHaveLength(1),
      );
      fireEvent.click(
        within(sectionOf("Objeciones de los clientes")).getByRole("button", {
          name: "Borrar la serie «Objeciones de los clientes»",
        }),
      );
      await new Promise((wait) => setTimeout(wait, 150));
      expect(
        reloop.requests.some((request) => request.method === "DELETE"),
        "ERROR: el borrado salió con el guardado todavía en curso. POR QUÉ: la papelera guarda la versión sin la edición y «Deshacer» la pierde. CÓMO: onDelete de web/src/app/routes/series/series-section.tsx tiene que esperar editor.settled() antes de pedir el borrado.",
      ).toBe(false);
      release();

      await waitFor(() => expect(screen.queryByRole("region", { name: "Objeciones de los clientes" })).toBeNull());
      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      expect(
        topicOf(episodeRows("Objeciones de los clientes")[0]!),
        "ERROR: «Deshacer» trajo la serie sin la edición confirmada. POR QUÉ: se pierde un cambio que la persona hizo antes de borrar. CÓMO: onDelete de web/src/app/routes/series/series-section.tsx espera editor.settled().",
      ).toBe("«Es carísimo»");
    });

    it("sends one delete however many times the button is touched while it goes", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Preguntas frecuentes" });
      const { held, release } = aGate();
      const deleteRoute = reloop.routes[`DELETE /api/series/${QUESTIONS_ID}`] as () => FakeAnswer;
      reloop.routes[`DELETE /api/series/${QUESTIONS_ID}`] = async () => {
        await held;
        return deleteRoute();
      };
      const button = within(sectionOf("Preguntas frecuentes")).getByRole("button", {
        name: "Borrar la serie «Preguntas frecuentes»",
      });

      fireEvent.click(button);
      fireEvent.click(button);
      await waitFor(() => expect(deletesOf(reloop).length).toBeGreaterThan(0));
      fireEvent.click(button);
      await new Promise((wait) => setTimeout(wait, 150));
      release();

      await waitFor(() => expect(screen.queryByRole("region", { name: "Preguntas frecuentes" })).toBeNull());
      expect(
        deletesOf(reloop),
        "ERROR: un segundo toque mandó otro DELETE mientras el primero iba. POR QUÉ: el que pierde pisa la papelera o da un error al borrar algo que ya se borró. CÓMO: deleteAfterSaves de web/src/app/routes/series/series-section.tsx ignora toques mientras se espera o se borra, y el botón queda deshabilitado.",
      ).toHaveLength(1);
    });

    it("lets the person try again after a delete that failed", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Preguntas frecuentes" });
      const deleteRoute = reloop.routes[`DELETE /api/series/${QUESTIONS_ID}`] as () => FakeAnswer;
      let failing = true;
      reloop.routes[`DELETE /api/series/${QUESTIONS_ID}`] = () =>
        failing ? { status: 500, body: { error: "Falla de prueba" } } : deleteRoute();

      fireEvent.click(questionsDeleteButton());
      await screen.findByText(/No se pudo borrar la serie: .*Falla de prueba/);
      await waitFor(() =>
        expect(
          questionsDeleteButton().hasAttribute("disabled"),
          "ERROR: el botón de borrar quedó deshabilitado después de un borrado que falló. POR QUÉ: la persona no puede volver a intentarlo. CÓMO: deleteAfterSaves de web/src/app/routes/series/series-section.tsx vuelve a habilitarlo al terminar, también si falló.",
        ).toBe(false),
      );
      failing = false;
      fireEvent.click(questionsDeleteButton());
      await waitFor(() => expect(screen.queryByRole("region", { name: "Preguntas frecuentes" })).toBeNull());
      expect(deletesOf(reloop)).toHaveLength(2);
    });

    it("does not delete when a save it waits for is refused, and shows why", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "VALOR PROHIBIDO" } });
      fireEvent.blur(topic);
      fireEvent.click(
        within(sectionOf("Objeciones de los clientes")).getByRole("button", {
          name: "Borrar la serie «Objeciones de los clientes»",
        }),
      );

      await waitFor(() =>
        expect(
          screen.queryByText(/No se pudo guardar: .*«topic» es obligatorio/),
          "ERROR: no se ve el motivo del guardado rechazado. POR QUÉ: la persona no sabe por qué no se borró. CÓMO: web/src/app/lib/use-versioned-editor.ts avisa en showWhatReloopHas.",
        ).toBeTruthy(),
      );
      await new Promise((wait) => setTimeout(wait, 150));
      expect(
        reloop.requests.some((request) => request.method === "DELETE"),
        "ERROR: se borró la serie aunque un guardado se rechazó. POR QUÉ: la persona ya ve el aviso y la serie de ahora; borrarla es otra decisión. CÓMO: onDelete de web/src/app/routes/series/series-section.tsx no pide el borrado si editor.settled() da false.",
      ).toBe(false);
      expect(screen.queryByRole("region", { name: "Objeciones de los clientes" })).toBeTruthy();
    });

    it("deletes a series to the trash and brings it back with «Deshacer»", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Preguntas frecuentes" });

      fireEvent.click(
        within(sectionOf("Preguntas frecuentes")).getByRole("button", {
          name: "Borrar la serie «Preguntas frecuentes»",
        }),
      );
      await waitFor(() => expect(screen.queryByRole("region", { name: "Preguntas frecuentes" })).toBeNull());
      expect(screen.getByText(/Borraste la serie. Se elimina del todo en 7 días./)).toBeTruthy();
      expect(trash.has(QUESTIONS_ID)).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
      expect(await screen.findByRole("region", { name: "Preguntas frecuentes" })).toBeTruthy();
      expect(store.has(QUESTIONS_ID)).toBe(true);
    });
  });

  describe("two writers at once", () => {
    it("a late answer never goes over a newer change: the page keeps the last thing the person did", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      // the first save is answered late, after the person already made another change
      holdPatch = (request) => (patchesOf(reloop).length === 1 && request === patchesOf(reloop)[0] ? held : undefined);

      const title = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Título de la serie",
      });
      fireEvent.change(title, { target: { value: "Primer título" } });
      fireEvent.blur(title);
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      fireEvent.click(within(episodeRows("Primer título")[0]!).getByRole("button", { name: /^Bajar el episodio/ }));
      expect(episodeRows("Primer título").map(topicOf)[0]).toBe("«No tengo tiempo»");

      release();
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(2));
      await waitFor(() => expect(store.get(OBJECTIONS_ID)!.episodes[0]!.id).toBe("e2e2e2e2e2e2"));
      // the second save started from the version the first one left, so it was accepted (no 409) and nothing was lost
      expect(store.get(OBJECTIONS_ID)).toMatchObject({ title: "Primer título" });
      expect(episodeRows("Primer título").map(topicOf)[0]).toBe("«No tengo tiempo»");
      expect(screen.queryByText(/la serie cambió/)).toBeNull();
    });

    it("a refresh with a newer version does not take away a field being typed; the new version comes when it is done", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      }) as HTMLTextAreaElement;
      topic.focus();
      fireEvent.change(topic, { target: { value: "«Es caro» pero lo estoy escribien" } });

      // meanwhile Claude saved another version of the series
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "Objeciones, versión de Claude",
        updatedAt: "2026-12-08T11:00:00.000Z",
      });
      act(() => window.dispatchEvent(new Event("visibilitychange")));
      await waitFor(() =>
        expect(
          reloop.requests.filter((request) => request.method === "GET" && request.path === "/api/series").length,
        ).toBeGreaterThan(1),
      );
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(
        (
          within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
            name: /^Tema del episodio/,
          }) as HTMLTextAreaElement
        ).value,
      ).toBe("«Es caro» pero lo estoy escribien");
      expect(screen.queryByRole("region", { name: "Objeciones, versión de Claude" })).toBeNull();
    });

    it("a refresh with a newer version replaces what is shown when nothing is being edited", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "Objeciones, versión de Claude",
        episodes: [episode("e9e9e9e9e9e9", "Un episodio que escribió Claude", "2026-12-15")],
        updatedAt: "2026-12-08T11:00:00.000Z",
      });
      act(() => window.dispatchEvent(new Event("visibilitychange")));

      const section = await screen.findByRole("region", { name: "Objeciones, versión de Claude" });
      expect(episodeRows("Objeciones, versión de Claude").map(topicOf)).toEqual(["Un episodio que escribió Claude"]);
      expect(within(section).getByText("1 episodio")).toBeTruthy();
    });

    it("when Claude saved first, the save is refused with 409: the page says so and shows the version of now", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "La reescribió Claude",
        episodes: [episode("e9e9e9e9e9e9", "Un episodio de Claude", "2026-12-15")],
        updatedAt: "2026-12-08T11:00:00.000Z",
      });

      const topic = within(episodeRows("Objeciones de los clientes")[1]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "Lo pisaría la página" } });
      fireEvent.blur(topic);

      expect(await screen.findByText(/Mientras editabas, la serie cambió/)).toBeTruthy();
      expect(await screen.findByRole("region", { name: "La reescribió Claude" })).toBeTruthy();
      expect(episodeRows("La reescribió Claude").map(topicOf)).toEqual(["Un episodio de Claude"]);
      expect(store.get(OBJECTIONS_ID)!.title).toBe("La reescribió Claude");
    });

    it("after a 409 the changes still waiting to go are dropped, never sent over Claude's version", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = (request) => (request === patchesOf(reloop)[0] ? held : undefined);
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "La reescribió Claude",
        updatedAt: "2026-12-08T11:00:00.000Z",
      });

      const title = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Título de la serie",
      });
      fireEvent.change(title, { target: { value: "Cambio de la página" } });
      fireEvent.blur(title);
      await waitFor(() => expect(patchesOf(reloop)).toHaveLength(1));
      // a second change goes to the queue behind the first one
      fireEvent.click(
        within(episodeRows("Cambio de la página")[0]!).getByRole("button", { name: /^Bajar el episodio/ }),
      );
      release();

      expect(await screen.findByRole("region", { name: "La reescribió Claude" })).toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(patchesOf(reloop)).toHaveLength(1);
      expect(store.get(OBJECTIONS_ID)!.episodes.map((one) => one.id)).toEqual([
        "e1e1e1e1e1e1",
        "e2e2e2e2e2e2",
        "e3e3e3e3e3e3",
      ]);
    });

    it("a change made while the current version is being fetched after a 409 is never sent over Claude's version", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      reloop.routes[`GET /api/series/${OBJECTIONS_ID}`] = async () => {
        await held;
        return { status: 200, body: store.get(OBJECTIONS_ID) };
      };
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        episodes: store
          .get(OBJECTIONS_ID)!
          .episodes.map((one, index) => (index ? one : { ...one, topic: "«Lo de Claude»" })),
        updatedAt: "2026-12-08T11:00:00.000Z",
      });

      // a save that is refused with 409; the fetch of the current version is held
      const description = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Descripción de la serie",
      });
      fireEvent.change(description, { target: { value: "Mi descripción" } });
      fireEvent.blur(description);
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado que iba a dar 409 no salió. POR QUÉ: sin él no hay recuperación que cruzar. CÓMO: revisá leaveDescription en web/src/app/routes/series/series-section.tsx.",
        ).toHaveLength(1),
      );
      await screen.findByText(/Mientras editabas, la serie cambió/);

      // the person adds an episode meanwhile
      const next = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Tema del próximo episodio",
      });
      fireEvent.change(next, { target: { value: "«Es complicado»" } });
      fireEvent.keyDown(next, { key: "Enter" });
      release();

      await waitFor(() =>
        expect(
          topicOf(episodeRows("Objeciones de los clientes")[0]!),
          "ERROR: la pantalla no quedó con la serie de Claude. POR QUÉ: la persona seguiría editando una versión que ya no existe. CÓMO: showWhatReloopHas (web/src/app/lib/use-versioned-editor.ts) adopta la versión traída.",
        ).toBe("«Lo de Claude»"),
      );
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(
        patchesOf(reloop),
        "ERROR: un cambio hecho mientras se traía la versión de Claude salió con la base nueva. POR QUÉ: pisa lo que guardó Claude sin dar el conflicto. CÓMO: en web/src/app/lib/use-versioned-editor.ts, showWhatReloopHas tiene que avanzar epoch también al terminar la recuperación, para descartar lo hecho durante ella.",
      ).toHaveLength(1);
      expect(store.get(OBJECTIONS_ID)!.episodes).toHaveLength(3);
      expect(episodeRows("Objeciones de los clientes")).toHaveLength(3);
    });

    it("a text being typed when the current version arrives is not sent over it, and the person is told", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      reloop.routes[`GET /api/series/${OBJECTIONS_ID}`] = async () => {
        await held;
        return { status: 200, body: store.get(OBJECTIONS_ID) };
      };
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "La reescribió Claude",
        updatedAt: "2026-12-08T11:00:00.000Z",
      });
      const description = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Descripción de la serie",
      });
      fireEvent.change(description, { target: { value: "Mi descripción" } });
      fireEvent.blur(description);
      await screen.findByText(/Mientras editabas, la serie cambió/);

      // the person types in the title while the fetch is going, and the version arrives with the box focused
      const title = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Título de la serie",
      });
      title.focus();
      fireEvent.change(title, { target: { value: "Lo que escribía" } });
      release();
      await waitFor(() =>
        expect(
          screen.queryByText(/Tu texto sin guardar se descartó/),
          "ERROR: la persona no se entera de que su texto sin guardar se descartó. POR QUÉ: escribió y desapareció sin explicación. CÓMO: adopt en showWhatReloopHas (web/src/app/lib/use-versioned-editor.ts) avisa si había un texto escribiéndose.",
        ).toBeTruthy(),
      );
      fireEvent.blur(title);
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(
        patchesOf(reloop),
        "ERROR: el texto que se escribía salió como un guardado sobre la versión de Claude. POR QUÉ: pisa lo de Claude sin conflicto. CÓMO: al salir del campo, leaveTitle (web/src/app/routes/series/series-section.tsx) compara con lo guardado, que ahora es la versión traída.",
      ).toHaveLength(1);
      expect((title as HTMLTextAreaElement).value).toBe("La reescribió Claude");
    });

    it("does not say a text was discarded when the person had none unsaved, only the box focused", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "La reescribió Claude",
        updatedAt: "2026-12-08T11:00:00.000Z",
      });
      // adds an episode with Enter and stays in the box: everything typed was already sent
      const next = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Tema del próximo episodio",
      });
      next.focus();
      fireEvent.change(next, { target: { value: "«Es complicado»" } });
      fireEvent.keyDown(next, { key: "Enter" });

      await screen.findByRole("region", { name: "La reescribió Claude" });
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(
        screen.queryByText(/Tu texto sin guardar se descartó/),
        "ERROR: el aviso dice que se descartó un texto sin guardar y no había ninguno. POR QUÉ: le dice a la persona algo que no pasó. CÓMO: showWhatReloopHas (web/src/app/lib/use-versioned-editor.ts) tiene que comparar el contenido (título, descripción y episodios) de lo que se ve con lo enviado, no los objetos.",
      ).toBeNull();
    });

    it("keeps what was changed after a save that Reloop refused, and never says the series changed", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const { held, release } = aGate();
      holdPatch = (request) => (request === patchesOf(reloop)[0] ? held : undefined);

      // a save that Reloop refuses with 400, and two changes queued behind it
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "VALOR PROHIBIDO" } });
      fireEvent.blur(topic);
      await waitFor(() =>
        expect(
          patchesOf(reloop),
          "ERROR: el guardado que iba a rechazarse no salió. POR QUÉ: sin él no hay cambios esperando. CÓMO: revisá leaveTopic en web/src/app/routes/series/series-section.tsx.",
        ).toHaveLength(1),
      );
      fireEvent.click(
        within(episodeRows("Objeciones de los clientes")[1]!).getByRole("button", { name: /^Bajar el episodio/ }),
      );
      fireEvent.click(
        within(episodeRows("Objeciones de los clientes")[0]!).getByRole("button", { name: /^Bajar el episodio/ }),
      );
      release();

      await screen.findByText(/No se pudo guardar: .*«topic» es obligatorio/);
      await screen.findByText(/Esto todavía no se guardó/);
      expect(episodeRows("Objeciones de los clientes").map(topicOf)).toEqual([
        LONG_TOPIC,
        "VALOR PROHIBIDO",
        "«No tengo tiempo»",
      ]);
      expect(screen.queryByText(/la serie cambió/)).toBeNull();
    });

    it("when the current version cannot be fetched after a 409, the screen goes back to what is saved and says why", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      reloop.routes[`GET /api/series/${OBJECTIONS_ID}`] = { status: 500, body: { error: "Falla de prueba" } };
      store.set(OBJECTIONS_ID, {
        ...store.get(OBJECTIONS_ID)!,
        title: "La reescribió Claude",
        updatedAt: "2026-12-08T11:00:00.000Z",
      });
      const description = within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
        name: "Descripción de la serie",
      });
      fireEvent.change(description, { target: { value: "Mi descripción" } });
      fireEvent.blur(description);

      await waitFor(() =>
        expect(
          screen.queryByText(/No se pudo traer la versión de ahora: .*Falla de prueba/),
          "ERROR: no se ve que no se pudo traer la versión de ahora. POR QUÉ: la persona cree que su cambio quedó guardado. CÓMO: showWhatReloopHas (web/src/app/lib/use-versioned-editor.ts) avisa con notify.error.",
        ).toBeTruthy(),
      );
      await waitFor(() =>
        expect(
          (
            within(sectionOf("Objeciones de los clientes")).getByRole("textbox", {
              name: "Descripción de la serie",
            }) as HTMLTextAreaElement
          ).value,
          "ERROR: la pantalla se quedó con un cambio que no se guardó. POR QUÉ: parece guardado y se pierde al recargar. CÓMO: si falla la recuperación, showWhatReloopHas vuelve a mostrar lo último guardado (adopt(state.current.saved)).",
        ).toBe("Una objeción por día"),
      );
    });

    it("a value Reloop refuses shows its reason and leaves what was saved as it was", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("region", { name: "Objeciones de los clientes" });
      const topic = within(episodeRows("Objeciones de los clientes")[0]!).getByRole("textbox", {
        name: /^Tema del episodio/,
      });
      fireEvent.change(topic, { target: { value: "VALOR PROHIBIDO" } });
      fireEvent.blur(topic);

      expect(await screen.findByText(/No se pudo guardar: El episodio 1: «topic» es obligatorio/)).toBeTruthy();
      expect(store.get(OBJECTIONS_ID)!.episodes[0]!.topic).toBe("«Es caro»");
      expect(topicOf(episodeRows("Objeciones de los clientes")[0]!)).toBe("VALOR PROHIBIDO");
      // the page itself is still there
      expect(screen.getByRole("region", { name: "Objeciones de los clientes" })).toBeTruthy();
    });
  });

  describe("asking Claude for a series", () => {
    it("sends the request with the topic and the number of episodes, and asks for no day when none is chosen", async () => {
      mountAt("/series", reloop.baseUrl);
      await screen.findByRole("textbox", { name: "De qué va la serie" });
      expect(send().hasAttribute("disabled")).toBe(true);

      const topic = await writeTopic("Las dudas que más me hacen mis clientes");
      fireEvent.change(screen.getByRole("spinbutton", { name: "Cuántos episodios" }), { target: { value: "5" } });
      fireEvent.click(send());

      const status = await screen.findByRole("region", { name: "Estado del pedido" });
      expect(within(status).getByText("En espera")).toBeTruthy();
      expect(jobs.sent).toHaveLength(1);
      expect(jobs.sent[0]).toMatchObject({ kind: "series", mode: "auto", resources: [] });
      expect(jobs.sent[0]!.request).toContain(
        "Armame una serie de 5 episodios sobre: Las dudas que más me hacen mis clientes",
      );
      expect(topic.value).toBe("");
      // nothing to paste anywhere
      expect(copied).toEqual([]);
    });

    it("with a first day the request asks for one episode per day from it", async () => {
      mountAt("/series", reloop.baseUrl);
      await writeTopic("Errores al grabar");
      fireEvent.change(screen.getByLabelText("Primer día (opcional)"), { target: { value: "2026-12-14" } });
      fireEvent.click(send());

      await waitFor(() => expect(jobs.sent).toHaveLength(1));
      expect(jobs.sent[0]!.request).toContain("Un episodio por día desde el 2026-12-14.");
    });

    it("keeps the count between 1 and 100, and the topic when Reloop does not take the request", async () => {
      reloop.routes["PUT /api/production/jobs/*"] = { status: 500, body: { error: "Se rompió el almacén" } };
      mountAt("/series", reloop.baseUrl);
      const topic = await writeTopic("Un tema");
      fireEvent.change(screen.getByRole("spinbutton", { name: "Cuántos episodios" }), { target: { value: "500" } });
      expect((screen.getByRole("spinbutton", { name: "Cuántos episodios" }) as HTMLInputElement).value).toBe("100");
      fireEvent.click(send());

      expect(await screen.findByText(/No se pudo mandar el pedido/)).toBeTruthy();
      expect(topic.value).toBe("Un tema");
    });

    it("trying again after a lost answer sends the same request, so Claude does not do it twice", async () => {
      const taken: { id: string; projectId: string }[] = [];
      reloop.routes["PUT /api/production/jobs/*"] = (request) => {
        taken.push({
          id: request.path.split("/").at(-1)!,
          projectId: (request.json as { projectId: string }).projectId,
        });
        return { status: 500, body: { error: "Se cortó la conexión" } };
      };
      mountAt("/series", reloop.baseUrl);
      await writeTopic("Un tema");
      fireEvent.click(send());
      await waitFor(() => expect(taken).toHaveLength(1));
      await waitFor(() => expect(send().hasAttribute("disabled")).toBe(false));
      fireEvent.click(send());
      await waitFor(() => expect(taken).toHaveLength(2));
      expect(
        taken[1],
        "ERROR: el reintento salió como otro pedido. POR QUÉ: si el primero llegó, Claude hace dos series. CÓMO: conservá el projectId en use-claude-request.tsx hasta que Reloop lo tome.",
      ).toEqual(taken[0]);
    });

    it("two requests that finish together are told once each, though the list still shows them in course", async () => {
      jobs.sent.push(finished("ab12ab12ab12ab12ab12ab12", "Quedó la primera"));
      jobs.sent.push(finished("cd34cd34cd34cd34cd34cd34", "Quedó la segunda"));
      const list = reloop.routes["GET /api/production/jobs"] as () => { status: number; body: { jobs: object[] } };
      reloop.routes["GET /api/production/jobs"] = () => ({
        status: 200,
        body: { jobs: list().body.jobs.map((job) => ({ ...job, state: "running" })) },
      });
      mountAt("/series", reloop.baseUrl);
      expect(await screen.findByText("Quedó la primera", { selector: "[data-sonner-toast] *" })).toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      const reads = reloop.requests.filter(({ method, path }) => method === "GET" && path === "/api/series").length;
      expect(
        reads,
        "ERROR: la página relee las series sin parar. POR QUÉ: dos pedidos terminados se turnan como si siguieran en curso. CÓMO: recordá todos los que ya cerraron en use-claude-request.tsx.",
      ).toBeLessThanOrEqual(MAX_READS);
      expect(screen.getAllByText("Quedó la primera", { selector: "[data-sonner-toast] *" })).toHaveLength(1);
    });

    it("says it when the requests in course could not be read, and tries again", async () => {
      const working = reloop.routes["GET /api/production/jobs"]!;
      jobs.sent.push({
        id: "ab12ab12ab12ab12ab12ab12",
        projectId: "project:ab12ab12ab12",
        request: "Armame una serie",
        kind: "series",
        mode: "auto",
        resources: [],
        state: "waiting",
        revision: 2,
        message: "¿A quién le hablás?",
        outputs: [],
      });
      reloop.routes["GET /api/production/jobs"] = { status: 500, body: { error: "R2 no respondió" } };
      mountAt("/series", reloop.baseUrl);
      const notice = await screen.findByRole("alert");
      expect(
        notice.textContent,
        "ERROR: no se avisó que falta leer los pedidos. POR QUÉ: parece que no hay ninguno y la persona pide otra vez. CÓMO: revisá jobs.isError en use-claude-request.tsx.",
      ).toContain("No se pudo ver si Claude ya está con un pedido.");
      reloop.routes["GET /api/production/jobs"] = working;
      fireEvent.click(within(notice).getByRole("button", { name: "Probar de nuevo" }));
      expect(await screen.findByText("¿A quién le hablás?")).toBeTruthy();
    });

    it("shows a request that failed while the page was closed, to take it up again or leave it", async () => {
      jobs.sent.push({
        id: "ab12ab12ab12ab12ab12ab12",
        projectId: "project:ab12ab12ab12",
        request: "Armame una serie",
        kind: "series",
        mode: "auto",
        resources: [],
        state: "failed",
        revision: 2,
        message: "No pude abrir las ideas",
        outputs: [],
      });
      mountAt("/series", reloop.baseUrl);
      expect(
        await screen.findByText("No pude abrir las ideas"),
        "ERROR: el pedido que falló no se ve al volver. POR QUÉ: la persona no se entera ni lo puede retomar. CÓMO: revisá qué pedidos toma use-claude-request.tsx.",
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "Retomar pedido" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Cancelar pedido" }));
      await waitFor(() => expect(screen.queryByRole("region", { name: "Estado del pedido" })).toBeNull());
    });

    it("turns Claude atento on right there when it is off, and says so when it cannot", async () => {
      let refused = true;
      const off = { status: 200, body: { enabled: false, videos: {} } };
      reloop.routes["GET /api/watch"] = off;
      reloop.routes["PUT /api/watch"] = () =>
        refused
          ? { status: 500, body: { error: "Se rompió el almacén" } }
          : { status: 200, body: { enabled: true, listening: true, claude: "ready", videos: {} } };
      mountAt("/series", reloop.baseUrl);
      await writeTopic("Un tema");
      fireEvent.click(send());
      const status = within(await screen.findByRole("region", { name: "Estado del pedido" }));
      const turnOn = await status.findByRole("button", { name: "Prender Claude atento" });
      fireEvent.click(turnOn);
      expect(await screen.findByText(/No se pudo prender Claude atento/)).toBeTruthy();
      refused = false;
      fireEvent.click(turnOn);
      expect(await status.findByText("Claude atento lo va a tomar cuando esté disponible.")).toBeTruthy();
      expect(status.queryByRole("button", { name: "Prender Claude atento" })).toBeNull();
    });

    it("answers Claude's question right there", async () => {
      mountAt("/series", reloop.baseUrl);
      await writeTopic("Un tema nuevo");
      fireEvent.click(send());
      await screen.findByRole("region", { name: "Estado del pedido" });
      jobs.advance({ state: "waiting", message: "¿A quién le hablás?" });

      expect(await screen.findByText("¿A quién le hablás?", {}, POLL_WAIT)).toBeTruthy();
      fireEvent.change(screen.getByRole("textbox", { name: "Tu respuesta" }), { target: { value: "A dentistas" } });
      fireEvent.click(screen.getByRole("button", { name: "Responder y seguir" }));
      await waitFor(() => expect(jobs.sent[0]!.state).toBe("queued"));
    }, 15_000);

    it("picks up a request that was going when the page opens, shows its series when it is done, and says so", async () => {
      jobs.sent.push({
        id: "ab12ab12ab12ab12ab12ab12",
        projectId: "project:ab12ab12ab12",
        request: "Armame una serie",
        kind: "series",
        mode: "auto",
        resources: [],
        state: "running",
        revision: 2,
        message: "Escribiendo los episodios",
        outputs: [],
      });
      mountAt("/series", reloop.baseUrl);
      expect(await screen.findByText("Escribiendo los episodios")).toBeTruthy();

      store.set("cccccccccccc", {
        id: "cccccccccccc",
        title: "La serie que armó Claude",
        description: "",
        episodes: [episode("c1c1c1c1c1c1", "Primer episodio", "")],
        createdAt: "2026-12-22T10:00:00.000Z",
        updatedAt: "2026-12-22T10:00:00.000Z",
      });
      jobs.advance({ state: "completed", message: "Quedó la serie", outputs: ["series:cccccccccccc"] });

      expect(await screen.findByRole("region", { name: "La serie que armó Claude" }, POLL_WAIT)).toBeTruthy();
      expect(await screen.findByText("Quedó la serie")).toBeTruthy();
      expect(screen.queryByRole("region", { name: "Estado del pedido" })).toBeNull();
    }, 15_000);
  });

  it("takes the goal of a series and offers its deadline only once there is a goal", async () => {
    const user = userEvent.setup();
    mountAt("/series", reloop.baseUrl);
    const section = await screen.findByRole("region", { name: TITLE });
    expect(within(section).queryByLabelText("Plazo de la meta")).toBeNull();

    await user.type(within(section).getByRole("textbox", { name: "Meta de la serie" }), "Conseguir 10 clientes");
    await user.tab();
    await waitFor(() => expect(savedSeries().goal).toBe("Conseguir 10 clientes"));

    fireEvent.change(within(section).getByLabelText("Plazo de la meta"), { target: { value: "2027-01-31" } });
    await waitFor(() => expect(savedSeries().deadline).toBe("2027-01-31"));
    expect(savedSeries().episodes).toHaveLength(3);
  });
});
