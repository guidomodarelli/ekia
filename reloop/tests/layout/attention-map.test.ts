// @vitest-environment node
/**
 * On the real page, a phrase is found at its real second with the keyboard and nothing overflows on a phone. Chromium
 * always; `RELOOP_TEST_WEBKIT=1` repeats it in WebKit (`bunx playwright-core install webkit`).
 */
import { readFileSync } from "node:fs";
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: la frase y la curva no se leen en el mismo segundo. POR QUÉ: con el teclado o en el celular tiene que decir lo " +
  "mismo. CÓMO: revisá app/components/outcomes/attention-map.tsx.";
/** Ten seconds without sound: red until second 5, green until 7 and blue afterwards. */
const COLORS = readFileSync(new URL("colors.mp4", import.meta.url));
const SCRIPT = "/api/preproduction/scripts/20261229-150000";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

/** A video of ten seconds with its voice, its script, what was expected of it and then its numbers. */
async function addMeasured({ request }: Page): Promise<string> {
  const started = await request.post(`${app.url}/api/upload/start`, {
    data: { title: "Video medido", type: "video/mp4", duration: 10 },
  });
  const { vid } = (await started.json()) as { vid: string };
  const opened = await request.post(`${app.url}/api/upload/open?vid=${vid}&type=video/mp4`, { data: {} });
  const { uploadId } = (await opened.json()) as { uploadId: string };
  const part = await request.put(`${app.url}/api/upload/part?vid=${vid}&uploadId=${uploadId}&n=1`, {
    data: COLORS,
  });
  await request.post(`${app.url}/api/upload/finish`, { data: { vid, uploadId, parts: [await part.json()] } });
  const segments = [
    { s: 0, e: 2, t: "Cuál es la última planilla" },
    { s: 5, e: 7, t: "Compará la hora de cada una" },
  ];
  expect((await request.patch(`${app.url}/api/meta/${vid}`, { data: { tx: { segments } } })).status()).toBe(200);
  const known = await request.get(app.url + SCRIPT);
  const saved = known.ok()
    ? known
    : await request.put(app.url + SCRIPT, {
        data: {
          titulo: "Dos planillas",
          ganchos: [{ dice: "¿Cuál es la última planilla?" }],
          partes: [{ texto: "Tenés dos con el mismo nombre." }, { texto: "Compará la hora de cada una." }],
          cierre: "¿Cómo las distinguís?",
          idea: "Saber cuál abrir",
          intencion: "educar",
        },
        headers: { "x-reloop-author": "claude" },
      });
  const script = (await saved.json()) as { id: string; editado: number };
  const forecast = await request.post(`${app.url}/api/forecasts/${vid}`, {
    data: {
      script: script.id,
      editado_base: script.editado,
      opening: 1,
      hypothesis: "Siguen hasta la hora.",
      seen: false,
      risk: { quote: "la hora", reason: "Llega tarde." },
    },
  });
  expect(forecast.status(), `${await forecast.text()}`).toBe(200);
  const measured = await request.put(`${app.url}/api/outcomes/${vid}`, {
    data: {
      revision: 0,
      values: { platform: "instagram", retentionBySecond: [90, 85, 80, 78, 76, 60, 50, 48, 46, 40] },
    },
  });
  expect(measured.status(), `${await measured.text()}`).toBe(200);
  return vid;
}

