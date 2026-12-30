// @vitest-environment node
/**
 * Asking Faro to change the words selected in a script or an idea, on the real page: what it sends, what it leaves alone
 * and what happens when the text changed. `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: el pedido sobre un fragmento no es de ese fragmento. POR QUÉ: Faro solo puede proponer otro texto para lo que la " +
  "persona eligió. CÓMO: revisá app/document-chat/selection-place.ts y comun/document-selection.ts.";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const boxOf = (page: Page) => page.getByRole("textbox", { name: "Tu mensaje para Faro" });
const requests = (page: Page) => page.getByRole("group", { name: "Pedidos sobre el fragmento" });
const ask = (page: Page, name: string) => requests(page).getByRole("button", { name, exact: true });

/** Selects some words of an element, wherever its marks split them. */
const select = (element: Locator, words: string) =>
  element.evaluate((root, wanted) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const start = nodes
      .map(({ data }) => data)
      .join("")
      .indexOf(wanted);
    const at = (position: number): [Text, number] => {
      let left = position;
      const node = nodes.find(({ data }) => {
        if (left <= data.length) return true;
        left -= data.length;
        return false;
      })!;
      return [node, left];
    };
    const range = document.createRange();
    range.setStart(...at(start));
    range.setEnd(...at(start + wanted.length));
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  }, words);

const messagesOf = async (page: Page, id: string): Promise<ChatMessage[]> =>
  (await (await page.request.get(`${app.url}/api/preproduction/scripts/${id}/chat`)).json()).messages;
const linesOf = async (page: Page, id: string): Promise<string[]> =>
  (await (await page.request.get(`${app.url}/api/preproduction/scripts/${id}`)).json()).partes.map(
    ({ texto }: { texto: string }) => texto,
  );
