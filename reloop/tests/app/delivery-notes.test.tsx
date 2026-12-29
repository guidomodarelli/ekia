/**
 * How to say each phrase (Guido, 22/12/2026: «que venga oculto por defecto, para que no genere ruido visual»): Guiones and
 * the recording by blocks hide the notes until the person turns «Cómo decirlo» on, and remember it in this
 * browser. Mounted for real against a server that answers like Reloop.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { editScript, newScript } from "../../web/src/server/storage/preproduction.ts";
import { recordingView } from "../../web/src/server/storage/recording-session.ts";
import { startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

const ID = "20261222-120000";
const HOOK_NOTE = "Serio, sin sonreír";
const EXTRA_NOTE = "Sorprendido, cejas arriba";
const LINE_NOTE = "Bajá la voz en esta frase";
const CLOSING_NOTE = "Relajado, como a un amigo";
const NOTES = [HOOK_NOTE, EXTRA_NOTE, LINE_NOTE, CLOSING_NOTE];
const VIEWS = [
  ["Guiones", `/preproduction#/g/${ID}`, NOTES],
  ["Guía de grabación", `/preproduction?record=1#/g/${ID}`, [HOOK_NOTE]],
] as const;

const scriptWith = (notes: boolean) => {
  const note = (text: string) => (notes ? { como_decirlo: text } : {});
  return newScript(
    {
      estado: "por grabar",
      titulo: "Con notas",
      ganchos: [{ dice: "Mirá esto.", ...note(HOOK_NOTE) }],
      variantes: [{ dice: "Otra apertura.", ...note(EXTRA_NOTE) }],
      partes: [{ texto: "Una línea.", ...note(LINE_NOTE) }, { texto: "Una línea sin nota." }],
      cierre: "¿Y vos?",
      ...(notes ? { cierre_como_decirlo: CLOSING_NOTE } : {}),
      pedido: { tipo: "pregunta" },
    },
    ID,
    null,
  );
};

let reloop: FakeReloop;
let script: ReturnType<typeof scriptWith>;
const ok = (body: unknown) => ({ status: 200, body });

function openPage(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
}
const toggle = () => screen.findByRole("button", { name: "Cómo decirlo" });
const shownNotes = () => NOTES.filter((note) => screen.queryByText(note));

beforeAll(async () => {
  reloop = await startFakeReloop({});
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("auth_token", "local");
  script = scriptWith(true);
  for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
  Object.assign(reloop.routes, {
    "GET /api/videos": ok([]),
    "GET /api/folders": ok([]),
    "GET /api/storage": ok({ bytes: 0, limit: 10 * 1024 ** 3 }),
    "GET /api/watch": ok({ enabled: false, videos: {} }),
    "GET /api/scale": ok([]),
    "GET /api/stories": ok({ stories: [] }),
    "GET /api/preproduction": () => ok({ guiones: [script], ritmoPorDefecto: 2.7 }),
    [`GET /api/preproduction/scripts/${ID}`]: () => ok(script),
    [`GET /api/recording/${ID}`]: () => ok(recordingView(script)),
  });
  reloop.routes[`POST /api/preproduction/scripts/${ID}`] = (request) => {
    script = editScript(script, request.json as Record<string, unknown>);
    return ok(script);
  };
  reloop.requests.length = 0;
});
afterEach(cleanup);
afterAll(async () => {
  await reloop.stop();
});

describe("how to say each phrase", () => {
  it.each(VIEWS)("%s hides the notes until the person asks for them", async (_name, address, expected) => {
    const user = userEvent.setup();
    openPage(address);

    const button = await toggle();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(
      shownNotes(),
      "ERROR: se ven notas sin pedirlas. POR QUÉ: vienen ocultas para no sumar ruido al guion. CÓMO: mostralas solo con useDeliveryNotes en delivery-notes.tsx.",
    ).toEqual([]);

    await user.click(button);
    expect(shownNotes()).toEqual(expected);
    await user.click(button);
    expect(shownNotes()).toEqual([]);
  });

  it.each(VIEWS)("%s offers nothing when the script has no notes", async (_name, address) => {
    script = scriptWith(false);
    openPage(address);
    await screen.findByText("Mirá esto.");
    expect(
      screen.queryByRole("button", { name: "Cómo decirlo" }),
      "ERROR: aparece un botón que no muestra nada. CÓMO: mostrá DeliveryToggle solo si alguna frase tiene nota.",
    ).toBeNull();
  });

  it("remembers the choice in the other views and after coming back", async () => {
    openPage(VIEWS[0][1]);
    await userEvent.setup().click(await toggle());
    cleanup();
    openPage(VIEWS[1][1]);
    expect((await toggle()).getAttribute("aria-pressed")).toBe("true");
    expect(shownNotes()).toEqual(VIEWS[1][2]);
    cleanup();
    openPage(VIEWS[0][1]);
    expect((await toggle()).getAttribute("aria-pressed")).toBe("true");
    expect(shownNotes()).toEqual(NOTES);
  });

  it("keeps the note of an extra hook when its text is corrected on the page", async () => {
    const user = userEvent.setup();
    openPage(VIEWS[0][1]);
    await user.click(await screen.findByRole("button", { name: /Otro gancho/ }));
    const line = screen.getByRole("textbox", { name: "Gancho 2" });
    await user.click(line);
    await user.keyboard(" Corregida.");
    await user.tab();
    await waitFor(() => expect(script.variantes[0]?.dice).toContain("Corregida"));
    expect(
      script.variantes[0]?.como_decirlo,
      "ERROR: corregir un gancho borró su nota. POR QUÉ: la página reenvía los ganchos enteros. CÓMO: reenviá como_decirlo en saveVariants (script-editor.tsx).",
    ).toBe(EXTRA_NOTE);
  });
});
