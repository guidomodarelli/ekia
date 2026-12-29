import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ApiProvider } from "../../web/src/app/api/api-context.tsx";
import { ReferenceSection } from "../../web/src/app/components/outcomes/reference-section.tsx";
import type { Outcome } from "../../web/src/comun/outcomes.ts";
import type { Reference, SalesState } from "../../web/src/comun/references.ts";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const guide =
  "POR QUÉ: una referencia sin suficientes videos parece un resultado. CÓMO: revisá components/outcomes/reference-section.tsx.";
const VID = "a1a1a1a1a1";
const path = `GET /api/outcomes/${VID}/reference`;
const empty: Reference = {
  missing: [],
  intent: "educar",
  format: "demo",
  days: 7,
  videos: [],
  metrics: [],
  unmatched: [],
  unattributed: [],
  sales: null,
  leftOut: [],
  differences: { seconds: null, field: {}, untold: 0 },
};
const videos = Array.from({ length: 5 }, (_, index) => ({
  vid: `b${index}`,
  title: `Otro ${index}`,
  days: 6 + (index % 3),
}));

let server: FakeReloop | undefined;
afterEach(async () => {
  cleanup();
  await server?.stop();
});
async function show(reference: Partial<Reference>, routes: FakeRoutes = {}, measured: Outcome = {}) {
  server = await startFakeReloop({ [path]: { status: 200, body: { ...empty, ...reference } }, ...routes });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <ReferenceSection
          vid={VID}
          revision={1}
          values={{ platform: "instagram", account: "planillas", distribution: "organic", ...measured }}
        />
      </ApiProvider>
    </QueryClientProvider>,
  );
}

it("shows each number next to the median, how far it is and how many videos it comes from", async () => {
  const entry = { lowest: 10, highest: 90, videos: 5 };
  await show({
    videos,
    metrics: [
      { metric: "views", value: 1500, median: 1000, ...entry },
      { metric: "shares", value: 3, median: 0, ...entry },
      { metric: "completion", value: 20, median: 25.5, ...entry },
      { metric: "likes", value: 40, median: 40, ...entry },
    ],
    unmatched: [{ metric: "saves", videos: 1 }],
    differences: { seconds: [20, 61], field: { campaign: ["Verano"] }, untold: 1 },
  });
  await screen.findByText(
    "5 videos · Instagram · planillas · Orgánica · Enseñar · Demostración · medidos entre 6 y 8 días después de publicar",
  );
  const rows = screen.getAllByRole("row").slice(1);
  expect(
    rows.map((row) => row.textContent),
    `ERROR: cambió una diferencia. ${guide}`,
  ).toEqual([
    "ReproduccionesDe 10 a 90, en 5 videos1.5001.000+50 %",
    "CompartidosDe 10 a 90, en 5 videos30+3",
    "Finalización (%)De 10 a 90, en 5 videos2025,5−5,5 puntos",
    "Me gustaDe 10 a 90, en 5 videos4040Igual",
  ]);
  screen.getByText("Duran entre 20 y 61 s.");
  screen.getByText("1 video sin duración.");
  screen.getByText("No son todos de la misma campaña: Verano.");
  screen.getByText("Guardados sin referencia: 1 lo tiene en las mismas condiciones y hacen falta 5.");
});

it("says how many are missing instead of a median, and why the others stay out", async () => {
  await show({
    videos: videos.slice(0, 1),
    leftOut: [
      { field: "platform", told: true, count: 2 },
      { field: "intent", told: false, count: 1 },
    ],
  });
  await screen.findByText(/Todavía no hay referencia: hay 1 video comparable y hacen falta 5/);
  expect(screen.queryByRole("table"), `ERROR: comparó con un solo video. ${guide}`).toBeNull();
  expect(screen.queryByText(/medidos a los/), `ERROR: presentó un solo video como referencia. ${guide}`).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Qué videos se compararon" }));
  screen.getByText("Quedaron afuera 2 videos de otra red y 1 video sin previsión que diga para qué son.");
  expect(screen.getByRole("link", { name: "Otro 0" }).getAttribute("href")).toBe("/v/b0");
});

it("says where to complete what this video does not say", async () => {
  await show({ missing: ["distribution", "days", "intent"], days: null });
  const note = await screen.findByText(/Para compararlo con tus otros videos falta saber más de este/);
  expect(note.textContent).toContain("Con «Corregir la última» completá «Distribución» y «Días publicado».");
  expect(note.textContent).toContain("«Para qué es» sale del guion");
  expect(screen.queryByText(/Todavía no hay referencia/)).toBeNull();
});

it.each<[SalesState, Outcome, string]>([
  [
    "met",
    {
      views: 120,
      inquiries: 5,
      conversions: 1,
      origins: { inquiries: { kind: "code", reference: "PLANILLA", count: 3 } },
    },
    "Cumplió lo que buscaba, vender: 3 consultas con origen comprobable. Tuvo 120 reproducciones.",
  ],
  [
    "unattributed",
    { views: 9000, inquiries: 4 },
    "No se sabe si vendió: 4 consultas sin atribución. Que hayan llegado después de publicar no prueba que vinieran de este video.",
  ],
  ["none", { inquiries: 0 }, "Es para vender y todavía no trajo consultas ni conversiones."],
  ["unmeasured", { views: 9 }, "Es para vender y falta anotar si trajo consultas o conversiones."],
])("says whether a video made to sell did it: %s", async (sales, measured, text) => {
  await show({ intent: "vender", sales }, {}, measured);
  expect(
    await screen.findByText(text),
    `ERROR: atribuyó una venta sin prueba o escondió una probada. ${guide}`,
  ).toBeTruthy();
});

it("tries again after a failure", async () => {
  let asked = 0;
  await show(
    {},
    { [path]: () => (asked++ ? { status: 200, body: empty } : { status: 500, body: { error: "Sin conexión" } }) },
  );
  await screen.findByText("No pude comparar este video con los demás.");
  await userEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));
  expect(await screen.findByText(/hay 0 videos comparables/)).toBeTruthy();
});
