// @vitest-environment node
/** Real touches against the local app, with no access to the user's library. */
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { launchChromium, startApp, type TestApp } from "./real-browser.ts";

vi.setConfig({ testTimeout: 60_000 });
let app: TestApp;
let browser: Browser;

beforeAll(async () => {
  app = await startApp();
  browser = await launchChromium();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

const mobileMessage =
  "ERROR: El celular no puede crear contenido. POR QUÉ: Por HTTP no se ofrece randomUUID. CÓMO: Usá el generador de identificadores compartido y verificá que el servidor los acepte.";

/** Serve the real app at an ordinary HTTP origin, as the phone door does on the home network. */
async function phonePage() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  const origin = "http://reloop.test";
  await page.route(origin + "/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const response = await route.fetch({
      url: app.url + url.pathname + url.search,
      headers: { ...request.headers(), origin: app.url },
    });
    await route.fulfill({ response });
  });
  return { page, failures, origin };
}

it("crea una historia por HTTP desde el teléfono", async ({ onTestFinished }) => {
  const { page, failures, origin } = await phonePage();
  onTestFinished(() => page.close());
  await page.goto(origin + "/stories");
  expect(await page.evaluate(() => window.isSecureContext), `${mobileMessage}`).toBe(false);
  await page.getByRole("button", { name: /Nueva historia/ }).click();
  await page.getByRole("textbox", { name: "Título de la historia" }).waitFor({ timeout: 6000 });
  const stories = (await (await page.request.get(app.url + "/api/stories")).json()).stories;
  expect(stories[0]?.frames[0]?.id, `${mobileMessage}`).toMatch(/^[a-f0-9]{12}$/);
  expect(failures, `${mobileMessage}`).toEqual([]);
});

it("agrega un episodio por HTTP desde el teléfono", async ({ onTestFinished }) => {
  const { page, failures, origin } = await phonePage();
  onTestFinished(() => page.close());
  const seed = await page.request.post(app.url + "/api/series", {
    data: { title: "Consultas", episodes: [{ topic: "La primera consulta" }] },
  });
  expect(seed.status(), `${mobileMessage}`).toBe(200);
  await page.goto(origin + "/series");
  expect(await page.evaluate(() => window.isSecureContext), `${mobileMessage}`).toBe(false);
  const next = page.getByRole("textbox", { name: "Tema del próximo episodio" });
  await next.fill("Una segunda consulta");
  await next.press("Enter");
  await expect
    .poll(
      async () => {
        const series = (await (await page.request.get(app.url + "/api/series")).json()).series;
        return series[0]?.episodes[1]?.id;
      },
      { message: mobileMessage, timeout: 5000 },
    )
    .toMatch(/^[a-f0-9]{12}$/);
  expect(failures, `${mobileMessage}`).toEqual([]);
});

it("lets a touch reach the right edge of the search when the floating switch moves out of the way", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 720 }, hasTouch: true });
  try {
    const idea = await page.request.post(app.url + "/api/ideas", {
      data: { title: "Una entrevista extensa abierta desde el celular" },
    });
    expect(
      idea.ok(),
      "ERROR: No se creó la idea de prueba. POR QUÉ: Hace falta una pieza real para medir el área táctil del control. CÓMO: Revisá el POST a /api/ideas de tests/layout/production.test.ts.",
    ).toBe(true);
    await page.goto(app.url + "/proyectos");
    const search = page.getByRole("searchbox", { name: "Buscar piezas" });
    await search.waitFor();
    const bar = page.locator("#reloop-atento .fa-barra");
    await bar.waitFor({ state: "attached" });
    // Align the tap with the light's corner, independently of the fonts and the preceding copy.
    const height = await search.evaluate((field) => {
      const box = field.getBoundingClientRect();
      const light = document.querySelector("#reloop-atento .fa-barra")!.getBoundingClientRect();
      return Math.round(box.top + box.height / 2 + window.innerHeight - light.bottom + light.height / 2);
    });
    await page.setViewportSize({ width: 320, height });
    await bar.waitFor({ state: "hidden", timeout: 5000 });
    const point = await search.evaluate((field) => {
      const box = field.getBoundingClientRect();
      const light = document.querySelector("#reloop-atento .fa-barra")!.getBoundingClientRect();
      const x = box.right - 12;
      const y = box.top + box.height / 2;
      return {
        overlaps: x >= light.left && x <= light.right && y >= light.top && y <= light.bottom,
        receivesTap: document.elementFromPoint(x, y) === field,
      };
    });
    expect(
      point,
      "ERROR: El control no recibe el toque. POR QUÉ: queda una zona invisible sobre su borde. CÓMO: comprobá el área interactiva de Faro en el celular.",
    ).toStrictEqual({ overlaps: true, receivesTap: true });
  } finally {
    await page.close();
  }
});
