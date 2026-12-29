/** Phrase by phrase: what was expected and what was measured stay apart, and nothing missing is filled in. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiProvider } from "../../web/src/app/api/api-context.tsx";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { AttentionMap } from "../../web/src/app/components/outcomes/attention-map.tsx";
import type { VideoMoments } from "../../web/src/comun/moments.ts";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const guide =
  "POR QUÉ: un riesgo previsto no es un dato medido. CÓMO: revisá components/outcomes/attention-map.tsx y comun/moments.ts.";
const VID = "a1a1a1a1a1";
const path = `GET /api/forecasts/${VID}/moments`;
const data: VideoMoments = {
  forecast: {
    id: "f1",
    revision: 1,
    version: "one",
    at: "2026-12-20T15:00:00.000Z",
    retrospective: false,
    hypothesis: "Siguen hasta la prueba.",
    script: "20261229-100000",
    opening: 1,
  },
  moments: [
    {
      place: "G",
      text: "¿Cuál es la última?",
      planned: { start: 0, end: 3 },
      heard: { start: 0, end: 2, whole: true, rough: false },
      risks: [],
    },
    {
      place: "B1",
      text: "Compará la hora.",
      planned: { start: 8, end: 10 },
      heard: { start: 5, end: 7, whole: false, rough: true },
      risks: [
        { by: "forecast", reason: "La prueba llega tarde." },
        { by: "estimate", reason: "Se demora." },
      ],
    },
    { place: "C", text: "¿Y vos?", planned: { start: 10, end: 12 }, heard: null, risks: [] },
    {
      place: null,
      text: "esto lo improvisé recién ahora",
      planned: null,
      heard: { start: 7, end: 9, whole: true, rough: false },
      risks: [],
    },
  ],
  transcript: "done",
  replaced: false,
  cutSince: null,
  seconds: 10,
};
const curve = [90, null, 80, null, null, null, null, null, null, 40];

let server: FakeReloop;
let routes: FakeRoutes;
beforeEach(async () => {
  routes = { [path]: { status: 200, body: data } };
  server = await startFakeReloop(routes);
});
afterEach(async () => {
  cleanup();
  await server.stop();
});

async function open(measured?: (number | null)[], savedAt = "2026-12-21T15:00:00.000Z") {
  const component = () => (
    <AttentionMap vid={VID} {...(measured ? { curve: measured } : {})} origin="Instagram" when={{ savedAt }} />
  );
  const router = createRouter({ routeTree: createRootRoute({ component }), history: createMemoryHistory() });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <RouterProvider router={router as never} />
      </ApiProvider>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Frase por frase" }));
}
const rowOf = async (text: string) => within((await screen.findByRole("button", { name: text })).closest("tr")!);
const bands = () => [...document.querySelectorAll("[data-band]")].map((band) => band.getAttribute("data-band"));

it("links a phrase to its real second and keeps the estimate and the two series apart", async () => {
  await open(curve);
  const row = await rowOf("Compará la hora.");
  expect(row.getByText(/≈ 5 a 7 s/), `ERROR: la frase no muestra su momento real. ${guide}`).toBeTruthy();
  expect(row.getByText("previsto 8 a 10 s"), `ERROR: se perdió la estimación original. ${guide}`).toBeTruthy();
  expect(row.getByText("Riesgo previsto: previsión, estimación sin medir")).toBeTruthy();
  expect(
    row.getByText(/Bajó 40 puntos: de 80 % al segundo 3 a 40 % al segundo 10\. La medición abarca más/),
    `ERROR: una medición por intervalos parece exacta. ${guide}`,
  ).toBeTruthy();
  const cut = await rowOf("¿Y vos?");
  expect(screen.getAllByText(/Bajó 40 puntos/)).toHaveLength(1);
  expect(screen.getByText(/Intervalo compartido/)).toBeTruthy();
  expect(cut.getByText("No está en el video"), `ERROR: una frase cortada tiene un momento. ${guide}`).toBeTruthy();
  expect((await rowOf("esto lo improvisé recién ahora")).getByText("No está en el guion")).toBeTruthy();
  expect(screen.getByText(/anotado antes de ver los números/)).toBeTruthy();
  expect(bands()).toEqual(["risk", "retention"]);

  await userEvent.click(screen.getByRole("checkbox", { name: /Riesgo editorial previsto/ }));
  expect(bands(), `ERROR: ocultar una serie no la oculta. ${guide}`).toEqual(["retention"]);
  expect(screen.queryByText(/^Riesgo previsto/)).toBeNull();
  await userEvent.click(screen.getByRole("checkbox", { name: /Retención observada/ }));
  expect(bands()).toEqual([]);
  expect(screen.queryByText(/Bajó 40 puntos/)).toBeNull();
});

it("opens a phrase with the keyboard, with its frame, what was expected and what was measured", async () => {
  await open(curve);
  const phrase = await screen.findByRole("button", { name: "Compará la hora." });
  phrase.focus();
  await userEvent.keyboard("{Enter}");
  expect(phrase.getAttribute("aria-expanded"), `ERROR: el teclado no abre la frase. ${guide}`).toBe("true");
  const detail = within(document.getElementById(phrase.getAttribute("aria-controls")!)!);
  expect(detail.getByText("Previsión: La prueba llega tarde.")).toBeTruthy();
  expect(detail.getByText("Lo que esperabas: Siguen hasta la prueba.")).toBeTruthy();
  expect(detail.getByText(/^Puede ser una idea repetida/)).toBeTruthy();
  expect(detail.getByText("En el video falta parte de la frase.")).toBeTruthy();
  expect(detail.getByLabelText("Cuadro del video en «Compará la hora.»").getAttribute("src")).toBe(
    `/raw/${VID}#t=6.00`,
  );
  expect(detail.getByRole("link", { name: "Probar otra apertura" }).getAttribute("href")).toContain(
    "/preproduction#/g/20261229-100000/hooks",
  );
  expect(
    (await rowOf("Compará la hora.")).getAllByText(/Bajó 40 puntos/),
    `ERROR: la frase abierta repite la medición. ${guide}`,
  ).toHaveLength(1);
  await userEvent.keyboard("{Enter}");
  expect(phrase.getAttribute("aria-expanded")).toBe("false");
});

it("shows no measurement for a video without one or for another file", async () => {
  await open();
  await screen.findByRole("button", { name: "Compará la hora." });
  expect(bands(), `ERROR: un video sin medir muestra retención. ${guide}`).toEqual(["risk"]);
  expect(screen.queryByRole("checkbox", { name: /Retención observada/ })).toBeNull();
  expect(screen.queryByText(/medición/)).toBeNull();
  cleanup();
  routes[path] = { status: 200, body: { ...data, replaced: true } };
  await open(curve);
  await screen.findByText(/El archivo cambió después de la previsión/);
  expect(bands(), `ERROR: otro corte heredó la retención. ${guide}`).toEqual(["risk"]);
  expect(screen.queryByText(/Bajó 40 puntos/)).toBeNull();
});

it("does not lend the numbers of an earlier file to the one that replaced it", async () => {
  routes[path] = { status: 200, body: { ...data, cutSince: "2026-12-22T15:00:00.000Z" } };
  await open(curve);
  await screen.findByText(/El archivo cambió después de leer estos números/);
  expect(bands(), `ERROR: un corte nuevo heredó la retención del anterior. ${guide}`).toEqual(["risk"]);
  cleanup();
  await open(curve, "2026-12-23T15:00:00.000Z");
  await screen.findByRole("button", { name: "Compará la hora." });
  expect(bands(), `ERROR: los números de este corte no se ven. ${guide}`).toEqual(["risk", "retention"]);
});

it("says that a forecast was written after the numbers, and what is missing", async () => {
  const late = { ...data, forecast: { ...data.forecast!, retrospective: true } };
  routes[path] = { status: 200, body: { ...late, transcript: "missing", moments: [data.moments[2]] } };
  await open(curve);
  expect(
    await screen.findByText(/anotado después de ver los números/),
    `ERROR: un análisis posterior parece una predicción. ${guide}`,
  ).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("no tiene transcripción");
  expect(bands()).toEqual([]);
  cleanup();
  routes[path] = { status: 200, body: { ...data, forecast: null, moments: [] } };
  await open(curve);
  await screen.findByText(/Anotá qué esperás de este video/);
  cleanup();
  routes[path] = { status: 500, body: { error: "Falló" } };
  await open(curve);
  await screen.findByText("No pude ubicar las frases en el video.");
  routes[path] = { status: 200, body: data };
  await userEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));
  await screen.findByRole("button", { name: "Compará la hora." });
});

it("finds the phrases by itself when the transcript is done", async () => {
  routes[path] = { status: 200, body: { ...data, transcript: "working", moments: [data.moments[2]] } };
  await open();
  await screen.findByText(/El video se está transcribiendo/);
  routes[path] = { status: 200, body: data };
  expect(
    await screen.findByRole("button", { name: "Compará la hora." }, { timeout: 8000 }),
    `ERROR: el mapa sigue esperando una transcripción que ya está. ${guide}`,
  ).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
}, 12_000);

it("sin transcripción no da por cortada una frase ni dibuja valores ausentes", async () => {
  routes[path] = { status: 200, body: { ...data, transcript: "missing", moments: [data.moments[2]] } };
  await open([null, null]);
  const row = await rowOf("¿Y vos?");
  expect(row.getByText("Sin transcripción")).toBeTruthy();
  expect(screen.queryByText(/No está en el video/)).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /Retención observada/ })).toBeNull();
});

it("conserva el foco al elegir la previsión anterior y oculta los números de otro corte", async () => {
  const current = data.forecast!;
  const previous = { ...current, id: "anterior", opening: 2 };
  const choices = [current, previous];
  routes[path] = { status: 200, body: { ...data, choices } };
  routes[path + "?forecast=anterior"] = {
    status: 200,
    body: {
      ...data,
      choices,
      forecast: previous,
      replaced: true,
      moments: [{ ...data.moments[0], text: "Apertura anterior." }],
    },
  };
  await open(curve);
  const control = await screen.findByRole("combobox", { name: "Previsión de este corte" });
  await userEvent.selectOptions(control, "anterior");
  await screen.findByRole("button", { name: "Apertura anterior." });
  expect(document.activeElement).toBe(control);
  expect(screen.queryByText("Compará la hora.")).toBeNull();
  expect(bands()).toEqual(["risk"]);
});
