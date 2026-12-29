import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiProvider } from "../../web/src/app/api/api-context.tsx";
import { ClaudeAttentiveProvider } from "../../web/src/app/components/claude-attentive-dock.tsx";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { keys } from "../../web/src/app/routes/production/data.ts";
import { OutcomeDialog } from "../../web/src/app/components/outcomes/outcome-dialog.tsx";
import { ConfirmProvider } from "../../web/src/ui/confirm-dialog.tsx";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const guide =
  "POR QUÉ: subir la captura y confirmar tiene que alcanzar para cargar los resultados. CÓMO: revisá outcome-dialog.tsx y outcome-capture.tsx en app/components/outcomes.";
const VID = "a1a1a1a1a1";
const CAPTURE = "c".repeat(32);
const JOB = "abcd1234abcd1234";
const path = "/api/outcomes/" + VID;
const ok = (body: unknown) => ({ status: 200, body });
const summary = {
  id: JOB,
  projectId: "video:" + VID,
  kind: "results",
  mode: "auto",
  title: "Leé los números",
  revision: 1,
  createdAt: "2026-12-21T10:00:00.000Z",
  updatedAt: "2026-12-21T10:00:00.000Z",
  resources: ["video:" + VID],
  outputs: [],
  attempt: 1,
};
const job = (state: string, extra: object = {}) => ({
  ...summary,
  state,
  request: "Leé los números",
  message: "",
  messages: [],
  captures: [CAPTURE],
  context: { brief: { audience: "", goal: "", action: "" }, preferences: [] },
  ...extra,
});

let server: FakeReloop;
let routes: FakeRoutes;
let cache: QueryClient;
beforeEach(async () => {
  routes = {
    ["GET " + path]: ok({ history: [], comparable: [] }),
    ["GET /api/forecasts/" + VID]: ok({ history: [], published: false, known: false }),
    "GET /api/production/jobs": ok({ jobs: [] }),
  };
  server = await startFakeReloop(routes);
});
afterEach(async () => {
  cleanup();
  await server.stop();
});

/** Answer as Reloop does when a reading is in this state. */
function reading(state: string, extra: object = {}) {
  routes["GET /api/production/jobs"] = ok({ jobs: [{ ...summary, state }] });
  routes["GET /api/production/jobs/" + JOB] = ok(job(state, extra));
}
async function openResults() {
  const client = createApiClient({ baseUrl: server.baseUrl });
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rootRoute = createRootRoute({ component: () => <OutcomeDialog vid={VID} close={() => {}} /> });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory() });
  render(
    <QueryClientProvider client={cache}>
      <ApiProvider client={client}>
        <ClaudeAttentiveProvider>
          <ConfirmProvider>
            <RouterProvider router={router as never} />
          </ConfirmProvider>
        </ClaudeAttentiveProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return within(await screen.findByRole("dialog", { name: "Resultados" }));
}
const png = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
const sentJobs = () =>
  server.requests.filter((sent) => sent.method === "PUT" && sent.path.includes("/production/jobs/"));

it("asks for the capture first and sends every image in one request to Claude", async () => {
  let uploads = 0;
  routes[`POST ${path}/captures`] = () => ok({ id: String(uploads++).repeat(32) });
  const dialog = await openResults();
  const zone = await dialog.findByLabelText(/Subí una captura de las estadísticas/);
  const views = dialog.getByLabelText("Reproducciones");
  expect(
    zone.compareDocumentPosition(views) & Node.DOCUMENT_POSITION_FOLLOWING,
    `ERROR: el formulario apareció antes que la captura. ${guide}`,
  ).toBeTruthy();
  await userEvent.upload(zone, [png("uno.png"), png("dos.png")]);
  await waitFor(() => expect(sentJobs(), `ERROR: no salió el pedido. ${guide}`).toHaveLength(1));
  expect(sentJobs()[0]!.json).toMatchObject({
    projectId: "video:" + VID,
    kind: "results",
    mode: "auto",
    resources: ["video:" + VID],
    captures: ["0".repeat(32), "1".repeat(32)],
  });
});

