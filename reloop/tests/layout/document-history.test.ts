// @vitest-environment node
/**
 * The versions of a script and of an idea on the real page, with the keyboard and on a phone. Chromium always;
 * `RELOOP_TEST_WEBKIT=1` repeats it in WebKit (`bunx playwright-core install webkit`).
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const asClaude = { "x-reloop-author": "claude" };
const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const PHONE = { width: 375, height: 812 };
const COMPUTER = { width: 1280, height: 800 };
const issue =
  "ERROR: el historial cambió o perdió texto. POR QUÉ: comparar no toca el documento y recuperar suma una versión sin " +
  "borrar otras. CÓMO: revisá app/history/ y server/routes/history.ts.";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const script = (lines: string[]) => ({
  titulo: "Dos planillas",
  ganchos: [{ dice: "¿Cuál es la última?" }],
  partes: lines.map((texto) => ({ texto })),
  cierre: "¿Cómo las distinguís?",
});
const FIRST = "Abrí las dos planillas.";
const LAST = "Quedate con la más nueva.";
/** Eight versions. The fifth has a phrase that the sixth takes out. */
const VERSIONS = [
  ["Primera vuelta.", LAST],
  ["Segunda vuelta.", LAST],
  ["Tercera vuelta.", LAST],
  [FIRST, "Compará la hora de cada una.", LAST],
  [FIRST, "Compará la hora de cada una.", "Esto estuvo solo en la cinco.", LAST],
  [FIRST, "Compará el último cambio.", LAST],
  [FIRST, "Buscá la fecha.", LAST],
  [FIRST, "Mirá quién la tocó.", LAST],
];

async function saveScript(page: Page, id: string): Promise<void> {
  for (const lines of VERSIONS) {
    const answer = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
      data: script(lines),
      headers: asClaude,
    });
    expect(answer.status(), `${issue}`).toBe(200);
  }
}
const read = async (page: Page, path: string) => (await page.request.get(app.url + path)).json();
const linesOf = (content: { body?: string; partes?: { texto: string }[] }) =>
  content.partes?.map(({ texto }) => texto) ?? content.body?.split("\n\n");
const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Versiones" });
async function comparePair(page: Page, from: string, to: string): Promise<void> {
  await dialogOf(page).getByLabel("Desde", { exact: true }).selectOption(from);
  await dialogOf(page).getByLabel("Hasta", { exact: true }).selectOption(to);
}
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

