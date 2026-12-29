import { useState } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiProvider } from "../../web/src/app/api/api-context.tsx";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ClaudeAttentiveProvider } from "../../web/src/app/components/claude-attentive-dock.tsx";
import { OutcomeDialog } from "../../web/src/app/components/outcomes/outcome-dialog.tsx";
import { ScriptCuts } from "../../web/src/app/routes/preproduction/script-cuts.tsx";
import { ConfirmProvider } from "../../web/src/ui/confirm-dialog.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const guide =
  "POR QUÉ: lo que se espera de un video se anota antes de ver sus números. CÓMO: revisá components/outcomes/forecast-section.tsx.";
const VID = "a1a1a1a1a1";
const SCRIPT = "20261229-100000";
const path = "/api/forecasts/" + VID;
const ok = (body: unknown) => ({ status: 200, body });
const script = {
  id: SCRIPT,
  titulo: "Dos <em>planillas</em>",
  ganchos: [{ dice: "¿Cuál es la última?", placa: "" }],
  variantes: [{ dice: "Hay dos iguales.", placa: "", angulo: "" }],
  partes: [],
  cierre: "",
  editado: 5,
};
const forecast = {
  id: "f1",
  at: "2026-12-29T10:00:00.000Z",
  retrospective: false,
  hypothesis: "Siguen hasta la prueba.",
  script: SCRIPT,
  revision: 3,
  opening: 2,
  version: "v2",
  title: script.titulo,
  topic: "",
  hook: "Hay dos iguales.",
  lines: [],
  closing: "",
  intent: "",
  format: "",
  request: "",
  planned: 30,
  pace: 2.7,
  reading: null,
  file: { etag: "e", bytes: 9 },
  heard: 2,
};
const answer = (history: object[] = [], extra: object = {}) =>
  ok({ history, published: false, known: false, ...extra });

let server: FakeReloop;
let routes: FakeRoutes;
beforeEach(async () => {
  routes = {
    ["GET /api/outcomes/" + VID]: ok({ history: [], comparable: [] }),
    "GET /api/production/jobs": ok({ jobs: [] }),
    ["GET " + path]: answer(),
    "GET /api/preproduction": ok({ guiones: [{ id: SCRIPT, titulo: script.titulo, recording: { videoIds: [VID] } }] }),
    ["GET /api/preproduction/scripts/" + SCRIPT]: ok(script),
  };
  server = await startFakeReloop(routes);
});
afterEach(async () => {
  cleanup();
  await server.stop();
});

function show(component: () => React.ReactNode) {
  const router = createRouter({ routeTree: createRootRoute({ component }), history: createMemoryHistory() });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <ClaudeAttentiveProvider>
          <ConfirmProvider>
            <RouterProvider router={router as never} />
          </ConfirmProvider>
        </ClaudeAttentiveProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
}
async function openResults() {
  show(() => <OutcomeDialog vid={VID} close={() => {}} />);
  return within(await screen.findByRole("dialog", { name: "Resultados" }));
}
const sent = () => server.requests.filter((request) => request.method === "POST" && request.path === path);

it("writes the forecast with the script of its recording, once, and shows it", async () => {
  routes["POST " + path] = ok(forecast);
  const user = userEvent.setup();
  const dialog = await openResults();
  await user.click(await dialog.findByRole("button", { name: "Anotar qué esperás" }));
  const guion = dialog.getByLabelText("Guion");
  await waitFor(() => expect(guion, `ERROR: no propuso el guion grabado. ${guide}`).toHaveProperty("value", SCRIPT));
  // until the script is read there is nothing to save, and the button waits for it
  await dialog.findByRole("option", { name: "Gancho 2 · Hay dos iguales." });
  await user.click(dialog.getByRole("button", { name: "Guardar previsión" }));
  expect(dialog.getByText("Contá qué esperás que pase.")).toBeTruthy();
  expect(sent()).toHaveLength(0);
  await user.type(dialog.getByLabelText(/¿Qué esperás que pase/), "Siguen hasta la prueba.");
  await user.selectOptions(dialog.getByLabelText("Apertura"), "2");
  await user.dblClick(dialog.getByRole("button", { name: "Guardar previsión" }));
  expect(await dialog.findByText(/^Previsión · anotada el/)).toBeTruthy();
  expect(sent().map(({ json }) => json)).toEqual([
    { script: SCRIPT, editado_base: 5, opening: 2, hypothesis: "Siguen hasta la prueba.", seen: false },
  ]);
  expect(dialog.getByText(/Gancho 2 · V3 del guion · nadie había leído esta versión/)).toBeTruthy();
  expect(document.activeElement?.textContent, `ERROR: el teclado perdió el lugar. ${guide}`).toBe(
    "Anotar otra previsión",
  );
});

