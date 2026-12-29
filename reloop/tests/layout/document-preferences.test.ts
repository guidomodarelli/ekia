// @vitest-environment node
/**
 * Saving, ignoring and taking off a preference on the real page, with the keyboard and in a phone.
 * `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DocumentPreferences } from "../../web/src/comun/preferences.ts";
import { PAGE_WAIT_MS } from "../setup/wait-times.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: guardar una preferencia no funciona como se ve. POR QUÉ: la persona decide qué se guarda y hasta dónde vale. " +
  "CÓMO: revisá app/document-chat/document-preferences.tsx y server/storage/preferences.ts.";
const SHOT = process.env.SHOT;
const RULE = "Usá «usar» en lugar de «utilizar».";
const asClaude = { "x-reloop-author": "claude" };

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const button = (page: Page) =>
  page.getByRole("region", { name: "Chat con Faro" }).getByRole("button", { name: /Preferencias/ });
const panel = (page: Page) => page.getByRole("dialog", { name: "Preferencias" });
const saved = (page: Page) => panel(page).getByRole("list", { name: "Lo que Faro tiene en cuenta" });
const read = async (page: Page, id: string): Promise<DocumentPreferences> =>
  await (await page.request.get(`${app.url}/api/preferences/scripts/${id}`)).json();
const textsOf = async (page: Page, id: string) => (await read(page, id)).preferences.map(({ text }) => text);
/**
 * Checks the live panel, including ancestors, within the page's normal wait.
 * Narrow WebKit took 1173 ms to paint. Waiting on one animation failed when WebKit canceled it.
 *
 * @param page - Document with the preferences panel open.
 * @returns A promise that resolves once the panel is fully visible.
 */
async function isShown(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        panel(page).evaluate((root) => ({
          visible: root.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
          opacity: getComputedStyle(root).opacity,
        })),
      { message: issue, timeout: PAGE_WAIT_MS },
    )
    .toEqual({ visible: true, opacity: "1" });
}
const isInside = (page: Page) =>
  panel(page).evaluate((root) => {
    const { left, right } = root.getBoundingClientRect();
    return left >= 0 && right <= window.innerWidth && root.scrollWidth <= root.clientWidth;
  });

/** A script that Claude wrote, for someone. */
async function writtenScript(page: Page, id: string, owner?: string): Promise<void> {
  const written = { titulo: "Turnos", ganchos: [{ dice: "¿Se te vacía la agenda?" }] };
  const data = { ...written, partes: [{ texto: "Podés utilizar la agenda." }] };
  const answers = [await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, { data, headers: asClaude })];
  if (owner)
    answers.push(await page.request.put(`${app.url}/api/preferences/scripts/${id}/owner`, { data: { owner } }));
  expect(new Set(answers.map((answer) => answer.status())), `${issue}`).toEqual(new Set([200]));
}
/** The same one, after the person corrected it by hand. */
async function correctedScript(page: Page, id: string, owner?: string): Promise<void> {
  await writtenScript(page, id, owner);
  const path = `${app.url}/api/preproduction/scripts/${id}`;
  const { editado } = await (await page.request.get(path)).json();
  const edit = { partes: ["Podés usar la agenda."], editado_base: editado };
  expect((await page.request.post(path, { data: edit })).status(), `${issue}`).toBe(200);
}
async function open(page: Page, id: string): Promise<void> {
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await button(page).waitFor();
}