it("retries with the same request and without uploading the captures again", async () => {
  let uploads = 0;
  routes[`POST ${path}/captures`] = () => ok({ id: String(uploads++).repeat(32) });
  const dialog = await openResults();
  await userEvent.upload(await dialog.findByLabelText(/Subí una captura/), png("uno.png"));
  await userEvent.click(await dialog.findByRole("button", { name: "Probar de nuevo" }));
  await waitFor(() => expect(sentJobs()).toHaveLength(2));
  expect(sentJobs()[1]!.path, `ERROR: el reintento puede duplicar el pedido. ${guide}`).toBe(sentJobs()[0]!.path);
  expect(uploads, `ERROR: el reintento volvió a subir la captura. ${guide}`).toBe(1);
});

it("shows how the reading goes and still lets the person type the numbers", async () => {
  reading("queued");
  const dialog = await openResults();
  expect(await dialog.findByText("En espera")).toBeTruthy();
  expect(dialog.getByLabelText("Reproducciones"), `ERROR: quedó trabado esperando a Claude. ${guide}`).toBeTruthy();
});

it("the first measurement is typed as soon as it opens, and what was typed is not replaced by a reading", async () => {
  reading("running");
  const dialog = await openResults();
  const views = (await dialog.findByLabelText("Reproducciones")) as HTMLInputElement;
  expect(
    dialog.queryByRole("button", { name: "Cancelar" }),
    `ERROR: sobra un botón: sin medición previa no hay a dónde volver. ${guide}`,
  ).toBeNull();
  await userEvent.type(views, "900");
  reading("completed", { metrics: { views: 1200 } });
  await waitFor(() => expect(dialog.queryByText("En marcha")).toBeNull(), { timeout: 9000 });
  expect(
    (dialog.getByLabelText("Reproducciones") as HTMLInputElement).value,
    `ERROR: la lectura pisó lo que escribió la persona. ${guide}`,
  ).toBe("900");
}, 15_000);

it("shows only what Claude read, next to the capture, and saves what the person confirms", async () => {
  reading("completed", { metrics: { views: 1200, likes: 84 } });
  let history: unknown[] = [];
  routes["GET " + path] = () => ok({ history, comparable: [] });
  routes["PUT " + path] = (request) => {
    const entry = { ...(request.json as object), revision: 1, savedAt: "2026-12-21T11:00:00.000Z" };
    history = [entry];
    return ok(entry);
  };
  const dialog = await openResults();
  const views = (await dialog.findByLabelText("Reproducciones")) as HTMLInputElement;
  expect(views.value, `ERROR: no aparece lo que leyó Claude. ${guide}`).toBe("1200");
  expect(dialog.getByRole("img", { name: /Captura/ }).getAttribute("src")).toContain(`${path}/captures/${CAPTURE}`);
  const likes = dialog.getByLabelText("Me gusta");
  await userEvent.clear(likes);
  await userEvent.type(likes, "90");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  expect(await dialog.findByText("Resultados guardados. El video ya cuenta como publicado.")).toBeTruthy();
  expect(server.requests.find((sent) => sent.method === "PUT")!.json, `ERROR: se guardó otra cosa. ${guide}`).toEqual({
    revision: 0,
    values: { views: 1200, likes: 90, capturedAt: "2026-12-21", source: "capture" },
    job: JOB,
  });
  expect(dialog.queryByLabelText("Reproducciones"), `ERROR: volvió a pedir la confirmación. ${guide}`).toBeNull();
});

