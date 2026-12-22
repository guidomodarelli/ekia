// @vitest-environment node
/** Real touches against the local app, with no access to the user's library. */
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { launchChromium, startDevApp, type DevApp } from "./real-browser.ts";

vi.setConfig({ testTimeout: 60_000 });
let app: DevApp;
let browser: Browser;

beforeAll(async () => {
  app = await startDevApp();
  browser = await launchChromium();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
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
    await page.goto(app.url + "/lite/proyectos");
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
      "ERROR: El control no recibe el toque. POR QUÉ: queda una zona invisible sobre su borde. CÓMO: comprobá el área interactiva de Claude atento en Lite.",
    ).toStrictEqual({ overlaps: true, receivesTap: true });
  } finally {
    await page.close();
  }
});
