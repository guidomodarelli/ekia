// @vitest-environment node
/** Compare openings on the compiled page with the keyboard. */
import { chromium, webkit, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

import { tone } from "./tone.ts";

const audioIssue =
  "ERROR: falló la comparación de tomas. POR QUÉ: se espera audio local separado por apertura y sin guardado. CÓMO: revisá take-audio.tsx.";
const clip = (seconds: number) => ({ name: "prueba.wav", mimeType: "audio/wav", buffer: tone(seconds) });
const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const SCREENS = [
  ["celular", { width: 375, height: 812 }],
  ["computadora", { width: 1280, height: 800 }],
] as const;
const asClaude = { "x-reloop-author": "claude" };
const issue =
  "ERROR: cambió el guion o se perdieron las notas. POR QUÉ: comparar solo cambia las notas de la apertura elegida. CÓMO: revisá routes/preproduction/compare-openings.tsx.";
const LONG_OPENING = "Todos los días alguien abre la planilla equivocada y nadie se da cuenta hasta el final.";
const SCRIPT = {
  titulo: "Dos planillas",
  ganchos: [
    { dice: `[mirá a cámara] ${LONG_OPENING}`, tomas: [{ accion: "Tira dos planillas iguales sobre la mesa" }] },
  ],
  variantes: [{ dice: "¿Cuál es la última?", placa: "¿Cuál va?" }],
  partes: [{ texto: "Abrí las dos planillas." }, { texto: "Compará <em>la hora</em> y el nombre." }],
  cierre: "¿Cómo las distinguís?",
};

async function openComparison(page: Page) {
  const compare = page.getByRole("button", { name: "Comparar aperturas" });
  const hooks = page.getByRole("button", { name: /^Otro(s [0-9]+)? gancho/ });
  if ((await hooks.getAttribute("aria-expanded")) === "false") await hooks.press("Enter");
  await compare.press("Enter");
}
let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const scriptPath = (id: string) => `${app.url}/api/preproduction/scripts/${id}`;
const scriptOf = async (page: Page, id: string) => (await page.request.get(scriptPath(id))).json();
async function openScript(browser: Browser, viewport: { width: number; height: number }, id: string) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(12_000);

  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(scriptPath(id), { data: SCRIPT, headers: asClaude });
  expect(saved.status(), `${issue} ${await saved.text()}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).waitFor();
  return page;
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/openings-${name}.png` });
};
const fitsTheScreen = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${issue}`).toBeLessThanOrEqual(
    0,
  );
describe.each(Object.entries(BROWSERS))("Aperturas en %s", (name, engine) => {
  const tag = name === "webkit" ? 1 : 0;

  it.each(SCREENS)(
    "compara dos aperturas con sus imágenes y guarda lo que se nota (%s)",
    async (screen, viewport) => {
      const browser = await engine.launch();
      try {
        const id = `20261229-44${tag}00${screen === "celular" ? 1 : 2}`;
        const page = await openScript(browser, viewport, id);
        const before = await scriptOf(page, id);
        expect(await page.getByRole("button", { name: "Escuchar", exact: true }).count(), `${issue}`).toBe(0);
        await openComparison(page);
        const panel = page.getByRole("dialog", { name: "Comparar aperturas" });
        const [first, second] = [
          panel.getByRole("region", { name: "Opción A" }),
          panel.getByRole("region", { name: "Opción B" }),
        ];
        await first.getByText("Tira dos planillas iguales sobre la mesa").waitFor();
        const speechIssue =
          "ERROR: la comparación muestra una acotación como parte de la voz. POR QUÉ: altera la lectura de la apertura. CÓMO: usá withoutSpokenDirections al presentar la locución.";
        expect(await first.getByText(LONG_OPENING, { exact: true }).count(), `${speechIssue}`).toBe(1);
        expect(await first.getByText("[mirá a cámara]", { exact: false }).count(), `${speechIssue}`).toBe(0);
        await second.getByText("¿Cuál es la última?").waitFor();
        await second.getByText("En pantalla dice «¿Cuál va?»").waitFor();
        expect(await panel.getByRole("button", { name: /Escuchar|Las dos seguidas/ }).count(), `${issue}`).toBe(0);
        const alone = first.getByRole("textbox", { name: /voz sola/ });
        await panel.getByRole("table", { name: "Duración por versión" }).waitFor();
        await panel.evaluate(async (node) => {
          await Promise.all(node.getAnimations().map((animation) => animation.finished));
        });
        await alone.fill(LONG_OPENING.repeat(3));
        for (const field of [/voz sola/, /primera imagen/]) {
          const top = async (side: typeof first) => (await side.getByRole("textbox", { name: field }).boundingBox())!.y;
          const offset = (await top(second)) - (await top(first));
          expect(
            screen === "computadora" ? Math.abs(offset) < 1 : offset > 0,
            "ERROR: las notas se desalinearon. POR QUÉ: cuesta comparar las aperturas. CÓMO: revisá la grilla de compare-openings.tsx.",
          ).toBe(true);
        }
        await alone.fill("Alguien abre la que no es.");
        await alone.press("Tab");
        await first.getByRole("textbox", { name: /primera imagen/ }).fill("Se ven dos iguales.");
        await second.getByRole("textbox", { name: /voz sola/ }).focus();
        await fitsTheScreen(page);
        await shot(page, `${name}-${screen}-compare`);
        const notes = async () => (await (await page.request.get(`${scriptPath(id)}/opening-notes`)).json()).notes;
        await expect
          .poll(notes, { timeout: 8000 })
          .toEqual([expect.objectContaining({ voice: "Alguien abre la que no es.", image: "Se ven dos iguales." })]);
        expect(await scriptOf(page, id), `${issue}`).toEqual(before);

        await page.reload();
        await openComparison(page);
        await expect
          .poll(() => first.getByRole("textbox", { name: /voz sola/ }).inputValue())
          .toBe("Alguien abre la que no es.");
        expect(await second.getByRole("textbox", { name: /voz sola/ }).inputValue(), `${issue}`).toBe("");
      } finally {
        await browser.close();
      }
    },
    90_000,
  );
  it("prueba dos tomas locales, recupera un error y pausa a los tres segundos", async () => {
    const browser = await engine.launch();
    try {
      const id = `20261230-45${tag}001`;
      const page = await openScript(browser, SCREENS[0][1], id);
      const before = await scriptOf(page, id);
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET") writes.push(request.url());
      });
      await openComparison(page);
      const first = page.getByRole("region", { name: "Opción A" });
      const second = page.getByRole("region", { name: "Opción B" });
      const file = first.getByLabel("Audio de A");
      expect(await file.count(), `${audioIssue}`).toBe(1);
      await file.setInputFiles({ ...clip(1), buffer: Buffer.from("error") });
      await first.getByRole("alert").waitFor();
      await file.setInputFiles(clip(5));
      await second.getByLabel("Audio de B").setInputFiles(clip(1));
      const audio = first.locator("audio");
      const paused = () => audio.evaluate((a: HTMLAudioElement) => a.paused);
      await first.getByRole("button", { name: "Probar 3 s" }).press("Enter");
      await expect.poll(paused).toBe(false);
      await expect.poll(paused, { timeout: 6500 }).toBe(true);
      expect(await audio.evaluate((a: HTMLAudioElement) => a.currentTime), `${audioIssue}`).toBeCloseTo(3, 1);
      await fitsTheScreen(page);
      await shot(page, name + "-tomas");
      const focus = () => page.evaluate(() => document.activeElement?.textContent?.trim());
      await expect.poll(focus).toBe("Continuar");
      await page.keyboard.press("Enter");
      await expect.poll(focus).toBe("Pausar");
      await expect.poll(paused).toBe(false);
      await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(3.1);
      await page.keyboard.press("Enter");
      await expect.poll(focus).toBe("Continuar");
      expect(await first.locator('button svg[aria-hidden="true"]').count(), `${audioIssue}`).toBe(2);
      await page.keyboard.press("Tab");
      await expect.poll(focus).toBe("Probar 3 s");
      await page.keyboard.press("Enter");
      await expect.poll(focus).toBe("Pausar");
      await second.getByRole("button", { name: "Probar 3 s" }).click();
      await expect.poll(paused).toBe(true);
      await expect
        .poll(() => second.locator("audio").evaluate((a: HTMLAudioElement) => a.ended), { timeout: 5000 })
        .toBe(true);
      await first.getByRole("button", { name: "Probar 3 s" }).press("Enter");
      await expect.poll(paused).toBe(false);
      await expect.poll(focus).toBe("Pausar");
      const old = await audio.elementHandle();
      await first.getByRole("combobox").selectOption("1");
      await expect.poll(() => old?.evaluate((a) => (a as HTMLAudioElement).paused)).toBe(true);
      expect(await audio.count(), `${audioIssue}`).toBe(0);
      await second.getByRole("button", { name: "Probar 3 s" }).click();
      const last = await second.locator("audio").elementHandle();
      await page.keyboard.press("Escape");
      await expect.poll(() => last?.evaluate((a) => (a as HTMLAudioElement).paused)).toBe(true);
      expect(await scriptOf(page, id), `${audioIssue}`).toEqual(before);
      expect(writes, `${audioIssue}`).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90000);
});