it.each([
  ["the same day", { capturedAt: "2026-12-21" }, "3"],
  ["another day", { capturedAt: "2026-12-19" }, ""],
  ["a day nobody wrote, saved that same day", {}, ""],
])("keeps the numbers the capture does not show only if they were read on %s", async (_day, known, inquiries) => {
  reading("completed", { metrics: { views: 1500 } });
  const values = { ...known, views: 1200, inquiries: 3, platform: "tiktok", account: "cuenta de ejemplo" };
  const savedAt = "2026-12-21T09:00:00.000Z";
  routes["GET " + path] = ok({ history: [{ revision: 1, savedAt, values }], comparable: [] });
  const dialog = await openResults();
  const read = async (label: string) => ((await dialog.findByLabelText(label)) as HTMLInputElement).value;
  expect(await read("Reproducciones")).toBe("1500");
  expect([await read("Red"), await read("Cuenta")]).toEqual(["tiktok", "cuenta de ejemplo"]);
  expect(await read("Consultas"), `ERROR: un número viejo pasó por uno de hoy, o se perdió. ${guide}`).toBe(inquiries);
});

it("another measurement starts from the publication, and says why a number is missing", async () => {
  const known = {
    platform: "instagram",
    account: "cuenta de ejemplo",
    publishedAt: "2026-12-01",
    capturedAt: "2026-12-04",
    source: "typed",
    views: 900,
    reach: 0,
    unavailable: { shares: "noAccess" },
  };
  const entry = { revision: 1, savedAt: "2026-12-04T11:00:00.000Z", values: known };
  routes["GET " + path] = ok({ history: [entry], comparable: [] });
  routes["PUT " + path] = (request) =>
    ok({ ...(request.json as object), revision: 2, savedAt: "2026-12-29T11:00:00.000Z" });
  const dialog = await openResults();
  const cells = async () =>
    within(await dialog.findByRole("table"))
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);
  expect(await cells(), `ERROR: se confundió cero con un dato que falta. ${guide}`).toEqual([
    "Alcance y atención",
    "Reproducciones900",
    "Cuentas alcanzadas0",
    "Interacción",
    "CompartidosSin permiso para verlo",
  ]);
  expect(dialog.getByText("Instagram · cuenta de ejemplo · 3 días publicado")).toBeTruthy();
  await userEvent.click(dialog.getByRole("button", { name: "Cargar otra medición" }));
  const views = (await dialog.findByLabelText("Reproducciones")) as HTMLInputElement;
  expect(views.value, `ERROR: arrastró un número de otra fecha. ${guide}`).toBe("");
  await userEvent.type(views, "1500");
  await userEvent.click(dialog.getByRole("button", { name: "Más campos" }));
  await userEvent.selectOptions(dialog.getByLabelText("¿La red no te muestra alguno?"), "Cuentas alcanzadas");
  await userEvent.selectOptions(dialog.getByRole("combobox", { name: "Cuentas alcanzadas" }), "Muy pocos datos");
  await userEvent.type(dialog.getByLabelText("CTR (%)"), "2");
  await userEvent.selectOptions(dialog.getByLabelText("Sobre qué se calcula CTR (%)"), "Sobre impresiones");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText("Resultados guardados. El video ya cuenta como publicado.");
  const sent = server.requests.find(({ method }) => method === "PUT")!.json as { values: { capturedAt: string } };
  expect(sent, `ERROR: la medición nueva perdió su significado. ${guide}`).toEqual({
    revision: 1,
    values: {
      platform: "instagram",
      account: "cuenta de ejemplo",
      publishedAt: "2026-12-01",
      capturedAt: sent.values.capturedAt,
      source: "typed",
      views: 1500,
      ctr: 2,
      bases: { ctr: "impressions" },
      unavailable: { reach: "smallSample" },
    },
  });
  expect(sent.values.capturedAt > "2026-12-04").toBe(true);
}, 15_000);

it("shows the other measurement when someone saved while Claude's numbers were waiting untouched", async () => {
  reading("completed", { metrics: { views: 1200 } });
  const other = { revision: 1, savedAt: "2026-12-21T11:00:00.000Z", values: { views: 900 } };
  routes["PUT " + path] = () => {
    routes["GET " + path] = ok({ history: [other], comparable: [] });
    return { status: 409, body: { error: "Otra persona guardó antes." } };
  };
  const dialog = await openResults();
  await dialog.findByLabelText("Reproducciones");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  expect(
    await dialog.findByRole("button", { name: "Usar mi versión" }),
    `ERROR: la lectura de Claude puede pisar otra medición sin avisar. ${guide}`,
  ).toBeTruthy();
});

