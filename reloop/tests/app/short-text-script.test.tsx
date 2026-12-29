/**
 * A short text reel (`texto_corto`) in Guiones: nobody speaks, so nothing offers to read it while recording and
 * its length is what takes to read it; the development goes in the post's description, which is written here and copied
 * when publishing. Mounted for real against a server that answers like Reloop.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { scriptRequest } from "../../web/src/app/routes/preproduction/script-text.ts";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { editScript, newScript } from "../../web/src/server/storage/preproduction.ts";
import { startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

const ID = "20261222-170000";
const DESCRIPTION = "Primera línea.\n\nEl desarrollo completo.";
const DESCRIPTION_LABEL = "Descripción de la publicación";
const scriptOf = (fields: object) =>
  newScript(
    {
      estado: "por grabar",
      titulo: "Dos frases",
      ganchos: [{ dice: "Tu precio no es caro." }],
      partes: [{ texto: "Falta un ejemplo." }],
      ...fields,
    },
    ID,
    null,
  );
const ok = (body: unknown) => ({ status: 200, body });
const copied: string[] = [];
let reloop: FakeReloop;
let script: ReturnType<typeof scriptOf>;

function openPage(path: string) {
  // user-event installs its own clipboard: this one goes after it
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
}

beforeAll(async () => {
  reloop = await startFakeReloop({});
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("auth_token", "local");
  copied.length = 0;
  script = scriptOf({ forma: "texto_corto", descripcion: DESCRIPTION });
  for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
  Object.assign(reloop.routes, {
    "GET /api/videos": ok([]),
    "GET /api/folders": ok([]),
    "GET /api/storage": ok({ bytes: 0, limit: 10 * 1024 ** 3 }),
    "GET /api/watch": ok({ enabled: false, videos: {} }),
    "GET /api/scale": ok([]),
    "GET /api/production": ok({ projects: [], preferences: [] }),
    "GET /api/production/jobs": ok({ jobs: [] }),
    "GET /api/production/catalog": ok({ assets: [], unavailable: [] }),
    "GET /api/stories": ok({ stories: [] }),
    "GET /api/preproduction": () => ok({ guiones: [script], ritmoPorDefecto: 2.7 }),
    [`GET /api/preproduction/scripts/${ID}`]: () => ok(script),
  });
  reloop.routes[`POST /api/preproduction/scripts/${ID}`] = (request) => {
    script = editScript(script, request.json as Record<string, unknown>);
    return ok(script);
  };
});
afterEach(cleanup);
afterAll(async () => {
  await reloop.stop();
});

describe("a short text reel", () => {
  it.each([["Guiones", `/preproduction#/g/${ID}`]])(
    "%s says how long it takes to read, copies the description and offers nothing about speaking",
    async (_, path) => {
      const user = userEvent.setup();
      openPage(path);
      expect(await screen.findByText(/Se lee en 6 s/)).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Leer mientras grabo|Guía de grabación/ }),
        "ERROR: ofrece leer en voz alta un reel sin voz. CÓMO: escondelo con isShortText.",
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Copiar descripción" }),
        "ERROR: descripción visible al grabar. POR QUÉ: interrumpe la lectura. CÓMO: separá las pestañas.",
      ).toBeNull();
      await user.click(screen.getByRole("tab", { name: "Descripción" }));
      await user.click(screen.getByRole("button", { name: "Copiar descripción" }));
      await waitFor(() => expect(copied).toEqual([DESCRIPTION]));
    },
  );

  it("saves the description the person corrects", async () => {
    const user = userEvent.setup();
    openPage(`/preproduction#/g/${ID}`);
    await user.click(await screen.findByRole("tab", { name: "Descripción" }));
    const box = await screen.findByRole("textbox", { name: DESCRIPTION_LABEL });
    await user.clear(box);
    await user.type(box, "La mía.");
    await user.tab();
    await waitFor(() => expect(script.descripcion).toBe("La mía."));
  });

  it("keeps a spoken script separate from its editable introduction", async () => {
    script = scriptOf({ forma: "tip" });
    openPage(`/preproduction#/g/${ID}`);
    expect(await screen.findByRole("button", { name: /Leer mientras grabo/ })).toBeTruthy();
    const user = userEvent.setup();
    const reason =
      "ERROR: la introducción del Reel no se conserva aparte. POR QUÉ: debe poder editarse sin cambiar las líneas. CÓMO: revisá ScriptTabs y el guardado de descripcion.";
    assert.isNull(screen.queryByRole("textbox", { name: DESCRIPTION_LABEL }), reason);
    assert.isNull(screen.queryByRole("tab", { name: "Para grabar" }), reason);
    await user.click(screen.getByRole("tab", { name: "Descripción" }));
    const intro = "¿Te falta tiempo? ⏱️ #Agenda";
    await user.type(screen.getByRole("textbox", { name: DESCRIPTION_LABEL }), intro);
    await user.click(screen.getByRole("tab", { name: "Resumen" }));
    await waitFor(() => assert.equal(script.descripcion, intro, reason));
    await user.click(screen.getByRole("tab", { name: "Descripción" }));
    assert.isOk(screen.getByDisplayValue(intro), reason);
  });

  it("asks Claude for a reel without voice instead of a spoken length", () => {
    const request = scriptRequest(30, "una idea", null, { intent: "educar", shape: "texto_corto" });
    expect(request).toContain("sin voz");
    expect(request).not.toContain("35 s");
  });
});
