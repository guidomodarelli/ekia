/**
 * Ideas (`/ideas`) in the React app, mounted for real in jsdom against a real HTTP server that answers like Reloop's
 * `/api/ideas` (fake-reloop.ts, keeping the ideas as the server does): the list as rows (full text, tags, status), the
 * filter that keeps the done and discarded ones apart, writing one by hand, changing its status (and going back when
 * Reloop refuses), editing, deleting after asking, the empty list and Reloop off.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import type { Idea } from "../../web/src/app/api/queries/ideas.ts";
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
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
  ...extra,
});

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
    "GET /api/ideas": () => ({
      status: 200,
      body: { ideas: [...ideas.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt)) },
    }),
    "POST /api/ideas": (request: FakeRequest) => {
      created++;
      const sent = request.json as Partial<Idea>;
      const idea = stored(`d${String(created).padStart(11, "0")}`, {
        title: sent.title ?? "",
        body: sent.body ?? "",
        tags: sent.tags ?? [],
        createdAt: "2026-12-01T09:00:00.000Z",
      });
      ideas.set(idea.id, idea);
      return { status: 200, body: idea };
    },
  };
  for (const id of ideas.keys()) {
    routes[`PATCH /api/ideas/${id}`] = (request: FakeRequest) =>
      one(id, (idea) => {
        const edited = { ...idea, ...(request.json as Partial<Idea>) };
        ideas.set(id, edited);
        return { status: 200, body: edited };
      })();
    routes[`DELETE /api/ideas/${id}`] = one(id, () => {
      ideas.delete(id);
      return { status: 200, body: { ok: true, id } };
    });
  }
  return routes;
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

  it("shows the done ones only when asked, so they never hide the new ones", async () => {
    mountAt("/ideas", reloop.baseUrl);
    await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
    expect(screen.queryByRole("listitem", { name: "Carrusel de precios" })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /Hechas/ }));

    expect(await screen.findByRole("listitem", { name: "Carrusel de precios" })).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "Errores al grabar con el celu" })).toBeNull();
  });

  it("saves an idea written by hand and shows it first", async () => {
    mountAt("/ideas", reloop.baseUrl);
    await screen.findByRole("listitem", { name: "Errores al grabar con el celu" });
    const save = screen.getByRole("button", { name: "Guardar idea" });
    expect((save as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByRole("textbox", { name: "Título de la idea" }), {
      target: { value: "Video de antes y después" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Texto de la idea" }), {
      target: { value: "Con un cliente real" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Etiquetas" }), { target: { value: "clientes, reels" } });
    fireEvent.click(save);

    expect(await screen.findByRole("listitem", { name: "Video de antes y después" })).toBeTruthy();
    expect(requestsTo(reloop, "POST", "/api/ideas")[0]?.json).toEqual({
      title: "Video de antes y después",
      body: "Con un cliente real",
      tags: ["clientes", "reels"],
    });
    expect(rowTitles()[0]).toBe("Video de antes y después");
    expect((screen.getByRole("textbox", { name: "Título de la idea" }) as HTMLInputElement).value).toBe("");
  });

  it("dictates the idea's text into its box", async () => {
    const microphone = installFakeMicrophone();
    try {
      mountAt("/ideas", reloop.baseUrl);
      const form = await screen.findByRole("form", { name: "Nueva idea" });

      fireEvent.click(within(form).getByRole("button", { name: "Dictar el texto" }));
      await waitFor(() => expect(microphone.recognitions.length).toBe(1));
      act(() => microphone.recognitions[0]!.hear("Un reel con tres errores de luz"));
      fireEvent.click(within(form).getByRole("button", { name: "Terminar de dictar" }));

      const box = within(form).getByRole("textbox", { name: "Texto de la idea" }) as HTMLTextAreaElement;
      await waitFor(() => expect(box.value).toBe("Un reel con tres errores de luz"));
    } finally {
      microphone.uninstall();
    }
  });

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
    });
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
});
