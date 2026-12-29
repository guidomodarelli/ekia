/**
 * Ideas (`/ideas`) in the React app, mounted for real in jsdom against a real HTTP server that answers like Reloop's
 * `/api/ideas` (fake-reloop.ts, keeping the ideas as the server does): the list as rows (full text, tags, status), the
 * filter that keeps the done and discarded ones apart, writing one by hand, changing its status (and going back when
 * Reloop refuses), editing, deleting after asking, the empty list and Reloop off.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Idea } from "../../web/src/app/api/queries/ideas.ts";
import type { ChatMessageDraft } from "../../web/src/comun/document-chat.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { notify } from "../../web/src/ui/toaster.tsx";
import { installFakeMicrophone } from "./fake-microphone.ts";
import { closedReloopUrl, startFakeReloop, type FakeReloop, type FakeRequest, type FakeRoutes } from "./fake-reloop.ts";

const LONG_BODY =
  "Un reel para dueños de pymes que graban con el celu y no saben por dónde empezar. Mostrar los tres errores que " +
  "más se repiten (la luz de atrás, el audio del celu lejos y los primeros dos segundos sin gancho) y cerrar con una " +
  "pregunta para que cuenten cuál les pasa más. Ojo: que se lea completo aunque sea largo.";
const MISSING_IDEA = "Esa idea no existe (¿la borraste?)";

const stored = (id: string, extra: Partial<Idea>): Idea => ({
  id,
  title: `Idea ${id}`,
  body: "",
  tags: [],
  status: "new",
  raw: "",
  organizedAt: "2026-11-30T12:00:00.000Z",
  messages: [],
  links: [],
  merges: [],
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
  ...extra,
});
/** What the page saves: what the person said, with no title until Claude atento organizes it. */
const raw = (id: string, said: string, extra: Partial<Idea> = {}): Idea =>
  stored(id, { title: "", raw: said, organizedAt: null, ...extra });

function startingIdeas(): Idea[] {
  return [
    stored("aaaaaaaaaaaa", {
      title: "Errores al grabar con el celu",
      body: LONG_BODY,
      tags: ["pymes", "reels"],
      createdAt: "2026-11-30T15:00:00.000Z",
    }),
    stored("bbbbbbbbbbbb", { title: "Podcast con un cliente", status: "doing", createdAt: "2026-11-29T10:00:00.000Z" }),
    stored("cccccccccccc", { title: "Carrusel de precios", status: "done", createdAt: "2026-11-28T10:00:00.000Z" }),
  ];
}

/** Reloop's `/api/ideas`, keeping the ideas in `ideas` as the server does (newest first, 404 for a missing one). */
function ideasRoutes(ideas: Map<string, Idea>): FakeRoutes {
  let created = 0;
  const one = (id: string, answer: (idea: Idea) => { status: number; body: unknown }) => () => {
    const idea = ideas.get(id);
    return idea ? answer(idea) : { status: 404, body: { error: MISSING_IDEA } };
  };
  const routes: FakeRoutes = {
    "GET /api/videos": { status: 200, body: [] },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/preproduction": { status: 200, body: { guiones: [], ritmoPorDefecto: 2.7 } },
    "GET /api/ideas": () => ({
      status: 200,
      body: { ideas: [...ideas.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt)) },
    }),
    "POST /api/ideas": (request: FakeRequest) => {
      created++;
      const sent = request.json as Partial<Idea>;
      const id = `d${String(created).padStart(11, "0")}`;
      const createdAt = "2026-12-01T09:00:00.000Z";
      const idea =
        sent.raw !== undefined
          ? raw(id, sent.raw.trim(), { createdAt })
          : stored(id, { title: sent.title ?? "", body: sent.body ?? "", tags: sent.tags ?? [], createdAt });
      ideas.set(idea.id, idea);
      return { status: 200, body: idea };
    },
  };
  for (const id of ideas.keys()) {
    routes[`GET /api/history/ideas/${id}`] = {
      status: 200,
      body: { version: "", draft: null, revisions: [], candidates: [] },
    };
    routes[`PATCH /api/ideas/${id}`] = (request: FakeRequest) =>
      one(id, (idea) => {
        const edited = { ...idea, ...(request.json as Partial<Idea>) };
        ideas.set(id, edited);
        return { status: 200, body: edited };
      })();
    routes[`POST /api/ideas/${id}/messages`] = (request: FakeRequest) =>
      one(id, (idea) => {
        const { place: _place, ...draft } = request.json as ChatMessageDraft;
        const message = {
          ...draft,
          author: "person" as const,
          at: "2026-11-30T16:00:00.000Z",
        };
        const sent = { ...idea, messages: [...idea.messages, message] };
        ideas.set(id, sent);
        return { status: 200, body: sent };
      })();
    for (const other of ideas.keys())
      routes[`DELETE /api/ideas/${id}/links/${other}`] = () => {
        for (const [key, idea] of ideas)
          if (key === id || key === other)
            ideas.set(key, { ...idea, links: idea.links.filter((link) => link.id !== id && link.id !== other) });
        return {
          status: 200,
          body: { ideas: [...ideas.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt)) },
        };
      };
    routes[`DELETE /api/ideas/${id}`] = one(id, () => {
      ideas.delete(id);
      return { status: 200, body: { ok: true, id } };
    });
  }
  return routes;
}

