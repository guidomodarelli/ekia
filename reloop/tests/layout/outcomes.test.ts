// @vitest-environment node
/**
 * On the real page, a video is measured twice over different days and each measurement keeps what it means after a
 * reload. Chromium always; `RELOOP_TEST_WEBKIT=1` repeats it in WebKit (`bunx playwright-core install webkit`).
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: una medición perdió su significado o no se puede cargar. POR QUÉ: cada número vale para su publicación y sus " +
  "días. CÓMO: revisá app/components/outcomes y comun/outcomes.ts.";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

async function openResults(page: Page, vid: string) {
  await page.goto(`${app.url}/v/${vid}`);
  const direct = page.getByRole("button", { name: "Resultados" }).first();
  const more = page.getByRole("button", { name: "Más opciones" }).first();
  await direct.or(more).first().waitFor();
  if (!(await direct.isVisible())) await more.click();
  await direct.click();
  const dialog = page.getByRole("dialog", { name: "Resultados" });
  await dialog.waitFor();
  return dialog;
}

describe.each(Object.entries(BROWSERS))("Resultados en %s", (name, engine) => {
  it.each([
    ["celular", { width: 375, height: 812 }],
    ["computadora", { width: 1280, height: 800 }],
  ])(
    "en %s, dos mediciones de días distintos conservan sus fechas y sus motivos al recargar",
    async (device, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await (await browser.newContext({ viewport })).newPage();
        const started = await page.request.post(`${app.url}/api/upload/start`, {
          data: { title: "Video medido", type: "video/mp4", duration: 12 },
        });
        const { vid } = (await started.json()) as { vid: string };
        const saved = await page.request.put(`${app.url}/api/outcomes/${vid}`, {
          data: {
            revision: 0,
            values: {
              platform: "instagram",
              account: "cuenta de ejemplo",
              publishedAt: "2026-12-01",
              capturedAt: "2026-12-04",
              source: "typed",
              views: 900,
              comments: 0,
            },
          },
        });
        expect(saved.status(), `${issue}`).toBe(200);
        let dialog = await openResults(page, vid);
        await dialog.getByText("Instagram · cuenta de ejemplo · 3 días publicado", { exact: true }).waitFor();

        // only with the keyboard
        await dialog.getByRole("button", { name: "Cargar otra medición" }).press("Enter");
        const views = dialog.getByRole("textbox", { name: "Reproducciones" });
        expect(
          [await views.inputValue(), await dialog.getByLabel("Cuenta", { exact: true }).inputValue()],
          `${issue}`,
        ).toEqual(["", "cuenta de ejemplo"]);
        await dialog.getByLabel("Números leídos el").fill("2026-12-08");
        await views.fill("1500");
        await dialog.getByRole("button", { name: "Más campos" }).press("Enter");
        await dialog.getByLabel("¿La red no te muestra alguno?").selectOption("Cuentas alcanzadas");
        await dialog.getByRole("combobox", { name: /^Cuentas alcanzadas/ }).selectOption("Muy pocos datos");
        const spare = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(spare, `${issue}`).toBeLessThanOrEqual(0);
        await dialog.getByRole("button", { name: "Guardar resultados" }).press("Enter");
        await dialog.getByText(/Resultados guardados/).waitFor();

        await page.reload();
        dialog = await openResults(page, vid);
        await dialog.getByText("Instagram · cuenta de ejemplo · 7 días publicado", { exact: true }).waitFor();
        await dialog.getByRole("cell", { name: "Muy pocos datos" }).first().waitFor();
        const history = dialog.getByLabel("Historial");
        expect(await history.getByRole("option").count(), `${issue}`).toBe(2);
        await history.selectOption({ index: 1 });
        await dialog.getByText("Instagram · cuenta de ejemplo · 3 días publicado", { exact: true }).waitFor();
        expect(await dialog.getByRole("row", { name: /^Comentarios/ }).textContent(), `${issue}`).toBe("Comentarios0");
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("en el celular, la previsión se escribe con el teclado, sigue igual después de los números y el guion la muestra", async () => {
    const forecastIssue =
      "ERROR: la previsión se perdió o cambió de sentido. POR QUÉ: solo sirve si quedó escrita antes de los números. " +
      "CÓMO: revisá components/outcomes/forecast-section.tsx y server/storage/forecasts.ts.";
    const browser = await engine.launch();
    try {
      const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
      const script = "20261229-12000" + Object.keys(BROWSERS).indexOf(name);
      const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${script}`, {
        data: {
          titulo: "Dos planillas " + name,
          ganchos: [{ dice: "¿Cuál es la última planilla?" }],
          variantes: [{ dice: "Hay dos planillas iguales." }],
          partes: [{ texto: "Compará la hora." }],
          cierre: "¿Cómo las distinguís?",
          intencion: "educar",
        },
      });
      expect(saved.status(), `${forecastIssue}`).toBe(200);
      const started = await page.request.post(`${app.url}/api/upload/start`, {
        data: { title: "Corte con la segunda", type: "video/mp4", duration: 12 },
      });
      const { vid } = (await started.json()) as { vid: string };
      const opened = await page.request.post(`${app.url}/api/upload/open?vid=${vid}&type=video/mp4`, { data: {} });
      const { uploadId } = (await opened.json()) as { uploadId: string };
      const part = await page.request.put(`${app.url}/api/upload/part?vid=${vid}&uploadId=${uploadId}&n=1`, {
        data: Buffer.from("not really a video"),
      });
      await page.request.post(`${app.url}/api/upload/finish`, { data: { vid, uploadId, parts: [await part.json()] } });
      await page.request.patch(`${app.url}/api/meta/${vid}`, {
        data: { tx: { segments: [{ s: 0, e: 3, t: "Hay dos planillas iguales. Compará la hora." }] } },
      });

      let dialog = await openResults(page, vid);
      await dialog.getByRole("button", { name: "Anotar qué esperás" }).press("Enter");
      await dialog.getByLabel(/¿Qué esperás que pase/).fill("Siguen hasta comparar la hora.");
      await dialog.getByRole("combobox", { name: "Guion" }).selectOption({ label: "Dos planillas " + name });
      await dialog.getByRole("button", { name: "Dónde puede perder gente" }).press("Enter");
      await dialog.getByRole("textbox", { name: "¿Por qué?", exact: true }).fill("La hora se ve chica.");
      const spare = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(spare, `${forecastIssue}`).toBeLessThanOrEqual(0);
      await dialog.getByRole("button", { name: "Guardar previsión" }).press("Enter");
      await dialog.getByText(/^Previsión · anotada el/).waitFor();
      await dialog.getByText(/Gancho 2 · V1 del guion/).waitFor();

      // the numbers come later, and the script changes
      await dialog.getByRole("textbox", { name: "Reproducciones" }).fill("900");
      await dialog.getByRole("button", { name: "Guardar resultados" }).press("Enter");
      await dialog.getByRole("button", { name: "Anotar otra previsión" }).waitFor();
      await page.request.post(`${app.url}/api/preproduction/scripts/${script}`, {
        data: { variantes: [{ dice: "Otra apertura." }] },
      });
      await page.reload();
      dialog = await openResults(page, vid);
      await dialog.getByText(/^Previsión · anotada el/).waitFor();
      await dialog.getByText("Puede perder gente: La hora se ve chica.").waitFor();

      await dialog.getByRole("link", { name: "Dos planillas " + name }).press("Enter");
      await page.getByRole("button", { name: "Detalles del guion" }).click();
      await page.getByRole("link", { name: "Corte con la segunda" }).waitFor();
      expect(await page.getByText("Gancho 2 · publicado · el guion cambió después").count(), `${forecastIssue}`).toBe(
        1,
      );
      // back to the text of the video, in the editor: it says so without reloading
      const other = page.getByText("Otra apertura.", { exact: true }).first();
      await page.getByRole("button", { name: /^Otr.*gancho/ }).press("Enter");
      await other.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.insertText("Hay dos planillas iguales.");
      await page.keyboard.press("Tab");
      await page.getByText("Gancho 2 · publicado", { exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  }, 90_000);
});
