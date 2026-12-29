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

async function addVideo(page: Page, url: string, title: string): Promise<string> {
  const started = await page.request.post(`${url}/api/upload/start`, {
    data: { title, type: "video/mp4", duration: 12 },
  });
  const { vid } = (await started.json()) as { vid: string };
  const opened = await page.request.post(`${url}/api/upload/open?vid=${vid}&type=video/mp4`, { data: {} });
  const { uploadId } = (await opened.json()) as { uploadId: string };
  const part = await page.request.put(`${url}/api/upload/part?vid=${vid}&uploadId=${uploadId}&n=1`, {
    data: Buffer.from("not really a video"),
  });
  await page.request.post(`${url}/api/upload/finish`, { data: { vid, uploadId, parts: [await part.json()] } });
  return vid;
}

describe.each(Object.entries(BROWSERS))("Resultados en %s", (name, engine) => {
  it.each([375, 1280])(
    "a %i px, evaluación a ciegas sin consultar métricas ni opiniones, incluso tras una interrupción",
    async (width) => {
      const diagnosis =
        "ERROR: la lectura dejó de ser independiente. POR QUÉ: el juicio debe quedar fijado antes de consultar números u otras opiniones. CÓMO: revisá BlindForecast y forecast-options en preproduction.ts.";
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 812 } });
        const id = "20261229-1" + Object.keys(BROWSERS).indexOf(name) + String(width).padStart(4, "0");
        const title = "Identificar la planilla " + id;
        const saved = await page.request.put(app.url + "/api/preproduction/scripts/" + id, {
          data: { titulo: title, ganchos: [{ dice: "Mirá la hora." }], partes: [{ texto: "Fijate cuándo cambió." }] },
        });
        const script = await saved.json();
        const vid = await addVideo(page, app.url, title);
        const path = app.url + "/api/forecasts/" + vid;
        const previous = "Opinión anterior 729";
        const forecast = await page.request.post(path, {
          data: { script: id, editado_base: script.editado, opening: 1, hypothesis: previous, seen: false },
        });
        expect(forecast.status(), `${diagnosis}`).toBe(200);
        const initial = await forecast.json();
        const measured = await page.request.put(app.url + "/api/outcomes/" + vid, {
          data: { revision: 0, values: { views: 314159 } },
        });
        expect(measured.status(), `${diagnosis}`).toBe(200);
        const reads: string[] = [];
        page.on("request", (req) => {
          if (
            req.method() === "GET" &&
            /^\/api\/(outcomes|forecasts|evaluations|references|preproduction)\b/.test(new URL(req.url()).pathname)
          )
            reads.push(new URL(req.url()).pathname);
        });
        await page.goto(app.url + "/v/" + vid);
        await page.getByRole("button", { name: "Más opciones" }).first().click();
        const options = page.waitForResponse((res) => res.url().endsWith("/forecast-options/" + vid));
        await page.getByRole("menuitem", { name: "Evaluar a ciegas" }).click({ timeout: 5000 });
        const list = await (await options).json();
        expect(Object.keys(list.find((entry: { id: string }) => entry.id === id)).sort(), `${diagnosis}`).toEqual([
          "editado",
          "id",
          "openings",
          "recorded",
          "titulo",
        ]);
        const panel = page.getByRole("dialog", { name: "Evaluar a ciegas" });
        const text = panel.getByLabel(/¿Qué esperás que pase/);
        const judgment = "La demostración puede llegar tarde.";
        await text.fill(judgment);
        await panel.getByRole("combobox", { name: "Guion" }).selectOption({ label: title });
        await panel.getByRole("combobox", { name: "Apertura" }).selectOption("1");
        await panel.getByLabel(/viste sus números/).selectOption("no");
        const save = panel.getByRole("button", { name: "Guardar previsión" });
        await page.route(path, (route) => route.abort(), { times: 1 });
        await save.click();
        await expect.poll(() => panel.getByRole("alert").innerText(), { message: diagnosis }).not.toBe("");
        expect(await text.inputValue(), `${diagnosis}`).toBe(judgment);
        expect((await panel.innerText()).replaceAll(".", ""), `${diagnosis}`).not.toMatch(/314159|729/);
        expect(
          reads.every((url) => url === "/api/preproduction/forecast-options/" + vid),
          `${diagnosis}`,
        ).toBe(true);
        expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth), `${diagnosis}`).toBeLessThanOrEqual(
          0,
        );
        if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/blind-" + name + width + ".png" });
        await save.click();
        const results = page.getByRole("dialog", { name: "Resultados" });
        await results
          .getByText(/^Análisis retrospectivo/)
          .first()
          .waitFor();
        await results.getByText("Reproducciones", { exact: true }).first().waitFor();
        const { history } = await (await page.request.get(path)).json();
        expect(history, `${diagnosis}`).toEqual([
          expect.objectContaining({ hypothesis: judgment, retrospective: true }),
          initial,
        ]);
        await results.getByRole("button", { name: "Anotar otra previsión" }).click();
        expect(await results.innerText(), `${diagnosis}`).not.toContain(judgment);
        expect(await results.innerText(), `${diagnosis}`).not.toContain("Reproducciones");
      } finally {
        await browser.close();
      }
    },
    60000,
  );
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

  it("en el celular, completar la distribución alcanza para ver el video contra los comparables", async () => {
    const referenceIssue =
      "ERROR: la referencia no siguió a los números. POR QUÉ: se compara solo con videos equivalentes. " +
      "CÓMO: revisá components/outcomes/reference-section.tsx y comun/references.ts.";
    const browser = await engine.launch();
    try {
      const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
      const script = "20261229-14000" + Object.keys(BROWSERS).indexOf(name);
      const put = await page.request.put(`${app.url}/api/preproduction/scripts/${script}`, {
        data: {
          titulo: "Comparar " + name,
          ganchos: [{ dice: "Abrí la última." }],
          partes: [{ texto: "Mirá la hora." }],
          intencion: "educar",
          forma: "demo",
        },
      });
      const { editado } = (await put.json()) as { editado: number };
      const account = "cuenta " + name;
      const addMeasured = async (views: number, extra: object) => {
        const vid = await addVideo(page, app.url, `Con ${views}`);
        const forecast = await page.request.post(`${app.url}/api/forecasts/${vid}`, {
          data: { script, editado_base: editado, opening: 1, hypothesis: "Siguen.", seen: false },
        });
        expect(forecast.status(), `${referenceIssue}`).toBe(200);
        const days = { publishedAt: "2026-12-01", capturedAt: "2026-12-08" };
        const saved = await page.request.put(`${app.url}/api/outcomes/${vid}`, {
          data: { revision: 0, values: { platform: "instagram", account, ...days, views, ...extra } },
        });
        expect(saved.status(), `${referenceIssue}`).toBe(200);
        return vid;
      };
      for (const views of [100, 200, 300, 400, 500]) await addMeasured(views, { distribution: "organic" });
      const vid = await addMeasured(450, {});

      const dialog = await openResults(page, vid);
      await dialog.getByText(/falta saber más de este/).waitFor();
      await dialog.getByRole("button", { name: "Corregir la última" }).press("Enter");
      await dialog.getByRole("combobox", { name: "Distribución" }).selectOption("Orgánica");
      await dialog.getByRole("button", { name: "Guardar resultados" }).press("Enter");
      const row = dialog.getByRole("row", { name: /^Reproducciones De 100 a 500, en 5 videos/ });
      await row.waitFor();
      expect(await row.getByRole("cell").allTextContents(), `${referenceIssue}`).toEqual(["450", "300", "+50 %"]);
      const spare = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(spare, `${referenceIssue}`).toBeLessThanOrEqual(0);
      await dialog.getByRole("button", { name: "Qué videos se compararon" }).press("Enter");
      const reference = dialog.getByRole("region", { name: "Contra tus propios videos" });
      await reference.getByRole("link", { name: "Con 300" }).waitFor();
      if (process.env.SHOT) await dialog.screenshot({ path: `${process.env.SHOT}/reference-${name}.png` });
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("en el celular, una consulta sin origen queda sin atribución y con su prueba cuenta para el video", async () => {
    const originIssue =
      "ERROR: se atribuyó una consulta sin prueba, o se perdió la que la tenía. POR QUÉ: llegar después de publicar no " +
      "prueba el origen. CÓMO: revisá components/outcomes/outcome-form.tsx y comun/outcomes.ts.";
    const browser = await engine.launch();
    try {
      const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
      const vid = await addVideo(page, app.url, "Vender " + name);
      const saved = await page.request.put(`${app.url}/api/outcomes/${vid}`, {
        data: { revision: 0, values: { views: 120, saves: 4, inquiries: 5 } },
      });
      expect(saved.status(), `${originIssue}`).toBe(200);
      const dialog = await openResults(page, vid);
      const row = dialog.getByRole("row", { name: /^Consultas/ });
      expect(await row.textContent(), `${originIssue}`).toContain("5, sin atribución");
      await dialog.getByRole("rowheader", { name: "Acciones comerciales" }).waitFor();

      await dialog.getByRole("button", { name: "Corregir la última" }).press("Enter");
      await dialog.getByRole("combobox", { name: /Cómo sabés de dónde vinieron las consultas/ }).selectOption({
        label: "Usó un código o una palabra de este video",
      });
      await dialog.getByRole("button", { name: "Guardar resultados" }).press("Enter");
      await dialog
        .getByText("Consultas: falta la referencia que lo prueba, por ejemplo el enlace o el código.")
        .waitFor();
      await dialog.getByRole("textbox", { name: "Referencia que lo prueba, sin datos personales" }).fill("PLANILLA");
      await dialog.getByRole("textbox", { name: "Cuántas consultas tienen ese origen" }).fill("3");
      // correcting the total hides the origin for a moment, and it comes back as it was written
      const total = dialog.getByRole("textbox", { name: "Consultas", exact: true });
      const reference = dialog.getByRole("textbox", { name: "Referencia que lo prueba, sin datos personales" });
      await total.fill("");
      await reference.waitFor({ state: "hidden" });
      await total.fill("5");
      expect(await reference.inputValue(), `${originIssue}`).toBe("PLANILLA");
      const spare = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(spare, `${originIssue}`).toBeLessThanOrEqual(0);
      if (process.env.SHOT) await dialog.screenshot({ path: `${process.env.SHOT}/origin-form-${name}.png` });
      await dialog.getByRole("button", { name: "Guardar resultados" }).press("Enter");
      await dialog.getByText("Consultas · Usó un código o una palabra de este video: PLANILLA").waitFor();
      expect(await row.textContent(), `${originIssue}`).toContain("5, 3 con origen comprobable");
      if (process.env.SHOT) await dialog.screenshot({ path: `${process.env.SHOT}/origin-view-${name}.png` });
    } finally {
      await browser.close();
    }
  }, 60_000);

  it.each([320, 1280])(
    "conserva el horario y distingue los comentarios al reabrir en %i px",
    async (width) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 810 } });
        const vid = await addVideo(page, app.url, "Una publicación con comentarios");
        const save = await page.request.put(app.url + "/api/outcomes/" + vid, {
          data: { revision: 0, values: { comments: 7, views: 123 } },
        });
        expect(save.status(), `${issue}`).toBe(200);
        let dialog = await openResults(page, vid);
        await dialog.getByRole("button", { name: "Corregir la última" }).press("Enter");
        await dialog.getByLabel("Comentarios espontáneos").fill("2");
        await dialog.getByLabel("Respuestas a una consigna").fill("3");
        await dialog.getByRole("button", { name: "Más campos" }).press("Enter");
        await dialog.getByLabel("Repeticiones", { exact: true }).fill("0");
        await dialog.getByLabel("Hora de publicación (hora de la cuenta)").fill("08:25");
        await dialog.getByLabel("Primera imagen del video").fill("La tabla con los costos del taller");
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), `${issue}`).toBeLessThanOrEqual(0);
        if (process.env.SHOT)
          await dialog.screenshot({ path: process.env.SHOT + "/factores-form-" + name + width + ".png" });
        await dialog.getByRole("button", { name: "Guardar resultados" }).press("Enter");
        await dialog.getByText(/Resultados guardados/).waitFor();
        await page.reload();
        dialog = await openResults(page, vid);
        await dialog.getByText("08:25", { exact: true }).first().waitFor();
        await dialog.getByText("La tabla con los costos del taller", { exact: true }).first().waitFor();
        await dialog
          .getByText("Comentarios espontáneos: 2 · Respuestas a una consigna: 3 · 2 sin clasificar", { exact: true })
          .first()
          .waitFor();
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), `${issue}`).toBeLessThanOrEqual(0);
        if (process.env.SHOT)
          await dialog.screenshot({ path: process.env.SHOT + "/factores-view-" + name + width + ".png" });
      } finally {
        await browser.close();
      }
    },
    60000,
  );
});
