/** From what a video measured to the next test: what is proposed can be changed, and what was written is not lost. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { ApiProvider } from "../../web/src/app/api/api-context.tsx";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { EvaluationSection } from "../../web/src/app/components/outcomes/evaluation-section.tsx";
import type { Evaluations, Finding } from "../../web/src/comun/evaluations.ts";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const guide =
  "POR QUÉ: la conclusión, la duda y la prueba se leen por separado. CÓMO: revisá components/outcomes/evaluation-section.tsx.";
const VID = "a1a1a1a1a1";
const path = "/api/evaluations/" + VID;
const finding = (extra: Partial<Finding>): Finding => ({
  topic: "opening",
  result: "unfavorable",
  observation: "Al segundo 3 quedaba 45 %.",
  conclusion: "El inicio perdió más gente.",
  explanations: ["la primera imagen", "el sonido"],
  experiment: { variable: "Solo la apertura.", control: "El resto.", signal: "Retención a los 3 s." },
  before: "wrong",
  ...extra,
});
const answer: Evaluations = {
  evaluation: {
    revision: 2,
    source: {},
    prediction: null,
    scope: "Es un solo video: sirve para elegir qué probar, no para cambiar tus reglas.",
    comparable: 5,
    findings: [
      finding({}),
      finding({ topic: "reach", result: "unknown", observation: "Tuvo 9.", conclusion: "Sin comparar.", before: null }),
    ],
    otherCuts: [
      {
        vid: "b1b1b1b1b1",
        title: "Otro corte",
        changed: ["la apertura", "la duración"],
        missing: ["la primera imagen", "la hora de publicación"],
      },
    ],
  },
  experiments: [],
};

let server: FakeReloop;
let routes: FakeRoutes;
let dirty: boolean[];
let numbersAsked: number;
const loadRevision = () => 1 + ++numbersAsked;
/** The numbers of the video, on the same screen. */
function Numbers() {
  const numbers = useQuery({ queryKey: ["video", VID, "outcomes"], queryFn: loadRevision });
  return numbers.data ? (
    <EvaluationSection vid={VID} revision={numbers.data} onDirty={(value) => dirty.push(value)} />
  ) : null;
}
beforeEach(async () => {
  dirty = [];
  numbersAsked = 0;
  routes = { ["GET " + path]: { status: 200, body: answer } };
  server = await startFakeReloop(routes);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <Numbers />
      </ApiProvider>
    </QueryClientProvider>,
  );
});
afterEach(async () => {
  cleanup();
  await server.stop();
});
const sent = () => server.requests.filter(({ method }) => method === "POST");

it("shows the first finding with what else it could be, and folds the rest", async () => {
  const first = await screen.findByRole("button", { name: "Inicio · para mejorar" });
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("Al segundo 3 quedaba 45 %.")).toBeTruthy();
  expect(screen.getByText(/Faltan datos para comparar la primera imagen y la hora de publicación/)).toBeTruthy();
  expect(screen.getAllByText("También puede ser la primera imagen o el sonido.")[0]).toBeTruthy();
  expect(screen.getByText("El inicio perdió más gente.")).toBeTruthy();
  expect(screen.getByText(/antes de publicarlo no acertó/)).toBeTruthy();
  expect(screen.getByText(/no para cambiar tus reglas/), `ERROR: un caso parece una regla. ${guide}`).toBeTruthy();
  expect(
    screen.getByText(/Cambió la apertura y la duración\. Con más de un cambio no se sabe cuál influyó/),
  ).toBeTruthy();
  const second = screen.getByRole("button", { name: "Contra tus videos · sin comprobar" });
  expect(second.getAttribute("aria-expanded")).toBe("false");
  second.focus();
  await userEvent.keyboard("{Enter}");
  expect(second.getAttribute("aria-expanded"), `ERROR: el teclado no abre la conclusión. ${guide}`).toBe("true");
});