it("offers another capture when the reading failed or was cancelled", async () => {
  reading("failed", { message: "La captura no se lee." });
  const dialog = await openResults();
  expect(await dialog.findByText("La captura no se lee.")).toBeTruthy();
  expect(dialog.getByLabelText(/Subí una captura/), `ERROR: no hay cómo seguir. ${guide}`).toBeTruthy();
});

const PUBLICATION = {
  platform: "instagram",
  account: "cuenta de ejemplo",
  publication: "https://example.com/reel/1",
  publishedAt: "2026-12-01",
};
const measured = (values: object, extra: object = {}) => ({
  revision: 1,
  savedAt: "2026-12-04T11:00:00.000Z",
  values: { ...PUBLICATION, capturedAt: "2026-12-04", source: "capture", views: 900, ...values },
  ...extra,
});
const sentResult = () =>
  server.requests.find(({ method, path: sent }) => method === "PUT" && sent === path)!.json as {
    values: Record<string, unknown>;
    corrects?: number;
  };

it("another network does not take the link nor the dates of the last one, and going back brings them again", async () => {
  routes["GET " + path] = ok({ history: [measured({})], comparable: [] });
  routes["PUT " + path] = (request) =>
    ok({ ...(request.json as object), revision: 2, savedAt: "2026-12-29T11:00:00.000Z" });
  const dialog = await openResults();
  await userEvent.click(await dialog.findByRole("button", { name: "Cargar otra medición" }));
  const field = (label: string) => dialog.getByLabelText(label) as HTMLInputElement;
  const publication = () => ["Cuenta", "Enlace o identificador", "Publicado el"].map((label) => field(label).value);
  const known = [PUBLICATION.account, PUBLICATION.publication, PUBLICATION.publishedAt];
  const network = await dialog.findByLabelText("Red");
  await userEvent.selectOptions(network, "TikTok");
  expect(publication(), `ERROR: quedaron datos de otra publicación. ${guide}`).toEqual(["", "", ""]);
  expect(dialog.getByText(/Es otra publicación/)).toBeTruthy();
  await userEvent.selectOptions(network, "Instagram");
  expect(publication(), `ERROR: se perdió la publicación al volver. ${guide}`).toEqual(known);
  expect(dialog.queryByText(/Es otra publicación/)).toBeNull();

  await userEvent.selectOptions(network, "TikTok");
  // the same name in the other network, written by the person, stays
  await userEvent.type(field("Cuenta"), PUBLICATION.account);
  await userEvent.type(field("Reproducciones"), "50");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText(/Resultados guardados/);
  expect(sentResult().values, `ERROR: se guardó con la publicación de otra red. ${guide}`).toEqual({
    platform: "tiktok",
    account: PUBLICATION.account,
    capturedAt: expect.any(String),
    source: "typed",
    views: 50,
  });
}, 15_000);

it("correcting the account keeps the link and the dates, and says which measurement it corrects", async () => {
  routes["GET " + path] = ok({ history: [measured({})], comparable: [] });
  routes["PUT " + path] = (request) =>
    ok({ ...(request.json as object), revision: 2, savedAt: "2026-12-29T11:00:00.000Z" });
  const dialog = await openResults();
  await userEvent.click(await dialog.findByRole("button", { name: "Corregir la última" }));
  await userEvent.type(await dialog.findByLabelText("Cuenta"), " bis");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText(/Resultados guardados/);
  expect(sentResult(), `ERROR: corregir la cuenta perdió la publicación. ${guide}`).toMatchObject({
    corrects: 1,
    values: { ...PUBLICATION, account: PUBLICATION.account + " bis", capturedAt: "2026-12-04" },
  });
}, 15_000);

