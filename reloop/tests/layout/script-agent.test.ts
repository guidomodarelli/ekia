// @vitest-environment node
import { chromium, type Page } from "playwright-core";
import { expect, it } from "vitest";
import { startApp } from "./real-browser.ts";

const issue =
  "ERROR: WebMCP alteró el guion fuera de la revisión. POR QUÉ: El agente solo puede sugerir una frase del guion abierto. CÓMO: Verificá el contexto del documento, la versión, la decisión humana y el guardado.";
interface TestingContext {
  getTools(): Promise<{ name: string }[]>;
  executeTool(tool: { name: string }, args: Record<string, unknown>): Promise<string>;
}
async function runTool(page: Page, toolName: string, parameters: Record<string, unknown> = {}) {
  return page.evaluate(
    async ({ name, args }) => {
      const manager = (document as Document & { modelContext: TestingContext }).modelContext;
      const tool = (await manager.getTools()).find((entry) => entry.name === name);
      if (!tool) throw new Error("La página no registró " + name);
      const result = JSON.parse(await manager.executeTool(tool, args));
      return JSON.parse(result.content[0].text);
    },
    { name: toolName, args: parameters },
  );
}

it("WebMCP propone sobre la versión abierta. Solo la persona puede guardar la frase", async ({ onTestFinished }) => {
  const app = await startApp();
  onTestFinished(() => app.stop());
  const browser = await chromium.launch({
    args: ["--enable-blink-features=WebMCP,WebMCPTesting", "--enable-features=WebMCPTesting"],
  });
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const id = "20261226-222310";
  const resource = app.url + "/api/preproduction/scripts/" + id;
  const answer = await page.request.put(resource, {
    data: {
      titulo: "Una apertura concreta",
      estado: "en revisión",
      ganchos: [{ dice: "¿Cuántas consultas?" }],
      variantes: [{ dice: "Otro comienzo" }],
      partes: [{ texto: "Este es el dato.", pantalla: "Material privado." }],
      cierre: "¿Te pasó?",
      cierres_extra: ["¿Qué harías?"],
      cierres_extra_tomas: [[{ plano: "medio" }]],
    },
  });
  expect(answer.status(), `${issue}`).toBe(200);
  const original = await answer.json();
  await page.goto(app.url + "/preproduction#/g/" + id);
  const body = page.getByRole("textbox", { name: "Línea 1", exact: true });
  await page.getByRole("textbox", { name: "Gancho", exact: true }).waitFor();
  const tools = () =>
    page.evaluate(async () =>
      (await (document as Document & { modelContext: TestingContext }).modelContext.getTools())
        .map((tool) => tool.name)
        .sort(),
    );
  await expect.poll(tools, { message: issue }).toStrictEqual(["leer_guion_abierto", "proponer_cambio_de_frase"]);
  const schema = await page.evaluate(async () => {
    const manager = (document as Document & { modelContext: TestingContext }).modelContext;
    const proposal = (await manager.getTools()).find((tool) => tool.name === "proponer_cambio_de_frase");
    return (proposal as { inputSchema?: unknown } | undefined)?.inputSchema;
  });
  expect(schema, `${issue}`).toMatchObject({ properties: { version: { type: "number" } } });
  const snapshot = await runTool(page, "leer_guion_abierto");
  expect(snapshot, `${issue}`).toMatchObject({
    guion: id,
    version: original.editado,
    frases: [
      { id: "hook-1" },
      { id: "hook-2" },
      { id: "body-1", texto: "Este es el dato." },
      { id: "closing" },
      { id: "closing-2" },
    ],
  });
  expect(JSON.stringify(snapshot), `${issue}`).not.toContain("Material privado.");
  const suggestion = {
    guion: id,
    version: original.editado,
    frase: "body-1",
    original: "Este es el dato.",
    propuesta: "Una consulta llegó por el reel.",
    motivo: "Nombrá el resultado.",
  };
  const suggest = (patch: Record<string, unknown> = {}) =>
    runTool(page, "proponer_cambio_de_frase", { ...suggestion, ...patch });
  for (const patch of [
    { guion: "otro" },
    { version: 1 },
    { original: "Frase ajena" },
    { frase: "body-22" },
    { propuesta: "<em>Otra frase</em>" },
  ]) {
    expect((await suggest(patch)).ok, `${issue}`).toBe(false);
  }
  expect((await suggest()).ok, `${issue}`).toBe(true);
  const panel = page.getByRole("region", { name: "Propuestas del agente" });
  await panel.waitFor();
  expect(await panel.innerText(), `${issue}`).toContain(suggestion.propuesta);
  expect(await panel.innerText(), `${issue}`).toContain(suggestion.original);
  const stored = async () => (await page.request.get(resource)).json();
  expect(await stored(), `${issue}`).toStrictEqual(original);
  await panel.getByRole("button", { name: "Descartar" }).click();
  expect(await stored(), `${issue}`).toStrictEqual(original);
  await suggest();
  const closing = { frase: "closing-2", original: "¿Qué harías?", propuesta: "¿Viste ?a=1&copy=2?" };
  expect((await suggest(closing)).ok, `${issue}`).toBe(true);
  await panel.getByRole("button", { name: "Aceptar cambio" }).dblclick({ delay: 60 });
  await expect
    .poll(stored, { message: issue })
    .toMatchObject({ estado: "en revisión", partes: [{ texto: suggestion.propuesta, pantalla: "Material privado." }] });
  await expect.poll(() => body.innerText(), { message: issue }).toBe(suggestion.propuesta);
  expect((await suggest()).ok, `${issue}`).toBe(false);
  const accept = panel.getByRole("button", { name: "Aceptar cambio" });
  await expect.poll(() => accept.isEnabled(), { message: issue }).toBe(true);
  expect((await stored()).cierres_extra, `${issue}`).toEqual([closing.original]);
  const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
  await hook.fill("Una consulta concreta");
  await hook.blur();
  await expect.poll(stored, { message: issue }).toMatchObject({ ganchos: [{ dice: "Una consulta concreta" }] });
  await expect.poll(() => accept.isDisabled(), { message: issue }).toBe(true);
  expect((await stored()).cierres_extra, `${issue}`).toEqual([closing.original]);
  const again = await runTool(page, "leer_guion_abierto");
  expect((await suggest({ ...closing, version: again.version })).ok, `${issue}`).toBe(true);
  await accept.click();
  await panel.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Otro cierre", exact: true }).click();
  expect(await page.getByText(closing.propuesta, { exact: true }).count(), `${issue}`).toBe(1);
  expect((await stored()).cierres_extra_tomas, `${issue}`).toStrictEqual([[{ plano: "medio" }]]);
  const accepted = await stored();
  for (const invalid of [
    { replaceExtraClosing: { index: 1, text: "Fuera de rango" } },
    { replaceExtraClosing: { index: 0, text: " " } },
    { replaceExtraClosing: { index: 0, text: "Un cierre" }, cierre: "Otro cambio" },
  ]) {
    const rejected = await page.request.post(resource, { data: { editado_base: accepted.editado, ...invalid } });
    expect(rejected.status(), `${issue}`).toBe(400);
  }
  expect(await stored(), `${issue}`).toStrictEqual(accepted);
  await page.evaluate(() => {
    location.hash = "#/all";
  });
  await expect.poll(tools, { message: issue }).toStrictEqual([]);
  expect(errors, `${issue}`).toEqual([]);
}, 180000);

