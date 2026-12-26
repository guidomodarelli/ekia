/**
 * Guiones shows the script first (Guido, 08/12/2026: «lo principal tiene que ser el guion»), mounted for real in jsdom
 * against a server that answers like Reloop: entering opens a script, the list and the composer have their own view
 * (`#/all`), and everything that is not the script opens in a tab beside its lines. No mocks.
 */
import { EMPTY_RESOURCES } from "../../web/src/server/storage/script-resources.ts";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { notify } from "../../web/src/ui/toaster.tsx";
import { closedReloopUrl, startFakeReloop, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";
import { createFakeJobs } from "./production/fake-jobs.ts";

const RECORDED_ID = "20261208-120000";
const FIRST_ID = "20261208-110000";
const SECOND_ID = "20261208-100000";

const scriptOf = (id: string, title: string) => ({
  id,
  titulo: title,
  idea: `La idea de ${title}`,
  recursos: EMPTY_RESOURCES,
  descripcion: "",
  ganchos: [{ dice: "Primer gancho.", tomas: [{ plano: "medio", lugar: "sillón" }] }],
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
/** Claude's queue: what the page asked for. */
let jobs = createFakeJobs();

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
const scriptTab = (name: RegExp) =>
  within(screen.getByRole("tablist", { name: "Partes del guion" })).getByRole("tab", { name });

function serveRelatedTake(exists: boolean) {
  const take = {
    key: "video:abcdeabcde",
    kind: "video",
    title: "Toma vinculada",
    parents: [],
    stage: "review",
    updatedAt: "2026-12-19T08:30:00Z",
  };
  const script = { ...take, key: `script:${FIRST_ID}`, kind: "script", title: "El primero", takes: [take.key] };
  const other = { ...take, key: "video:eeeeeeeeee", title: "Sin relación" };
  reloop.routes["GET /api/production/catalog"] = {
    status: 200,
    body: { assets: exists ? [script, take, other] : [script, other], unavailable: [] },
  };
}

const catalogCalls = () => reloop.requests.filter((request) => request.path === "/api/production/catalog");
async function openScriptActions(exists: boolean) {
  serveRelatedTake(exists);
  const user = newUser();
  mountAt(`/preproduction#/g/${FIRST_ID}`);
  await titleOf("El primero");
  const before = catalogCalls().length;
  await user.click(screen.getByRole("button", { name: "Más acciones" }));
  return { user, before };
}

describe("Guiones: el guion primero", () => {
  beforeEach(async () => {
    // Una lectura en vuelo del caso anterior nunca debe contar como la nueva consulta de catálogo.
    reloop = await startFakeReloop({});
    scripts = {
      [RECORDED_ID]: scriptOf(RECORDED_ID, "El grabado"),
      [FIRST_ID]: scriptOf(FIRST_ID, "El primero"),
      [SECOND_ID]: scriptOf(SECOND_ID, "El segundo"),
    };
    Object.assign(reloop.routes, {
      "GET /api/production": { status: 200, body: { projects: [], preferences: [] } },
      "GET /api/production/catalog": { status: 200, body: { assets: [], unavailable: [] } },
      "GET /api/videos": { status: 200, body: [] },
      "GET /api/folders": { status: 200, body: [] },
      "GET /api/storage": { status: 200, body: { bytes: 0, limit: 10 * 1024 ** 3 } },
      "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
      "GET /api/scale": { status: 200, body: [] },
      "GET /api/stories": { status: 200, body: { stories: [] } },
      "GET /api/preproduction": { status: 200, body: { guiones: SUMMARIES, ritmoPorDefecto: 2.7 } },
    });
    jobs = createFakeJobs();
    jobs.install(reloop.routes);
    for (const id of Object.keys(scripts)) {
      reloop.routes[`GET /api/preproduction/scripts/${id}`] = () => ({ status: 200, body: scripts[id] });
      reloop.routes[`POST /api/preproduction/scripts/${id}`] = (request: FakeRequest) => {
        const { editado_base: _base, ...edit } = request.json as Record<string, unknown>;
        scripts[id] = { ...scripts[id]!, ...edit, editado: scripts[id]!.editado + 1 };
        return { status: 200, body: scripts[id] };
      };
    }
    copied = [];
    localStorage.clear();
    localStorage.setItem("auth_token", "local");
  });
  afterEach(async () => {
    act(() => notify.clear());
    cleanup();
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

    it("«Otra versión» asks Claude and says on the script how it goes", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(screen.getByRole("button", { name: "Más acciones" }));
      await user.click(await screen.findByRole("menuitem", { name: "Otra versión" }));
      expect(await screen.findByText("En espera")).toBeTruthy();
      expect(jobs.sent).toMatchObject([{ kind: "script", resources: [`script:${FIRST_ID}`] }]);
    });

    describe("Lo relacionado", () => {
      const issue =
        "ERROR: El menú ofrece una pieza ausente o esconde la toma real. POR QUÉ: Los vínculos no garantizan que exista el video. CÓMO: Revisá el catálogo y los grupos de Lo relacionado.";
      it("omite Lo relacionado también en Lite si no hay material", async () => {
        serveRelatedTake(false);
        mountAt(`/lite/g/${FIRST_ID}`);
        await titleOf("El primero");
        expect(screen.queryByRole("button", { name: "Lo relacionado" }), `${issue}`).toBeNull();
      });
      it("actualiza los vínculos al tirar del guion en Lite", async () => {
        serveRelatedTake(false);
        const first = reloop.routes["GET /api/production/catalog"]!;
        let finish!: () => void;
        const loading = new Promise<void>((resolve) => {
          finish = resolve;
        });
        reloop.routes["GET /api/production/catalog"] = async (request) => {
          await loading;
          return typeof first === "function" ? first(request) : first;
        };
        try {
          mountAt(`/lite/g/${FIRST_ID}`);
          const heading = await titleOf("El primero");
          await waitFor(() => expect(catalogCalls(), `${issue}`).toHaveLength(1));
          serveRelatedTake(true);
          fireEvent.mouseDown(heading, { button: 0, clientX: 135, clientY: 40 });
          fireEvent.mouseMove(window, { buttons: 1, clientX: 135, clientY: 290 });
          fireEvent.mouseUp(window);
          await waitFor(() => expect(catalogCalls(), `${issue}`).toHaveLength(2));
        } finally {
          finish();
        }
        expect(await screen.findByRole("button", { name: "Lo relacionado" }), `${issue}`).toBeTruthy();
      });
      it("al abrir el panel en Lite vuelve a comprobar si se retiró el video", async () => {
        serveRelatedTake(true);
        mountAt(`/lite/g/${FIRST_ID}`);
        const open = await screen.findByRole("button", { name: "Lo relacionado" });
        serveRelatedTake(false);
        fireEvent.click(open);
        const sheet = within(await screen.findByRole("dialog", { name: "Lo relacionado" }));
        await waitFor(() => expect(catalogCalls(), `${issue}`).toHaveLength(2));
        expect(await sheet.findByText("Todavía no hay nada relacionado con esta pieza."), `${issue}`).toBeTruthy();
        expect(sheet.queryByRole("link", { name: /Toma vinculada/ }), `${issue}`).toBeNull();
      });
      it("desde Lite abre el video vinculado en esa misma versión", async () => {
        serveRelatedTake(true);
        mountAt(`/lite/g/${FIRST_ID}`);
        const user = newUser();
        await user.click(await screen.findByRole("button", { name: "Lo relacionado" }));
        const sheet = within(await screen.findByRole("dialog", { name: "Lo relacionado" }));
        expect((await sheet.findByRole("link", { name: /Toma vinculada/ })).getAttribute("href"), `${issue}`).toBe(
          "/lite/v/abcdeabcde",
        );
        // En el teléfono la consulta del encabezado puede haber sido hace minutos.
        expect(catalogCalls(), `${issue}`).toHaveLength(2);
      });
      it("ofrece reintentar si el catálogo falla sin declarar que no hay vínculos", async () => {
        serveRelatedTake(false);
        reloop.routes["GET /api/production/catalog"] = { status: 503, body: { error: "Catálogo no disponible" } };
        mountAt(`/lite/g/${FIRST_ID}`);
        const user = newUser();
        await user.click(await screen.findByRole("button", { name: "Revisar vínculos" }));
        const sheet = within(await screen.findByRole("dialog", { name: "Lo relacionado" }));
        serveRelatedTake(true);
        await user.click(await sheet.findByRole("button", { name: /Reintentar|Probar de nuevo/ }));
        expect(await sheet.findByRole("link", { name: /Toma vinculada/ }), `${issue}`).toBeTruthy();
      });
      it("muestra solo la toma vinculada disponible", async () => {
        const { user } = await openScriptActions(true);

        await user.click(await screen.findByRole("menuitem", { name: "Lo relacionado" }));
        const sheet = within(await screen.findByRole("dialog", { name: "Lo relacionado" }));
        expect((await sheet.findByRole("link", { name: /Toma vinculada/ })).getAttribute("href"), `${issue}`).toBe(
          "/v/abcdeabcde",
        );
        expect(sheet.queryByText("Sin relación"), `${issue}`).toBeNull();
        expect(catalogCalls(), `${issue}`).toHaveLength(1);
      });
      it("omite el acceso si la toma vinculada ya no existe", async () => {
        const { before } = await openScriptActions(false);

        expect(screen.queryByRole("menuitem", { name: "Lo relacionado" }), `${issue}`).toBeNull();
        await waitFor(() => expect(catalogCalls().length, `${issue}`).toBeGreaterThan(before));
        expect(screen.queryByRole("menuitem", { name: "Lo relacionado" }), `${issue}`).toBeNull();
      });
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

  describe("El guion y los detalles laterales", () => {
    it("mantiene las frases a la vista mientras se consultan y editan los detalles del guion", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      for (const part of ["Para grabar", "Recursos para compartir", "Historias para acompañarlo"])
        expect(screen.queryByRole("region", { name: part })).toBeNull();

      expect(
        screen.queryByRole("tab", { name: "Resumen", selected: true }),
        "ERROR: Falta el resumen lateral. POR QUÉ: al entrar se necesitan los tiempos. CÓMO: iniciá en Resumen.",
      ).toBeTruthy();
      const script = within(screen.getByRole("region", { name: "Guion abierto" }));
      const aside = within(script.getByRole("complementary", { name: "Resumen del guion" }));
      expect(aside.getByRole("tablist", { name: "Partes del guion" })).toBeTruthy();
      expect(script.queryByRole("tab", { name: "Guion" })).toBeNull();
      expect(
        script.getByRole("list", { name: "Tu guion" }),
        "ERROR: Faltan las líneas. POR QUÉ: son el contenido principal. CÓMO: montá la lista en Guion.",
      ).toBeTruthy();
      await user.click(scriptTab(/^Descripción/));
      expect(
        screen.queryByRole("dialog"),
        "ERROR: Se abrió un diálogo. POR QUÉ: impide acceder a las demás pestañas. CÓMO: mostrá el contenido en la página.",
      ).toBeNull();
      expect(
        screen.queryByRole("list", { name: "Tu guion" }),
        "ERROR: Se ocultó el guion. POR QUÉ: las frases siguen siendo lo principal. CÓMO: mantenelas fuera de las pestañas.",
      ).toBeTruthy();
      const plan = within(screen.getByRole("tabpanel", { name: "Descripción" }));
      expect(
        plan.getByRole("textbox", { name: "Descripción de la publicación" }),
        "ERROR: Falta la introducción. POR QUÉ: debe poder editarse. CÓMO: vinculá Descripción con su contenido.",
      ).toBeTruthy();
      expect(screen.queryByRole("tab", { name: /^Historias/ })).toBeNull();
      expect(reloop.requests.some((request) => request.path.startsWith("/api/stories"))).toBe(false);
      await user.keyboard("{Home}");
      expect(aside.queryByRole("tab", { name: "Idea y pedido" })).toBeNull();
      const settings = within(aside.getByRole("tabpanel", { name: "Resumen" }));
      expect(
        settings.getByRole("group", { name: "Para qué es, formato y pedido" }),
        "ERROR: Faltan las decisiones. POR QUÉ: el pedido define el cierre. CÓMO: mostrá las opciones en Resumen.",
      ).toBeTruthy();
      expect(
        settings.getByRole("button", { name: "Escribir otro guion con esta idea" }),
        "ERROR: No se puede reutilizar la idea. POR QUÉ: es una acción del pedido. CÓMO: conservá la opción de escribir otro guion.",
      ).toBeTruthy();
      await user.keyboard("{Home}");
      expect(
        screen.getByRole("list", { name: "Tu guion" }),
        "ERROR: Se ocultaron las frases. POR QUÉ: se deben poder leer al consultar el resumen. CÓMO: revisá ScriptEditor.",
      ).toBeTruthy();
      expect(
        scriptTab(/^Resumen$/),
        "ERROR: Se perdió el foco. POR QUÉ: el teclado debe seguir en la fila. CÓMO: dejá que las pestañas manejen el foco.",
      ).toBe(document.activeElement);
    });

    it("keeps an edit and all three hooks available to copy from another tab", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      const line = await screen.findByRole("textbox", { name: "Línea 1" });
      line.focus();
      line.innerHTML = "Una línea recién editada.";
      fireEvent.input(line);
      await user.click(scriptTab(/^Descripción/));
      await user.click(screen.getByRole("button", { name: "Copiar guion" }));
      await waitFor(() =>
        expect(
          copied,
          "ERROR: No se copió el guion. POR QUÉ: sus acciones se comparten entre pestañas. CÓMO: revisá el botón Copiar guion.",
        ).toHaveLength(1),
      );
      for (const expected of [
        "Primer gancho.",
        "Segundo gancho.",
        "Tercer gancho.",
        "Una línea recién editada.",
        "Comentá GUIA.",
      ])
        expect(
          copied[0],
          "ERROR: Falta una parte al copiar. POR QUÉ: la copia incluye las líneas y ganchos plegados. CÓMO: mantené montado el guion.",
        ).toContain(expected);
      await user.click(scriptTab(/^Resumen$/));
      expect(
        screen.getByRole("textbox", { name: "Línea 1" }).textContent,
        "ERROR: Desapareció la edición. POR QUÉ: volver debe mostrar el texto actual. CÓMO: evitá reconstruir las líneas al cambiar de pestaña.",
      ).toBe("Una línea recién editada.");
      await waitFor(() =>
        expect(
          savesOf(FIRST_ID),
          "ERROR: La edición no se guardó una sola vez. POR QUÉ: cambiar de pestaña saca el foco. CÓMO: revisá el guardado al salir de una línea.",
        ).toHaveLength(1),
      );
    });

    it("the tab says when the promised resource is missing", async () => {
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      expect(
        scriptTab(/^Para compartir/).textContent,
        "ERROR: La pestaña no indica que falta el recurso. POR QUÉ: el guion promete una entrega. CÓMO: mostrá Falta junto a Para compartir si no hay archivos.",
      ).toContain("Falta");
    });

    it("a script that promises nothing has no «Para compartir», and its removal brings back the script", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(scriptTab(/^Para compartir/));
      await screen.findByRole("region", { name: "Recursos para compartir" });
      scripts[FIRST_ID] = {
        ...scripts[FIRST_ID]!,
        pedido: { tipo: "ninguno", palabra: "", que: "" },
        editado: 200,
      };
      (document.activeElement as HTMLElement).blur();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(
        await screen.findByRole("tab", { name: "Resumen", selected: true }),
        "ERROR: el guion quedó oculto. POR QUÉ: la pestaña activa dejó de existir. CÓMO: volvé a Guion si se retira el recurso.",
      ).toBeTruthy();
      expect(screen.queryByRole("tab", { name: "Para compartir" })).toBeNull();

      scripts[FIRST_ID] = {
        ...scripts[FIRST_ID]!,
        pedido: { tipo: "comenta", palabra: "NUEVA", que: "la nueva guía" },
        editado: 300,
      };
      document.dispatchEvent(new Event("visibilitychange"));
      await screen.findByRole("tab", { name: /^Para compartir/ });
      expect(
        screen.queryByRole("tab", { name: "Resumen", selected: true }),
        "ERROR: reapareció una pestaña y se abrió sola. POR QUÉ: la sección había dejado de estar disponible y ya se veía el guion. CÓMO: en script-panels.tsx descartá la selección que dejó de existir.",
      ).toBeTruthy();
    });

    it("a newer version of the script keeps the selected tab", async () => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(scriptTab(/^Resumen$/));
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
      ["returning to the script", async (user: ReturnType<typeof newUser>) => user.click(scriptTab(/^Resumen$/))],
      [
        "switching tabs",
        async (user: ReturnType<typeof newUser>) => user.click(screen.getByRole("tab", { name: "Descripción" })),
      ],
    ])("%s saves what was being typed", async (_how, leave) => {
      const user = newUser();
      mountAt(`/preproduction#/g/${FIRST_ID}`);
      await titleOf("El primero");
      await user.click(scriptTab(/^Resumen$/));
      const keyword = await screen.findByRole("textbox", { name: "Palabra clave" });
      await user.clear(keyword);
      await user.type(keyword, "TABLA");
      await leave(user);
      await waitFor(() =>
        expect(
          savesOf(FIRST_ID).at(-1),
          "ERROR: lo escrito en el panel se perdió al salir. POR QUÉ: los campos guardan al perder el foco y el campo puede desmontarse antes. CÓMO: script-panels.tsx saca el foco del campo antes de cambiar de pestaña.",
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