it("a capture already confirmed keeps its day when it is sent again", async () => {
  reading("completed", { metrics: { views: 900 } });
  routes["GET " + path] = ok({ history: [measured({}, { captures: [CAPTURE] })], comparable: [] });
  routes["PUT " + path] = (request) => ok({ ...measured({}), ...(request.json as object), revision: 1 });
  const dialog = await openResults();
  const cuts = ["scripts", "cuts", "20261229-100000"];
  cache.setQueryData(cuts, []);
  expect(await dialog.findByText(/Ya habías cargado esta captura/)).toBeTruthy();
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText(/Resultados guardados/);
  // the script says there whether what was expected came before the numbers
  expect(cache.getQueryState(cuts)?.isInvalidated).toBe(true);
  expect(sentResult(), `ERROR: la misma captura quedó con otra fecha. ${guide}`).toMatchObject({
    corrects: 1,
    values: { capturedAt: "2026-12-04", views: 900 },
  });
});

it("a capture sent again completes its own measurement, not a later one", async () => {
  reading("completed", { metrics: { views: 900 } });
  const later = { ...measured({ capturedAt: "2026-12-20", likes: 77 }), revision: 2 };
  const own = measured({ saves: 5 }, { captures: [CAPTURE] });
  routes["GET " + path] = ok({ history: [later, own], comparable: [] });
  routes["PUT " + path] = (request) => ok({ ...measured({}), ...(request.json as object), revision: 3 });
  const dialog = await openResults();
  await dialog.findByText(/Ya habías cargado esta captura/);
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText(/Resultados guardados/);
  const { values } = sentResult();
  expect([values.capturedAt, values.saves, values.likes], `ERROR: mezcló dos mediciones. ${guide}`).toEqual([
    "2026-12-04",
    5,
    undefined,
  ]);
});

async function editExperiment() {
  const later = { ...measured({ capturedAt: "2026-12-10", views: 1500 }), revision: 2 };
  routes["GET " + path] = ok({ history: [later, measured({})], comparable: [] });
  routes[`GET /api/evaluations/${VID}`] = ok({
    evaluation: {
      revision: 2,
      source: {},
      comparable: 5,
      otherCuts: [],
      findings: [
        {
          topic: "opening",
          result: "unfavorable",
          observation: "A los 3 s quedaba el 40 %.",
          conclusion: "El inicio perdió más gente.",
          explanations: ["la primera imagen"],
          experiment: { variable: "Solo la apertura.", control: "El resto.", signal: "Retención a los 3 s." },
          before: null,
        },
      ],
    },
    experiments: [],
  });
  const dialog = await openResults();
  await userEvent.click(await dialog.findByRole("button", { name: "Anotar esta prueba" }));
  const box = dialog.getByDisplayValue("Solo la apertura.");
  await userEvent.type(box, " Y nada más.");
  return dialog;
}

const lostExperiment =
  "ERROR: se perdió el borrador de la prueba. POR QUÉ: cambiar de medición no descarta lo escrito. " +
  "CÓMO: revisá el montaje de EvaluationSection en outcome-dialog.tsx.";

it.each(["Cargar otra medición", "Corregir la última", "Confirmar captura"])(
  "conserva el borrador al cancelar «%s»",
  async (action) => {
    const dialog = await editExperiment();
    if (action === "Confirmar captura") {
      reading("completed", { metrics: { views: 1800 } });
      await cache.invalidateQueries({ queryKey: keys.jobs });
      await dialog.findByText(/Esto leyó Claude/);
    } else {
      await userEvent.click(dialog.getByRole("button", { name: action }));
    }
    expect(dialog.queryByRole("button", { name: "Guardar prueba" }), `${lostExperiment}`).toBeNull();
    await userEvent.click(await dialog.findByRole("button", { name: "Cancelar" }));
    await dialog.findByRole("button", { name: "Cargar otra medición" });
    expect(dialog.queryByDisplayValue("Solo la apertura. Y nada más."), `${lostExperiment}`).toBeTruthy();
    expect(
      server.requests.filter(({ method }) => method !== "GET"),
      `${lostExperiment}`,
    ).toEqual([]);
  },
);

