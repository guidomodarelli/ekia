// @vitest-environment node
import { chromium } from "playwright-core";
import { expect, it } from "vitest";
import { startApp } from "./real-browser.ts";

const issue =
  "ERROR: Cambiar de asistente desplaza el panel o quita el foco. POR QUÉ: El selector y el interruptor ya confirman la elección. CÓMO: Verificá el guardado pendiente y el confirmado en attentive-dock/view.ts.";

it("elegir el asistente con teclado conserva la posición, el contraste y el foco, sin carteles de éxito", async ({
  onTestFinished,
}) => {
  const app = await startApp();
  onTestFinished(() => app.stop());
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const url = app.url + "/api/watch";
  // El servidor procesa el pedido real. Retenemos la respuesta para observar el estado durante el viaje de vuelta.
  await page.request.get(url + "/listen?since=0&claude=ready&codex=ready");
  await page.goto(app.url + "/preproduction#/all");
  const bar = page.locator("[data-atento-barra]");
  const panel = page.getByRole("region", { name: "Faro", exact: true });
  await page.locator("[data-atento-abrir]").click();
  const codex = panel.getByRole("radio", { name: "ChatGPT (Codex)" });
  await codex.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const placement = async () => ({
    panel: await panel.boundingBox(),
    bar: await bar.boundingBox(),
    labels: await panel
      .locator("label span")
      .evaluateAll((spans) => spans.map((label) => getComputedStyle(label).opacity)),
    toggle: await bar.getByRole("switch").evaluate((control) => getComputedStyle(control).opacity),
  });
  await codex.focus();
  const before = await placement();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route(url, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    writes++;
    const answer = await route.fetch();
    await pending;
    await route.fulfill({ response: answer });
  });
  const saved = page.waitForResponse((response) => response.url() === url && response.request().method() === "PUT");
  try {
    await page.keyboard.press("Space");
    await expect.poll(() => writes, { message: issue }).toBe(1);
    expect(await placement(), `${issue}`).toStrictEqual(before);
    expect(await codex.evaluate((choice) => choice === document.activeElement), `${issue}`).toBe(true);
    expect(await codex.isChecked(), `${issue}`).toBe(true);
    await panel
      .getByRole("radio", { name: "Claude", exact: true })
      .evaluate((radio) => (radio as HTMLInputElement).click());
    expect(await codex.isChecked(), `${issue}`).toBe(true);
  } finally {
    release();
  }
  await (await saved).finished();
  await expect.poll(() => codex.isEnabled(), { message: issue }).toBe(true);
  expect(await placement(), `${issue}`).toStrictEqual(before);
  expect(writes, `${issue}`).toBe(1);
  await page.locator("[data-atento-abrir]").click();
  const control = bar.getByRole("switch");
  await control.click();
  await expect.poll(() => control.getAttribute("aria-checked"), { message: issue }).toBe("true");
  await expect.poll(() => control.isEnabled(), { message: issue }).toBe(true);
  expect(await page.locator("#reloop-atento [role=status]").isVisible(), `${issue}`).toBe(false);
}, 180000);