describe.each(Object.entries(BROWSERS))("Versiones en %s", (name, engine) => {
  it("muestra contexto y signos sin separar el cambio con dos líneas", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      page.setDefaultTimeout(6000);
      const id = name === "webkit" ? "20261229-500001" : "20261229-500002";
      const lines = Array.from({ length: 10 }, (_, i) => `Paso ${i + 1} del recorrido.`);
      for (const phrase of ["Llegó una llamada.", "Anotá cuántos presupuestos enviaste."]) {
        const response = await page.request.put(app.url + "/api/preproduction/scripts/" + id, {
          data: script([...lines.slice(0, 6), phrase, ...lines.slice(6)]),
          headers: asClaude,
        });
        expect(response.status(), `${issue}`).toBe(200);
      }
      await page.goto(app.url + "/preproduction#/g/" + id);
      await page.getByRole("button", { name: /^Versiones, V2/ }).click();
      const dialog = dialogOf(page);
      await dialog.locator("del").first().waitFor();
      const why =
        "ERROR: falta contexto o se duplicaron separadores. POR QUÉ: se tiene que leer el cambio sin abrir las frases vecinas. CÓMO: revisá SameRows y Row en version-comparison.tsx.";
      for (const line of lines.slice(3))
        expect(await dialog.getByText(line, { exact: true }).isVisible(), `${why}`).toBe(true);
      for (const sign of ["−", "+"])
        expect(await dialog.getByText(sign, { exact: true }).isVisible(), `${why}`).toBe(true);
      expect(
        await dialog
          .locator("[data-change]")
          .evaluateAll((rows) => rows.map((row) => getComputedStyle(row).borderBottomWidth)),
        `${why}`,
      ).toEqual(["0px", "0px"]);
      const recover = dialog.getByRole("button", { name: "Recuperar de V1", exact: true });
      const button = (await recover.boundingBox())!;
      const removed = (await dialog.locator("del").first().boundingBox())!;
      expect(button.x + button.width, `${why}`).toBeLessThan(removed.x);
      expect(Math.abs(button.y - removed.y), `${why}`).toBeLessThan(8);
      await recover.focus();
      expect(await dialog.locator("del").first().boundingBox(), `${why}`).toEqual(removed);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/diff-" + name + ".png" });
      await dialog.getByRole("button", { name: "Ver 3 partes sin cambios" }).press("Enter");
      expect(await dialog.getByText(lines[0]!, { exact: true }).isVisible(), `${why}`).toBe(true);
    } finally {
      await browser.close();
    }
  }, 30000);

  it("protege el pedido escrito mientras llega una idea y permite decidir después de recargar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(5000);
      const idea = await (
        await page.request.post(app.url + "/api/ideas", {
          data: { title: "Agenda", body: "Mirá la fecha de hoy" },
        })
      ).json();
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/api/ideas", async (route) => {
        await pending;
        await route.continue();
      });
      const arrival = page.waitForRequest((req) => req.url().endsWith("/api/ideas"));
      const address = app.url + "/preproduction?idea=" + idea.id;
      await page.goto(address);
      await arrival;
      const box = page.getByRole("textbox", { name: "Tu idea" });
      const work = "Otro guion que quiero conservar";
      await box.fill(work);
      release();
      await page.getByRole("button", { name: "Cancelar", exact: true }).click();
      await page.waitForURL((url) => !url.search);
      await page.reload();
      expect(await box.inputValue(), `${issue}`).toBe(work);
      expect(await page.getByText("Desde la idea «Agenda»").count(), `${issue}`).toBe(0);
      await page.goto(address);
      await page.getByRole("button", { name: "Reemplazar pedido" }).click();
      await page.getByText("Desde la idea «Agenda»").waitFor();
      expect(await box.inputValue(), `${issue}`).toContain("Mirá la fecha de hoy");
    } finally {
      await browser.close();
    }
  }, 30000);

  it("al reutilizar otra idea se reemplaza el origen solo si la persona acepta", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      page.setDefaultTimeout(5000);
      await page.request.put(app.url + "/api/watch", { data: { provider: "claude" } });
      const create = async (title: string) =>
        (
          await page.request.post(app.url + "/api/ideas", { data: { title, body: "Abrí el presupuesto de " + title } })
        ).json();
      const first = await create("Taller A");
      const second = await create("Cartera B");
      await page.request.post(app.url + "/api/history/ideas/" + second.id);
      const id = name === "webkit" ? "20261229-301011" : "20261229-301021";
      const text = "Abrí el presupuesto de Cartera B";
      await page.request.put(app.url + "/api/preproduction/scripts/" + id, {
        headers: asClaude,
        data: { ...script([FIRST]), idea: text, idea_id: second.id, idea_draft: second.draft.id },
      });
      await page.goto(app.url + "/preproduction?idea=" + first.id);
      await page.getByText("Desde la idea «Taller A»").waitFor();
      await page.goto(app.url + "/preproduction#/g/" + id);
      await page.getByRole("tab", { name: "Resumen" }).click();
      const reuse = page.getByRole("button", { name: "Escribir otro guion con esta idea" });
      await reuse.click();
      await page.getByRole("button", { name: "Cancelar", exact: true }).click();
      await reuse.click();
      await page.getByRole("button", { name: "Reemplazar pedido" }).click();
      const box = page.getByRole("textbox", { name: "Tu idea" });
      await box.waitFor();
      await page.reload();
      expect(await box.inputValue(), `${issue}`).toBe(text);
      const sent = page.waitForRequest((req) => !!req.postData()?.includes(text));
      await page.getByRole("button", { name: "Pedírselo a Faro" }).click();
      const payload = (await sent).postData()!;
      expect(payload, `${issue}`).toContain("Sale de la idea " + second.id);
      expect(payload, `${issue}`).toContain("idea_draft: " + second.draft.id);
      expect(payload, `${issue}`).not.toContain(first.id);
    } finally {
      await browser.close();
    }
  }, 30000);

  it.each([PHONE, COMPUTER])(
    "compara la versión de la idea usada para pedir el guion tras reiniciar ($width)",
    async (viewport) => {
      const browser = await engine.launch();
      try {
        const touch = viewport.width === PHONE.width;
        const page = await browser.newPage({ viewport, hasTouch: touch });
        page.setDefaultTimeout(8000);
        const title = "Turnos " + name + " " + viewport.width;
        await page.request.put(app.url + "/api/watch", { data: { provider: "claude" } });
        const idea = await (
          await page.request.post(app.url + "/api/ideas", { data: { title, body: "Mirá la hora en el mensaje." } })
        ).json();
        const row = page.getByRole("listitem", { name: title, exact: true });
        await page.goto(app.url + "/ideas");
        const create = row.getByRole("link", { name: "Crear guion" });
        if (touch) await create.tap();
        else await create.press("Enter");
        await page.getByText("Desde la idea «" + title + "»").waitFor();
        const sent = page.waitForRequest((req) => !!req.postData()?.includes("Sale de la idea"));
        await page.getByRole("button", { name: "Pedírselo a Faro" }).press("Enter");
        const draft = (await sent).postData()?.match(/idea_draft: (\w+)/)?.[1];
        expect(draft, `${issue}`).toBe(idea.draft.id);
        const path = app.url + "/api/ideas/" + idea.id;
        const second = await (
          await page.request.patch(path, { data: { body: "Consultá la agenda.", version: draft } })
        ).json();
        await page.request.post(app.url + "/api/history/ideas/" + idea.id);
        await page.request.patch(path, { data: { body: "Anotá tu turno.", version: second.draft.id } });
        const id = "20261229-42" + (name === "webkit" ? "1" : "0") + viewport.width.toString().slice(-3);
        const saved = await page.request.put(app.url + "/api/preproduction/scripts/" + id, {
          headers: asClaude,
          data: { ...script([FIRST, LAST]), idea_id: idea.id, idea_draft: draft },
        });
        expect(saved.status(), `${issue}`).toBe(200);
        await app.restart();
        await page.goto(app.url + "/ideas");
        const compare = row.getByRole("button", { name: "Comparar con la V1 de la idea" });
        if (touch) await compare.tap();
        else await compare.press("Enter");
        const dialog = dialogOf(page);
        expect(await dialog.getByLabel("Desde", { exact: true }).inputValue(), `${issue}`).toBe("1");
        expect(await dialog.getByLabel("Hasta", { exact: true }).inputValue(), `${issue}`).toBe("now");
        expect(await overflow(page), `${issue}`).toBeLessThanOrEqual(1);
      } finally {
        await browser.close();
      }
    },
    60000,
  );

  it.each([
    ["celular", PHONE],
    ["computadora", COMPUTER],
  ])(
    "compara dos versiones viejas, recupera una frase y conserva el borrador (%s)",
    async (screen, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(10_000);
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const id = `20261229-1${name === "webkit" ? 1 : 0}${screen === "celular" ? "0000" : "0001"}`;
        await saveScript(page, id);
        await page.goto(`${app.url}/preproduction#/g/${id}`);
        const line = page.getByRole("textbox", { name: "Línea 1", exact: true });
        await line.fill("Abrí las dos y escribí esto a mano.");

        // with the keyboard, right after writing: the draft is saved first
        const opener = page.getByRole("button", { name: /^Versiones, V8/ });
        await opener.focus();
        await page.keyboard.press("Enter");
        const dialog = dialogOf(page);
        await dialog.getByText("escribí esto a mano").first().waitFor();
        const exit = dialog.getByRole("button", { name: "Cerrar", exact: true });
        await dialog.evaluate(async (element) => {
          await Promise.all(element.getAnimations().map((animation) => animation.finished));
        });
        const modal = (await dialog.boundingBox())!;
        const framed =
          "ERROR: Versiones perdió su marco o su salida. POR QUÉ: parece una página y no se entiende cómo volver. CÓMO: revisá el tamaño y la cabecera en ui/dialog.tsx.";
        expect(modal.x, `${framed}`).toBeGreaterThan(0);
        expect(modal.y, `${framed}`).toBeGreaterThan(0);
        expect(await exit.innerText(), `${framed}`).toBe("");
        expect(await exit.locator("svg").isVisible(), `${framed}`).toBe(true);
        const exitPosition = await exit.boundingBox();

        await comparePair(page, "4", "6");
        await dialog.getByText("el último cambio").first().waitFor();
        const stats = dialog.getByRole("table", { name: "Las dos versiones en números" });
        await stats.waitFor();
        expect(await stats.getByRole("columnheader").allTextContents(), `${issue}`).toEqual(["V4", "V6", "Diferencia"]);
        const ratios = await dialog.locator("ins,del").evaluateAll((marks) => {
          // El resaltado es translúcido. Componerlo sobre el fondo real antes de medir el contraste.
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 1;
          const context = canvas.getContext("2d")!;
          function luminance() {
            const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => channel / 255).map(
              (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4),
            );
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          }
          function paint(color: string) {
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
          }
          return marks.map((mark) => {
            const layers = [];
            for (let node: Element | null = mark; node; node = node.parentElement)
              layers.unshift(getComputedStyle(node).backgroundColor);
            paint("white");
            layers.forEach(paint);
            const background = luminance();
            paint(getComputedStyle(mark).color);
            const ink = luminance();
            return (Math.max(background, ink) + 0.05) / (Math.min(background, ink) + 0.05);
          });
        });
        const contrast =
          "ERROR: los cambios se leen mal. POR QUÉ: el texto necesita contraste sobre el resaltado. CÓMO: revisá Words en version-comparison.tsx.";
        expect(ratios.length, `${contrast}`).toBeGreaterThan(0);
        expect(Math.min(...ratios), `${contrast}`).toBeGreaterThanOrEqual(4.5);
        expect(await dialog.getByText("Esto estuvo solo en la cinco").count(), `${issue}`).toBe(0);
        await dialog.getByRole("button", { name: "Invertir la comparación" }).press("Enter");
        expect(await dialog.getByLabel("Desde", { exact: true }).inputValue()).toBe("6");
        expect(await dialog.getByLabel("Hasta", { exact: true }).inputValue()).toBe("4");
        await comparePair(page, "4", "5");
        await dialog.getByText("Esto estuvo solo en la cinco").waitFor();
        await comparePair(page, "5", "5");
        await dialog.getByText("Sin diferencias").waitFor();
        expect(await overflow(page)).toBeLessThanOrEqual(0);

        expect(await exit.boundingBox(), `${framed}`).toEqual(exitPosition);
        // an open tooltip takes the first Escape, also while it fades
        await dialog.getByLabel("Hasta", { exact: true }).focus();
        await expect
          .poll(() => page.locator('[data-slot="tooltip-content"][data-state]').count(), { timeout: 5000 })
          .toBe(0);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden", timeout: 5000 });
        expect(await line.innerText()).toBe("Abrí las dos y escribí esto a mano.");
        await expect.poll(() => opener.evaluate((button) => button === document.activeElement)).toBe(true);

        // a phrase of V4 over the text of now, after looking at the whole V4
        await page.keyboard.press("Enter");
        await comparePair(page, "4", "6");
        await dialog.getByRole("button", { name: "Recuperar V4 entera" }).press("Enter");
        await dialog.getByRole("button", { name: "Guardar como V10" }).waitFor();
        await dialog.getByRole("button", { name: "Volver" }).press("Enter");
        await dialog
          .getByRole("listitem")
          .filter({ hasText: "Compará la hora de cada una." })
          .getByRole("button", { name: "Recuperar de V4" })
          .press("Enter");
        // the text around it changed, so the person says where it goes
        await dialog.getByText("Elegí dónde va esta frase").waitFor();
        // without a place there is nothing to save: that preview was of the whole version
        expect(await dialog.getByRole("button", { name: /^Guardar como V/ }).count(), `${issue}`).toBe(0);
        const destination = dialog.getByRole("button", { name: "En lugar de «Mirá quién la tocó.»" });
        const handle = dialog.getByText("Arrastrá desde acá o elegí un lugar", { exact: true });
        if (process.env.SHOT)
          await page.screenshot({ path: process.env.SHOT + "/place-" + name + "-" + screen + ".png" });
        if (screen === "celular") await destination.press("Enter");
        else await handle.dragTo(destination);
        expect(await destination.getAttribute("aria-pressed"), `${issue}`).toBe("true");
        await dialog.getByText("Todavía no se guardó nada.").waitFor();
        await dialog.getByRole("button", { name: "Guardar como V10" }).press("Enter");
        await dialog.getByText("Guardaste V10.").waitFor();
        // El cierre puede demorar más de lo habitual antes de que Radix libere el foco.
        await page.addStyleTag({
          content: '[role="dialog"][data-state="closed"] { animation-duration: 600ms !important }',
        });
        await page.keyboard.press("Escape");
        const reopened = page.getByRole("button", { name: "Versiones, V10", exact: true });
        await reopened.waitFor();
        await expect
          .poll(() => reopened.evaluate((button) => button === document.activeElement), {
            message:
              "ERROR: Versiones perdió el foco después de guardar. POR QUÉ: impide seguir con el teclado. CÓMO: revisá onCloseAutoFocus en document-history-dialog.tsx.",
          })
          .toBe(true);

        await app.restart();
        await page.reload();
        await reopened.waitFor();
        const saved = await read(page, `/api/preproduction/scripts/${id}`);
        expect(
          saved.partes.map(({ texto }: { texto: string }) => texto),
          `${issue}`,
        ).toEqual(["Abrí las dos y escribí esto a mano.", "Compará la hora de cada una.", LAST]);
        const history = await read(page, `/api/history/scripts/${id}`);
        expect(history.revisions.map(({ number }: { number: number }) => number)).toEqual([
          10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
        ]);
        for (const [index, lines] of VERSIONS.entries()) {
          const { content } = await read(page, `/api/history/scripts/${id}/${index + 1}`);
          expect(
            content.partes.map(({ texto }: { texto: string }) => texto),
            `${issue}`,
          ).toEqual(lines);
        }
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it.each([
    ["celular", PHONE],
    ["computadora", COMPUTER],
  ])(
    "vuelve a encontrar una versión con nombre y estrella sin cambiarla (%s)",
    async (screen, viewport) => {
      const lost =
        "ERROR: no se encontró la versión marcada o cambió. POR QUÉ: la estrella y el nombre sirven para volver a ella y " +
        "no aprueban ni crean otra. CÓMO: revisá app/history/version-marks.tsx y version-figures.tsx.";
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(10_000);
        const id = `20261229-1${name === "webkit" ? 1 : 0}${screen === "celular" ? "0013" : "0014"}`;
        await saveScript(page, id);
        const before = await read(page, `/api/history/scripts/${id}/3`);
        const readAs = async (rubric: string, pace: number, score: number) => {
          const { versions } = await read(page, `/api/preproduction/scripts/${id}/verdicts`);
          const reading = await page.request.post(`${app.url}/api/preproduction/scripts/${id}/verdicts`, {
            data: {
              fingerprint: `${id}-${rubric}-${pace}`,
              decision: "blocked",
              score,
              rubric,
              pace,
              basis: { audience: "a".repeat(64), references: [] },
              best: 1,
              blind: true,
              missing: [],
              observations: [],
              impressions: { 1: { understood: "Dos planillas.", expects: "La última.", leave: "Si tarda." } },
              versions: versions.map(({ opening, id: version }: { opening: number; id: string }) => ({
                opening,
                id: version,
              })),
            },
          });
          expect(reading.status(), `${lost}`).toBe(200);
        };
        await readAs("reglas-1", 2.7, 6.5);
        await page.goto(`${app.url}/preproduction#/g/${id}`);
        const opener = page.getByRole("button", { name: /^Versiones, V8/ });
        await opener.press("Enter");
        const dialog = dialogOf(page);
        const list = dialog.getByRole("list", { name: "Versiones", exact: true });
        // a phone folds the list to leave room for the text
        const unfold = async () => {
          await dialog.getByText("8 versiones").waitFor({ state: "attached" });
          if (screen === "celular") await dialog.getByText("8 versiones").click();
        };
        await unfold();

        // what could not be saved is not shown as saved
        await page.route("**/mark", (route) => route.abort());
        await dialog.getByRole("button", { name: "Marcar la V3 como favorita" }).press("Enter");
        await page.getByText(/^No se pudo guardar en la V3/).waitFor();
        await dialog.getByRole("button", { name: "Marcar la V3 como favorita", pressed: false }).waitFor();
        await page.unroute("**/mark");

        await dialog.getByRole("button", { name: "Marcar la V3 como favorita" }).press("Enter");
        await dialog.getByRole("button", { name: "Sacar la V3 de favoritas", pressed: true }).waitFor();
        // The optimistic star can appear before the queued name and note can reach the server.
        const noteResponse = (note: string) =>
          page.waitForResponse((response) => {
            const request = response.request();
            return (
              new URL(response.url()).pathname === `/api/history/scripts/${id}/3/mark` &&
              request.method() === "PUT" &&
              request.postDataJSON()?.note === note
            );
          });
        await comparePair(page, "8", "3");
        await dialog.getByRole("button", { name: "Nombre y notas de la V3" }).press("Enter");
        const nameField = dialog.getByRole("textbox", { name: "Nombre" });
        await nameField.fill("La más corta");
        await nameField.press("Enter");
        const notes = dialog.getByRole("textbox", { name: "Notas" });
        await notes.fill("Probar este arranque");
        const [firstNote] = await Promise.all([noteResponse("Probar este arranque"), notes.press("Tab")]);
        expect(firstNote.ok(), `${lost}`).toBe(true);
        const marks = async () =>
          (await read(page, `/api/history/scripts/${id}`)).revisions.find(
            ({ number }: { number: number }) => number === 3,
          ).mark;
        await expect
          .poll(marks, { message: lost })
          .toEqual({ name: "La más corta", favorite: true, note: "Probar este arranque" });

        await notes.fill("Revisar la última frase");
        // After Tab, the previous button’s tooltip can still own the first Escape.
        await page.getByRole("tooltip").first().waitFor({ state: "hidden" });
        const [lastNote] = await Promise.all([noteResponse("Revisar la última frase"), notes.press("Escape")]);
        expect(lastNote.ok(), `${lost}`).toBe(true);
        await dialog.waitFor({ state: "hidden" });
        await expect.poll(marks, { message: lost }).toMatchObject({ note: "Revisar la última frase" });
        await app.restart();
        await page.reload();
        await opener.press("Enter");
        await unfold();
        await dialog.getByRole("button", { name: "Solo favoritas" }).press("Enter");
        expect(await list.getByRole("listitem").count(), `${lost}`).toBe(1);
        await list.getByRole("button", { name: /^V3 · La más corta/ }).press("Enter");
        await dialog.getByText("Primera vuelta.").waitFor({ state: "hidden" });
        expect(await read(page, `/api/history/scripts/${id}/3`), `${lost}`).toEqual(before);
        expect((await read(page, `/api/history/scripts/${id}`)).revisions, `${lost}`).toHaveLength(8);

        // its numbers next to those of a version that was read: the star is not a grade
        await comparePair(page, "8", "3");
        const numbers = dialog.getByRole("table", { name: "Las dos versiones en números" });
        const row = (title: string) => numbers.getByRole("row", { name: new RegExp(`^${title}`) });
        await row("Evaluación").getByText("Sin leer").waitFor();
        expect(await row("Evaluación").textContent(), `${lost}`).toContain("Falta leer una");
        expect(await row("Palabras").getByRole("cell").count(), `${lost}`).toBe(3);
        expect(await row("Avisos").count(), `${lost}`).toBe(0);
        expect(await overflow(page), `${lost}`).toBeLessThanOrEqual(0);
        const wide = await numbers.evaluate(
          (table) => table.getBoundingClientRect().right - table.parentElement!.getBoundingClientRect().right,
        );
        expect(wide, `${lost}`).toBeLessThanOrEqual(1);
        // two readings with other rules are shown, never subtracted
        const put = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
          data: { ...script(VERSIONS[7]!), cierre: "¿Y vos?" },
          headers: asClaude,
        });
        expect(put.status(), `${lost}`).toBe(200);
        await readAs("reglas-2", 2.7, 8.5);
        await page.reload();
        await page.getByRole("button", { name: /^Versiones, V9/ }).press("Enter");
        await comparePair(page, "8", "9");
        await row("Evaluación").getByText("No se comparan: usaron rúbricas distintas").waitFor();
        expect(await row("Duración estimada").textContent(), `${lost}`).toMatch(/−\d+(,\d)? s$/);
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/marks-${name}-${screen}.png` });

        const next = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
          data: { ...script(VERSIONS[7]!), cierre: "¿Con cuál te quedás?" },
          headers: asClaude,
        });
        expect(next.status(), `${lost}`).toBe(200);
        await readAs("reglas-2", 3.1, 9.5);
        await page.reload();
        await page.getByRole("button", { name: /^Versiones, V10/ }).press("Enter");
        await comparePair(page, "9", "10");
        const rating = row("Evaluación");
        await rating.getByText("Ritmos de lectura distintos", { exact: true }).waitFor();
        const wrongPace =
          "ERROR: la comparación cambió las notas o el aviso. POR QUÉ: las dos notas usan la misma rúbrica pero " +
          "ritmos distintos. CÓMO: revisá compareScores y la fila Evaluación en version-figures.tsx.";
        expect(await rating.getByRole("cell").allTextContents(), `${wrongPace}`).toEqual([
          "8,5 de 10 · hay que corregir antes de grabar",
          "9,5 de 10 · hay que corregir antes de grabar",
          "Ritmos de lectura distintos",
        ]);
        expect(await overflow(page), `${lost}`).toBeLessThanOrEqual(0);
        if (process.env.SHOT) await numbers.screenshot({ path: `${process.env.SHOT}/ritmo-${name}-${screen}.png` });
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("edita una frase propuesta y conserva el borrador al volver de la vista previa", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(5000);
      const id = name === "webkit" ? "20261229-921111" : "20261229-921112";
      const path = app.url + "/api/preproduction/scripts/" + id;
      const put = await page.request.put(path, { data: script([FIRST, LAST]), headers: asClaude });
      expect(put.status(), `${issue}`).toBe(200);
      const candidate = await page.request.post(app.url + "/api/history/scripts/" + id + "/candidates", {
        data: { ganchos: [{ dice: "¿Cuál es la más nueva?" }] },
        headers: asClaude,
      });
      expect(candidate.status(), `${issue}`).toBe(200);
      await page.goto(app.url + "/preproduction#/g/" + id);
      await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      await dialog.getByRole("button", { name: /Editar .*más nueva/ }).press("Enter");
      const field = dialog.getByRole("textbox", { name: /Tu versión de/ });
      expect(await field.inputValue(), `${issue}`).toBe("¿Cuál es la más nueva?");
      const preview = dialog.getByRole("button", { name: "Ver cómo queda" });
      await field.fill(" ");
      expect(await preview.isDisabled(), `${issue}`).toBe(true);
      const manual = "¿Cuál tiene la última fecha?";
      await field.fill(manual);
      expect(await overflow(page), `${issue}`).toBeLessThanOrEqual(0);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/manual-" + name + ".png" });
      await preview.press("Enter");
      await dialog.getByRole("article", { name: "Guion para leer" }).getByText(manual).waitFor();
      expect((await (await page.request.get(path)).json()).ganchos[0].dice, `${issue}`).toBe("¿Cuál es la última?");
      await dialog.getByRole("button", { name: "Volver" }).press("Enter");
      expect(await field.inputValue(), `${issue}`).toBe(manual);
      await field.fill("¿Cuál tiene la fecha más reciente?");
      await preview.press("Enter");
      await dialog.getByRole("button", { name: "Guardar como V2" }).press("Enter");
      await dialog.getByText("Guardaste V2.").waitFor();
      expect((await (await page.request.get(path)).json()).ganchos[0].dice, `${issue}`).toBe(
        "¿Cuál tiene la fecha más reciente?",
      );
    } finally {
      await browser.close();
    }
  }, 30000);

  it("omite la acción de quitar una frase ausente en una propuesta anterior", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      page.setDefaultTimeout(5000);
      const id = name === "webkit" ? "20261229-951111" : "20261229-951112";
      const path = app.url + "/api/preproduction/scripts/" + id;
      const save = async (text: string) =>
        page.request.put(path, { data: script([FIRST, text, LAST]), headers: asClaude });
      expect((await save("Acá guardabas los libros.")).status(), `${issue}`).toBe(200);
      const candidate = await page.request.post(app.url + "/api/history/scripts/" + id + "/candidates", {
        data: { partes: script([FIRST, "¿Cuántos llamados recibiste?", LAST]).partes },
        headers: asClaude,
      });
      expect(candidate.status(), `${issue}`).toBe(200);
      expect((await save("Separá las compras por mes.")).status(), `${issue}`).toBe(200);
      await page.goto(app.url + "/preproduction#/g/" + id);
      await page.getByRole("button", { name: /^Versiones, V2/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      await dialog.getByText(/No hace falta quitarla/).waitFor();
      expect(await dialog.getByRole("checkbox").count(), `${issue}`).toBe(1);
      expect(await dialog.getByRole("checkbox", { name: /Incluir esta frase/ }).isVisible(), `${issue}`).toBe(true);
      await dialog.getByRole("checkbox", { name: /Incluir esta frase/ }).click();
      const end = dialog.getByRole("button", { name: "Al final", exact: true });
      await dialog.getByText("Arrastrá desde acá o elegí un lugar", { exact: true }).dragTo(end);
      expect(await end.getAttribute("aria-pressed"), `${issue}`).toBe("true");
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/absent-" + name + ".png" });
      await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
      await dialog.getByText("Todavía no se guardó nada.").waitFor();
      expect((await (await page.request.get(path)).json()).partes[1].texto, `${issue}`).toBe(
        "Separá las compras por mes.",
      );
    } finally {
      await browser.close();
    }
  }, 30000);

  it("resuelve por partes una propuesta tardía sin pisar lo escrito a mano ni en otra pestaña", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(10_000);
      const id = `20261229-1${name === "webkit" ? 1 : 0}0002`;
      const path = `${app.url}/api/preproduction/scripts/${id}`;
      const lines = [FIRST, "Mirá la hora.", LAST];
      const put = await page.request.put(path, { data: script(lines), headers: asClaude });
      expect(put.status(), `${issue}`).toBe(200);
      const proposed = script(["Abrí las dos a la vez.", "Compará la hora.", LAST]);
      const candidate = await page.request.post(`${app.url}/api/history/scripts/${id}/candidates`, {
        data: { partes: proposed.partes },
        headers: asClaude,
      });
      expect(candidate.status(), `${issue}`).toBe(200);

      await page.goto(`${app.url}/preproduction#/g/${id}`);
      const second = page.getByRole("textbox", { name: "Línea 2", exact: true });
      await second.fill("Mirá la hora de cada archivo.");
      // the text it was written from does not arrive at first: trying again brings it
      const invalidRequests: string[] = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname === `/api/history/scripts/${id}/0`) invalidRequests.push(request.method());
      });
      const base = `**/api/history/scripts/${id}/1`;
      await page.route(base, (route) => route.abort());
      await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      const again = dialog.getByRole("button", { name: "Probar de nuevo" });
      await again.waitFor();
      await again.focus();
      await page.unroute(base);
      await page.keyboard.press("Enter");
      await dialog.getByText("La propuesta parte de una versión anterior.").waitFor();
      expect(
        invalidRequests,
        "ERROR: se consultó V0. POR QUÉ: el borrador no tiene número. CÓMO: reintentá solo las versiones guardadas en useVersionContent.",
      ).toEqual([]);
      const mine = dialog.getByRole("listitem").filter({ hasText: "Texto actual:" });
      await mine.getByText("Mirá la hora de cada archivo.").waitFor();
      expect(await mine.getByRole("checkbox").isChecked(), `${issue}`).toBe(false);
      await dialog.getByText("1 de 2 cambios elegidos").waitFor();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      // what was left out stays out after looking at the preview
      const theirs = dialog.getByRole("checkbox", { checked: true });
      await theirs.press("Space");
      await mine.getByRole("checkbox").press("Space");
      await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
      await dialog.getByText("Todavía no se guardó nada.").waitFor();
      await dialog.getByRole("button", { name: "Volver" }).press("Enter");
      expect(await mine.getByRole("checkbox").isChecked(), `${issue}`).toBe(true);
      expect(await theirs.count(), `${issue}`).toBe(1);
      await mine.getByRole("checkbox").press("Space");
      await dialog.getByRole("checkbox").first().press("Space");
      await dialog.getByText("1 de 2 cambios elegidos").waitFor();
      expect(await mine.getByRole("checkbox").isChecked()).toBe(false);
      await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
      await dialog.getByText("Todavía no se guardó nada.").waitFor();

      const reading = dialog.getByRole("article", { name: "Guion para leer" });
      await reading.waitFor();
      expect(await reading.locator("p").allTextContents(), `${issue}`).toEqual([
        "¿Cuál es la última?",
        "Abrí las dos a la vez.",
        "Mirá la hora de cada archivo.",
        LAST,
        "¿Cómo las distinguís?",
      ]);
      expect(await reading.locator("del,ins").count(), `${issue}`).toBe(0);
      const compare = dialog.getByRole("button", { name: "Comparar con el guion actual" });
      await compare.press("Enter");
      await dialog.getByText("Antes", { exact: true }).first().waitFor();
      await compare.press("Enter");
      // another tab writes while the preview is open
      const live = await (await page.request.get(path)).json();
      const other = await page.request.post(path, { data: { cierre: "¿Y vos?", editado: live.editado } });
      expect(other.status(), `${issue}`).toBe(200);
      await dialog.getByRole("button", { name: /^Guardar como V/ }).press("Enter");
      await dialog.getByText("El documento cambió mientras elegías.").waitFor();
      const kept = await (await page.request.get(path)).json();
      expect(kept.partes[0].texto, `${issue}`).toBe(FIRST);

      await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
      await dialog.getByRole("button", { name: /^Guardar como V/ }).press("Enter");
      await dialog.getByText(/^Guardaste V/).waitFor();
      expect(await dialog.getByText("Propuestas pendientes").count()).toBe(0);
      const saved = await (await page.request.get(path)).json();
      expect([saved.partes.map(({ texto }: { texto: string }) => texto), saved.cierre], `${issue}`).toEqual([
        ["Abrí las dos a la vez.", "Mirá la hora de cada archivo.", LAST],
        "¿Y vos?",
      ]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("mantiene el encabezado de Versiones a la vista al elegir cambios con el teclado", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      const title = `Planilla ${name}`;
      const body =
        "Abrí la planilla del lunes.\n\nRevisá la fecha de la primera columna.\n\nGuardá una copia en el escritorio.";
      const idea = await (
        await page.request.post(`${app.url}/api/ideas`, { data: { title, body }, headers: asClaude })
      ).json();
      const proposal = body.replace("lunes", "martes").replace("primera", "segunda").replace("escritorio", "servidor");
      const response = await page.request.post(`${app.url}/api/history/ideas/${idea.id}/candidates`, {
        data: { body: proposal },
        headers: asClaude,
      });
      expect({ [issue]: response.status() }).toEqual({ [issue]: 200 });
      await page.goto(`${app.url}/ideas`);
      await page.getByRole("button", { name: `Versiones de «${title}»` }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      await dialog.getByRole("checkbox", { name: /segunda columna/ }).press("Space");
      await dialog.getByText("2 de 3 cambios elegidos").waitFor();
      await dialog.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((a) => a.finished));
      });
      const heading = dialog.getByRole("heading", { name: "Versiones", exact: true });
      const reason =
        "ERROR: el título de Versiones quedó recortado. POR QUÉ: al enfocar una casilla se desplazó también el diálogo. " +
        "CÓMO: revisá el tamaño large en web/src/ui/dialog.tsx para que solo se desplace la lista.";
      const titleBox = await heading.boundingBox();
      const panel = await dialog.boundingBox();
      if (!titleBox || !panel || titleBox.y < panel.y) throw new Error(reason);
    } finally {
      await browser.close();
    }
  });

  it.each([
    ["celular", PHONE],
    ["computadora", COMPUTER],
  ])(
    "suma dos de tres cambios de Faro, avisa los que van juntos y un doble clic guarda una sola versión (%s)",
    async (screen, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(10_000);
        const title = `Planillas en ${name} (${screen})`;
        const paragraphs = [FIRST, "Compará la hora del último cambio.", LAST];
        const data = { title, body: paragraphs.join("\n\n"), tags: ["orden"] };
        const idea = await (await page.request.post(`${app.url}/api/ideas`, { data, headers: asClaude })).json();
        const message = "a1b2c3d4e5f6";
        await page.request.post(`${app.url}/api/ideas/${idea.id}/messages`, {
          data: { id: message, text: "Hacela más corta", provider: "claude" },
        });
        // two changes that say the same thing in another place, and one of its own
        const body = ["Abrí las dos planillas y compará la hora del último cambio.", "Borrá la más vieja."].join(
          "\n\n",
        );
        const reply = await page.request.post(`${app.url}/api/ideas/${idea.id}/reply`, {
          data: { answers: message, message: "Junté dos pasos.", body, tags: ["archivos"], version: idea.draft.id },
          headers: asClaude,
        });
        expect(reply.status(), `${issue}`).toBe(200);
        const stored = async () =>
          (await read(page, "/api/ideas")).ideas.find((one: { id: string }) => one.id === idea.id);
        expect((await stored()).body, `${issue}`).toBe(data.body);

        await page.goto(`${app.url}/ideas`);
        const opener = page.getByRole("button", { name: `Versiones de «${title}»` });
        await opener.press("Enter");
        const dialog = dialogOf(page);
        await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
        const boxes = dialog.getByRole("checkbox");
        await boxes.first().waitFor();
        const total = await boxes.count();
        const tags = dialog.getByRole("checkbox", { name: "Sumar el cambio de «Etiquetas»" });
        await tags.press("Space");
        expect(await dialog.getByText("Va junto con").count(), `${issue}`).toBe(0);
        await dialog.getByText(`${total - 1} de ${total} cambios elegidos`).waitFor();

        // one of the two that go together stays out: it says so here and before saving, and one press brings it back
        const merged = dialog.getByRole("checkbox", { name: /Abrí las dos planillas y compará/ });
        await merged.press("Space");
        await dialog.getByText("Va junto con").first().waitFor();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
        await dialog.getByText("Sumás solo una parte de cambios que van juntos.").waitFor();
        await dialog.getByRole("button", { name: "Volver" }).press("Enter");
        await dialog
          .getByRole("button", { name: /^Sumar (los dos|todos)$/ })
          .first()
          .press("Enter");
        expect(await merged.isChecked(), `${issue}`).toBe(true);
        await expect.poll(() => dialog.getByText("Va junto con").count()).toBe(0);

        await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
        await dialog.getByRole("button", { name: "Guardar como V2" }).dblclick();
        await dialog.getByText("Guardaste V2.").waitFor();
        expect([(await stored()).body, (await stored()).tags], `${issue}`).toEqual([body, ["orden"]]);
        const saved = await read(page, `/api/history/ideas/${idea.id}`);
        expect(saved.revisions, `${issue}`).toMatchObject([{ number: 2, source: { partial: true } }, { number: 1 }]);
        expect(saved.candidates, `${issue}`).toEqual([]);

        await page.reload();
        await opener.press("Enter");
        await comparePair(page, "1", "2");
        await dialog.getByText("Borrá", { exact: false }).first().waitFor();
        expect(await dialog.getByText("archivos").count(), `${issue}`).toBe(0);
      } finally {
        await browser.close();
      }
    },
    60_000,
  );

  it("avisa si el título cambia un dato y el texto se queda con el anterior", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(10_000);
      const title = `Dos planillas en ${name}`;
      const idea = await (
        await page.request.post(`${app.url}/api/ideas`, {
          data: { title, body: "Abrí las dos planillas." },
          headers: asClaude,
        })
      ).json();
      const message = "b1b2c3d4e5f6";
      await page.request.post(`${app.url}/api/ideas/${idea.id}/messages`, {
        data: { id: message, text: "Son tres", provider: "claude" },
      });
      const proposal = { title: title.replace("Dos", "Tres"), body: "Abrí las tres planillas." };
      const reply = await page.request.post(`${app.url}/api/ideas/${idea.id}/reply`, {
        data: { answers: message, message: "Ahora son tres.", ...proposal, version: idea.draft.id },
        headers: asClaude,
      });
      expect(reply.status(), `${issue}`).toBe(200);
      await page.goto(`${app.url}/ideas`);
      await page.getByRole("button", { name: `Versiones de «${title}»` }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      await dialog.getByRole("checkbox", { name: /Abrí las tres planillas/ }).press("Space");
      await dialog.getByText("Va junto con").first().waitFor();
      await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
      await dialog.getByText("Sumás solo una parte de cambios que van juntos.").waitFor();
    } finally {
      await browser.close();
    }
  });

  it("no saca el gancho elegido sin sumar el que ocupa su lugar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(10_000);
      const id = `20261229-1${name === "webkit" ? 1 : 0}0009`;
      const path = `${app.url}/api/preproduction/scripts/${id}`;
      const other = { variantes: [{ dice: "Tu socio borró una fila." }] };
      await page.request.put(path, { data: { ...script([FIRST, LAST]), ...other }, headers: asClaude });
      // the other opening, written again, takes the place of the chosen one
      const opening = "Tu socio borró una fila ayer.";
      const candidate = await page.request.post(`${app.url}/api/history/scripts/${id}/candidates`, {
        data: { ganchos: [{ dice: opening }], variantes: [], partes: script(["Abrí las dos a la vez.", LAST]).partes },
        headers: asClaude,
      });
      expect(candidate.status(), `${issue}`).toBe(200);
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await page.getByRole("button", { name: /^Versiones/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      const added = dialog.getByRole("checkbox", { name: /una fila ayer/ });
      await added.press("Space");
      await dialog.getByText("Un cambio no puede entrar sin el que va con él.").waitFor();
      const preview = dialog.getByRole("button", { name: "Ver cómo queda" });
      expect(await preview.isDisabled(), `${issue}`).toBe(true);
      await dialog.getByRole("button", { name: "Sumar los dos" }).press("Enter");
      expect(await added.isChecked(), `${issue}`).toBe(true);
      expect(await preview.isEnabled(), `${issue}`).toBe(true);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it.each(["ideas", "scripts"] as const)(
    "conserva cada estado de un texto largo al aceptar, recargar, restaurar y volver al original (%s)",
    async (kind) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: PHONE });
        page.setDefaultTimeout(10_000);
        const original = Array.from({ length: 40 }, (_, index) => `Abrí la planilla ${index + 1} y anotá los cambios.`);
        const edited = [...original];
        edited[19] = "Esta la cambié a mano.";
        const proposed = [...edited];
        proposed[30] = "Esta la propuso Faro.";
        const written = (lines: string[]) =>
          kind === "ideas" ? { body: lines.join("\n\n") } : { partes: lines.map((texto) => ({ texto })) };
        let id = `20261229-1${name === "webkit" ? 1 : 0}0004`;
        let document = `/api/preproduction/scripts/${id}`;
        if (kind === "ideas") {
          const data = { title: `Largo en ${name}`, ...written(original) };
          ({ id } = await (await page.request.post(`${app.url}/api/ideas`, { data, headers: asClaude })).json());
          document = `/api/ideas/${id}`;
          await page.request.patch(app.url + document, { data: written(edited), headers: asClaude });
        } else
          for (const lines of [original, edited])
            await page.request.put(app.url + document, { data: script(lines), headers: asClaude });
        const candidate = await page.request.post(`${app.url}/api/history/${kind}/${id}/candidates`, {
          data: written(proposed),
          headers: asClaude,
        });
        expect(candidate.status(), `${issue}`).toBe(200);
        const versions = async () => {
          const { revisions } = await read(page, `/api/history/${kind}/${id}`);
          const numbers: number[] = revisions.map(({ number }: { number: number }) => number).toReversed();
          return Promise.all(
            numbers.map(async (number) => linesOf((await read(page, `/api/history/${kind}/${id}/${number}`)).content)),
          );
        };

        await page.goto(kind === "ideas" ? `${app.url}/ideas` : `${app.url}/preproduction#/g/${id}`);
        const opener = page.getByRole("button", {
          name: kind === "ideas" ? `Versiones de «Largo en ${name}»` : /^Versiones, V/,
        });
        const dialog = dialogOf(page);
        const save = async (number: number) => {
          await dialog.getByRole("button", { name: `Guardar como V${number}` }).press("Enter");
          await dialog.getByText(`Guardaste V${number}.`).waitFor();
        };
        await opener.press("Enter");
        await dialog.getByRole("button", { name: /^Propuesta sobre V2/ }).press("Enter");
        await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
        await save(3);
        await page.reload();
        await opener.press("Enter");
        // what was accepted is still there to be compared
        await comparePair(page, "2", "3");
        await dialog.getByText("propuso Faro").waitFor();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await comparePair(page, "1", "3");
        await dialog.getByRole("button", { name: "Recuperar V1 entera" }).press("Enter");
        await save(4);
        await dialog.getByRole("button", { name: "Deshacer" }).press("Enter");
        await save(5);
        expect(await versions(), `${issue}`).toEqual([original, edited, proposed, original, proposed]);
      } finally {
        await browser.close();
      }
    },
    60_000,
  );

  it.each(["ideas", "scripts"] as const)(
    "no guarda una vista previa vieja cuando otra pestaña escribió, y no se cierra mientras guarda (%s)",
    async (kind) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: COMPUTER });
        page.setDefaultTimeout(10_000);
        const written = (lines: string[]) =>
          kind === "ideas" ? { body: lines.join("\n\n") } : { partes: lines.map((texto) => ({ texto })) };
        const [old, recent] = [
          ["Uno viejo acá.", LAST],
          ["Uno nuevo acá.", LAST],
        ];
        const theirs = "Frase de la otra pestaña.";
        let id = `20261229-1${name === "webkit" ? 1 : 0}0005`;
        let document = `/api/preproduction/scripts/${id}`;
        if (kind === "ideas") {
          const data = { title: `Dos pestañas en ${name}`, ...written(old) };
          ({ id } = await (await page.request.post(`${app.url}/api/ideas`, { data, headers: asClaude })).json());
          document = `/api/ideas/${id}`;
          await page.request.patch(app.url + document, { data: written(recent), headers: asClaude });
        } else
          for (const lines of [old, recent])
            await page.request.put(app.url + document, { data: script(lines), headers: asClaude });
        await page.goto(kind === "ideas" ? `${app.url}/ideas` : `${app.url}/preproduction#/g/${id}`);
        await page
          .getByRole("button", { name: kind === "ideas" ? `Versiones de «Dos pestañas en ${name}»` : /^Versiones, V2/ })
          .press("Enter");
        const dialog = dialogOf(page);
        const recoverOld = () => dialog.getByRole("button", { name: "Recuperar de V1" }).first().press("Enter");
        await comparePair(page, "1", "2");
        await recoverOld();
        await dialog.getByText("Todavía no se guardó nada.").waitFor();
        const title = dialog.getByRole("heading", { name: "Recuperar una frase de V1" });
        expect(await title.evaluate((heading) => heading === heading.ownerDocument.activeElement)).toBe(true);

        const data = written([theirs, ...recent]);
        if (kind === "ideas") await page.request.patch(app.url + document, { data, headers: asClaude });
        else await page.request.put(app.url + document, { data: script([theirs, ...recent]), headers: asClaude });
        // back to this tab: the page brings the versions again
        await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
        await dialog.getByText("El documento cambió mientras elegías.").waitFor();
        expect(await dialog.getByRole("button", { name: /^Guardar como V/ }).count(), `${issue}`).toBe(0);
        await dialog.getByRole("button", { name: "Ver cómo está ahora" }).press("Enter");
        await comparePair(page, "1", "3");
        await recoverOld();

        const gate: { open?: () => void } = {};
        const held = new Promise<void>((resolve) => (gate.open = resolve));
        await page.route(`**/api/history/${kind}/*/apply`, async (route) => {
          if (!route.request().postDataJSON().preview) await held;
          await route.continue();
        });
        await dialog.getByRole("button", { name: "Guardar como V4" }).press("Enter");
        await dialog.getByRole("button", { name: "Guardando…" }).waitFor();
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
        expect(await dialog.isVisible(), `${issue}`).toBe(true);
        gate.open?.();
        await dialog.getByText("Guardaste V4.").waitFor();
        const { content } = await read(page, `/api/history/${kind}/${id}/4`);
        expect(linesOf(content), `${issue}`).toEqual([theirs, ...old]);
      } finally {
        await browser.close();
      }
    },
    60_000,
  );

  it("abre las versiones recién cuando se guardó lo último que se escribió", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      page.setDefaultTimeout(10_000);
      const id = `20261229-1${name === "webkit" ? 1 : 0}0006`;
      const path = `/api/preproduction/scripts/${id}`;
      await page.request.put(app.url + path, { data: script([FIRST, LAST]), headers: asClaude });
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      let refuse = false;
      await page.route(`**${path}`, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        if (refuse) return route.abort();
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return route.continue();
      });
      const line = page.getByRole("textbox", { name: "Línea 1", exact: true });
      await line.fill("Esto se guarda despacio.");
      await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.waitFor();
      expect((await read(page, path)).partes[0].texto, `${issue}`).toBe("Esto se guarda despacio.");
      await dialog.getByText("Esto se guarda despacio").first().waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });

      // what is only on screen would look saved in the comparison
      refuse = true;
      await line.fill("Esto no se pudo guardar.");
      await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
      await page.waitForTimeout(1200);
      expect(await dialog.count(), `${issue}`).toBe(0);
      expect(await line.innerText()).toBe("Esto no se pudo guardar.");
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("avisa antes de guardar qué relación ya no se puede recuperar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(10_000);
      const create = async (data: object) =>
        (await page.request.post(`${app.url}/api/ideas`, { data, headers: asClaude })).json();
      const related = await create({ title: "La que se borra", body: "Una." });
      const { id } = await create({
        title: `Con relación en ${name}`,
        body: "Con vínculo.",
        links: [{ id: related.id, kind: "related" }],
      });
      await page.request.patch(`${app.url}/api/ideas/${id}`, {
        data: { body: "Sin él.", links: [] },
        headers: asClaude,
      });
      await page.request.delete(`${app.url}/api/ideas/${related.id}`);
      await page.goto(`${app.url}/ideas`);
      await page.getByRole("button", { name: `Versiones de «Con relación en ${name}»` }).press("Enter");
      const dialog = dialogOf(page);
      await comparePair(page, "1", "2");
      await dialog.getByRole("button", { name: "Recuperar V1 entera" }).press("Enter");
      await dialog.getByText("Hay algo que ya no se puede recuperar.").waitFor();
      await expect.poll(() => dialog.getByText("El vínculo con una idea borrada").count(), { message: issue }).toBe(1);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("deja el borrador igual si no se puede traer una versión y sigue al reintentar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      page.setDefaultTimeout(10_000);
      const id = `20261229-1${name === "webkit" ? 1 : 0}0003`;
      await saveScript(page, id);
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      const line = page.getByRole("textbox", { name: "Línea 1", exact: true });
      await line.fill("Esto lo escribí yo.");
      await page.route(`**/api/history/scripts/${id}/4`, (route) => route.abort());
      await page.getByRole("button", { name: /^Versiones, V8/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByText("Esto lo escribí yo.").first().waitFor();
      await comparePair(page, "4", "6");
      await dialog.getByText("No se pudo traer esa versión.").waitFor();
      await page.unroute(`**/api/history/scripts/${id}/4`);
      await dialog.getByRole("button", { name: "Probar de nuevo" }).press("Enter");
      await dialog.getByText("el último cambio").first().waitFor();
      const closing = dialog.getByLabel("Hasta", { exact: true });
      await closing.focus();
      await closing.press("Escape");
      expect(await line.innerText()).toBe("Esto lo escribí yo.");
      const history = await read(page, `/api/history/scripts/${id}`);
      expect(history.revisions, `${issue}`).toHaveLength(8);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("recupera una idea entera después de una caída de red, sin repetir la versión", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      page.setDefaultTimeout(10_000);
      const { id } = await (
        await page.request.post(`${app.url}/api/ideas`, {
          data: { title: `Planillas en ${name}`, body: "Con la hora a la vista." },
          headers: asClaude,
        })
      ).json();
      await page.request.patch(`${app.url}/api/ideas/${id}`, { data: { body: "Sin la hora." }, headers: asClaude });
      await page.goto(`${app.url}/ideas`);
      const opener = page.getByRole("button", { name: `Versiones de «Planillas en ${name}»` });
      await opener.press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: "Recuperar V1 entera" }).press("Enter");
      await dialog.getByText("Todavía no se guardó nada.").waitFor();

      // it was written and the answer got lost on the way
      await page.route("**/api/history/ideas/*/apply", async (route) => {
        await route.fetch();
        await route.abort();
        await page.unroute("**/api/history/ideas/*/apply");
      });
      await dialog.getByRole("button", { name: "Guardar como V3" }).press("Enter");
      await dialog.getByRole("button", { name: "Probar de nuevo" }).press("Enter");
      await dialog.getByText("Guardaste V3.").waitFor();
      await page.keyboard.press("Escape");
      await expect.poll(() => opener.evaluate((button) => button === document.activeElement)).toBe(true);
      const history = await read(page, `/api/history/ideas/${id}`);
      expect(
        history.revisions.map(({ number }: { number: number }) => number),
        `${issue}`,
      ).toEqual([3, 2, 1]);
      const row = page.getByRole("listitem", { name: `Planillas en ${name}`, exact: true });
      await row.getByText("Con la hora a la vista.").waitFor();
    } finally {
      await browser.close();
    }
  }, 60_000);
});
