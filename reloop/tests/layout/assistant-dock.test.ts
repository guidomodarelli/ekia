// @vitest-environment node
import type { Browser } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchChromium, startApp, type TestApp } from "./real-browser.ts";

let app: TestApp;
let browser: Browser;

// Compile once outside the interaction timeout. Each case gets its own browser context and clock.
beforeAll(async () => {
  app = await startApp();
  browser = await launchChromium();
});

afterAll(async () => {
  try {
    await browser?.close();
  } finally {
    await app?.stop();
  }
});

const issue =
  "ERROR: Cambiar de asistente desplaza el panel o quita el foco. POR QUÉ: El selector y el interruptor ya confirman la elección. CÓMO: Verificá el guardado pendiente y el confirmado en attentive-dock/view.ts.";

it("Faro deja libre el guion apenas desaparece el campo de ideas del celular", async ({ onTestFinished }) => {
  const page = await browser.newPage({
    viewport: { width: 320, height: 750 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  onTestFinished(() => page.close());
  const id = "20261226-142003";
  const title = "Qué reel generó una consulta";
  const response = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: title,
      estado: "por grabar",
      ganchos: [{ dice: "¿Qué reel trajo una consulta?" }],
      variantes: [{ dice: "Otro comienzo." }],
      partes: [{ texto: "El dato está en el mensaje." }],
      cierre: "¿Te pasó?",
    },
  });
  const message =
    "ERROR: Faro quedó sobre las frases del guion. POR QUÉ: La caja de ideas ya no está y el chat del guion le guarda su lugar. CÓMO: Recalculá la posición al cambiar de página, sin esperar la siguiente actualización periódica.";
  expect(response.ok(), `${message}`).toBe(true);
  await page.clock.install({ time: new Date("2026-12-26T14:20:04Z") });
  await page.goto(app.url + "/preproduction#/all");
  await page.getByText(title, { exact: true }).waitFor();
  await page.clock.pauseAt(new Date("2026-12-26T14:20:44Z"));
  await page.clock.runFor(510);
  await page.waitForLoadState("networkidle");
  await page.clock.runFor(40);
  const dock = page.locator("[data-atento-barra]");
  const before = await dock.boundingBox();
  expect(before!.y, `${message}`).toBeLessThan(640);
  const loading = page.waitForResponse(`**/api/preproduction/scripts/${id}`);
  await page.getByText(title, { exact: true }).click();
  await loading;
  const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
  // the page draws in real time and its clock is held, so each frame waits for it
  for (let frame = 0; frame < 15 && !(await hook.isVisible()); frame++) {
    await page.clock.runFor(16);
    await hook.waitFor({ timeout: 1000 }).catch(() => undefined);
  }
  expect(await hook.isVisible(), `${message}`).toBe(true);
  await page.clock.runFor(48);
  const chat = page.getByRole("region", { name: "Chat con Faro" });
  const outside = async () => {
    const [faro, place] = [(await dock.boundingBox())!, (await chat.boundingBox())!];
    return Math.max(place.y - faro.y, faro.y + faro.height - place.y - place.height);
  };
  await expect.poll(outside, { message, timeout: 10_000 }).toBeLessThanOrEqual(0);
});

it("elegir el asistente con teclado conserva la posición, el contraste y el foco, sin carteles de éxito", async ({
  onTestFinished,
}) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  onTestFinished(() => page.close());
  const url = app.url + "/api/watch";
  // El servidor procesa el pedido real. Retenemos la respuesta para observar el estado durante el viaje de vuelta.
  await page.request.get(url + "/listen?since=0&claude=ready&codex=ready");
  await page.goto(app.url + "/preproduction#/all");
  const bar = page.locator("[data-atento-barra]");
  const panel = page.getByRole("region", { name: "Faro", exact: true });
  const trigger = page.locator("[data-atento-abrir]");
  await trigger.waitFor();
  await trigger.press("Enter");
  const codex = panel.getByRole("radio", { name: "ChatGPT" });
  await codex.waitFor();
  const keyboard =
    "ERROR: el foco queda fuera de Faro. POR QUÉ: Tab salta el selector. CÓMO: al abrir con teclado enfocá la opción activa en attentive-dock/view.ts.";
  expect(await panel.locator("input:checked").evaluate((node) => node === document.activeElement), `${keyboard}`).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  expect(await trigger.evaluate((node) => node === document.activeElement), `${keyboard}`).toBe(true);
  await trigger.click();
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