it("asks whether the numbers were seen although Reloop does not know that it is out, and a failed refresh loses nothing", async () => {
  const user = userEvent.setup();
  const dialog = await openResults();
  await user.click(await dialog.findByRole("button", { name: "Anotar qué esperás" }));
  const seen = dialog.getByLabelText(/viste sus números/);
  expect(seen).toHaveProperty("value", "no");
  const box = dialog.getByLabelText(/¿Qué esperás que pase/);
  await user.type(box, "Siguen.");
  await user.selectOptions(seen, "yes");
  const asked = () => server.requests.filter((request) => request.method === "GET" && request.path === path).length;
  const before = asked();
  routes["GET " + path] = { status: 500, body: { error: "Falló" } };
  window.dispatchEvent(new Event("visibilitychange"));
  await waitFor(() => expect(asked()).toBeGreaterThan(before));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(dialog.getByLabelText(/¿Qué esperás que pase/), `ERROR: se perdió lo escrito. ${guide}`).toBe(box);
  expect(box).toHaveProperty("value", "Siguen.");
  routes["POST " + path] = ok({ ...forecast, retrospective: true });
  await waitFor(() => expect(dialog.getByLabelText("Apertura")).toHaveProperty("disabled", false));
  await user.click(dialog.getByRole("button", { name: "Guardar previsión" }));
  await dialog.findByText(/^Análisis retrospectivo/);
  expect(sent()[0]!.json).toMatchObject({ seen: true });
});

it("keeps what was written when it could not be saved", async () => {
  routes["POST " + path] = { status: 409, body: { error: "El guion cambió." } };
  const user = userEvent.setup();
  const dialog = await openResults();
  await user.click(await dialog.findByRole("button", { name: "Anotar qué esperás" }));
  const box = dialog.getByLabelText(/¿Qué esperás que pase/);
  await user.type(box, "Siguen.");
  await waitFor(() => expect(dialog.getByLabelText("Apertura")).toHaveProperty("disabled", false));
  await user.click(dialog.getByRole("button", { name: "Guardar previsión" }));
  expect(await dialog.findByText("El guion cambió.")).toBeTruthy();
  expect(box, `ERROR: se perdió lo escrito. ${guide}`).toHaveProperty("value", "Siguen.");
});

it("asks for the opening again when the script moved it, and keeps the one that is still there", async () => {
  routes["POST " + path] = { status: 409, body: { error: "El guion cambió." } };
  const user = userEvent.setup();
  const dialog = await openResults();
  await user.click(await dialog.findByRole("button", { name: "Anotar qué esperás" }));
  await user.type(dialog.getByLabelText(/¿Qué esperás que pase/), "Siguen.");
  await dialog.findByRole("option", { name: "Gancho 2 · Hay dos iguales." });
  const opening = dialog.getByLabelText<HTMLSelectElement>("Apertura");
  await user.selectOptions(opening, "2");
  const save = dialog.getByRole("button", { name: "Guardar previsión" });
  // another part of the script changed: the opening is the same one
  routes["GET /api/preproduction/scripts/" + SCRIPT] = ok({ ...script, cierre: "Contame.", editado: 6 });
  await user.click(save);
  await dialog.findByText("El guion cambió.");
  await waitFor(() => expect(server.requests.filter(({ path: asked }) => asked.endsWith(SCRIPT)).length).toBe(2));
  expect(opening.value).toBe("2");
  // now another one took its place
  const moved = [{ dice: "Una nueva.", placa: "", angulo: "" }, ...script.variantes];
  routes["GET /api/preproduction/scripts/" + SCRIPT] = ok({ ...script, variantes: moved, editado: 7 });
  await user.click(save);
  expect(
    await dialog.findByText("El guion cambió. Elegí de nuevo la apertura de este video."),
    `ERROR: la previsión quedaría con otra apertura. ${guide}`,
  ).toBeTruthy();
  const before = sent().length;
  await user.click(save);
  expect(sent().length, `ERROR: se envió una apertura que nadie eligió. ${guide}`).toBe(before);
  routes["POST " + path] = ok({ ...forecast, opening: 3 });
  await user.selectOptions(opening, "3");
  await user.click(save);
  await dialog.findByText(/^Previsión · anotada el/);
  expect(sent().at(-1)!.json).toMatchObject({ opening: 3, editado_base: 7, hypothesis: "Siguen." });
});

