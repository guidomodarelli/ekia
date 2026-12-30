// @vitest-environment node
/**
 * The commands and shortcuts of an open document, on the real page: with the keyboard and by touch, without taking
 * anything from the text or the browser. `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: un atajo o un comando no hace lo suyo o toma lo que es del texto o del navegador. POR QUÉ: tienen que sumar un " +
  "camino sin romper otro. CÓMO: revisá app/shortcuts/ y app/document-chat/chat-commands.ts.";
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const COMPUTER = { viewport: { width: 1280, height: 900 } } as const;
/** The same browser says another system: the shortcuts are the ones of that one. */
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const boxOf = (page: Page) => page.getByRole("textbox", { name: "Tu mensaje para Faro" });
const commandsOf = (page: Page) => page.getByRole("listbox", { name: "Comandos" });
const versionsOf = (page: Page) => page.getByRole("dialog", { name: "Versiones" });
const lineOf = (page: Page) => page.getByRole("textbox", { name: "Línea 1" });
const modeIs = (page: Page, mode: string) =>
  chatOf(page)
    .getByRole("button", { name: `Modo: ${mode}` })
    .waitFor();
const inBox = (page: Page) => () => boxOf(page).evaluate((box) => box === document.activeElement);
const chatPath = (id: string) => `${app.url}/api/preproduction/scripts/${id}/chat`;
const messagesOf = async (page: Page, id: string): Promise<ChatMessage[]> =>
  (await (await page.request.get(chatPath(id))).json()).messages;
const selectLine = (page: Page) => lineOf(page).evaluate((line) => window.getSelection()!.selectAllChildren(line));

