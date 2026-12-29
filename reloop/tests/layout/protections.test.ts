// @vitest-environment node
/**
 * Protecting words or an idea of a script on the real page, and what happens when a proposal touches them.
 * `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: lo protegido no se cuida como se ve. POR QUÉ: la persona cuenta con que esas palabras no cambian. CÓMO: revisá " +
  "app/document-chat/protected-texts.tsx, app/history/protected-review.tsx y server/storage/protections.ts.";
const SHOT = process.env.SHOT;

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const OPENING = "¿Cuál es la última?";
const asClaude = { "x-reloop-author": "claude" };
const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const more = (page: Page) => chatOf(page).getByRole("button", { name: "Más", exact: true });
const protectedButton = (page: Page) => chatOf(page).getByRole("button", { name: /Protegido/ });

/** Selects the whole text of an element. */
const select = (element: Locator) => element.evaluate((root) => window.getSelection()!.selectAllChildren(root));
const scriptOf = async (page: Page, id: string) =>
  await (await page.request.get(`${app.url}/api/preproduction/scripts/${id}`)).json();
const protectionsOf = async (page: Page, id: string): Promise<{ id: string; mode: string }[]> =>
  (await (await page.request.get(`${app.url}/api/history/scripts/${id}`)).json()).protections;

async function openScript(page: Page, id: string, extra: object = {}): Promise<void> {
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: "Dos planillas",
      ganchos: [{ dice: OPENING }],
      partes: [{ texto: "Compará la hora, el nombre y el tamaño." }, { texto: "Borrá la vieja." }],
      ...extra,
    },
    headers: asClaude,
  });
  expect(saved.status(), `${issue}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).waitFor();
}

describe.each(Object.entries(BROWSERS))("Lo protegido en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";

  it("en el celu y con el teclado, protege palabras y una idea, y las quita con vuelta atrás", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-4${tag}0000`;
      await openScript(page, id);
      await select(page.getByRole("textbox", { name: "Gancho", exact: true }));
      await more(page).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: "Más atrapante" }).waitFor();
      await page.getByRole("menuitem", { name: "Proteger estas palabras" }).focus();
      await page.keyboard.press("Enter");
      await protectedButton(page).waitFor();

      await select(page.getByRole("textbox", { name: "Línea 1" }));
      await more(page).click();
      await page.getByRole("menuitem", { name: "Proteger la idea" }).click();
      const condition = page.getByRole("textbox", { name: "¿Qué tiene que seguir diciendo?" });
      await expect
        .poll(() => condition.evaluate((box) => box === document.activeElement), { message: issue })
        .toBe(true);
      await page.keyboard.press("Escape");
      await condition.waitFor({ state: "detached" });
      await more(page).click();
      await page.getByRole("menuitem", { name: "Proteger la idea" }).click();
      await condition.fill("Que son tres señales");
      if (SHOT) await page.screenshot({ path: `${SHOT}/protect-form-${name}.png` });
      await condition.press("Enter");
      await condition.waitFor({ state: "detached" });
      await expect.poll(async () => (await protectionsOf(page, id)).length, { message: issue }).toBe(2);

      await protectedButton(page).focus();
      await page.keyboard.press("Enter");
      const list = page.getByRole("list", { name: "Lo que protegiste" });
      await list.getByText(`«${OPENING}»`).waitFor();
      await list.getByText("Que son tres señales").waitFor();
      if (SHOT) await page.screenshot({ path: `${SHOT}/protect-list-${name}.png` });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(375);
      await list.getByRole("button", { name: "Quitar la protección de Que son tres señales" }).click();
      await expect.poll(async () => (await protectionsOf(page, id)).length, { message: issue }).toBe(1);
      await page.getByRole("button", { name: "Deshacer" }).click();
      await expect
        .poll(async () => (await protectionsOf(page, id)).map(({ mode }) => mode), { message: issue })
        .toEqual(["words", "meaning"]);

      // they are there when the page opens again
      await page.reload();
      await protectedButton(page).waitFor();
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("una propuesta que toca lo protegido no entra hasta desbloquearlo", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-4${tag}0100`;
      await openScript(page, id);
      const history = `${app.url}/api/history/scripts/${id}`;
      const words = `aaaaaaaa1${tag}01`;
      const meaning = `aaaaaaaa1${tag}02`;
      for (const data of [
        { id: words, mode: "words", field: "hook-1", quote: OPENING },
        { id: meaning, mode: "meaning", field: "body-1", quote: "la hora", condition: "Que son tres señales" },
      ])
        expect((await page.request.post(`${history}/protections`, { data })).status(), `${issue}`).toBe(200);
      const readings = `${app.url}/api/preproduction/scripts/${id}/verdicts`;
      const { versions: read } = await (await page.request.get(readings)).json();
      const reading = await page.request.post(readings, {
        data: {
          versions: read.map((version: { opening: number; id: string }) => ({
            opening: version.opening,
            id: version.id,
          })),
          impressions: { 1: { understood: "Hay dos.", expects: "Cuál.", leave: "Si tarda." } },
          observations: [],
          blind: true,
          missing: [],
          fingerprint: id,
          decision: "candidate",
          score: 8,
          best: 1,
        },
      });
      expect(reading.status(), `${issue}`).toBe(200);
      const proposed = await page.request.post(`${history}/candidates`, {
        data: {
          ganchos: [{ dice: "¿Cuál va?" }],
          breaks: [words],
          keeps: { [meaning]: "No toqué el desarrollo." },
        },
        headers: asClaude,
      });
      expect(proposed.status(), `${issue}`).toBe(200);
      await page.reload();
      await page
        .getByRole("button", { name: /Versiones/ })
        .first()
        .click();
      const versions = page.getByRole("dialog", { name: "Versiones" });
      await versions.getByRole("button", { name: /^Propuesta sobre V/ }).click();
      await versions.getByRole("button", { name: "Ver cómo queda" }).click();
      await versions.getByText("Este cambio toca algo que protegiste.").waitFor();
      await versions.getByText("Faro dice: No toqué el desarrollo.").waitFor();
      await versions.getByText("Vuelve a ser un borrador hasta que alguien lo lea.").waitFor();
      await versions.getByText(/^Gancho: cambió el gancho\. Hay que volver a mirar/).waitFor();
      const save = versions.getByRole("button", { name: /^Guardar como/ });
      expect(await save.isDisabled(), `${issue}`).toBe(true);
      if (SHOT) await page.screenshot({ path: `${SHOT}/protect-preview-${name}.png` });
      await versions.getByRole("checkbox", { name: `Desbloquear «${OPENING}»` }).focus();
      await page.keyboard.press("Space");
      await save.click();
      await expect.poll(async () => (await scriptOf(page, id)).ganchos[0].dice, { message: issue }).toBe("¿Cuál va?");
      expect(
        (await protectionsOf(page, id)).map((protection) => protection.id),
        `${issue}`,
      ).toEqual([meaning]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("si solo lo protegido ya pasa el tiempo elegido, lo dice y no recorta nada", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-4${tag}0200`;
      const long = Array.from({ length: 80 }, (_, index) => `palabra${index}`).join(" ");
      await openScript(page, id, { segundos: 15, partes: [{ texto: long }] });
      const before = await scriptOf(page, id);
      await select(page.getByRole("textbox", { name: "Línea 1" }));
      // a selection that long is only a quote: half of it is enough
      const protection = {
        id: `aaaaaaaa2${tag}01`,
        mode: "words",
        field: "body-1",
        quote: long.slice(0, 590).replace(/ \S*$/, ""),
      };
      const added = await page.request.post(`${app.url}/api/history/scripts/${id}/protections`, { data: protection });
      expect(added.status(), `${issue}`).toBe(200);
      await page.reload();
      await chatOf(page)
        .getByText(/^Lo protegido solo ya lleva unos \d+ s y elegiste hasta \d+ s\./)
        .waitFor();
      if (SHOT) await page.screenshot({ path: `${SHOT}/protect-time-${name}.png` });
      expect(await scriptOf(page, id), `${issue}`).toEqual(before);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