/** «Errores…» related to «Carrusel de precios» (done), and «Podcast…» a variant of «Errores…». */
function relatedIdeas(ideas: Map<string, Idea>) {
  ideas.set("aaaaaaaaaaaa", { ...ideas.get("aaaaaaaaaaaa")!, links: [{ id: "cccccccccccc", kind: "related" }] });
  ideas.set("bbbbbbbbbbbb", { ...ideas.get("bbbbbbbbbbbb")!, links: [{ id: "aaaaaaaaaaaa", kind: "variant" }] });
}
/** A promise that waits until `release` is called: a test holds an answer open to see the page meanwhile. */
function aGate(): { held: Promise<void>; release: () => void } {
  const resolvers: (() => void)[] = [];
  const held = new Promise<void>((resolve) => resolvers.push(resolve));
  return { held, release: () => resolvers.forEach((resolve) => resolve()) };
}
function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

const ideaList = () => screen.getByRole("list", { name: "Tus ideas" });
/** The titles of the rows, in order (each row is named by its title). */
const rowTitles = () =>
  within(ideaList())
    .getAllByRole("listitem")
    .map((row) => within(row).getByRole("heading").textContent);
const rowOf = (title: string) => screen.getByRole("listitem", { name: title });
/** Opens the chat about an idea from its row. */
async function openChat(title: string) {
  const row = await screen.findByRole("listitem", { name: title });
  fireEvent.click(within(row).getByRole("button", { name: `Editar «${title}» con Faro` }));
  await screen.findByRole("region", { name: "Chat con Faro" });
}
/** The chat about one idea at the bottom of the page. */
const chat = () => screen.getByRole("region", { name: "Chat con Faro" });
const conversation = () => within(chat()).getByRole("list", { name: "Conversación con Faro" });
const messageBox = () => within(chat()).getByRole("textbox", { name: "Tu mensaje para Faro" }) as HTMLTextAreaElement;
const requestsTo = (reloop: FakeReloop, method: string, pathStart: string) =>
  reloop.requests.filter((request) => request.method === method && request.path.startsWith(pathStart));