it("guarda una medición sin perder ni enviar el borrador de la prueba", async () => {
  const dialog = await editExperiment();
  const next = measured({ views: 1700 }, { revision: 3 });
  routes["PUT " + path] = () => {
    routes["GET " + path] = ok({ history: [next, measured({})], comparable: [] });
    return ok(next);
  };
  await userEvent.click(dialog.getByRole("button", { name: "Corregir la última" }));
  const views = dialog.getByLabelText("Reproducciones");
  await userEvent.clear(views);
  await userEvent.type(views, "1700");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText(/Resultados guardados/);
  expect(dialog.queryByDisplayValue("Solo la apertura. Y nada más."), `${lostExperiment}`).toBeTruthy();
  expect(
    server.requests.filter(({ method }) => method === "POST"),
    `${lostExperiment}`,
  ).toEqual([]);
});

it("what is being written about a test is still there after looking at an earlier measurement", async () => {
  const dialog = await editExperiment();
  await userEvent.selectOptions(dialog.getByLabelText("Historial"), "1");
  await userEvent.selectOptions(dialog.getByLabelText("Historial"), "2");
  expect(dialog.queryByDisplayValue("Solo la apertura. Y nada más."), `ERROR: se perdió. ${guide}`).toBeTruthy();
});

it("the comparison goes away with an earlier measurement in sight: it has the numbers of the last one", async () => {
  const later = { ...measured({ capturedAt: "2026-12-10", views: 1500 }), revision: 2 };
  routes["GET " + path] = ok({ history: [later, measured({})], comparable: [] });
  const dialog = await openResults();
  await dialog.findByRole("heading", { name: "Contra tus propios videos" });
  await userEvent.selectOptions(dialog.getByLabelText("Historial"), "1");
  expect(dialog.queryByRole("heading", { name: "Contra tus propios videos" }), `ERROR: ${guide}`).toBeNull();
  await userEvent.selectOptions(dialog.getByLabelText("Historial"), "2");
  expect(await dialog.findByRole("heading", { name: "Contra tus propios videos" })).toBeTruthy();
});

it("does not save what an empty percentage would be a part of", async () => {
  routes["GET " + path] = ok({
    history: [measured({ views: 9, conversion: 2, bases: { conversion: "clicks" } })],
    comparable: [],
  });
  routes["PUT " + path] = (request) =>
    ok({ ...(request.json as object), revision: 2, savedAt: "2026-12-29T11:00:00.000Z" });
  const dialog = await openResults();
  expect(
    await dialog.findByText("Conversión (%): como se anotó, sin comprobar de dónde vino."),
    `ERROR: un porcentaje parece atribuido a este video. ${guide}`,
  ).toBeTruthy();
  await userEvent.click(dialog.getByRole("button", { name: "Corregir la última" }));
  await userEvent.clear(await dialog.findByLabelText("Conversión (%)"));
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await waitFor(() => expect(server.requests.some(({ method }) => method === "PUT")).toBe(true));
  const { values } = server.requests.find(({ method }) => method === "PUT")!.json as { values: object };
  expect(values, `ERROR: quedó la base de un número que no está. ${guide}`).not.toHaveProperty("bases");
  expect(values).not.toHaveProperty("conversion");
});

it("tells a corrected measurement and a percentage without its base", async () => {
  const later = { ...measured({ capturedAt: "2026-12-03", ctr: 2 }), revision: 2, corrects: 1 };
  routes["GET " + path] = ok({ history: [later, measured({})], comparable: [] });
  const dialog = await openResults();
  const labels = within(await dialog.findByLabelText("Historial"))
    .getAllByRole("option")
    .map((option) => option.textContent!.includes("corregida después"));
  expect(labels, `ERROR: una corrección parece otra medición. ${guide}`).toEqual([false, true]);
  expect(dialog.getByText("2 sin base indicada")).toBeTruthy();
});

function answerWithMoments(cutSince: string | null) {
  const phrase = {
    place: "G",
    text: "¿Cuál es la última?",
    planned: { start: 0, end: 2 },
    heard: { start: 1, end: 3, whole: true, rough: false },
    risks: [],
  };
  const forecast = { id: "f2", at: "2026-12-22T09:00:00.000Z", retrospective: false, hypothesis: "Siguen." };
  routes[`GET /api/forecasts/${VID}/moments`] = ok({
    forecast: { ...forecast, script: "20261229-100000", opening: 1 },
    moments: [phrase],
    transcript: "done",
    replaced: false,
    cutSince,
    seconds: 4,
  });
}

