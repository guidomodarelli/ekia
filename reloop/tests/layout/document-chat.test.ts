// @vitest-environment node
/**
 * The chat with Faro under an idea and a script, on the real page: always in view, over the on-screen keyboard, and each
 * document with its own. Chromium always; `RELOOP_TEST_WEBKIT=1` repeats it in WebKit
 * (`bunx playwright-core install webkit`).
 */
import { chromium, webkit, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const PHONE = { width: 375, height: 812 };
const NARROW = { width: 320, height: 640 };
const COMPUTER = { width: 1280, height: 800 };
const KEYBOARD = 336;
const mixed =
  "ERROR: se mezcló o se perdió algo entre dos documentos. POR QUÉ: cada uno conserva su conversación, su borrador, su " +
  "fragmento y su posición. CÓMO: revisá app/document-chat/chat-draft.ts y use-reading-position.ts.";
const covered =
  "ERROR: el chat quedó tapado o tapa lo que se edita. POR QUÉ: tiene que verse siempre, sobre el teclado, y dejar a la " +
  "vista la última línea. CÓMO: revisá app/document-chat/use-chat-dock.ts.";
const resent =
  "ERROR: un mensaje se perdió, se repitió o fue a otro asistente. POR QUÉ: solo lo recibe el que la persona eligió. " +
  "CÓMO: revisá app/document-chat/document-chat.tsx y server/storage/document-chat.ts.";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const LINES = Array.from(
  { length: 24 },
  (_, index) => `Línea ${index + 1} del desarrollo, con lo que se ve en pantalla.`,
);
const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const boxOf = (page: Page) => page.getByRole("textbox", { name: "Tu mensaje para Faro" });
const send = (page: Page) => chatOf(page).getByRole("button", { name: "Mandar" }).click();
const scrollTop = (page: Page) => page.evaluate(() => Math.round(document.documentElement.scrollTop));

async function addScript(page: Page, id: string, title: string): Promise<void> {
  const answer = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: { titulo: title, ganchos: [{ dice: `Gancho de ${title}.` }], partes: LINES.map((texto) => ({ texto })) },
    headers: { "x-reloop-author": "claude" },
  });
  expect(answer.status(), `${mixed}`).toBe(200);
}
async function addIdea(page: Page, title: string): Promise<string> {
  const body = LINES.map((line) => `- ${line}`).join("\n");
  return (await (await page.request.post(`${app.url}/api/ideas`, { data: { title, body } })).json()).id;
}
const scriptChat = async (page: Page, id: string): Promise<ChatMessage[]> =>
  (await (await page.request.get(`${app.url}/api/preproduction/scripts/${id}/chat`)).json()).messages;
const choose = (page: Page, provider: string) => page.request.put(`${app.url}/api/watch`, { data: { provider } });

const bottomOf = async (of: Locator): Promise<number> => {
  const box = (await of.boundingBox())!;
  return Math.round(box.y + box.height);
};

/** The keyboard of a phone: it covers the bottom of the page and only the visual viewport says so. */
async function simulateKeyboard(page: Page): Promise<void> {
  await page.addInitScript((height) => {
    const viewport = new EventTarget() as EventTarget & Record<string, unknown>;
    let open = false;
    Object.defineProperties(viewport, {
      height: { get: () => window.innerHeight - (open ? height : 0) },
      offsetTop: { value: 0 },
      scale: { value: 1 },
    });
    Object.defineProperty(window, "visualViewport", { value: viewport });
    Object.assign(window, {
      openKeyboard: () => {
        open = true;
        viewport.dispatchEvent(new Event("resize"));
      },
    });
  }, KEYBOARD);
}
const openKeyboard = (page: Page) =>
  page.evaluate(() => (window as unknown as { openKeyboard(): void }).openKeyboard());

/** Selects the words of an element as a drag with the mouse would. */
const select = (words: Locator) =>
  words.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });

describe.each(Object.entries(BROWSERS))("El chat en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";

  it.each([
    ["celular", PHONE],
    ["computadora", COMPUTER],
  ])(
    "en %s, dos guiones conservan lo suyo al cambiar, recargar y reiniciar",
    async (device, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        const first = `20261229-1${tag}${device === "celular" ? "0" : "1"}000`;
        const second = `20261229-1${tag}${device === "celular" ? "0" : "1"}100`;
        await addScript(page, first, "el primero");
        await addScript(page, second, "el segundo");
        await choose(page, "claude");
        const open = async (id: string, title: string) => {
          await page.evaluate((hash) => (location.hash = hash), `#/g/${id}`);
          await chatOf(page).getByText(title, { exact: true }).waitFor();
        };

        await page.goto(`${app.url}/preproduction#/g/${first}`);
        await boxOf(page).fill("¿Se entiende el principio?");
        await send(page);
        await chatOf(page).getByRole("button", { name: "Conversación (1)" }).click();
        await page.request.post(`${app.url}/api/preproduction/scripts/${first}/chat/reply`, {
          data: { answers: (await scriptChat(page, first))[0]!.id, message: "Sí, se entiende." },
        });
        await chatOf(page).getByText("Sí, se entiende.").waitFor({ timeout: 15_000 });

        await select(page.getByText(LINES[11]!, { exact: true }).first());
        await chatOf(page).getByText(`Sobre «${LINES[11]}»`).waitFor();
        await boxOf(page).fill("Borrador del primero");
        // scrolls and lets the page hear it, which takes a frame
        await page.evaluate(
          () =>
            new Promise((resolve) => {
              window.addEventListener("scroll", resolve, { once: true });
              window.scrollTo(0, 500);
            }),
        );
        await expect.poll(() => scrollTop(page), { message: covered }).toBe(500);

        await open(second, "el segundo");
        expect(await boxOf(page).inputValue(), `${mixed}`).toBe("");
        expect(await chatOf(page).getByText("Sí, se entiende.").count(), `${mixed}`).toBe(0);
        expect(
          await chatOf(page)
            .getByText(/^Sobre «/)
            .count(),
          `${mixed}`,
        ).toBe(0);
        await boxOf(page).fill("Borrador del segundo");

        const keepsFirst = async () => {
          await chatOf(page).getByText("el primero", { exact: true }).waitFor();
          await chatOf(page).getByText("Sí, se entiende.").waitFor();
          await chatOf(page).getByRole("button", { name: "Plegar" }).waitFor();
          await chatOf(page).getByText(`Sobre «${LINES[11]}»`).waitFor();
          expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador del primero");
          await expect.poll(() => scrollTop(page), { message: mixed, timeout: 10_000 }).toBe(500);
        };
        await open(first, "el primero");
        await keepsFirst();
        await page.reload();
        await keepsFirst();
        await app.restart();
        await page.reload();
        await keepsFirst();
        await open(second, "el segundo");
        expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador del segundo");
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("dos ideas conservan lo suyo, con la última línea a la vista", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: PHONE });
      const [one, two] = [`Idea uno ${name}`, `Idea dos ${name}`];
      await addIdea(page, one);
      await addIdea(page, two);
      await choose(page, "claude");
      await page.goto(`${app.url}/ideas`);
      const talk = (title: string) => page.getByRole("button", { name: `Editar «${title}» con Faro` }).click();
      await talk(one);
      await boxOf(page).fill("Para la uno");
      await send(page);
      await chatOf(page).getByRole("button", { name: "Conversación (1)" }).waitFor();
      await boxOf(page).fill("Borrador de la uno");
      await talk(two);
      await chatOf(page).getByText(two, { exact: true }).waitFor();
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("");
      expect(
        await chatOf(page)
          .getByRole("button", { name: /^Conversación/ })
          .count(),
        `${mixed}`,
      ).toBe(0);
      await boxOf(page).fill("Borrador de la dos");
      await page.reload();
      await chatOf(page).getByText(two, { exact: true }).waitFor();
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador de la dos");
      await talk(one);
      await chatOf(page).getByRole("button", { name: "Conversación (1)" }).waitFor();
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador de la uno");

      // the list keeps its place, reloading or coming back from another page
      const listAt = (top: number) => expect.poll(() => scrollTop(page), { message: mixed, timeout: 10_000 }).toBe(top);
      await page.evaluate(() => window.scrollTo(0, 300));
      await listAt(300);
      await page.waitForTimeout(100);
      await page.reload();
      await listAt(300);
      const menu = page.getByRole("button", { name: /menú/i }).first();
      await menu.click();
      await page.getByRole("link", { name: "Guiones" }).first().click();
      await page.waitForURL(/preproduction/);
      await page.getByRole("button", { name: /menú/i }).first().click();
      await page.getByRole("link", { name: "Ideas" }).first().click();
      await chatOf(page).getByText(one, { exact: true }).waitFor();
      await listAt(300);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it.each([
    ["375 px", PHONE],
    ["320 px", NARROW],
  ])(
    "en %s, con el teclado abierto se ve el renglón que se edita de una idea larga",
    async (_size, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        const title = `Idea larga ${name} ${viewport.width}`;
        const other = `Con el chat ${name} ${viewport.width}`;
        await addIdea(page, title);
        await addIdea(page, other);
        await simulateKeyboard(page);
        await page.goto(`${app.url}/ideas`);
        await page.getByRole("button", { name: `Editar «${other}» con Faro` }).click();
        await page.getByRole("button", { name: `Editar «${title}»`, exact: true }).click();
        const field = page.getByRole("textbox", { name: "Texto de la idea" });
        await field.focus();
        await openKeyboard(page);
        for (const [key, marker] of [
          ["Control+Home", "PRIMERO"],
          ["Control+End", "ULTIMO"],
        ] as const) {
          await page.keyboard.press(key);
          await page.keyboard.type(marker);
          const shown = async () => {
            const chatTop = (await chatOf(page).boundingBox())!.y;
            const box = (await field.boundingBox())!;
            const end = box.y + box.height;
            // the first line starts with the field and the last one ends with it
            return marker === "PRIMERO" ? box.y >= 0 && box.y + 30 <= chatTop : end - 30 >= 0 && end <= chatTop;
          };
          await expect.poll(shown, { message: covered, timeout: 5000 }).toBe(true);
        }
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("escribir en el chat no mueve lo que se estaba leyendo", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      const id = `20261229-21${tag}900`;
      await addScript(page, id, "con lectura");
      await addIdea(page, `Idea con lectura ${name}`);
      const typing = async () => {
        await page.evaluate(() => window.scrollTo(0, 300));
        await boxOf(page).click();
        const tops: number[] = [];
        for (const key of ["h", "o", "l", "a", "Tab", "Shift+Tab"]) {
          await page.keyboard.press(key);
          tops.push(await scrollTop(page));
        }
        expect(new Set(tops), `${covered}`).toEqual(new Set([300]));
      };
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await boxOf(page).waitFor();
      await typing();
      await page.goto(`${app.url}/ideas`);
      await page.getByRole("button", { name: `Editar «Idea con lectura ${name}» con Faro` }).click();
      await typing();
    } finally {
      await browser.close();
    }
  }, 90_000);

  it.each([
    ["375 px", PHONE],
    ["320 px", NARROW],
    ["la computadora", COMPUTER],
  ])(
    "en %s se ve siempre, y con el teclado abierto se edita la última línea",
    async (_size, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        const id = `20261229-2${tag}${viewport.width === 320 ? "0" : viewport.width === 375 ? "1" : "2"}000`;
        await addScript(page, id, "el largo");
        await choose(page, "claude");
        await simulateKeyboard(page);
        await page.goto(`${app.url}/preproduction#/g/${id}`);
        await boxOf(page).waitFor();
        const button = chatOf(page).getByRole("button", { name: "Mandar" });
        for (const top of [0, 700, 100_000]) {
          await page.evaluate((to) => window.scrollTo(0, to), top);
          await page.waitForTimeout(600); // Faro's button measures the page twice a second
          expect(await bottomOf(chatOf(page)), `${covered}`).toBe(viewport.height);
          expect(await bottomOf(button), `${covered}`).toBeLessThan(viewport.height);
        }

        const last = page.getByRole("textbox", { name: /cierre|línea 24/i }).last();
        await last.focus();
        await openKeyboard(page);
        await page.keyboard.press("Control+End");
        await page.keyboard.type(" Fin.");
        const visible = viewport.height - KEYBOARD;
        expect(await bottomOf(button), `${covered}`).toBeLessThanOrEqual(visible);
        await expect
          .poll(async () => (await bottomOf(last)) <= (await chatOf(page).boundingBox())!.y, { message: covered })
          .toBe(true);
        expect((await last.boundingBox())!.y, `${covered}`).toBeGreaterThan(0);

        // a long message never takes the screen
        await boxOf(page).fill(LINES.join("\n"));
        expect((await chatOf(page).boundingBox())!.y, `${covered}`).toBeGreaterThan(0);
        expect(await bottomOf(button), `${covered}`).toBeLessThanOrEqual(visible);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${covered}`).toBeLessThanOrEqual(0);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("con el teclado, ningún control del guion recibe el foco tapado por el chat", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      const id = `20261229-23${tag}000`;
      await addScript(page, id, "con foco");
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await boxOf(page).waitFor();
      await page.getByRole("textbox", { name: "Gancho", exact: true }).focus();
      const hidden: string[] = [];
      for (let step = 0; step < 60; step++) {
        await page.keyboard.press("Tab");
        const under = await page.evaluate(() => {
          const chat = document.querySelector('[aria-label="Chat con Faro"]')!;
          const focused = document.activeElement!;
          if (chat.contains(focused) || !focused.closest("main")) return null;
          return focused.getBoundingClientRect().top >= chat.getBoundingClientRect().top
            ? (focused.getAttribute("aria-label") ?? focused.textContent)
            : null;
        });
        if (under) hidden.push(under);
      }
      expect(hidden, `${covered}`).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("sin red se sigue escribiendo, y al volver se manda una sola vez y al mismo asistente", async () => {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({ viewport: PHONE });
      const page = await context.newPage();
      const id = `20261229-22${tag}000`;
      await addScript(page, id, "sin red");
      await choose(page, "claude");
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await chatOf(page)
        .getByText(/· Claude$/)
        .waitFor();

      // Reloop gets it, but its answer never arrives
      const path = `**/api/preproduction/scripts/${id}/chat`;
      let drop = false;
      const posted: string[] = [];
      await page.route(path, async (route) => {
        const sending = route.request().method() === "POST";
        if (sending) posted.push((route.request().postDataJSON() as { id: string }).id);
        // until it is sent again, the page cannot find out that Reloop has it
        if (!sending && posted.length === 1) return route.abort("connectionreset");
        if (!sending || !drop) return route.continue();
        await route.fetch();
        await context.setOffline(true);
        await route.abort("connectionreset");
      });
      await select(page.getByText(LINES[0]!, { exact: true }).first());
      await chatOf(page).getByText(`Sobre «${LINES[0]}»`).waitFor();
      drop = true;
      await boxOf(page).fill("Un solo mensaje");
      await send(page);
      await chatOf(page)
        .getByRole("alert")
        .getByText(/No se pudo mandar el mensaje/)
        .waitFor();
      expect(await boxOf(page).inputValue(), `${resent}`).toBe("Un solo mensaje");
      await boxOf(page).fill("Un solo mensaje");
      drop = false;
      await context.setOffline(false);
      await send(page);
      await expect.poll(() => boxOf(page).inputValue(), { message: resent, timeout: 15_000 }).toBe("");
      expect(
        (await scriptChat(page, id)).map(({ text, quote }) => [text, quote]),
        `${resent}`,
      ).toEqual([["Un solo mensaje", LINES[0]]]);
      expect(posted, `${resent}`).toEqual([posted[0], posted[0]]);

      // choosing another assistant does not hand it over
      await choose(page, "codex");
      await page.reload();
      await chatOf(page).getByText("Se lo mandaste a Claude y ahora Faro usa ChatGPT (Codex).").waitFor();
      expect((await scriptChat(page, id))[0]!.provider, `${resent}`).toBe("claude");
      await chatOf(page).getByRole("button", { name: "Pedírselo a ChatGPT (Codex)" }).press("Enter");
      await expect.poll(async () => (await scriptChat(page, id))[0]!.provider, { message: resent }).toBe("codex");

      // a key on a button that waits for the last request does nothing
      const press = async (button: string) => {
        const target = chatOf(page).getByRole("button", { name: button });
        await expect.poll(() => target.isEnabled(), { message: resent }).toBe(true);
        await target.press("Enter");
      };
      await press("Cancelar");
      await chatOf(page).getByText("Cancelaste este mensaje.").waitFor();
      await press("Pedírselo a ChatGPT (Codex)");
      await chatOf(page).getByRole("button", { name: "Cancelar" }).waitFor();
      expect(await scriptChat(page, id), `${resent}`).toHaveLength(1);
      await choose(page, "claude");
    } finally {
      await browser.close();
    }
  }, 90_000);
});