describe.each(Object.entries(BROWSERS))("Las preferencias en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";

  it.each([320, 375, 1280])(
    "a %i px guarda para el proyecto con el teclado, sin tocar otro",
    async (width) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 812 } });
        const person = `ana${tag}${width}`;
        const ids = [1, 2, 3].map((number) => `20261229-5${tag}${String(width).slice(0, 2)}0${number}`);
        const elsewhere = `20261229-5${tag}${String(width).slice(0, 2)}09`;
        for (const id of ids) await correctedScript(page, id, `${person}/sur`);
        await writtenScript(page, elsewhere, `${person}/norte`);
        await open(page, ids[0]!);
        await page.getByRole("button", { name: "Preferencias 1 para ver" }).waitFor();
        await button(page).focus();
        await page.keyboard.press("Enter");
        await panel(page).getByText(RULE, { exact: true }).waitFor();
        await isShown(page);
        const why = panel(page).getByText("Lo corregiste 3 veces en 3 textos");
        await why.focus();
        await page.keyboard.press("Enter");
        await panel(page).getByRole("list", { name: "Dónde lo corregiste" }).getByRole("listitem").first().waitFor();
        if (SHOT) await page.screenshot({ path: `${SHOT}/preferences-suggested-${name}-${width}.png` });
        expect(await isInside(page), `${issue}`).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(width);
        await panel(page).getByRole("button", { name: "Proyecto sur" }).focus();
        await page.keyboard.press("Enter");
        await saved(page).getByText(RULE, { exact: true }).waitFor();
        await saved(page)
          .getByText(/^Proyecto sur · lo corregiste 3 veces en 3 textos/)
          .waitFor();
        if (SHOT) await page.screenshot({ path: `${SHOT}/preferences-saved-${name}-${width}.png` });
        expect([await textsOf(page, ids[2]!), await textsOf(page, elsewhere)], `${issue}`).toEqual([[RULE], []]);
        // the button that was pressed is gone, and Escape still closes the panel
        await page.keyboard.press("Escape");
        await panel(page).waitFor({ state: "detached" });
        await expect
          .poll(() => button(page).evaluate((element) => element === document.activeElement), { message: issue })
          .toBe(true);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("una regla guardada desde Ideas llega una sola vez a los guiones del proyecto tras reiniciar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true });
      const title = `Taller de prueba ${name}`;
      const owner = `luz${tag}`;
      const south = `20261229-5${tag}6001`;
      const north = `20261229-5${tag}6002`;
      await writtenScript(page, south, `${owner}/sur`);
      await writtenScript(page, north, `${owner}/norte`);
      const idea = await page.request.post(`${app.url}/api/ideas`, { data: { title, body: "Un texto de prueba." } });
      const { id } = await idea.json();
      const assigned = await page.request.put(`${app.url}/api/preferences/ideas/${id}/owner`, {
        data: { owner: `${owner}/sur` },
      });
      expect(assigned.status(), `${issue}`).toBe(200);

      await page.goto(`${app.url}/ideas`);
      await page.getByRole("button", { name: `Editar «${title}» con Faro` }).tap();
      await button(page).tap();
      await panel(page).getByRole("button", { name: "Escribir una" }).waitFor();
      await isShown(page);
      const write = async (text: string) => {
        await panel(page).getByRole("button", { name: "Escribir una" }).tap();
        const box = panel(page).getByRole("textbox", { name: "¿Qué tiene que tener en cuenta Faro?" });
        await box.fill(text);
        await panel(page).getByRole("button", { name: "Proyecto sur" }).tap();
        await box.waitFor({ state: "detached" });
      };
      await write(RULE);
      await saved(page).getByText(RULE, { exact: true }).waitFor();
      await write(RULE.toLowerCase());
      await page.getByText("Ya la tenías. Vale para: proyecto sur.").waitFor();
      if (SHOT) await page.screenshot({ path: `${SHOT}/preferences-idea-${name}.png` });

      await app.restart();
      await open(page, south);
      await button(page).tap();
      await saved(page).getByText(RULE, { exact: true }).waitFor();
      await isShown(page);
      if (SHOT) await page.screenshot({ path: `${SHOT}/preferences-reopened-${name}.png` });
      expect([await textsOf(page, south), await textsOf(page, north)], `${issue}`).toEqual([[RULE], []]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("ignora y quita con vuelta atrás, y nada cambia hasta que la persona lo decide", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const ids = [1, 2, 3].map((number) => `20261229-5${tag}700${number}`);
      for (const id of ids) await correctedScript(page, id, `bruno${tag}`);
      const [id] = ids as [string];
      await open(page, id);
      await button(page).click();
      await isShown(page);
      await panel(page).getByRole("button", { name: "Ignorar" }).click();
      await panel(page)
        .getByText(/^Todavía no hay ninguna/)
        .waitFor();
      expect(await read(page, id), `${issue}`).toMatchObject({ preferences: [], suggestions: [] });
      await page.getByRole("button", { name: "Deshacer" }).click();
      // the notice is outside of the panel, so touching it closes the panel
      await panel(page).waitFor({ state: "detached" });
      await button(page).click();
      await panel(page)
        .getByRole("button", { name: `Todo lo de bruno${tag}` })
        .click();
      await saved(page).getByText(RULE, { exact: true }).waitFor();
      await saved(page)
        .getByRole("button", { name: `Quitar la preferencia «${RULE}»` })
        .click();
      await expect.poll(() => textsOf(page, id), { message: issue }).toEqual([]);
      await page.getByText("Faro ya no la va a tener en cuenta.").waitFor();
      await page.getByRole("button", { name: "Deshacer" }).last().click();
      await expect.poll(() => textsOf(page, id), { message: issue }).toEqual([RULE]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("escribe una a mano, pregunta de quién es solo si hace falta y no la repite", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 812 } });
      const id = `20261229-5${tag}8001`;
      await correctedScript(page, id);
      await open(page, id);
      await button(page).click();
      await panel(page)
        .getByText(/^Todavía no hay ninguna/)
        .waitFor();
      await isShown(page);
      const write = panel(page).getByRole("button", { name: "Escribir una" });
      await write.click();
      const box = panel(page).getByRole("textbox", { name: "¿Qué tiene que tener en cuenta Faro?" });
      await box.press("Escape");
      await box.waitFor({ state: "detached" });
      await write.click();
      await box.fill("Contalo en primera persona");
      await panel(page).getByRole("button", { name: "Un proyecto" }).click();
      await panel(page).getByRole("combobox", { name: "Es de" }).fill("Carla");
      await panel(page).getByRole("combobox", { name: "Proyecto" }).fill("Taller Sur");
      if (SHOT) await page.screenshot({ path: `${SHOT}/preferences-owner-${name}.png` });
      expect(await isInside(page), `${issue}`).toBe(true);
      await page.keyboard.press("Enter");
      await saved(page)
        .getByText(/^Proyecto taller-sur · la escribiste vos/)
        .waitFor();
      expect(await read(page, id), `${issue}`).toMatchObject({ owner: "carla/taller-sur", preferences: [{}] });
      await write.click();
      await box.fill("contalo en PRIMERA persona.");
      await box.press("Enter");
      await page.getByText("Ya la tenías. Vale para: proyecto taller-sur.").waitFor();
      expect(await textsOf(page, id), `${issue}`).toHaveLength(1);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("conserva el borrador si cambia el proyecto antes de guardar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-5${tag}8201`;
      const owner = `lu${tag}`;
      const text = "Usá frases cortas.";
      await writtenScript(page, id, `${owner}/sur`);
      await open(page, id);
      await button(page).click();
      await panel(page).getByRole("button", { name: "Escribir una" }).click();
      const box = panel(page).getByRole("textbox", { name: "¿Qué tiene que tener en cuenta Faro?" });
      await box.fill(text);

      const endpoint = `${app.url}/api/preferences/scripts/${id}`;
      await page.request.put(`${endpoint}/owner`, { data: { owner: `${owner}/norte` } });
      const reply = page.waitForResponse(
        (response) => response.url() === endpoint && response.request().method() === "POST",
      );
      await panel(page).getByRole("button", { name: "Proyecto sur" }).click();
      expect((await reply).status(), `${issue}`).toBe(409);
      expect(await read(page, id), `${issue}`).toMatchObject({ owner: `${owner}/norte`, preferences: [] });
      await page.getByText(/Cambió de quién es este texto/).waitFor();
      expect(await box.inputValue(), `${issue}`).toBe(text);

      await panel(page).getByRole("button", { name: "Proyecto norte" }).click();
      await saved(page).getByText(text, { exact: true }).waitFor();
      expect(await textsOf(page, id), `${issue}`).toEqual([text]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("si no se pueden traer, lo dice y deja reintentar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-5${tag}9001`;
      await correctedScript(page, id);
      const route = `**/api/preferences/scripts/${id}`;
      await page.route(route, (request) => request.fulfill({ status: 500, json: { error: "No responde" } }));
      await open(page, id);
      await button(page).click();
      await panel(page)
        .getByRole("alert")
        .getByText(/^No se pudieron traer/)
        .waitFor();
      await isShown(page);
      if (SHOT) await page.screenshot({ path: `${SHOT}/preferences-error-${name}.png` });
      await page.unroute(route);
      await panel(page).getByRole("button", { name: "Volver a intentar" }).click();
      await panel(page)
        .getByText(/^Todavía no hay ninguna/)
        .waitFor();
      expect((await read(page, id)).preferences, `${issue}`).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
