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

        await comparePair(page, "4", "6");
        await dialog.getByText("el último cambio").first().waitFor();
        expect(await dialog.getByText("Esto estuvo solo en la cinco").count(), `${issue}`).toBe(0);
        await dialog.getByRole("button", { name: "Invertir la comparación" }).press("Enter");
        expect(await dialog.getByLabel("Desde", { exact: true }).inputValue()).toBe("6");
        expect(await dialog.getByLabel("Hasta", { exact: true }).inputValue()).toBe("4");
        await comparePair(page, "4", "5");
        await dialog.getByText("Esto estuvo solo en la cinco").waitFor();
        await comparePair(page, "5", "5");
        await dialog.getByText("Sin diferencias").waitFor();
        expect(await overflow(page)).toBeLessThanOrEqual(0);

        // an open tooltip takes the first Escape, also while it fades
        await dialog.getByLabel("Hasta", { exact: true }).focus();
        await expect
          .poll(() => page.locator('[data-slot="tooltip-content"][data-state]').count(), { timeout: 5000 })
          .toBe(0);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden", timeout: 5000 });
        expect(await line.innerText()).toBe("Abrí las dos y escribí esto a mano.");
        await expect.poll(() => opener.evaluate((button) => button === document.activeElement)).toBe(true);

        // a phrase of V4 over the text of now
        await page.keyboard.press("Enter");
        await comparePair(page, "4", "6");
        await dialog
          .getByRole("listitem")
          .filter({ hasText: "Compará la hora de cada una." })
          .getByRole("button", { name: "Recuperar de V4" })
          .press("Enter");
        // the text around it changed, so the person says where it goes
        await dialog.getByText("Elegí dónde va esta frase").waitFor();
        await dialog.getByLabel("¿Dónde va?").selectOption({ label: "En lugar de «Mirá quién la tocó.»" });
        await dialog.getByText("Todavía no se guardó nada.").waitFor();
        await dialog.getByRole("button", { name: "Guardar como V10" }).press("Enter");
        await dialog.getByText("Guardaste V10.").waitFor();
        await page.keyboard.press("Escape");
        const reopened = page.getByRole("button", { name: "Versiones, V10", exact: true });
        await reopened.waitFor();
        await expect.poll(() => reopened.evaluate((button) => button === document.activeElement)).toBe(true);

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
      await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
      const dialog = dialogOf(page);
      await dialog.getByRole("button", { name: /^Propuesta sobre V1/ }).press("Enter");
      await dialog.getByText("Cambiaste el texto después de esta propuesta.").waitFor();
      const mine = dialog.getByRole("listitem").filter({ hasText: "Ahora dice:" });
      await mine.getByText("Mirá la hora de cada archivo.").waitFor();
      expect(await mine.getByRole("checkbox").isChecked(), `${issue}`).toBe(false);
      await dialog.getByText("1 de 2 cambios elegidos").waitFor();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
      await dialog.getByText("Todavía no se guardó nada.").waitFor();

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
      expect(await dialog.getByText("Propuestas sin resolver").count()).toBe(0);
      const saved = await (await page.request.get(path)).json();
      expect([saved.partes.map(({ texto }: { texto: string }) => texto), saved.cierre], `${issue}`).toEqual([
        ["Abrí las dos a la vez.", "Mirá la hora de cada archivo.", LAST],
        "¿Y vos?",
      ]);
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
      await page.getByText("Con la hora a la vista.").waitFor();
    } finally {
      await browser.close();
    }
  }, 60_000);
});