describe.each(Object.entries(BROWSERS))("Frase por frase en %s", (_name, engine) => {
  it.each([
    ["celular", { width: 375, height: 812 }],
    ["computadora", { width: 1280, height: 800 }],
  ])(
    "en %s, la frase se abre con el teclado en su segundo real",
    async (_device, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await (await browser.newContext({ viewport })).newPage();
        const vid = await addMeasured(page);
        await page.goto(`${app.url}/v/${vid}`);
        const direct = page.getByRole("button", { name: "Resultados" }).first();
        const more = page.getByRole("button", { name: "Más opciones" }).first();
        await direct.or(more).first().waitFor();
        if (!(await direct.isVisible())) await more.click();
        await direct.click();
        const dialog = page.getByRole("dialog", { name: "Resultados" });
        await dialog.getByRole("button", { name: "Frase por frase" }).press("Enter");
        const phrase = dialog.getByRole("button", { name: "Compará la hora de cada una." });
        await phrase.waitFor();
        const row = dialog
          .getByRole("row")
          .filter({ has: page.getByRole("button", { name: "Compará la hora de cada una." }) });
        await row.getByText("5 a 7 s").first().waitFor();
        // eleven words before it, at 2.7 words per second
        await row.getByText("previsto 4,1 a 6,3 s").waitFor();
        await row.getByText("Bajó 26 puntos: de 76 % al segundo 5 a 50 % al segundo 7.").first().waitFor();
        await phrase.press("Enter");
        await row.getByText("Previsión: Llega tarde.").waitFor();
        const frame = row.getByLabel("Cuadro del video en «Compará la hora de cada una.»");
        const green = () =>
          frame.evaluate((element) => {
            const video = element as HTMLVideoElement;
            if (video.readyState < 2 || video.seeking) return null;
            const canvas = document.createElement("canvas").getContext("2d")!;
            canvas.drawImage(video, 0, 0, 1, 1);
            const [red, middle, blue] = canvas.getImageData(0, 0, 1, 1).data;
            return middle! > 60 && red! < 40 && blue! < 40;
          });
        await expect
          .poll(green, { timeout: 10_000, message: `ERROR: el cuadro es de otra frase. ${issue}` })
          .toBe(true);
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/phrases-${viewport.width}.png` });
        expect(await phrase.evaluate((element) => element === document.activeElement), `${issue}`).toBe(true);
        const original = row.locator("summary").filter({ hasText: "Original · V1 · G1 · B2" });
        await original.press("Enter");
        await row.getByRole("status").filter({ hasText: "Compará la hora de cada una." }).waitFor();
        expect(await original.evaluate((el) => el === document.activeElement), `${issue}`).toBe(true);
        await original.press("Enter");
        const boxes = await dialog.evaluate((element) => {
          const bar = element.querySelectorAll("[data-band=risk] button")[1]!.getBoundingClientRect();
          const band = element.querySelector("[data-band=risk]")!.getBoundingClientRect();
          const curve = element.querySelector("[data-band=retention]")!.getBoundingClientRect();
          const trace = element.querySelector("[data-band=retention] path:last-child")!.getBoundingClientRect();
          return {
            traced: (trace.left - curve.left) / curve.width,
            starts: (bar.left - band.left) / band.width,
            aligned: Math.abs(band.left - curve.left) + Math.abs(band.width - curve.width),
            overflow: element.scrollWidth - element.clientWidth,
          };
        });
        expect(boxes.starts, `${issue}`).toBeCloseTo(0.5, 1);
        // the first number is of the end of second 1, in a video of ten
        expect(boxes.traced, `ERROR: la curva empieza en otro segundo. ${issue}`).toBeCloseTo(0.1, 2);
        expect(boxes.aligned, `${issue}`).toBeLessThan(1);
        expect(boxes.overflow, `${issue}`).toBeLessThanOrEqual(0);
        const start = dialog.getByRole("button", { name: "Inicio · sin comprobar" });
        await start.waitFor();
        const development = dialog.getByRole("button", { name: "Desarrollo · sin comprobar" });
        await development.press("Enter");
        const drop =
          "La mayor caída medida después del inicio es de 16 puntos, del segundo 5 al 6. Ahí se dice «Compará la hora";
        await dialog.getByText(drop).waitFor();
        if (process.env.SHOT) {
          await development.scrollIntoViewIfNeeded();
          await dialog.getByRole("button", { name: "Anotar esta prueba" }).scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${process.env.SHOT}/findings-${viewport.width}.png` });
        }
        await start.press("Enter");
        await dialog.getByText(drop).waitFor({ state: "hidden" });
        await dialog.getByRole("button", { name: "Anotar esta prueba" }).press("Enter");
        await dialog.getByRole("textbox", { name: "Qué cambiar" }).fill("Solo la primera frase.");
        const spare = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(spare, `${issue}`).toBeLessThanOrEqual(0);
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/form-${viewport.width}.png` });
        for (const action of ["Cargar otra medición", "Corregir la última"]) {
          await dialog.getByRole("button", { name: action }).press("Enter");
          await dialog.getByRole("button", { name: "Cancelar" }).press("Enter");
          await dialog.getByRole("button", { name: action }).waitFor();
          expect(
            await dialog
              .getByRole("textbox", { name: "Qué cambiar" })
              .evaluateAll((fields) => fields.map((field) => (field as HTMLTextAreaElement).value)),
            `ERROR: se perdió la prueba al cancelar «${action}». POR QUÉ: editar los números no descarta el texto. CÓMO: revisá outcome-dialog.tsx.`,
          ).toEqual(["Solo la primera frase."]);
        }
        const changed = await page.request.put(`${app.url}/api/outcomes/${vid}`, {
          data: { revision: 1, values: { platform: "instagram", retentionBySecond: [91, 87, 84, 81] } },
        });
        expect(changed.status()).toBe(200);
        const submit = dialog.getByRole("button", { name: "Guardar prueba" });
        await submit.press("Enter");
        await dialog.getByText("Al segundo 3 quedaba 84 %.").waitFor();
        expect(await dialog.getByRole("textbox", { name: "Qué cambiar" }).inputValue()).toBe("Solo la primera frase.");
        expect(await dialog.getByText(/Los números cambiaron/).isVisible()).toBe(true);
        await submit.press("Enter");
        await dialog.getByRole("button", { name: "Pruebas anotadas (1)" }).waitFor();
        await dialog.getByText("Solo la primera frase.").waitFor();
        await row.getByRole("link", { name: "Probar otra apertura" }).click();
        await page.waitForURL(/\/preproduction#\/g\/20261229-150000\/hooks$/);
        // the opening that was published stays as it is: another one is written next to it
        await page.getByRole("button", { name: "Gancho extra" }).waitFor();
        await page.getByText("¿Cuál es la última planilla?").first().waitFor();
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/hooks-${viewport.width}.png` });
      } finally {
        await browser.close();
      }
    },
    60_000,
  );
});
