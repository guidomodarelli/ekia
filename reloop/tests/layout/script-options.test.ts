// @vitest-environment node
/** The options of a request on the real page, on a phone and on a computer, with the keyboard: one at a time, and parts of two together. */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { versionStamp } from "../../web/src/comun/document-selection.ts";
import type { DocumentHistory } from "../../web/src/comun/revisions.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const asClaude = { "x-reloop-author": "claude" };
const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: se perdió una opción o cambió el guion. POR QUÉ: navegar, pedir otra y combinar no tocan el texto ni las otras " +
  "opciones. CÓMO: revisá app/history/option-bar.tsx y server/storage/proposal-options.ts.";
const FIRST = "Abrí las dos planillas.";
const LAST = "Quedate con la más nueva.";
const partes = (...texts: string[]) => texts.map((texto) => ({ texto }));

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

async function post(page: Page, path: string, data: object, headers = {}) {
  const answer = await page.request.post(app.url + path, { data, headers });
  expect(answer.status(), `${issue} ${await answer.text()}`).toBe(200);
  return answer.json();
}
const historyOf = async (page: Page, id: string): Promise<DocumentHistory> =>
  (await page.request.get(`${app.url}/api/history/scripts/${id}`)).json();

describe.each(Object.entries(BROWSERS))("Opciones en %s", (name, engine) => {
  it.each([
    ["celular", { width: 375, height: 812 }],
    ["computadora", { width: 1280, height: 800 }],
  ] as const)(
    "combina el inicio de la 2 con el cierre de la 4 y vuelve al original (%s)",
    async (screen, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(10_000);
        const id = `20261229-${name === "webkit" ? 21 : 20}000${screen === "celular" ? 1 : 2}`;
        const path = `/api/preproduction/scripts/${id}`;
        const base = {
          titulo: "Dos planillas",
          ganchos: [{ dice: "¿Cuál es la última?" }],
          partes: partes(FIRST, LAST),
        };
        const put = await page.request.put(app.url + path, { data: base, headers: asClaude });
        expect(put.status(), `${issue}`).toBe(200);
        const original = await (await page.request.get(app.url + path)).json();
        await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
        await post(page, `${path}/chat`, { id: "eeeeeeeeee01", text: "Dame cuatro", provider: "claude" });
        const reply = (answers: string, alternatives: object[]) =>
          post(
            page,
            `${path}/chat/reply`,
            { answers, message: "Van.", alternatives, version: versionStamp("scripts", original) },
            asClaude,
          );
        await reply("eeeeeeeeee01", [
          { approach: "Directo al dato", partes: partes("Mirá la fecha.", LAST) },
          { approach: "Desde el error", partes: partes("Se mandó la vieja.", LAST) },
          { approach: "Con una pregunta", partes: partes(FIRST, "¿Cuál manda?") },
          { approach: "Con el final antes", partes: partes(FIRST, "Mandá la última.") },
        ]);

        await page.goto(`${app.url}/preproduction#/g/${id}`);
        await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
        const dialog = page.getByRole("dialog", { name: "Versiones" });
        const heading = (title: string) => dialog.getByRole("heading", { name: title }).waitFor();
        const checkAll = async () => {
          await dialog.getByRole("checkbox", { name: /«\(vacío\)»/ }).waitFor({ state: "detached" });
          for (const box of await dialog.getByRole("checkbox").all()) await box.press("Space");
        };
        const next = dialog.getByRole("button", { name: "Opción siguiente" });
        await dialog.getByRole("button", { name: /^Opción 1 · Directo al dato/ }).press("Enter");
        await heading("Opción 1 · Directo al dato");
        await next.press("Enter");
        await heading("Opción 2 · Desde el error");
        expect(await next.evaluate((button) => button === button.ownerDocument.activeElement), `${issue}`).toBe(true);
        await dialog.getByText("2 de 4").waitFor();
        await dialog.getByRole("button", { name: "Marcar la opción 2 como favorita" }).press("Enter");
        await dialog.getByRole("button", { name: "Sacar la opción 2 de favoritas" }).waitFor();

        // nothing is chosen until the person does it, and what was taken stays while looking at others
        await dialog.getByRole("button", { name: "Combinar opciones" }).press("Enter");
        const combine = dialog.getByRole("button", { name: "Ver la combinación" });
        expect(await combine.isDisabled(), `${issue}`).toBe(true);
        const boxes = dialog.getByRole("checkbox");
        await boxes.first().focus();
        await page.keyboard.press("Tab");
        const visible = () =>
          boxes.nth(1).evaluate((box) => {
            const rect = box.getBoundingClientRect();
            return (
              document.activeElement === box &&
              box.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
            );
          });
        await expect.poll(visible, { timeout: 1800 }).toBe(true);
        await checkAll();
        await dialog.getByText("Cambios elegidos: 2 de la 2").waitFor();
        await next.press("Enter");
        await next.press("Enter");
        await heading("Opción 4 · Con el final antes");
        expect(await dialog.getByRole("checkbox", { checked: true }).count(), `${issue}`).toBe(0);
        await checkAll();
        await dialog.getByText("Cambios elegidos: 2 de la 2, 2 de la 4").waitFor();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
          `${issue}`,
        ).toBeLessThanOrEqual(0);
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/options-${name}-${screen}.png` });
        await combine.press("Enter");
        await heading("Opción 5 · Combinación de la 2 y la 4");
        await dialog.getByText("4 de 4 cambios elegidos").waitFor();
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/combined-${name}-${screen}.png` });
        await dialog.getByRole("button", { name: "Ver cómo queda" }).press("Enter");
        await dialog.getByText("Todavía no se guardó nada.").waitFor();

        // back to the original: the text was never touched and the four are still there
        await dialog.getByRole("button", { name: "Volver", exact: true }).press("Enter");
        await dialog.getByRole("button", { name: "Descartar propuesta" }).press("Enter");
        await heading("Opción 1 · Directo al dato");
        expect(await (await page.request.get(app.url + path)).json(), `${issue}`).toEqual(original);
        const left = await historyOf(page, id);
        expect([left.revisions.length, left.candidates.map((one) => [one.number, !!one.favorite])], `${issue}`).toEqual(
          [
            1,
            [
              [1, false],
              [2, true],
              [3, false],
              [4, false],
            ],
          ],
        );

        // another take joins them and leaves the favorite as it was
        await dialog.getByRole("button", { name: "Otra variante" }).press("Enter");
        await dialog.getByText("Le pediste otra variante a Faro.").waitFor();
        const { messages } = await (await page.request.get(`${app.url}${path}/chat`)).json();
        expect(messages.at(-1).variantOf, `${issue}`).toBe(left.candidates[0]!.id);
        await reply(messages.at(-1).id, [{ approach: "Más corto", partes: partes("La fecha.", LAST) }]);
        const after = await historyOf(page, id);
        expect([after.revisions.length, after.candidates.length, after.candidates[1]], `${issue}`).toEqual([
          1,
          5,
          { ...left.candidates[1], of: 6 },
        ]);
      } finally {
        await browser.close();
      }
    },
    60_000,
  );
});
