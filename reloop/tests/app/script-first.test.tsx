/**
 * Guiones shows the script first (Guido, 08/12/2026: «lo principal tiene que ser el guion»), mounted for real in jsdom
 * against a server that answers like Reloop: entering opens a script, the list and the composer have their own view
 * (`#/all`), and everything that is not the script opens on demand in one side panel. No mocks.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { notify } from "../../web/src/ui/toaster.tsx";
import { closedReloopUrl, startFakeReloop, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";

const RECORDED_ID = "20261208-120000";
const FIRST_ID = "20261208-110000";
const SECOND_ID = "20261208-100000";

const scriptOf = (id: string, title: string) => ({
  id,
  titulo: title,
  idea: `La idea de ${title}`,
  ganchos: [{ dice: "Primer gancho.", tomas: [{ plano: "medio", lugar: "sillón" }] }],
  elegido: 0,
  variantes: [{ dice: "Segundo gancho." }, { dice: "Tercer gancho." }],
  partes: [{ texto: "Una línea." }],
  cierre: "Comentá GUIA.",
  cierres_extra: ["Otro cierre."],
  pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía" },
  segundos: 30,
  estado: "por grabar",
  editado: 100,
});

let scripts: Record<string, ReturnType<typeof scriptOf>>;
const summaryOf = (id: string, title: string, estado = "por grabar") => ({
  id,
  titulo: title,
  segundos: 30,
  palabras: 10,
  ganchos: 3,
  estado,
  creado: 1,
});
const SUMMARIES = [
  summaryOf(RECORDED_ID, "El grabado", "grabado"),
  summaryOf(FIRST_ID, "El primero"),
  summaryOf(SECOND_ID, "El segundo"),
];

let reloop: FakeReloop;
let copied: string[] = [];

function mountAt(path: string, baseUrl = reloop.baseUrl) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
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

const titleOf = (name: string) => screen.findByRole("heading", { level: 1, name });
const savesOf = (id: string) =>
  reloop.requests
    .filter((request) => request.method === "POST" && request.path === `/api/preproduction/scripts/${id}`)
    .map((request) => request.json as Record<string, unknown>);
const panelButton = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Más del guion" })).getByRole("button", { name });

describe("Guiones: el guion primero", () => {
  beforeAll(async () => {
    reloop = await startFakeReloop({});
  });
  beforeEach(() => {
    scripts = {
      [RECORDED_ID]: scriptOf(RECORDED_ID, "El grabado"),
      [FIRST_ID]: scriptOf(FIRST_ID, "El primero"),
      [SECOND_ID]: scriptOf(SECOND_ID, "El segundo"),
    };
    for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
    Object.assign(reloop.routes, {
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/folders": { status: 200, body: [] },
      "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
      "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
      "GET /api/scale": { status: 200, body: [] },
      "GET /api/stories": { status: 200, body: { stories: [] } },
      "GET /api/preproduction": { status: 200, body: { guiones: SUMMARIES, ritmoPorDefecto: 2.7 } },
    });
    for (const id of Object.keys(scripts)) {
      reloop.routes[`GET /api/preproduction/scripts/${id}`] = () => ({ status: 200, body: scripts[id] });
      reloop.routes[`POST /api/preproduction/scripts/${id}`] = (request: FakeRequest) => {
        const { editado_base: _base, ...edit } = request.json as Record<string, unknown>;
        scripts[id] = { ...scripts[id]!, ...edit, editado: scripts[id]!.editado + 1 };
        return { status: 200, body: scripts[id] };
      };
    }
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

  describe("entering Guiones", () => {
    it("opens the first script still to record, with no list and no composer around it", async () => {
      const router = mountAt("/preproduction");

      expect(await titleOf("El primero")).toBeTruthy();
      expect(router.state.location.hash).toBe(`/g/${FIRST_ID}`);
      expect(router.history.length).toBe(1); // it replaces the address: «Atrás» does not bounce
      expect(screen.queryByRole("list", { name: "Tus guiones" })).toBeNull();
      expect(screen.queryByRole("textbox", { name: "Tu idea" })).toBeNull();
    });

    it("opens the last script the person was looking at, if it is still there", async () => {
      mountAt(`/preproduction#/g/${SECOND_ID}`);
      await titleOf("El segundo");
      cleanup();

      mountAt("/preproduction");
      expect(await titleOf("El segundo")).toBeTruthy();
      cleanup();

      reloop.routes["GET /api/preproduction"] = { status: 200, body: { guiones: SUMMARIES.slice(0, 2) } };
      mountAt("/preproduction");
      expect(await titleOf("El primero")).toBeTruthy();
    });

    it("opens a recorded one when there is nothing left to record", async () => {
      reloop.routes["GET /api/preproduction"] = { status: 200, body: { guiones: [SUMMARIES[0]] } };
      mountAt("/preproduction");
      expect(await titleOf("El grabado")).toBeTruthy();
    });

    it("with no scripts, or with Reloop off, shows the place to create one", async () => {
      reloop.routes["GET /api/preproduction"] = { status: 200, body: { guiones: [] } };
      mountAt("/preproduction");
      expect(await screen.findByRole("textbox", { name: "Tu idea" })).toBeTruthy();
      cleanup();

      mountAt("/preproduction", await closedReloopUrl());
      expect(await screen.findByText(/Reloop está apagado\./)).toBeTruthy();
      expect(screen.getByRole("textbox", { name: "Tu idea" })).toBeTruthy();
    });
  });

  describe("from the script to the others", () => {
    it("opens the full list from the sidebar and returns to the same script with Back", async () => {
      const user = newUser();
      const router = mountAt(`/preproduction#/g/${SECOND_ID}`);
      await titleOf("El segundo");

      const navigation = screen.getByRole("navigation", { name: "Reloop" });
      await user.click(within(navigation).getByRole("link", { name: "Guiones" }));

      const list = await screen.findByRole("list", { name: "Tus guiones" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(SUMMARIES.length);
      expect(router.state.location.hash).toBe("/all");
      act(() => router.history.back());
      expect(await titleOf("El segundo")).toBeTruthy();
      expect(router.state.location.hash).toBe(`/g/${SECOND_ID}`);
    });

    it("the header goes to all the scripts, and picking one can be undone with «Atrás»", async () => {
      const user = newUser();
      const router = mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(await screen.findByRole("link", { name: "Tus guiones (3)" }));

      const list = await screen.findByRole("list", { name: "Tus guiones" });
      expect(router.state.location.hash).toBe("/all");
      expect(screen.queryByRole("heading", { name: "El primero" })).toBeNull();

      await user.click(within(list).getByRole("button", { name: /^El segundo/ }));
      expect(await titleOf("El segundo")).toBeTruthy();
      act(() => router.history.back());
      expect(await screen.findByRole("list", { name: "Tus guiones" })).toBeTruthy();
    });

    it("«Nuevo guion» goes to the composer, ready to type", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(screen.getByRole("button", { name: "Nuevo guion" }));
      const idea = await screen.findByRole("textbox", { name: "Tu idea" });
      await waitFor(() => expect(document.activeElement).toBe(idea));
    });

    it("«Otra versión» says on the script that Claude's answer shows up by itself", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(screen.getByRole("button", { name: "Más acciones" }));
      await user.click(await screen.findByRole("menuitem", { name: "Otra versión" }));
      expect((await screen.findByRole("status", { name: "Pedido a Claude" })).textContent).toContain(
        "El guion aparece acá solo cuando lo guarda.",
      );
    });

    it("deleting the open script from its menu goes to the list, with «Deshacer»", async () => {
      reloop.routes["POST /api/preproduction/delete"] = {
        status: 200,
        body: { ok: true, borrados: 1, guiones: [SUMMARIES[0], SUMMARIES[2]] },
      };
      const user = newUser();
      const router = mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(screen.getByRole("button", { name: "Más acciones" }));
      await user.click(await screen.findByRole("menuitem", { name: "Borrar guion" }));
      expect(await screen.findByRole("list", { name: "Tus guiones" })).toBeTruthy();
      expect(router.state.location.hash).toBe("/all");
      expect(screen.getByRole("button", { name: "Deshacer" })).toBeTruthy();
    });

    it("a selection made in the list is not deleted with the keyboard from a script", async () => {
      const user = newUser();
      const router = mountAt("/preproduction#/all");
      const list = await screen.findByRole("list", { name: "Tus guiones" });
      await user.click(within(list).getAllByRole("checkbox", { name: "Elegir este guion" })[0]!);
      await act(() => router.navigate({ to: "/preproduction", hash: `/g/${FIRST_ID}` }));
      await titleOf("El primero");
      fireEvent.keyDown(document.body, { key: "Delete" });
      expect(screen.queryByRole("toolbar", { name: "Guiones seleccionados" })).toBeNull();
      expect(reloop.requests.some((request) => request.path === "/api/preproduction/delete")).toBe(false);
    });
  });

  describe("the side panel", () => {
    it("nothing but the script is on the page until it is asked for, and the tabs switch without closing", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      for (const part of ["Para grabar", "Recursos para compartir", "Historias para acompañarlo"])
        expect(screen.queryByRole("region", { name: part })).toBeNull();

      await user.click(panelButton(/^Para grabar/));
      const panel = within(await screen.findByRole("dialog", { name: "El primero" }));
      expect(panel.getByRole("region", { name: "Para grabar" })).toBeTruthy();
      await user.click(panel.getByRole("tab", { name: "Historias" }));
      expect(await panel.findByRole("region", { name: "Historias para acompañarlo" })).toBeTruthy();
      await user.click(panel.getByRole("tab", { name: "Idea y pedido" }));
      expect(panel.getByRole("group", { name: "Para qué es, formato y pedido" })).toBeTruthy();
      expect(panel.getByRole("button", { name: "Escribir otro guion con esta idea" })).toBeTruthy();
    });

    it("the button says when the promised resource is missing", async () => {
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      expect(panelButton(/^Para compartir/).textContent).toContain("Falta");
    });

    it("a script that promises nothing has no «Para compartir», and the panel falls back when it goes away", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(panelButton(/^Para compartir/));
      await screen.findByRole("region", { name: "Recursos para compartir" });
      scripts[FIRST_ID] = {
        ...scripts[FIRST_ID]!,
        pedido: { tipo: "ninguno", palabra: "", que: "" },
        editado: 200,
      };
      (document.activeElement as HTMLElement).blur();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(await screen.findByRole("region", { name: "Para grabar" })).toBeTruthy();
      expect(screen.queryByRole("tab", { name: "Para compartir" })).toBeNull();
    });

    it("a newer version of the script does not close the panel", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(panelButton(/^Idea y pedido/));
      await screen.findByRole("textbox", { name: "Palabra clave" });
      scripts[FIRST_ID] = {
        ...scripts[FIRST_ID]!,
        pedido: { tipo: "comenta", palabra: "OTRA", que: "la guía" },
        editado: 200,
      };
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() =>
        expect((screen.getByRole("textbox", { name: "Palabra clave" }) as HTMLInputElement).value).toBe("OTRA"),
      );
    });

    it.each([
      ["closing with Escape", async (user: ReturnType<typeof newUser>) => user.keyboard("{Escape}")],
      [
        "switching tabs",
        async (user: ReturnType<typeof newUser>) => user.click(screen.getByRole("tab", { name: "Para grabar" })),
      ],
    ])("%s saves what was being typed", async (_how, leave) => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(panelButton(/^Idea y pedido/));
      const keyword = await screen.findByRole("textbox", { name: "Palabra clave" });
      await user.clear(keyword);
      await user.type(keyword, "TABLA");
      await leave(user);
      await waitFor(() =>
        expect(
          savesOf(FIRST_ID).at(-1),
          "ERROR: lo escrito en el panel se perdió al salir. POR QUÉ: los campos guardan al perder el foco y el panel se desmonta antes. CÓMO: script-panels.tsx saca el foco del campo antes de cerrar o cambiar de pestaña.",
        ).toMatchObject({ pedido: { tipo: "comenta", palabra: "TABLA" } }),
      );
    });
  });

  describe("the folded hooks and closings", () => {
    it("start folded, and editing a line or copying with them folded keeps the 3 hooks", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      expect(screen.getByRole("button", { name: "Otros 2 ganchos" }).getAttribute("aria-expanded")).toBe("false");
      expect(screen.getByRole("button", { name: "Otro cierre" }).getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("textbox", { name: "Gancho 2" })).toBeNull();

      const line = screen.getByRole("textbox", { name: "Línea 1" });
      line.focus();
      line.innerHTML = "Una línea cambiada.";
      fireEvent.input(line);
      fireEvent.focusOut(line);
      await waitFor(() => expect(savesOf(FIRST_ID)).toHaveLength(1));
      await user.click(screen.getByRole("button", { name: "Copiar guion" }));
      await waitFor(() => expect(copied).toHaveLength(1));
      expect(
        ["Primer gancho.", "Segundo gancho.", "Tercer gancho."].filter((hook) => !copied[0]!.includes(hook)),
        "ERROR: con los ganchos plegados se perdieron al copiar. POR QUÉ: los textos se leen del DOM y plegar los desmontó. CÓMO: el Collapsible de script-editor.tsx lleva keepMounted.",
      ).toEqual([]);
      expect(scripts[FIRST_ID]!.variantes).toHaveLength(2);
    });

    it("unfolds them to edit, and stays unfolded when a newer version arrives", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(screen.getByRole("button", { name: "Otros 2 ganchos" }));
      expect(screen.getByRole("textbox", { name: "Gancho 2" })).toBeTruthy();
      scripts[FIRST_ID] = { ...scripts[FIRST_ID]!, partes: [{ texto: "Lo de Claude." }], editado: 200 };
      document.dispatchEvent(new Event("visibilitychange"));
      await screen.findByText("Lo de Claude.");
      expect(screen.getByRole("textbox", { name: "Gancho 3" })).toBeTruthy();
    });
  });

  it("a phrase with shots has only a camera next to it; the detail is in the viewer, as a suggestion", async () => {
    const user = newUser();
    mountAt(`/preproduction#/g/${FIRST_ID}`);
    await titleOf("El primero");
    const camera = screen.getByRole("button", { name: "Ver cómo grabar el gancho: 1 toma" });
    expect(camera.textContent).toBe("");
    expect(screen.queryByText(/plano medio/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ver tomas" })).toBeNull();
    await user.click(camera);
    const viewer = await screen.findByRole("dialog", { name: "Movimiento de cámara" });
    expect(within(viewer).getByText(/Es una sugerencia/)).toBeTruthy();
    expect(within(viewer).getByText("Sillón")).toBeTruthy();
  });
});