it("does not take a corrected measurement for one of the file that came later", async () => {
  answerWithMoments("2026-12-22T09:00:00.000Z");
  const values = { retentionBySecond: [90, 80, 70, 60] };
  const first = { revision: 1, savedAt: "2026-12-21T09:00:00.000Z", values };
  const later = { revision: 2, savedAt: "2026-12-23T09:00:00.000Z", values: { ...values, views: 9 }, corrects: 1 };
  routes["GET " + path] = ok({ history: [later, first], comparable: [] });
  const dialog = await openResults();
  await userEvent.click(await dialog.findByRole("button", { name: "Frase por frase" }));
  expect(
    await dialog.findByText(/El archivo cambió después de leer estos números/),
    `ERROR: al corregir una medición, su curva pasó al corte nuevo. ${guide}`,
  ).toBeTruthy();
});

it("keeps out a measurement read before the file that is there now, whenever it was saved", async () => {
  answerWithMoments("2026-12-22T15:00:00.000Z");
  const values = { retentionBySecond: [90, 80, 70, 60], capturedAt: "2026-12-04" };
  routes["GET " + path] = ok({
    history: [{ revision: 1, savedAt: "2026-12-23T15:00:00.000Z", values }],
    comparable: [],
  });
  const dialog = await openResults();
  await userEvent.click(await dialog.findByRole("button", { name: "Frase por frase" }));
  expect(
    await dialog.findByText(/El archivo cambió después de leer estos números/),
    `ERROR: se mostró la curva de otro corte. ${guide}`,
  ).toBeTruthy();
});

const measuredAs = (revision: number, retentionBySecond: number[]) => ({
  revision,
  savedAt: `2026-12-2${revision}T15:00:00.000Z`,
  values: { retentionBySecond, capturedAt: `2026-12-2${revision}` },
});

it("shows phrase by phrase the curve of the measurement that was chosen", async () => {
  answerWithMoments(null);
  routes["GET " + path] = ok({
    history: [measuredAs(2, [90, 80, 70, 60]), measuredAs(1, [90, 50, 40, 30])],
    comparable: [],
  });
  const dialog = await openResults();
  await userEvent.click(await dialog.findByRole("button", { name: "Frase por frase" }));
  await dialog.findByText(/Bajó 20 puntos: de 90 %/);
  await userEvent.selectOptions(dialog.getByLabelText("Historial"), "1");
  expect(
    await dialog.findByText(/Bajó 50 puntos: de 90 %/),
    `ERROR: la curva es de otra medición. ${guide}`,
  ).toBeTruthy();
});