async function openScript(page: Page, id: string, texts: string[]): Promise<void> {
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: "Dos planillas",
      ganchos: [{ dice: "¿Cuál es la última?" }],
      partes: texts.map((texto) => ({ texto })),
    },
    headers: { "x-reloop-author": "claude" },
  });
  expect(saved.status(), `${issue}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await boxOf(page).waitFor();
}

describe.each(Object.entries(BROWSERS))("Los pedidos sobre un fragmento en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";
  const TEXTS = ["Abrí las dos planillas.", "Compará <em>la hora</em> y el nombre."];

  it("acortar una frase deja una propuesta de esa frase, y la persona la acepta", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-2${tag}0000`;
      await openScript(page, id, TEXTS);
      await boxOf(page).fill("Un borrador mío");
      const line = page.getByRole("textbox", { name: "Línea 2" });
      // what was just written is saved before asking about it, however long that takes
      await page.route(`**/api/preproduction/scripts/${id}`, async (route) => {
        if (route.request().method() === "POST") await new Promise((wake) => setTimeout(wake, 1500));
        await route.continue();
      });
      await line.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Dale");
      await select(line, "el nombre. Dale");
      await chatOf(page).getByText("Línea 2 · 3 palabras").waitFor();
      expect(await requests(page).getByRole("button").allInnerTexts(), `${issue}`).toEqual([
        "Mejorar",
        "Acortar",
        "Alternativas",
        "Preguntar",
        "Más",
      ]);
      await ask(page, "Acortar").click();
      await requests(page).waitFor({ state: "detached" });
      expect(await boxOf(page).inputValue(), `${issue}`).toBe("Un borrador mío");
      expect((await linesOf(page, id))[1], `${issue}`).toBe("Compará <em>la hora</em> y el nombre. Dale");

      const [sent] = await messagesOf(page, id);
      expect(sent, `${issue}`).toMatchObject({
        text: "Acortá este fragmento sin perder la idea.",
        quote: "el nombre. Dale",
        place: { field: "body-2", name: "Línea 2" },
      });
      const answered = await page.request.post(`${app.url}/api/preproduction/scripts/${id}/chat/reply`, {
        data: {
          answers: sent!.id,
          message: "Te dejo una más corta.",
          replace: [{ message: sent!.id, text: "la hora" }],
        },
        headers: { "x-reloop-author": "claude" },
      });
      expect(answered.status(), `${issue}`).toBe(200);
      const before = await linesOf(page, id);

      await chatOf(page).getByRole("button", { name: "Ver el cambio" }).click({ timeout: 15_000 });
      const versions = page.getByRole("dialog", { name: "Versiones" });
      await versions.getByRole("heading", { name: /^Propuesta sobre V/ }).waitFor();
      expect(await linesOf(page, id), `${issue}`).toEqual(before);
      await page.keyboard.press("Escape");
      await versions.waitFor({ state: "detached" });
      expect(await linesOf(page, id), `${issue}`).toEqual(before);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("con el teclado, «Más» pide lo menos usado, y «Personalizar» deja escribir", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-2${tag}0100`;
      await openScript(page, id, TEXTS);
      await select(page.getByRole("textbox", { name: "Gancho", exact: true }), "la última");
      await ask(page, "Más").focus();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu");
      expect(
        await page
          .getByRole("menu")
          .getByRole("menuitem")
          .filter({ has: page.locator('svg[aria-hidden="true"]') })
          .count(),
        "ERROR: faltan íconos del menú. POR QUÉ: distinguen acciones de Faro. CÓMO: revisá selection-actions.test.ts.",
      ).toBe(9);
      expect(await menu.getByRole("menuitem").allInnerTexts(), `${issue}`).toEqual([
        "Más atrapante",
        "Más simple",
        "Más natural",
        "Más provocador",
        "Más concreto",
        "Criticar",
        "Personalizar",
        "Proteger estas palabras",
        "Proteger la idea",
      ]);
      const focused = () => page.evaluate(() => document.activeElement?.textContent);
      // the menu takes the focus when it opens, and only then hears the keys
      await expect.poll(focused, { message: issue }).toBe("Más atrapante");
      await page.keyboard.press("End");
      await expect.poll(focused, { message: issue }).toBe("Proteger la idea");
      await page.keyboard.press("ArrowUp");
      await expect.poll(focused, { message: issue }).toBe("Proteger estas palabras");
      await page.keyboard.press("ArrowUp");
      await expect.poll(focused, { message: issue }).toBe("Personalizar");
      await page.keyboard.press("Enter");
      await expect
        .poll(() => boxOf(page).evaluate((box) => box === document.activeElement), { message: issue })
        .toBe(true);
      await boxOf(page).fill("Con humor");
      await chatOf(page).getByRole("button", { name: "Mandar" }).click();
      await requests(page).waitFor({ state: "detached" });
      const expected = { text: "Con humor", quote: "la última", place: { field: "hook-1", name: "Gancho" } };
      expect((await messagesOf(page, id)).at(-1), `${issue}`).toMatchObject(expected);
      // the page is not wider than the phone
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(375);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("si el fragmento cambió en otro lado, pide elegirlo de nuevo y no usa otra frase", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-2${tag}0200`;
      await openScript(page, id, ["Mirá la hora.", "Compará la hora y el nombre."]);
      await select(page.getByRole("textbox", { name: "Línea 2" }), "la hora");
      await ask(page, "Mejorar").waitFor();
      await page.request.post(`${app.url}/api/preproduction/scripts/${id}`, {
        data: { partes: ["Mirá la hora.", "Compará el nombre."] },
      });
      await ask(page, "Mejorar").click();
      await chatOf(page).getByRole("alert").getByText("Ese fragmento cambió o ya no está.").waitFor();
      expect(await messagesOf(page, id), `${issue}`).toEqual([]);

      await chatOf(page).getByRole("button", { name: "Quitar el fragmento elegido" }).click();
      await requests(page).waitFor({ state: "detached" });
      const inBox = () => boxOf(page).evaluate((box) => box === document.activeElement);
      await expect.poll(inBox, { message: issue }).toBe(true);

      await select(page.getByRole("textbox", { name: "Línea 1" }), "la hora");
      await ask(page, "Mejorar").focus();
      await page.keyboard.press("Enter");
      await requests(page).waitFor({ state: "detached" });
      await expect.poll(inBox, { message: issue }).toBe(true);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("en una idea con más texto del que se ve, ubica el fragmento", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
      const body = "## Gancho\n\n- El **vago** come papas\n- Mira la tele\n- Duerme la siesta\n- Se levanta";
      const { id } = await (
        await page.request.post(`${app.url}/api/ideas`, { data: { title: `El vago en ${name}`, body } })
      ).json();
      await page.goto(`${app.url}/ideas`);
      await page.getByRole("button", { name: `Editar «El vago en ${name}» con Faro` }).click();
      const row = page.locator(`#idea-${id}`);
      // from the title to the detail it is only a quote: no text of the idea has all of it
      await row.evaluate((element) => {
        const [title, detail] = element.querySelectorAll("[data-chat-field]");
        window.getSelection()!.setBaseAndExtent(title!.firstChild!, 3, detail!, detail!.childNodes.length);
      });
      await chatOf(page).getByRole("button", { name: "Quitar el fragmento elegido" }).waitFor();
      expect(await requests(page).count(), `${issue}`).toBe(0);

      await select(row.locator('[data-chat-field="body"]'), "tele");
      await ask(page, "Mejorar").click();
      await requests(page).waitFor({ state: "detached" });
      const { ideas } = await (await page.request.get(`${app.url}/api/ideas`)).json();
      const [message] = ideas.find((idea: { id: string }) => idea.id === id).messages;
      expect(message, `${issue}`).toMatchObject({ quote: "tele", place: { field: "body", name: "Texto" } });
    } finally {
      await browser.close();
    }
  }, 90_000);
});