it("keeps the proposed test after changing it, once, with what it came from", async () => {
  await userEvent.click((await screen.findAllByRole("button", { name: "Anotar esta prueba" }))[0]!);
  const variable = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Qué cambiar" });
  expect(variable.value, `ERROR: hay que escribir la prueba de cero. ${guide}`).toBe("Solo la apertura.");
  await userEvent.clear(variable);
  await userEvent.click(screen.getByRole("button", { name: "Guardar prueba" }));
  expect(screen.getByRole("alert").textContent).toBe("Completá «Qué cambiar».");
  expect(sent()).toEqual([]);
  await userEvent.type(variable, "Otra primera frase.");
  expect(dirty.at(-1), `ERROR: se puede perder lo escrito sin aviso. ${guide}`).toBe(true);

  routes["POST " + path] = { status: 500, body: { error: "Falló" } };
  await userEvent.click(screen.getByRole("button", { name: "Guardar prueba" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).not.toBe(""));
  expect(variable.value, `ERROR: un error borró lo escrito. ${guide}`).toBe("Otra primera frase.");

  const { observation, conclusion, explanations, topic, result, experiment } = answer.evaluation!.findings[0]!;
  const saved = {
    observation,
    conclusion,
    explanations,
    topic,
    result,
    ...experiment,
    variable: "Otra primera frase.",
  };
  routes["POST " + path] = {
    status: 200,
    body: { ...saved, id: "e1", at: "2026-12-29T12:00:00.000Z", revision: 2, forecast: null },
  };
  await userEvent.click(screen.getByRole("button", { name: "Guardar prueba" }));
  const list = await screen.findByRole("button", { name: "Pruebas anotadas (1)" });
  expect(list.getAttribute("aria-expanded")).toBe("true");
  const item = within(screen.getByText(/^Salió de esto: Al segundo 3/).closest("li")!);
  expect(item.getByText("Otra primera frase.")).toBeTruthy();
  expect(JSON.parse(sent().at(-1)!.body as string)).toMatchObject({
    revision: 2,
    topic: "opening",
    variable: "Otra primera frase.",
  });
  expect(dirty.at(-1)).toBe(false);
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("asks for the numbers again when there are newer ones, and keeps what was written", async () => {
  await userEvent.click((await screen.findAllByRole("button", { name: "Anotar esta prueba" }))[0]!);
  const variable = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Qué cambiar" });
  await userEvent.type(variable, " Y nada más.");
  routes["POST " + path] = { status: 409, body: { error: "Los números cambiaron." } };
  const newer = finding({ observation: "Al segundo 3 quedaba 49 %." });
  routes["GET " + path] = {
    status: 200,
    body: {
      ...answer,
      evaluation: { ...answer.evaluation!, revision: 3, findings: [answer.evaluation!.findings[1]!, newer] },
    },
  };
  expect(numbersAsked).toBe(1);
  await userEvent.click(screen.getByRole("button", { name: "Guardar prueba" }));
  await screen.findByText("Al segundo 3 quedaba 49 %.");
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Qué cambiar" }).value).toBe(
    "Solo la apertura. Y nada más.",
  );
  expect(screen.getByRole("alert").textContent).toBe("Los números cambiaron.");
  await waitFor(() => expect(numbersAsked, `ERROR: siguen a la vista los números viejos. ${guide}`).toBe(2));
  expect(dirty.at(-1)).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Guardar prueba" }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(JSON.parse(sent()[1]!.body as string)).toMatchObject({
    revision: 3,
    topic: "opening",
    variable: "Solo la apertura. Y nada más.",
  });
});

const variableInput = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Qué cambiar" });
const submitButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Guardar prueba" });

it("keeps the draft through a failed reload and prevents submitting a topic that disappeared", async () => {
  await userEvent.click((await screen.findAllByRole("button", { name: "Anotar esta prueba" }))[0]!);
  await userEvent.clear(variableInput());
  await userEvent.type(variableInput(), "Mantener la primera frase.");
  routes["POST " + path] = { status: 409, body: { error: "Los números cambiaron." } };
  routes["GET " + path] = { status: 500, body: { error: "Falló" } };

  await userEvent.click(submitButton());
  await screen.findByText("No pude evaluar este video.");
  expect(variableInput().value).toBe("Mantener la primera frase.");
  expect(submitButton().disabled).toBe(true);

  routes["GET " + path] = {
    status: 200,
    body: {
      ...answer,
      evaluation: { ...answer.evaluation!, revision: 3, findings: [answer.evaluation!.findings[1]!] },
    },
  };
  await userEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));
  await screen.findByText(/Esta conclusión ya no aparece/);
  expect(variableInput().value).toBe("Mantener la primera frase.");
  expect(submitButton().disabled).toBe(true);
  expect(sent()).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(dirty.at(-1)).toBe(false);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByText("Los números cambiaron.")).toBeNull();
});

it("a failed reading can be asked again", async () => {
  cleanup();
  routes["GET " + path] = { status: 500, body: { error: "Falló" } };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <EvaluationSection vid={VID} revision={2} onDirty={() => {}} />
      </ApiProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("No pude evaluar este video.");
  routes["GET " + path] = { status: 200, body: answer };
  await userEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));
  expect(
    await screen.findByRole("button", { name: "Inicio · para mejorar" }),
    `ERROR: no se puede volver a pedir. ${guide}`,
  ).toBeTruthy();
});