describe("the origin of what happens outside the network", () => {
  const values = {
    inquiries: 5,
    origins: { inquiries: { kind: "code", reference: "PLANILLA", count: 3 } },
  };
  const correct = async () => {
    routes["GET " + path] = ok({
      history: [{ revision: 1, savedAt: "2026-12-21T09:00:00.000Z", values }],
      comparable: [],
    });
    routes["PUT " + path] = (request) =>
      ok({ ...(request.json as object), revision: 2, savedAt: "2026-12-21T11:00:00.000Z" });
    const dialog = await openResults();
    await userEvent.click(await dialog.findByRole("button", { name: "Corregir la última" }));
    const count = await dialog.findByLabelText("Cuántas consultas tienen ese origen");
    await userEvent.clear(count);
    await userEvent.type(count, "4");
    return dialog;
  };
  const save = async (dialog: Awaited<ReturnType<typeof correct>>) => {
    await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
    await waitFor(() => expect(server.requests.some(({ method }) => method === "PUT")).toBe(true));
    return (server.requests.find(({ method }) => method === "PUT")!.json as { values: unknown }).values;
  };
  const edited = { inquiries: { kind: "code", reference: "PLANILLA", count: 4 } };

  it("stays as it was edited while the total is replaced", async () => {
    const dialog = await correct();
    const total = dialog.getByLabelText("Consultas");
    await userEvent.clear(total);
    await userEvent.type(total, "6");
    expect(await save(dialog), `ERROR: volvió el origen anterior. ${guide}`).toEqual({ inquiries: 6, origins: edited });
  });

  it("stays as it was edited when the number was marked as missing by mistake", async () => {
    const dialog = await correct();
    await userEvent.selectOptions(dialog.getByLabelText("¿La red no te muestra alguno?"), "inquiries");
    await userEvent.selectOptions(dialog.getByRole("combobox", { name: "Consultas" }), "");
    expect(await save(dialog), `ERROR: se perdió lo escrito. ${guide}`).toEqual({ inquiries: 5, origins: edited });
  });

  it("is taken off by saying that it is not known", async () => {
    const dialog = await correct();
    await userEvent.selectOptions(dialog.getByLabelText("Cómo sabés de dónde vinieron las consultas"), "");
    expect(await save(dialog), `ERROR: no se pudo quitar el origen. ${guide}`).toEqual({ inquiries: 5 });
  });

  it("is not saved without a number that it explains", async () => {
    const dialog = await correct();
    const total = dialog.getByLabelText("Consultas");
    await userEvent.clear(total);
    await userEvent.type(total, "0");
    expect(await save(dialog), `ERROR: se guardó un origen de nada. ${guide}`).toEqual({ inquiries: 0 });
  });

  it("is not saved with a number that is missing", async () => {
    const dialog = await correct();
    await userEvent.selectOptions(dialog.getByLabelText("¿La red no te muestra alguno?"), "inquiries");
    expect(await save(dialog), `ERROR: se guardó un número oculto. ${guide}`).toEqual({
      unavailable: { inquiries: "noAccess" },
    });
  });
});

it("compara la primera imagen y la hora sin asignar los comentarios desconocidos a una consigna", async () => {
  const details = {
    publishedTime: "08:30",
    firstFrame: "Tabla de precios",
    comments: 8,
    commentBreakdown: { spontaneous: 2 },
  };
  const peer = {
    ...measured({ publishedTime: "12:15", comments: 7, commentBreakdown: { prompted: 7 } }),
    vid: "f1f1f1f1f1",
    title: "Otra publicación",
  };
  routes["GET " + path] = ok({ history: [measured(details)], comparable: [peer] });
  routes["PUT " + path] = (request) =>
    ok({ ...(request.json as object), revision: 2, savedAt: "2026-12-29T11:00:00.000Z" });
  const dialog = await openResults();
  const reason = `ERROR: se mezclaron publicaciones o tipos de comentario. ${guide}`;
  const image = within(await dialog.findByRole("row", { name: /Primera imagen del video/ }));
  expect(
    image.getAllByRole("cell").map((cell) => cell.textContent),
    `${reason}`,
  ).toStrictEqual(["Tabla de precios", "Sin dato"]);
  expect(dialog.getByText("Comentarios espontáneos: 2 · 6 sin clasificar"), `${reason}`).toBeTruthy();
  expect(dialog.getByText("Respuestas a una consigna: 7"), `${reason}`).toBeTruthy();
  await userEvent.click(dialog.getByRole("button", { name: "Corregir la última" }));
  const prompted = await dialog.findByLabelText("Respuestas a una consigna");
  await userEvent.type(prompted, "7");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  expect((await dialog.findByRole("alert")).textContent, `${reason}`).toContain("superan el total");
  expect(
    server.requests.filter(({ method, path: sent }) => method === "PUT" && sent === path),
    `${reason}`,
  ).toHaveLength(0);
  await userEvent.clear(prompted);
  await userEvent.type(prompted, "0");
  await userEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
  await dialog.findByText(/Resultados guardados/);
  expect(sentResult().values, `${reason}`).toMatchObject({
    ...details,
    commentBreakdown: { spontaneous: 2, prompted: 0 },
  });
}, 15000);