it("resuelve el gancho por su posición guardada y respeta los textos locales que no se guardaron", async ({
  onTestFinished,
}) => {
  const app = await startApp();
  onTestFinished(() => app.stop());
  const browser = await chromium.launch({
    args: ["--enable-blink-features=WebMCP,WebMCPTesting", "--enable-features=WebMCPTesting"],
  });
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const id = "20261226-222311";
  const resource = app.url + "/api/preproduction/scripts/" + id;
  const answer = await page.request.put(resource, {
    data: {
      titulo: "Tres placas",
      forma: "texto_corto",
      estado: "en revisión",
      ganchos: [{ dice: "Primera" }],
      variantes: [{ dice: "Segunda" }, { dice: "Tercera" }],
      partes: [{ texto: "Un dato." }],
    },
  });
  expect(answer.status(), `${issue}`).toBe(200);
  await page.goto(app.url + "/preproduction#/g/" + id);
  const panel = page.getByRole("region", { name: "Propuestas del agente" });
  const accept = panel.getByRole("button", { name: "Aceptar cambio" });
  const second = page.getByRole("textbox", { name: "Gancho 2", exact: true });
  const third = page.getByRole("textbox", { name: "Gancho 3", exact: true });
  const stored = async () => (await page.request.get(resource)).json();
  const suggest = async (frase: string, original: string, propuesta: string) => {
    const { version } = await runTool(page, "leer_guion_abierto");
    const response = await runTool(page, "proponer_cambio_de_frase", {
      guion: id,
      version,
      frase,
      original,
      propuesta,
      motivo: "Una referencia concreta. ".repeat(46),
    });
    expect(response.ok, `${issue}`).toBe(true);
    await panel.waitFor();
  };
  await page.getByRole("button", { name: "Otros 2 ganchos", exact: true }).click();
  const longText = "Prueba de edición. ".repeat(57).trim();
  await suggest("hook-2", "Segunda", longText);
  expect.soft((await panel.boundingBox())!.height, `${issue}`).toBeLessThan(420);
  await accept.click();
  const problem = panel.getByRole("alert");
  await problem.waitFor();
  expect.soft(await problem.innerText(), `${issue}`).toMatch(/hasta 15/);
  await panel.getByRole("button", { name: "Descartar" }).click();
  await suggest("hook-2", "Segunda", "Otra apertura");
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes: number[] = [];
  await page.route(resource, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    writes.push(response.status());
    await delay;
    await route.fulfill({ response });
  });
  try {
    await third.fill(longText);
    await third.blur();
    await expect.poll(() => writes.length, { message: issue }).toBe(1);
    expect.soft((await runTool(page, "leer_guion_abierto")).ok, `${issue}`).toBe(false);
    if (await accept.isEnabled()) await accept.click();
  } finally {
    release();
  }
  await page
    .getByText(/Lo que escribiste sigue acá sin guardar/)
    .first()
    .waitFor();
  await page.unroute(resource);
  expect(await third.innerText(), `${issue}`).toBe(longText);
  expect((await stored()).variantes[0].dice, `${issue}`).toBe("Segunda");
  await third.fill("Tercera corregida");
  await third.blur();
  await expect.poll(async () => (await stored()).variantes[1].dice, { message: issue }).toBe("Tercera corregida");
  await second.fill("");
  const emptyHook = page.getByRole("textbox", { name: "Gancho vacío", exact: true });
  await emptyHook.blur();
  await expect.poll(async () => (await stored()).variantes.length, { message: issue }).toBe(1);
  await expect
    .poll(async () => (await runTool(page, "leer_guion_abierto")).version, { message: issue })
    .toBe((await stored()).editado);
  await suggest("hook-2", "Tercera corregida", "La apertura nueva");
  let confirm!: () => void;
  const awaitingConfirmation = new Promise<void>((resolve) => {
    confirm = resolve;
  });
  let reportArrival!: () => void;
  const arrived = new Promise<void>((resolve) => {
    reportArrival = resolve;
  });
  await page.route(
    resource,
    async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      reportArrival();
      await awaitingConfirmation;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const manual = "Este texto se terminó de ingresar después del envío.";
  const line = page.locator('[role="textbox"][aria-label="Línea 1"]');
  try {
    await accept.click();
    await arrived;
    // The editor blocks new keystrokes. A late input already in progress must not become the saved baseline either.
    await line.evaluate((element, text) => {
      element.textContent = text;
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }, manual);
  } finally {
    confirm();
  }
  await panel.waitFor({ state: "detached" });
  expect((await emptyHook.innerText()).trim(), `${issue}`).toBe("");
  expect(await second.innerText(), `${issue}`).toBe("La apertura nueva");
  expect(
    (await stored()).variantes.map((hook: { dice: string }) => hook.dice),
    `${issue}`,
  ).toEqual(["La apertura nueva"]);
  await expect.poll(async () => (await stored()).partes[0].texto, { message: issue, timeout: 5000 }).toBe(manual);
  await page.reload();
  await line.waitFor();
  expect(await line.innerText(), `${issue}`).toBe(manual);
}, 180000);