describe("the ideas page", () => {
  let reloop: FakeReloop;
  const ideas = new Map<string, Idea>();

  beforeAll(async () => {
    reloop = await startFakeReloop({});
  });

  beforeEach(() => {
    ideas.clear();
    for (const idea of startingIdeas()) ideas.set(idea.id, idea);
    for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
    Object.assign(reloop.routes, ideasRoutes(ideas));
    reloop.requests.length = 0;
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

  it("opens a completed idea from its project, even when it is outside the active filter", async () => {
    mountAt("/ideas#idea-cccccccccccc", reloop.baseUrl);
    const title = await screen.findByText("Carrusel de precios");
    expect(
      title.closest("[data-highlighted=true]")?.id,
      "ERROR: No se resaltó la idea indicada. POR QUÉ: Al venir del proyecto hay que encontrar la idea correcta. CÓMO: Revisá la lectura del fragmento en ideas-page.tsx.",
    ).toBe("idea-cccccccccccc");
  });
  it("lists the ideas to do as rows, with their whole text, tags and status, and the sidebar marks Ideas", async () => {
    mountAt("/ideas", reloop.baseUrl);

    expect(await screen.findByRole("heading", { level: 1, name: "Tus ideas" })).toBeTruthy();
    await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
    expect(rowTitles()).toEqual(["Errores al grabar con el celu", "Podcast con un cliente"]);
    const first = rowOf("Errores al grabar con el celu");
    expect(within(first).getByText(LONG_BODY)).toBeTruthy();
    expect(within(first).getByText("pymes")).toBeTruthy();
    expect(within(first).getByText("reels")).toBeTruthy();
    expect(
      (within(first).getByRole("combobox", { name: "Estado de «Errores al grabar con el celu»" }) as HTMLSelectElement)
        .value,
    ).toBe("new");
    expect(within(first).getByText(/30\/11|hoy|ayer/)).toBeTruthy();

    const sidebarLink = within(screen.getByRole("navigation", { name: "Reloop" })).getByRole("link", { name: /Ideas/ });
    expect(sidebarLink.getAttribute("href")).toBe("/ideas");
    expect(sidebarLink.getAttribute("aria-current")).toBe("page");
  });

  it("reads the detail Claude wrote in Markdown, and keeps what the person said as plain text", async () => {
    ideas.set(
      "eeeeeeeeeeee",
      stored("eeeeeeeeeeee", {
        title: "Camisetas con IA",
        body: "## 💡 La idea\n- Un **pedido vago** contra uno claro\n\n## ❓ Preguntas para vos\n1. ¿Lo grabás vos?",
        raw: "camisetas con **ia** <b>ya</b>",
        createdAt: "2026-12-01T10:00:00.000Z",
      }),
    );
    mountAt("/ideas", reloop.baseUrl);

    const row = await screen.findByRole("listitem", { name: "Camisetas con IA" });
    expect(within(row).getByRole("heading", { level: 3, name: "💡 La idea" })).toBeTruthy();
    expect(within(row).getByRole("heading", { level: 3, name: "❓ Preguntas para vos" })).toBeTruthy();
    expect(within(row).getByText("pedido vago").tagName).toBe("STRONG");
    // the list shows the first lines only, so a long idea does not push the others away
    expect(within(row).queryByText("¿Lo grabás vos?")).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Ver más" }));
    expect(within(row).getByText("¿Lo grabás vos?").closest("ol")).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "Ver menos" }));
    expect(within(row).queryByText("¿Lo grabás vos?")).toBeNull();
    expect(within(row).getByText("camisetas con **ia** <b>ya</b>")).toBeTruthy();
  });

  it("shows the done ones only when asked, so they never hide the new ones", async () => {
    mountAt("/ideas", reloop.baseUrl);
    await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
    expect(screen.queryByRole("listitem", { name: "Carrusel de precios" })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /Hechas/ }));

    expect(await screen.findByRole("listitem", { name: "Carrusel de precios" })).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Errores al grabar con el celu" })).toBeNull();
  });

  it("saves what the person wrote in the one box, as it is, and shows it first marked «Sin ordenar»", async () => {
    mountAt("/ideas", reloop.baseUrl);
    await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
    const form = screen.getByRole("form", { name: "Nueva idea" });
    expect(
      within(form)
        .getAllByRole("textbox")
        .map((box) => box.getAttribute("aria-label")),
    ).toEqual(["Tu idea"]);
    const save = within(form).getByRole("button", { name: "Guardar idea" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const box = within(form).getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement;

    fireEvent.change(box, { target: { value: "un video de antes y después\ncon un cliente real" } });
    // Shift+Enter adds a line: it does not save
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(requestsTo(reloop, "POST", "/api/ideas")).toEqual([]);
    fireEvent.keyDown(box, { key: "Enter" });

    const row = await screen.findByRole("listitem", { name: /un video de antes y después/ });
    expect(requestsTo(reloop, "POST", "/api/ideas").map((request) => request.json)).toEqual([
      { raw: "un video de antes y después\ncon un cliente real" },
    ]);
    expect(within(row).getByText(/con un cliente real/)).toBeTruthy();
    expect(within(row).getByText("Sin ordenar")).toBeTruthy();
    expect(within(ideaList()).getAllByRole("listitem")[0]).toBe(row);
    expect(box.value).toBe("");
  });

  it("saves with the button too, and keeps what was written when Reloop refuses", async () => {
    reloop.routes["POST /api/ideas"] = { status: 500, body: { error: "No pude guardar" } };
    mountAt("/ideas", reloop.baseUrl);
    const form = await screen.findByRole("form", { name: "Nueva idea" });
    const box = within(form).getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement;

    fireEvent.change(box, { target: { value: "una idea que no se pierde" } });
    fireEvent.click(within(form).getByRole("button", { name: "Guardar idea" }));

    expect(await screen.findByText(/No se pudo guardar la idea: No pude guardar/)).toBeTruthy();
    expect(box.value).toBe("una idea que no se pierde");
  });

  it("dictates into the box while ⌃ Control is used, and says what the dictation is doing", async () => {
    const microphone = installFakeMicrophone();
    try {
      mountAt("/ideas", reloop.baseUrl);
      const form = await screen.findByRole("form", { name: "Nueva idea" });

      fireEvent.keyDown(document, { key: "Control" });
      fireEvent.keyUp(document, { key: "Control" });
      await waitFor(() => expect(microphone.recognitions.length).toBe(1));
      expect(within(form).getByRole("status").textContent).toBe("Te escucho…");
      act(() => microphone.recognitions[0]!.hear("Un reel con tres errores de luz"));
      fireEvent.keyDown(document, { key: "Control" });
      fireEvent.keyUp(document, { key: "Control" });

      const box = within(form).getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement;
      await waitFor(() => expect(box.value).toBe("Un reel con tres errores de luz"));
      await waitFor(() =>
        expect(within(form).getByRole("status").textContent).toBe(
          "Revisá la idea y guardala: Faro le pone título y etiquetas.",
        ),
      );
    } finally {
      microphone.uninstall();
    }
  });

  it("dictates with the microphone button (the phone)", async () => {
    const microphone = installFakeMicrophone();
    try {
      mountAt("/ideas", reloop.baseUrl);
      const form = await screen.findByRole("form", { name: "Nueva idea" });

      fireEvent.click(within(form).getByRole("button", { name: "Dictar la idea" }));
      await waitFor(() => expect(microphone.recognitions.length).toBe(1));
      act(() => microphone.recognitions[0]!.hear("Carrusel de precios"));
      fireEvent.click(within(form).getByRole("button", { name: "Terminar de dictar" }));

      const box = within(form).getByRole("textbox", { name: "Tu idea" }) as HTMLTextAreaElement;
      await waitFor(() => expect(box.value).toBe("Carrusel de precios"));
    } finally {
      microphone.uninstall();
    }
  });

  it("marks a raw idea «Ordenando…» while Faro listens, and shows it organized by itself", async () => {
    ideas.set("eeeeeeeeeeee", raw("eeeeeeeeeeee", "bueno, una idea: reel de errores de luz, no sé si con un cliente"));
    reloop.routes["GET /api/watch"] = {
      status: 200,
      body: { enabled: true, listening: true, claude: "ready", videos: {} },
    };
    mountAt("/ideas", reloop.baseUrl);
    const row = await screen.findByRole("listitem", { name: /bueno, una idea: reel de errores de luz/ });
    expect(await within(row).findByText("Ordenando…")).toBeTruthy();

    // Claude organizes it (ideas.py organize): the page sees it without reloading
    ideas.set("eeeeeeeeeeee", {
      ...ideas.get("eeeeeeeeeeee")!,
      title: "Reel de errores de luz",
      body: "Los errores de luz más comunes. Duda: ¿con un cliente?",
      tags: ["reels"],
      organizedAt: "2026-11-30T16:00:00.000Z",
    });
    const organized = await screen.findByRole("listitem", { name: "Reel de errores de luz" }, { timeout: 8000 });
    expect(within(organized).queryByText("Ordenando…")).toBeNull();
    expect(within(organized).getByText("Los errores de luz más comunes. Duda: ¿con un cliente?")).toBeTruthy();
    // what the person said stays, folded under the detail
    expect(within(organized).getByText("Lo que dijiste")).toBeTruthy();
  }, 15_000);

  it("changes an idea's status at once, and puts it back when Reloop refuses", async () => {
    mountAt("/ideas", reloop.baseUrl);
    await screen.findByRole("listitem", { name: "Podcast con un cliente" });

    fireEvent.change(screen.getByRole("combobox", { name: "Estado de «Podcast con un cliente»" }), {
      target: { value: "done" },
    });

    await waitFor(() => expect(screen.queryByRole("listitem", { name: "Podcast con un cliente" })).toBeNull());
    await waitFor(() => expect(ideas.get("bbbbbbbbbbbb")?.status).toBe("done"));
    expect(requestsTo(reloop, "PATCH", "/api/ideas/bbbbbbbbbbbb")[0]?.json).toEqual({ status: "done" });

    reloop.routes["PATCH /api/ideas/aaaaaaaaaaaa"] = { status: 400, body: { error: "El estado «x» no existe" } };
    fireEvent.change(screen.getByRole("combobox", { name: "Estado de «Errores al grabar con el celu»" }), {
      target: { value: "discarded" },
    });

    expect(await screen.findByText(/No se pudo cambiar el estado: El estado «x» no existe/)).toBeTruthy();
    expect(await screen.findByRole("listitem", { name: "Errores al grabar con el celu" })).toBeTruthy();
  });

  it("edits an idea's title, text and tags", async () => {
    mountAt("/ideas", reloop.baseUrl);
    const row = await screen.findByRole("listitem", { name: "Podcast con un cliente" });

    fireEvent.click(within(row).getByRole("button", { name: "Editar «Podcast con un cliente»" }));
    const editor = await screen.findByRole("form", { name: "Editar «Podcast con un cliente»" });
    fireEvent.change(within(editor).getByRole("textbox", { name: "Título de la idea" }), {
      target: { value: "Podcast con dos clientes" },
    });
    fireEvent.change(within(editor).getByRole("textbox", { name: "Etiquetas" }), { target: { value: "podcast" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Guardar" }));

    expect(await screen.findByRole("listitem", { name: "Podcast con dos clientes" })).toBeTruthy();
    expect(requestsTo(reloop, "PATCH", "/api/ideas/bbbbbbbbbbbb")[0]?.json).toEqual({
      title: "Podcast con dos clientes",
      body: "",
      tags: ["podcast"],
      version: "",
    });
  });

  it("keeps what the person wrote when another tab saved first, and the next save goes over the new text", async () => {
    const path = "/api/ideas/bbbbbbbbbbbb";
    const answer = reloop.routes[`PATCH ${path}`]!;
    const listed = reloop.routes["GET /api/ideas"] as () => { status: number; body: { ideas: Idea[] } };
    reloop.routes[`PATCH ${path}`] = {
      status: 409,
      body: { error: "La idea cambió mientras la editabas. Lo que tenía quedó en Versiones." },
    };
    mountAt("/ideas", reloop.baseUrl);
    const user = userEvent.setup();
    const row = await screen.findByRole("listitem", { name: "Podcast con un cliente" });
    await user.click(within(row).getByRole("button", { name: "Editar «Podcast con un cliente»" }));
    const editor = await screen.findByRole("form", { name: "Editar «Podcast con un cliente»" });
    const title = within(editor).getByRole("textbox", { name: "Título de la idea" }) as HTMLInputElement;
    await user.clear(title);
    await user.paste("Lo mío");
    reloop.routes["GET /api/ideas"] = () => {
      const { status, body } = listed();
      const draft = {
        id: "otra00000000",
        author: "person",
        origin: "edit",
        base: null,
        at: "2026-12-29T10:00:00.000Z",
      };
      return { status, body: { ideas: body.ideas.map((idea) => ({ ...idea, draft }) as Idea) } };
    };
    await user.click(within(editor).getByRole("button", { name: "Guardar" }));
    expect((await screen.findAllByText(/La idea cambió mientras la editabas/)).length).toBeGreaterThan(0);
    expect(title.value).toBe("Lo mío");

    reloop.routes[`PATCH ${path}`] = answer;
    await waitFor(() =>
      expect((within(editor).getByRole("button", { name: "Guardar" }) as HTMLButtonElement).disabled).toBe(false),
    );
    await user.click(within(editor).getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("listitem", { name: "Lo mío" })).toBeTruthy();
    expect(requestsTo(reloop, "PATCH", path).map(({ json }) => (json as { version: string }).version)).toEqual([
      "",
      "otra00000000",
    ]);
  });

  it("a title that is too long stays in the box with why, and saves once it is shorter", async () => {
    const refusal = "El título tiene 200 caracteres y van hasta 160: lo demás ponelo en el texto.";
    const edit = reloop.routes["PATCH /api/ideas/bbbbbbbbbbbb"];
    reloop.routes["PATCH /api/ideas/bbbbbbbbbbbb"] = { status: 400, body: { error: refusal } };
    mountAt("/ideas", reloop.baseUrl);
    const user = userEvent.setup();
    const row = await screen.findByRole("listitem", { name: "Podcast con un cliente" });
    await user.click(within(row).getByRole("button", { name: "Editar «Podcast con un cliente»" }));
    const editor = await screen.findByRole("form", { name: "Editar «Podcast con un cliente»" });
    const title = within(editor).getByRole("textbox", { name: "Título de la idea" }) as HTMLInputElement;
    await user.clear(title);
    await user.paste("t".repeat(200));
    expect(title.value.length, "ERROR: la caja cortó el título pegado").toBe(200);
    await user.click(within(editor).getByRole("button", { name: "Guardar" }));
    expect((await screen.findAllByText(/El título tiene 200 caracteres/)).length).toBeGreaterThan(0);
    expect(title.value).toHaveLength(200);

    if (edit) reloop.routes["PATCH /api/ideas/bbbbbbbbbbbb"] = edit;
    await user.clear(title);
    await user.paste("Podcast corto");
    await user.click(within(editor).getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("listitem", { name: "Podcast corto" })).toBeTruthy();
  });

  it("deletes an idea only after asking", async () => {
    mountAt("/ideas", reloop.baseUrl);
    const row = await screen.findByRole("listitem", { name: "Podcast con un cliente" });

    fireEvent.click(within(row).getByRole("button", { name: "Borrar «Podcast con un cliente»" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(requestsTo(reloop, "DELETE", "/api/ideas")).toEqual([]);

    fireEvent.click(within(row).getByRole("button", { name: "Borrar «Podcast con un cliente»" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Borrar" }));

    await waitFor(() => expect(screen.queryByRole("listitem", { name: "Podcast con un cliente" })).toBeNull());
    await waitFor(() => expect(ideas.has("bbbbbbbbbbbb")).toBe(false));
  });

  it("says when there are no ideas yet", async () => {
    ideas.clear();
    mountAt("/ideas", reloop.baseUrl);

    expect(await screen.findByText("Todavía no anotaste ideas")).toBeTruthy();
  });

  it("keeps the list on screen, with the notice above, when Reloop fails after it loaded", async () => {
    mountAt("/ideas", reloop.baseUrl);
    await screen.findByRole("listitem", { name: "Podcast con un cliente" });
    reloop.routes["GET /api/ideas"] = { status: 500, body: { error: "Algo falló en Reloop" } };

    // coming back to the tab refetches the list (what shows the ideas Claude saved meanwhile)
    act(() => window.dispatchEvent(new Event("visibilitychange")));

    expect(await screen.findByText("No se pudieron traer tus ideas.")).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "Podcast con un cliente" })).toBeTruthy();
  });

  it("says Reloop is off when it cannot list them", async () => {
    mountAt("/ideas", await closedReloopUrl());

    expect(await screen.findByText("No se pudieron traer tus ideas.")).toBeTruthy();
    expect(screen.getByText(/No hay conexión con Reloop/)).toBeTruthy();
  });

  describe("the chat about an idea", () => {
    beforeEach(() => sessionStorage.clear());

    it("says what it is about and who answers, sends what the person writes and says Faro is off", async () => {
      mountAt("/ideas", reloop.baseUrl);
      await openChat("Errores al grabar con el celu");
      expect(within(chat()).getByText("Errores al grabar con el celu")).toBeTruthy();
      await waitFor(() => expect(messageBox().getAttribute("aria-description")).toBe("Enviar a Claude"));
      await waitFor(() => expect(document.activeElement).toBe(messageBox()));

      fireEvent.change(messageBox(), { target: { value: "que el vago esté comiendo papas fritas" } });
      fireEvent.keyDown(messageBox(), { key: "Enter" });

      expect(await within(chat()).findByText("Faro está apagado. Prendelo para que te responda.")).toBeTruthy();
      expect(requestsTo(reloop, "POST", "/api/ideas/aaaaaaaaaaaa/messages").map((request) => request.json)).toEqual([
        {
          id: expect.stringMatching(/^[a-f0-9]{12}$/),
          text: "que el vago esté comiendo papas fritas",
          provider: "claude",
        },
      ]);
      await waitFor(() => expect(messageBox().value).toBe(""));
      fireEvent.click(within(chat()).getByRole("button", { name: "Ver conversación (1)" }));
      expect(within(conversation()).getByText("que el vago esté comiendo papas fritas")).toBeTruthy();
    });

    it("says Faro is answering, and shows its answer and the edited idea by itself", async () => {
      reloop.routes["GET /api/watch"] = {
        status: 200,
        body: { enabled: true, listening: true, claude: "ready", videos: {} },
      };
      mountAt("/ideas", reloop.baseUrl);
      await openChat("Podcast con un cliente");
      await waitFor(() => expect(messageBox().getAttribute("aria-description")).toBe("Enviar a Claude"));
      fireEvent.change(messageBox(), { target: { value: "con dos invitados" } });
      fireEvent.click(within(chat()).getByRole("button", { name: "Mandar" }));
      expect(await within(chat()).findByText("Faro está contestando…")).toBeTruthy();

      const idea = ideas.get("bbbbbbbbbbbb")!;
      ideas.set("bbbbbbbbbbbb", {
        ...idea,
        body: "## 🎬 Cómo se vería\n- **Dos invitados** en la mesa",
        messages: [
          ...idea.messages,
          { id: "m00000000002", author: "claude", text: "Sumé un segundo invitado.", at: "2026-11-30T16:01:00.000Z" },
        ],
      });
      expect(await within(chat()).findByText("Sumé un segundo invitado.", {}, { timeout: 8000 })).toBeTruthy();
      expect(within(rowOf("Podcast con un cliente")).getByText("Dos invitados").tagName).toBe("STRONG");
      expect(within(chat()).queryByText("Faro está contestando…")).toBeNull();
    }, 15_000);

    it("keeps what the person wrote when Reloop refuses it, and sends it again as the same message", async () => {
      const works = reloop.routes["POST /api/ideas/aaaaaaaaaaaa/messages"]!;
      reloop.routes["POST /api/ideas/aaaaaaaaaaaa/messages"] = { status: 500, body: { error: "No pude guardar" } };
      mountAt("/ideas", reloop.baseUrl);
      await openChat("Errores al grabar con el celu");
      await waitFor(() => expect(messageBox().getAttribute("aria-description")).toBe("Enviar a Claude"));
      fireEvent.change(messageBox(), { target: { value: "un mensaje que no se pierde" } });
      fireEvent.click(within(chat()).getByRole("button", { name: "Mandar" }));

      expect((await within(chat()).findByRole("alert")).textContent).toBe(
        "No se pudo confirmar el envío: No pude guardar",
      );
      expect(messageBox().value).toBe("un mensaje que no se pierde");

      reloop.routes["POST /api/ideas/aaaaaaaaaaaa/messages"] = works;
      fireEvent.click(within(chat()).getByRole("button", { name: "Mandar" }));
      await waitFor(() => expect(messageBox().value).toBe(""));
      const [first, second] = requestsTo(reloop, "POST", "/api/ideas/aaaaaaaaaaaa/messages");
      expect(second!.json).toEqual(first!.json);
    });

    it("keeps the instructions when they could not be sent, and sends only the chosen ones as the same message", async () => {
      const microphone = installFakeMicrophone();
      const path = "/api/ideas/aaaaaaaaaaaa/messages";
      const works = reloop.routes[`POST ${path}`]!;
      try {
        reloop.routes[`POST ${path}`] = { status: 500, body: { error: "No pude guardar" } };
        mountAt("/ideas", reloop.baseUrl);
        await openChat("Errores al grabar con el celu");
        await waitFor(() => expect(messageBox().getAttribute("aria-description")).toBe("Enviar a Claude"));
        fireEvent.click(within(chat()).getByRole("button", { name: "Dictar el mensaje" }));
        await waitFor(() => expect(microphone.recognitions.length).toBe(1));
        expect(within(chat()).getByText(/^El audio va al servicio de voz de tu navegador\./)).toBeTruthy();
        act(() => microphone.recognitions[0]!.hear("acortá el título sumá un ejemplo y poné una pregunta"));
        // nothing is offered while the person is still talking
        expect(within(chat()).queryByRole("button", { name: /^Separar/ })).toBeNull();
        fireEvent.click(within(chat()).getByRole("button", { name: "Terminar de dictar" }));

        fireEvent.click(await within(chat()).findByRole("button", { name: "Separar en 3 indicaciones" }));
        const list = within(chat()).getByRole("form", { name: "Indicaciones para Faro" });
        fireEvent.click(within(list).getByRole("checkbox", { name: "Mandar la indicación 1" }));
        fireEvent.click(within(list).getByRole("button", { name: "Mandar 2" }));
        await within(chat()).findByRole("alert");
        expect(within(list).getAllByRole("textbox")).toHaveLength(3);

        reloop.routes[`POST ${path}`] = works;
        fireEvent.click(within(list).getByRole("button", { name: "Mandar 2" }));
        await waitFor(() => expect(messageBox().value).toBe(""));
        const [first, second] = requestsTo(reloop, "POST", path);
        expect(second!.json).toEqual(first!.json);
        expect(second!.json).toMatchObject({
          text: "Hacé estas indicaciones:\n1. sumá un ejemplo\n2. poné una pregunta",
        });
        expect(requestsTo(reloop, "POST", "/api/dictate")).toEqual([]);
      } finally {
        microphone.uninstall();
      }
    });

    it("leaves what was dictated in its own idea when the transcription arrives after leaving it", async () => {
      const microphone = installFakeMicrophone({ liveRecognition: false });
      const answers: ((text: string) => void)[] = [];
      reloop.routes["POST /api/dictate"] = () =>
        new Promise((resolve) => void answers.push((text) => resolve({ status: 200, body: { text } })));
      try {
        mountAt("/ideas", reloop.baseUrl);
        await openChat("Errores al grabar con el celu");
        fireEvent.click(within(chat()).getByRole("button", { name: "Dictar el mensaje" }));
        fireEvent.click(await within(chat()).findByRole("button", { name: "Terminar de dictar" }));
        await waitFor(() => expect(answers).toHaveLength(1));
        fireEvent.click(within(chat()).getByRole("button", { name: "Cerrar el chat" }));
        answers[0]!("con más luz");
        await waitFor(() =>
          expect(sessionStorage.getItem("document-chat:ideas:aaaaaaaaaaaa:draft")).toContain("con más luz"),
        );
        await openChat("Errores al grabar con el celu");
        expect(messageBox().value).toBe("con más luz");
      } finally {
        microphone.uninstall();
      }
    });

    it("goes back to its button when it is closed", async () => {
      mountAt("/ideas", reloop.baseUrl);
      await openChat("Errores al grabar con el celu");
      fireEvent.click(within(chat()).getByRole("button", { name: "Cerrar el chat" }));
      expect(screen.queryByRole("region", { name: "Chat con Faro" })).toBeNull();
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Editar «Errores al grabar con el celu» con Faro",
      );
    });

    it("is not offered on a raw idea (Faro organizes it first)", async () => {
      ideas.set("eeeeeeeeeeee", raw("eeeeeeeeeeee", "una idea cruda"));
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: /una idea cruda/ });
      expect(within(row).queryByRole("button", { name: /con Faro/ })).toBeNull();
    });
  });

  describe("relations and merges", () => {
    it("shows the relations on both ideas as links, and takes the person to the other one even in another filter", async () => {
      relatedIdeas(ideas);
      mountAt("/ideas", reloop.baseUrl);
      const mother = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
      const variant = rowOf("Podcast con un cliente");
      expect(within(variant).getByText(/Variante de/)).toBeTruthy();
      expect(within(variant).getByRole("button", { name: "Errores al grabar con el celu" })).toBeTruthy();
      expect(within(mother).getByText(/Variantes/)).toBeTruthy();
      expect(within(mother).getByRole("button", { name: "Podcast con un cliente" })).toBeTruthy();
      expect(within(mother).getByText(/Relacionada con/)).toBeTruthy();
      // «Carrusel de precios» is done: it is not in «Por hacer», the link shows it anyway
      expect(screen.queryByRole("listitem", { name: "Carrusel de precios" })).toBeNull();

      fireEvent.click(within(mother).getByRole("button", { name: "Carrusel de precios" }));

      const target = await screen.findByRole("listitem", { name: "Carrusel de precios" });
      expect(target.getAttribute("data-highlighted")).toBe("true");
      expect(within(target).getByRole("button", { name: "Errores al grabar con el celu" })).toBeTruthy();
    });

    it("removes a relation by hand", async () => {
      relatedIdeas(ideas);
      mountAt("/ideas", reloop.baseUrl);
      const variant = await screen.findByRole("listitem", { name: "Podcast con un cliente" });

      fireEvent.click(
        within(variant).getByRole("button", { name: "Quitar la relación con «Errores al grabar con el celu»" }),
      );

      await waitFor(() => expect(within(rowOf("Podcast con un cliente")).queryByText(/Variante de/)).toBeNull());
      expect(requestsTo(reloop, "DELETE", "/api/ideas/bbbbbbbbbbbb/links/aaaaaaaaaaaa")).toHaveLength(1);
    });

    it("says why when Reloop refuses to remove a relation, and keeps it", async () => {
      relatedIdeas(ideas);
      reloop.routes["DELETE /api/ideas/bbbbbbbbbbbb/links/aaaaaaaaaaaa"] = {
        status: 404,
        body: { error: "Esas dos ideas no están vinculadas." },
      };
      mountAt("/ideas", reloop.baseUrl);
      const variant = await screen.findByRole("listitem", { name: "Podcast con un cliente" });
      fireEvent.click(
        within(variant).getByRole("button", { name: "Quitar la relación con «Errores al grabar con el celu»" }),
      );
      expect(await screen.findByText(/No se pudo quitar la relación: Esas dos ideas no están vinculadas/)).toBeTruthy();
      expect(within(rowOf("Podcast con un cliente")).getByText(/Variante de/)).toBeTruthy();
    });

    it("tells the person when Claude merged something they said into an idea, with their words", async () => {
      ideas.set("aaaaaaaaaaaa", {
        ...ideas.get("aaaaaaaaaaaa")!,
        merges: [
          {
            said: "y que muestre la ventana de atrás como error",
            note: "Sumé la ventana de atrás como error.",
            at: "2026-11-30T15:30:00.000Z",
          },
        ],
      });
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
      expect(within(row).getByText(/Faro sumó acá algo que dijiste/)).toBeTruthy();
      expect(within(row).getByText(/Sumé la ventana de atrás como error\./)).toBeTruthy();
      expect(within(row).getByText("y que muestre la ventana de atrás como error")).toBeTruthy();
    });
  });

  describe("«Crear guion»", () => {
    it("takes any idea to Guiones by its id, also one that Claude did not organize yet", async () => {
      ideas.set("eeeeeeeeeeee", raw("eeeeeeeeeeee", "una idea cruda"));
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
      expect(within(row).getByRole("link", { name: "Crear guion" }).getAttribute("href")).toBe(
        "/preproduction?idea=aaaaaaaaaaaa",
      );
      expect(
        within(rowOf("una idea cruda")).getByRole("link", { name: "Crear guion" }).getAttribute("href"),
        "ERROR: una idea sin ordenar no ofrece «Crear guion». POR QUÉ: con Faro apagado la persona no puede seguir con lo que acaba de anotar. CÓMO: IdeaRow (web/src/app/routes/ideas/idea-row.tsx) lo ofrece en toda idea.",
      ).toBe("/preproduction?idea=eeeeeeeeeeee");
    });

    it("stays where it is while Claude writes the idea's detail below it", async () => {
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
      expect(
        within(row)
          .getByRole("link", { name: "Crear guion" })
          .compareDocumentPosition(within(row).getByText(LONG_BODY)) & Node.DOCUMENT_POSITION_FOLLOWING,
        "ERROR: «Crear guion» queda debajo del detalle. POR QUÉ: cuando Claude termina de ordenar la idea el botón baja y el clic cae en el vacío. CÓMO: en idea-row.tsx poné su fila antes del detalle.",
      ).toBeTruthy();
    });

    it("offers no «Crear guion» while the scripts are not known, and offers it once they arrive", async () => {
      const { held, release } = aGate();
      reloop.routes["GET /api/preproduction"] = async () => {
        await held;
        return { status: 200, body: { guiones: [], ritmoPorDefecto: 2.7 } };
      };
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });

      expect(
        within(row).queryByRole("link", { name: "Crear guion" }),
        "ERROR: la idea ofrece «Crear guion» mientras los guiones no llegaron. POR QUÉ: sin la lista no se sabe si ya tiene guion, y la lista vacía se lee como «sin guion». CÓMO: IdeaRow (web/src/app/routes/ideas/idea-row.tsx) tiene que recibir scripts en null hasta que lleguen y no ofrecerlo.",
      ).toBeNull();
      expect(within(row).getByRole("button", { name: "Editar «Errores al grabar con el celu»" })).toBeTruthy();

      release();
      expect(await within(row).findByRole("link", { name: "Crear guion" })).toBeTruthy();
    });

    it("says the scripts could not be read, offers no «Crear guion», and brings it back after a good retry", async () => {
      reloop.routes["GET /api/preproduction"] = { status: 500, body: { error: "Falla de prueba" } };
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });

      expect(
        await screen.findByText("No se pudieron traer tus guiones."),
        "ERROR: no se avisa que los guiones no se pudieron traer. POR QUÉ: la persona cree que la idea no tiene guion. CÓMO: IdeasPage (web/src/app/routes/ideas/ideas-page.tsx) tiene que mostrar un ApiErrorNotice con «Probar de nuevo».",
      ).toBeTruthy();
      expect(within(row).queryByRole("link", { name: "Crear guion" })).toBeNull();

      reloop.routes["GET /api/preproduction"] = {
        status: 200,
        body: {
          guiones: [{ id: "20261130-100000", titulo: "Un guion", idea_id: "aaaaaaaaaaaa" }],
          ritmoPorDefecto: 2.7,
        },
      };
      fireEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));

      expect(await within(row).findByText(/Guion:/)).toBeTruthy();
      expect(
        within(row).getByText("Versión de origen no disponible"),
        "ERROR: origen del guion incorrecto. POR QUÉ: solo las versiones comprobadas se pueden comparar. CÓMO: revisá idea_revision en idea-row.tsx.",
      ).toBeTruthy();
      expect(within(row).getByRole("link", { name: "Crear guion" })).toBeTruthy();
      expect(screen.queryByText("No se pudieron traer tus guiones.")).toBeNull();
    });

    it("keeps the scripts it had, with the notice, when a refresh fails", async () => {
      reloop.routes["GET /api/preproduction"] = {
        status: 200,
        body: {
          guiones: [{ id: "20261130-100000", titulo: "Un guion", idea_id: "aaaaaaaaaaaa" }],
          ritmoPorDefecto: 2.7,
        },
      };
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
      await within(row).findByText(/Guion:/);

      reloop.routes["GET /api/preproduction"] = { status: 500, body: { error: "Falla de prueba" } };
      await act(async () => {
        window.dispatchEvent(new Event("visibilitychange"));
      });

      await screen.findByText("No se pudieron traer tus guiones.");
      expect(
        within(row).queryByText(/Guion:/),
        "ERROR: un refresco fallido hizo desaparecer el guion que ya se mostraba. POR QUÉ: la idea vuelve a ofrecer «Crear guion» como si no tuviera. CÓMO: usá scriptList.data (TanStack lo conserva) en web/src/app/routes/ideas/ideas-page.tsx.",
      ).toBeTruthy();
    });

    it("shows the script made from the idea, with a link that opens it", async () => {
      reloop.routes["GET /api/preproduction"] = {
        status: 200,
        body: {
          guiones: [
            {
              id: "20261130-100000",
              titulo: "Errores al grabar <em>con el celu</em>",
              idea_id: "aaaaaaaaaaaa",
              idea_revision: 3,
            },
            { id: "20261130-110000", titulo: "Otro guion", idea_id: "" },
          ],
          ritmoPorDefecto: 2.7,
        },
      };
      mountAt("/ideas", reloop.baseUrl);
      const row = await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
      const script = await within(row).findByRole("link", { name: "Errores al grabar con el celu" });
      expect(
        within(row).getByRole("button", { name: "Comparar con la V3 de la idea" }),
        "ERROR: origen del guion incorrecto. POR QUÉ: solo las versiones comprobadas se pueden comparar. CÓMO: revisá idea_revision en idea-row.tsx.",
      ).toBeTruthy();
      expect(script.getAttribute("href")).toBe("/preproduction#/g/20261130-100000");
      expect(within(row).getByText(/Guion:/)).toBeTruthy();
      expect(within(rowOf("Podcast con un cliente")).queryByText(/Guion:/)).toBeNull();
    });
  });
});