async function openScript(browser: Browser, id: string, options: BrowserContextOptions): Promise<Page> {
  const page = await (await browser.newContext({ userAgent: LINUX, ...options })).newPage();
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: "Dos planillas",
      ganchos: [{ dice: "¿Cuál es la última?" }],
      partes: [{ texto: "Compará la hora." }],
    },
    headers: { "x-reloop-author": "claude" },
  });
  expect(saved.status(), `${issue}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await boxOf(page).waitFor();
  return page;
}

/** Faro answers the last message with two options for the line. */
async function answerWithOptions(page: Page, id: string): Promise<void> {
  const answers = (await messagesOf(page, id)).at(-1)!.id;
  const option = (approach: string, text: string) => ({ approach, replace: [{ message: answers, text }] });
  const replied = await page.request.post(`${chatPath(id)}/reply`, {
    data: {
      answers,
      message: "Dos caminos.",
      alternatives: [option("Corta", "Mirá la hora."), option("Directa", "La hora.")],
    },
    headers: { "x-reloop-author": "claude" },
  });
  expect(replied.status(), `${issue}`).toBe(200);
  await chatOf(page).getByText("Dos caminos.").waitFor({ timeout: 15_000 });
  await chatOf(page).getByRole("button", { name: "Ver el cambio", exact: true }).waitFor();
}

describe.each(Object.entries(BROWSERS))("Los atajos y comandos en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";

  it.each([320, 375])("el botón de Faro deja tocar el borde de /criticar a %i px", async (width) => {
    const browser = await engine.launch();
    try {
      const page = await openScript(browser, `20261229-4${tag}1${width}`, {
        ...PHONE,
        viewport: { width, height: 812 },
      });
      await boxOf(page).fill("/");
      const option = commandsOf(page).getByRole("option", { name: "/criticar" });
      await option.waitFor();
      await expect
        .poll(
          () =>
            option.evaluate((item) => {
              const box = item.getBoundingClientRect();
              return [0.25, 0.5, 0.75].every((at) =>
                item.contains(document.elementFromPoint(box.right - 8, box.top + at * box.height)),
              );
            }),
          { message: issue },
        )
        .toBe(true);
      const box = (await option.boundingBox())!;
      await page.touchscreen.tap(box.x + box.width - 8, box.y + box.height / 2);
      await modeIs(page, "Criticar");
    } finally {
      await browser.close();
    }
  });

  it("todo el recorrido con el teclado: elegir, pedir, ver las opciones y volver con el borrador", async () => {
    const browser = await engine.launch();
    try {
      const id = `20261229-4${tag}0000`;
      const page = await openScript(browser, id, COMPUTER);
      // without a selection the keys are still the ones of the launcher
      await page.keyboard.press("Control+k");
      const launcher = page.getByRole("dialog");
      await launcher.waitFor();
      await page.keyboard.press("Escape");
      await launcher.waitFor({ state: "detached" });

      await lineOf(page).click();
      await selectLine(page);
      await chatOf(page).getByRole("button", { name: "Quitar el fragmento elegido" }).waitFor();
      await page.keyboard.press("Control+k");
      await modeIs(page, "Editar");
      await expect.poll(inBox(page), { message: issue }).toBe(true);
      expect(await page.getByRole("dialog").count(), `${issue}`).toBe(0);
      await page.keyboard.type("/alt");
      await commandsOf(page).waitFor();
      await page.keyboard.press("Enter");
      await commandsOf(page).waitFor({ state: "detached" });
      const request = (await boxOf(page).inputValue()).trim();
      expect(request, `${issue}`).toMatch(/tres alternativas.*enfoque.*recomendá/);
      expect(await messagesOf(page, id), `${issue}`).toEqual([]);
      await page.keyboard.press("Control+Enter");
      await modeIs(page, "Automático");
      expect(await messagesOf(page, id), `${issue}`).toMatchObject([
        { mode: "explore", quote: "Compará la hora.", text: request },
      ]);
      await answerWithOptions(page, id);

      await boxOf(page).fill("Un borrador mío");
      // the arrows belong to the text while the person writes
      await page.keyboard.press("Alt+ArrowDown");
      expect(await versionsOf(page).count(), `${issue}`).toBe(0);
      // a button that opens a menu keeps its arrows, so the focus goes to one that does not
      await chatOf(page)
        .getByRole("button", { name: /^Ver conversación/ })
        .focus();
      await page.keyboard.press("Alt+ArrowDown");
      const option = versionsOf(page).getByRole("status", { name: /^Opción/ });
      await option.waitFor();
      const first = await option.innerText();
      await page.keyboard.press("Alt+ArrowDown");
      await expect.poll(() => option.innerText(), { message: issue }).not.toBe(first);
      await page.keyboard.press("Alt+ArrowUp");
      await expect.poll(() => option.innerText(), { message: issue }).toBe(first);
      await page.keyboard.press("Escape");
      await versionsOf(page).waitFor({ state: "detached" });
      expect(await boxOf(page).inputValue(), `${issue}`).toBe("Un borrador mío");
      expect(await lineOf(page).innerText(), `${issue}`).toBe("Compará la hora.");

      await page.keyboard.press("Alt+Shift+H");
      await versionsOf(page).waitFor();
      // the ones of the page rest under a dialog
      await page.keyboard.press("Alt+Shift+R");
      await page.keyboard.press("Escape");
      await versionsOf(page).waitFor({ state: "detached" });
      await modeIs(page, "Automático");
      await page.keyboard.press("Alt+Shift+R");
      await modeIs(page, "Revisar");
      expect(await boxOf(page).inputValue(), `${issue}`).toMatch(/lectura independiente.*Un borrador mío$/);
      expect(await messagesOf(page, id), `${issue}`).toHaveLength(2);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("con el dedo se llega a lo mismo sin escribir un comando", async () => {
    const browser = await engine.launch();
    try {
      const id = `20261229-4${tag}1000`;
      const page = await openScript(browser, id, PHONE);
      const menu = page.getByRole("menu");
      const tap = async (command: string) => {
        await page.locator("header").getByRole("button", { name: "Comandos y atajos" }).tap();
        await menu.getByRole("menuitem", { name: command }).tap();
        await menu.waitFor({ state: "detached" });
      };
      await selectLine(page);
      await chatOf(page).getByRole("button", { name: "Quitar el fragmento elegido" }).waitFor();
      await tap("/mejorar");
      await modeIs(page, "Editar");
      await chatOf(page).getByRole("button", { name: "Mandar" }).tap();
      await modeIs(page, "Automático");
      await answerWithOptions(page, id);
      await chatOf(page).getByRole("button", { name: "Ver el cambio", exact: true }).tap();
      const option = versionsOf(page).getByRole("status", { name: /^Opción/ });
      const first = await option.innerText();
      await versionsOf(page).getByRole("button", { name: "Opción siguiente" }).tap();
      await expect.poll(() => option.innerText(), { message: issue }).not.toBe(first);
      await versionsOf(page).getByRole("button", { name: "Cerrar" }).tap();
      await versionsOf(page).waitFor({ state: "detached" });
      await tap("/comparar");
      await versionsOf(page).waitFor();
      await versionsOf(page).getByRole("button", { name: "Cerrar" }).tap();
      await versionsOf(page).waitFor({ state: "detached" });
      await tap("/revisar");
      await modeIs(page, "Revisar");

      // the list of what is typed is touched without losing the keyboard, and fits
      await boxOf(page).fill("/");
      const list = (await commandsOf(page).boundingBox())!;
      expect(list.x + list.width, `${issue}`).toBeLessThanOrEqual(375);
      expect(list.y, `${issue}`).toBeGreaterThanOrEqual(0);
      await commandsOf(page).getByRole("option", { name: "/gancho" }).tap();
      await modeIs(page, "Explorar");
      await expect.poll(inBox(page), { message: issue }).toBe(true);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("Esc cierra los comandos sin tocar lo escrito, y lo que no es un comando se manda", async () => {
    const browser = await engine.launch();
    try {
      const id = `20261229-4${tag}2000`;
      const page = await openScript(browser, id, COMPUTER);
      await boxOf(page).click();
      await page.keyboard.type("/");
      const active = () =>
        boxOf(page).evaluate(
          (box) => document.getElementById(box.getAttribute("aria-activedescendant") ?? "")?.textContent ?? "",
        );
      await expect.poll(active, { message: issue }).toContain("/mejorar");
      await page.keyboard.press("ArrowUp");
      await expect.poll(active, { message: issue }).toContain("/comparar");
      await page.keyboard.press("ArrowDown");
      await expect.poll(active, { message: issue }).toContain("/mejorar");
      await page.keyboard.press("Escape");
      await commandsOf(page).waitFor({ state: "detached" });
      expect(await boxOf(page).inputValue(), `${issue}`).toBe("/");
      await page.keyboard.type("nada");
      expect(await commandsOf(page).count(), `${issue}`).toBe(0);
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await messagesOf(page, id)).map(({ text }) => text)).toEqual(["/nada"]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("la ayuda cambia un atajo, no acepta los reservados y lo recuerda", async () => {
    const browser = await engine.launch();
    try {
      const page = await openScript(browser, `20261229-4${tag}3000`, COMPUTER);
      await page.locator("header").getByRole("button", { name: "Comandos y atajos" }).click();
      await page.getByRole("menuitem", { name: "Atajos de teclado" }).click();
      const help = page.getByRole("dialog", { name: "Atajos de teclado" });
      const said = help.getByRole("status", { name: "Cambio de atajo" });
      await help.getByRole("button", { name: "Cambiar Abrir las versiones" }).click();
      await page.keyboard.press("Control+b");
      await expect.poll(() => said.innerText(), { message: issue }).toContain("Usá Alt + Shift");
      await page.keyboard.press("Alt+Shift+R");
      await expect.poll(() => said.innerText(), { message: issue }).toContain("Ya abre «Preparar una revisión»");
      // Escape leaves the change, not the help
      await page.keyboard.press("Escape");
      await help.getByRole("button", { name: "Cambiar Abrir las versiones" }).click();
      await page.keyboard.press("Alt+Shift+J");
      await help.getByText("Alt + Shift + J", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await help.waitFor({ state: "detached" });

      await page.reload();
      await boxOf(page).waitFor();
      await page.keyboard.press("Alt+Shift+H");
      await page.keyboard.press("Alt+Shift+J");
      await versionsOf(page).waitFor();
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("en una Mac dice y usa sus teclas, y recargar o escribir sigue igual en todos lados", async () => {
    const browser = await engine.launch();
    try {
      const page = await openScript(browser, `20261229-4${tag}4000`, { ...COMPUTER, userAgent: MAC });
      await page.locator("header").getByRole("button", { name: "Comandos y atajos" }).click();
      expect(await page.getByRole("menuitem", { name: "/comparar" }).innerText(), `${issue}`).toContain("⌃⇧H");
      await page.keyboard.press("Escape");
      await selectLine(page);
      await chatOf(page).getByRole("button", { name: "Quitar el fragmento elegido" }).waitFor();
      await page.keyboard.press("Meta+k");
      await modeIs(page, "Editar");

      const linux = await openScript(browser, `20261229-4${tag}4100`, COMPUTER);
      await selectLine(linux);
      await chatOf(linux).getByRole("button", { name: "Quitar el fragmento elegido" }).waitFor();
      // what the browser and the text use is never taken, wherever the person is
      const taken = await linux.evaluate(() => {
        const presses: KeyboardEventInit[] = [
          { key: "r", ctrlKey: true },
          { key: "R", ctrlKey: true, shiftKey: true },
          { key: "F5" },
          { key: "H", ctrlKey: true, shiftKey: true },
          { key: "ArrowLeft", altKey: true },
          { key: "ArrowRight", altKey: true },
          { key: "ArrowUp" },
          { key: "z", ctrlKey: true },
          { key: "h" },
          { key: "/" },
        ];
        const places = [document.body, document.querySelector('[aria-label="Tu mensaje para Faro"]')!];
        return places.flatMap((place) =>
          presses.flatMap((press) =>
            place.dispatchEvent(new KeyboardEvent("keydown", { ...press, bubbles: true, cancelable: true }))
              ? []
              : [press.key],
          ),
        );
      });
      expect(taken, `${issue}`).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