it("asks whether the numbers were seen once it is out", async () => {
  routes["GET " + path] = answer([], { published: true });
  routes["POST " + path] = ok({ ...forecast, retrospective: true });
  const user = userEvent.setup();
  const dialog = await openResults();
  await user.click(await dialog.findByRole("button", { name: "Anotar qué esperás" }));
  await user.type(dialog.getByLabelText(/¿Qué esperás que pase/), "Siguen.");
  await waitFor(() => expect(dialog.getByLabelText("Apertura")).toHaveProperty("disabled", false));
  await user.click(dialog.getByRole("button", { name: "Guardar previsión" }));
  expect(dialog.getByText("Indicá si ya viste los números.")).toBeTruthy();
  await user.selectOptions(dialog.getByLabelText(/viste sus números/), "yes");
  await user.click(dialog.getByRole("button", { name: "Guardar previsión" }));
  expect(await dialog.findByText(/^Análisis retrospectivo/)).toBeTruthy();
  expect(sent()[0]!.json).toMatchObject({ seen: true });
});

it("tells an analysis afterwards from a forecast, and another opening than the one written down", async () => {
  routes["GET " + path] = answer([{ ...forecast, id: "f2", retrospective: true, heard: 1 }, forecast], { known: true });
  const user = userEvent.setup();
  const dialog = await openResults();
  expect(await dialog.findByText(/^Análisis retrospectivo · ya se conocían los números/)).toBeTruthy();
  expect(dialog.getByRole("alert").textContent).toContain("se escucha el gancho 1, no el 2");
  await user.click(dialog.getByRole("button", { name: "Anteriores (1)" }));
  expect(dialog.getByText(/^Previsión · anotada el/)).toBeTruthy();
});

it("the script lists its videos and which one was published", async () => {
  const cut = {
    vid: VID,
    title: "Corte 2",
    opening: 2,
    current: true,
    heard: 2,
    retrospective: false,
    at: forecast.at,
  };
  routes[`GET /api/preproduction/scripts/${SCRIPT}/cuts`] = ok([
    { ...cut, published: true },
    { ...cut, vid: "b1b1b1b1b1", title: "Corte 1", opening: 1, heard: 3, current: false, published: false },
  ]);
  function EditedScript() {
    const [editado, setEditado] = useState(5);
    return (
      <>
        <button onClick={() => setEditado(6)}>Guardar otro texto</button>
        <ScriptCuts scriptId={SCRIPT} editado={editado} />
      </>
    );
  }
  show(() => <EditedScript />);
  expect((await screen.findByRole("link", { name: "Corte 2" })).getAttribute("href")).toBe("/v/" + VID);
  expect(screen.getByText("Gancho 2 · publicado")).toBeTruthy();
  expect(screen.getByText("Gancho 1 · sin publicar · se escucha el gancho 3 · el guion cambió después")).toBeTruthy();
  // what the video says is compared with the text that was just saved, without leaving the script
  routes[`GET /api/preproduction/scripts/${SCRIPT}/cuts`] = ok([{ ...cut, current: false, published: true }]);
  await userEvent.click(screen.getByRole("button", { name: "Guardar otro texto" }));
  expect(
    await screen.findByText("Gancho 2 · publicado · el guion cambió después"),
    `ERROR: el corte se compara con el texto anterior. ${guide}`,
  ).toBeTruthy();
});

it("conserva los detalles al plegarlos y volver a intentar un guardado", async () => {
  const user = userEvent.setup();
  const dialog = await openResults();
  await user.click(await dialog.findByRole("button", { name: "Anotar qué esperás" }));
  await dialog.findByRole("option", { name: "Gancho 2 · Hay dos iguales." });
  await user.type(dialog.getByLabelText(/¿Qué esperás que pase/), "Siguen.");
  const details = dialog.getByRole("button", { name: "Lectura previa del video" });
  await user.click(details);
  await user.type(dialog.getByLabelText("Público"), "Docentes");
  await user.type(dialog.getByLabelText("Promesa"), "Ordenar archivos");
  await user.click(details);
  routes["POST " + path] = { status: 409, body: { error: "El guion cambió." } };
  const save = dialog.getByRole("button", { name: "Guardar previsión" });
  await user.click(save);
  await dialog.findByText("El guion cambió.");
  await user.click(details);
  expect(dialog.getByLabelText("Público"), `ERROR: el reintento perdió el público. ${guide}`).toHaveProperty(
    "value",
    "Docentes",
  );
  routes["POST " + path] = ok(forecast);
  await user.click(save);
  await dialog.findByText(/^Previsión · anotada el/);
  expect(
    sent().map(({ json }) => json),
    `ERROR: se perdieron los detalles o se enviaron campos vacíos. ${guide}`,
  ).toEqual(
    Array.from({ length: 2 }, () => ({
      script: SCRIPT,
      editado_base: 5,
      hypothesis: "Siguen.",
      seen: false,
      audience: "Docentes",
      promise: "Ordenar archivos",
    })),
  );
});
