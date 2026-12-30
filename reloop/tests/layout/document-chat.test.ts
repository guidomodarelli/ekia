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
const crowded =
  "ERROR: el chat ocupa más espacio del necesario. POR QUÉ: tiene que dejar visible el guion y su resumen. " +
  "CÓMO: revisá la columna del chat y las acciones en app/document-chat/document-chat.tsx y components/dictated-box.tsx.";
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

async function addScript(page: Page, id: string, title: string, idea = ""): Promise<void> {
  const answer = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: title,
      idea,
      ganchos: [{ dice: `Gancho de ${title}.` }],
      partes: LINES.map((texto) => ({ texto })),
    },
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

const center = async (item: Locator) =>
  item.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return rect.y + rect.height / 2;
  });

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
        const align =
          "ERROR: el campo y las acciones tienen alturas distintas. POR QUÉ: la fila debe ser uniforme con una línea. " +
          "CÓMO: revisá el tamaño compacto en dictated-box.tsx.";
        const box = boxOf(page);
        await box.waitFor();
        await page.evaluate(() => document.fonts.ready);
        const singleLine = (await box.boundingBox())!;
        for (const actionName of [/Dictar/, "Mandar"]) {
          const action = (await chatOf(page).getByRole("button", { name: actionName }).boundingBox())!;
          expect(action.height, `${align}`).toBe(singleLine.height);
          expect(action.y, `${align}`).toBe(singleLine.y);
        }
        const stable =
          "ERROR: Faro o las acciones saltan entre estados. POR QUÉ: el siguiente clic cambia de destino. " +
          "CÓMO: revisá el espacio del selector en dictated-box.tsx y la posición en attentive-dock/install.ts.";
        const faro = page.locator("[data-atento-abrir]");
        const mic = chatOf(page).getByRole("button", { name: /Dictar/ });
        const submit = chatOf(page).getByRole("button", { name: "Mandar" });
        const start = (await submit.boundingBox())!;
        const microphone = (await mic.boundingBox())!;
        const anchored = async () => {
          const selector = (await faro.boundingBox())!;
          const field = (await box.boundingBox())!;
          const right = (await chatOf(page)
            .getByRole("button", { name: /^(Mandar|Cancelar)$/ })
            .and(chatOf(page).locator("form button"))
            .boundingBox())!;
          const dictate = (await mic.boundingBox())!;
          return Math.max(
            Math.abs(selector.y - singleLine.y),
            Math.abs(selector.height - singleLine.height),
            Math.abs(field.x - singleLine.x),
            Math.abs(field.width - singleLine.width),
            selector.x + selector.width - field.x,
            Math.abs(right.x - start.x),
            Math.abs(right.y - start.y),
            Math.abs(dictate.x - microphone.x),
          );
        };
        await expect.poll(() => anchored(), { message: stable }).toBeLessThanOrEqual(1);
        await box.fill("¿Se entiende el principio?");
        await send(page);
        const chat = chatOf(page);
        const cancel = chat.getByRole("button", { name: "Cancelar" });
        await cancel.waitFor();
        const beforeTyping = await cancel.boundingBox();
        expect(beforeTyping, `${stable}`).toEqual(start);
        expect(await submit.count(), `${stable}`).toBe(0);
        await box.fill("A");
        expect((await cancel.boundingBox())!.y, `${stable}`).toBeGreaterThanOrEqual(start.y + start.height);
        expect(await anchored(), `${stable}`).toBeLessThanOrEqual(1);
        expect(await submit.isEnabled(), `${stable}`).toBe(true);
        await box.fill("");
        expect(await cancel.boundingBox(), `${stable}`).toEqual(beforeTyping);
        expect(await anchored(), `${stable}`).toBeLessThanOrEqual(1);
        expect(await cancel.isEnabled(), `${stable}`).toBe(true);
        await chat.getByRole("button", { name: "Ver conversación (1)" }).click();
        await page.request.post(`${app.url}/api/preproduction/scripts/${first}/chat/reply`, {
          data: { answers: (await scriptChat(page, first))[0]!.id, message: "Sí, se entiende." },
        });
        await chatOf(page).getByText("Sí, se entiende.").waitFor({ timeout: 15_000 });

        await chat.getByRole("button", { name: "Última respuesta" }).press("Enter");
        expect(await anchored(), `${stable}`).toBeLessThanOrEqual(1);
        await boxOf(page).fill("Borrador del primero");
        const minimize = chat.getByRole("button", { name: "Minimizar la última respuesta" });
        const restore = chat.getByRole("button", { name: "Mostrar la última respuesta" });
        const answer = chat.getByRole("group", { name: "Última respuesta de Faro" });
        const height = (await chat.boundingBox())!.height;
        const misplaced =
          "ERROR: minimizar o restaurar quedó entre otros controles. POR QUÉ: se pierde la posición esperada al plegar. " +
          "CÓMO: mantené ambas acciones en el extremo derecho del campo de mensaje en document-chat.tsx.";
        const corner = (await minimize.boundingBox())!;
        const bounds = (await chat.boundingBox())!;
        expect(corner.x + corner.width, `${misplaced}`).toBeCloseTo(bounds.x + bounds.width, 0);
        expect(await bottomOf(minimize), `${misplaced}`).toBeCloseTo(await bottomOf(submit), 0);
        await minimize.press("Enter");
        expect((await restore.boundingBox())!.x, `${misplaced}`).toBeCloseTo(corner.x, 0);
        expect(await answer.isVisible(), `${crowded}`).toBe(false);
        expect((await chat.boundingBox())!.height, `${crowded}`).toBeLessThan(height);
        expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador del primero");
        const history = chat.getByRole("button", { name: "Ver conversación (2)" });
        expect(await history.isVisible(), `${misplaced}`).toBe(false);
        const toggle = page.locator("[data-atento-abrir]");
        const reading = await scrollTop(page);
        await toggle.press("Enter");
        const panel = page.locator("[data-atento-panel]");
        await panel.waitFor();
        const rect = (await panel.boundingBox())!;
        expect(rect.x, `${covered}`).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width, `${covered}`).toBeLessThanOrEqual(viewport.width);
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        expect(
          await scrollTop(page),
          "ERROR: abrir Faro mueve el guion. POR QUÉ: se pierde el renglón de lectura. CÓMO: revisá focusedLine en use-chat-dock.ts.",
        ).toBe(reading);
        const preferences = chat.getByRole("button", { name: /Preferencias/ });
        const mode = chat.getByRole("button", { name: /Modo.*Automático/ });
        expect(await center(preferences), `${misplaced}`).toBeCloseTo(await center(mode), 0);
        expect(
          (await mode.boundingBox())!.y,
          "ERROR: Modo quedó sobre el campo. POR QUÉ: ocupa otra fila. CÓMO: mantenelo debajo del mensaje en document-chat.tsx.",
        ).toBeGreaterThanOrEqual(await bottomOf(box));
        const settings = (await preferences.boundingBox())!;
        const composer = (await chat.locator("form").filter({ has: box }).boundingBox())!;
        expect(settings.x + settings.width, `${misplaced}`).toBeCloseTo(composer.x + composer.width, 0);
        await restore.press("Space");
        expect(await answer.getByText("Sí, se entiende.").isVisible(), `${mixed}`).toBe(true);
        await history.click();
        await chat.getByRole("button", { name: "Minimizar la conversación" }).press("Enter");
        expect(await chat.getByRole("list", { name: "Conversación con Faro" }).isVisible(), `${misplaced}`).toBe(false);
        expect(await center(preferences), `${misplaced}`).toBeCloseTo(await center(mode), 0);
        await restore.press("Space");
        expect(await answer.isVisible(), `${misplaced}`).toBe(true);
        expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador del primero");
        await history.click();

        await select(page.getByText(LINES[11]!, { exact: true }).first());
        await chatOf(page).getByText(`«${LINES[11]}»`).waitFor();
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
          await chatOf(page).getByRole("button", { name: "Última respuesta" }).waitFor();
          await chatOf(page).getByText(`«${LINES[11]}»`).waitFor();
          expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador del primero");
          await expect.poll(() => scrollTop(page), { message: mixed, timeout: 10_000 }).toBe(500);
        };
        const path = `**/api/preproduction/scripts/${first}/chat`;
        await page.route(path, (route) => route.fulfill({ status: 503, json: { error: "Sin conexión" } }));
        await open(first, "el primero");
        await keepsFirst();
        const alert = chat.getByRole("alert");
        await expect
          .poll(() => alert.innerText({ timeout: 1200 }), { message: mixed })
          .toContain("La conversación puede estar desactualizada");
        await page.unroute(path);
        await alert.getByRole("button", { name: "Actualizar conversación" }).press("Enter");
        await alert.waitFor({ state: "hidden" });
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
      await chatOf(page).getByRole("button", { name: "Ver conversación (1)" }).waitFor();
      await boxOf(page).fill("Borrador de la uno");
      await talk(two);
      await chatOf(page).getByText(two, { exact: true }).waitFor();
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("");
      expect(
        await chatOf(page)
          .getByRole("button", { name: /^Ver conversación/ })
          .count(),
        `${mixed}`,
      ).toBe(0);
      await boxOf(page).fill("Borrador de la dos");
      await page.reload();
      await chatOf(page).getByText(two, { exact: true }).waitFor();
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Borrador de la dos");
      await talk(one);
      await chatOf(page).getByRole("button", { name: "Ver conversación (1)" }).waitFor();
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
      await addScript(page, id, "con foco", LINES.join("\n"));
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await boxOf(page).waitFor();
      const summary = page.getByRole("complementary", { name: "Resumen del guion" });
      const bounds = (await chatOf(page).boundingBox())!;
      expect(bounds.x + bounds.width, `${crowded}`).toBeLessThanOrEqual((await summary.boundingBox())!.x);
      const reuse = summary.getByRole("button", { name: "Escribir otro guion con esta idea" });
      await page.keyboard.press("Tab");
      await summary.evaluate((panel) => {
        panel.scrollTop = panel.scrollHeight;
      });
      expect(await bottomOf(reuse), `${crowded}`).toBeGreaterThan(bounds.y);
      const beforeFocus = await scrollTop(page);
      await reuse.focus();
      expect(await scrollTop(page), `${crowded}`).toBe(beforeFocus);
      await page.getByRole("textbox", { name: "Gancho", exact: true }).focus();
      const hidden: string[] = [];
      for (let step = 0; step < 60; step++) {
        await page.keyboard.press("Tab");
        const under = await page.evaluate(() => {
          const chat = document.querySelector('[aria-label="Chat con Faro"]')!;
          const focused = document.activeElement!;
          if (chat.contains(focused) || !focused.closest("main")) return null;
          const control = focused.getBoundingClientRect();
          const dock = chat.getBoundingClientRect();
          return control.top >= dock.top && control.left < dock.right && control.right > dock.left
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
      await page.locator("[data-atento-abrir]").getByText("Claude", { exact: true }).waitFor();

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
      await chatOf(page).getByText(`«${LINES[0]}»`).waitFor();
      drop = true;
      await boxOf(page).fill("Un solo mensaje");
      await send(page);
      await chatOf(page)
        .getByRole("alert")
        .getByText(/No se pudo confirmar el envío/)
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
      await chatOf(page).getByText("Se lo mandaste a Claude y ahora Faro usa ChatGPT.").waitFor();
      expect((await scriptChat(page, id))[0]!.provider, `${resent}`).toBe("claude");
      await chatOf(page).getByRole("button", { name: "Pedírselo a ChatGPT" }).press("Enter");
      await expect.poll(async () => (await scriptChat(page, id))[0]!.provider, { message: resent }).toBe("codex");

      // a key on a button that waits for the last request does nothing
      const press = async (button: string) => {
        const target = chatOf(page).getByRole("button", { name: button });
        await expect.poll(() => target.isEnabled(), { message: resent }).toBe(true);
        await target.press("Enter");
      };
      await boxOf(page).fill("Otro pedido");
      expect(await chatOf(page).getByRole("button", { name: "Mandar" }).isEnabled(), `${resent}`).toBe(true);
      await press("Cancelar");
      await chatOf(page).getByText("Cancelaste este mensaje.").waitFor();
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Otro pedido");
      const retry = chatOf(page).getByRole("button", { name: "Reintentar" });
      expect(await center(retry), `${crowded}`).toBeCloseTo(
        await center(chatOf(page).getByText("Cancelaste este mensaje.")),
        0,
      );
      await press("Reintentar");
      await chatOf(page).getByRole("button", { name: "Cancelar" }).waitFor();
      expect(await scriptChat(page, id), `${resent}`).toHaveLength(1);
      await choose(page, "claude");
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("empieza otra conversación en el mismo guion y permite volver antes de enviar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: COMPUTER });
      const id = `20261229-18${tag}000`;
      await addScript(page, id, "Una pregunta nueva");
      await choose(page, "codex");
      const url = `${app.url}/api/preproduction/scripts/${id}/chat`;
      const first = { id: "ca11ab1e1234", text: "Pregunta anterior", provider: "codex" };
      expect((await page.request.post(url, { data: first })).status(), `${resent}`).toBe(200);
      expect(
        (
          await page.request.post(url + "/reply", { data: { answers: first.id, message: "Respuesta anterior" } })
        ).status(),
        `${resent}`,
      ).toBe(200);
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      const chat = chatOf(page);
      const start = chat.getByRole("button", { name: "Nueva conversación" });
      const undo = chat.getByRole("button", { name: "Volver a la conversación anterior" });
      const old = chat.getByText("Respuesta anterior");
      await old.waitFor();
      const toggle = chat.getByRole("button", { name: "Minimizar la última respuesta" });
      const slot = await toggle.boundingBox();
      expect(
        Math.abs((await center(start)) - (await center(chat.getByRole("button", { name: "Ver conversación (2)" })))),
        `${mixed}`,
      ).toBeLessThan(2);
      await boxOf(page).fill("Otra consulta");
      await start.click();
      await undo.waitFor();
      expect((await undo.boundingBox())!.x, `${mixed}`).toBe(slot!.x);
      expect(Math.abs((await center(undo)) - (await center(boxOf(page)))), `${mixed}`).toBeLessThan(2);
      expect(await old.count(), `${mixed}`).toBe(0);
      expect(await boxOf(page).inputValue(), `${mixed}`).toBe("Otra consulta");
      await page.reload();
      await undo.click();
      await old.waitFor();
      await page.setViewportSize(NARROW);
      await start.click();
      await undo.waitFor();
      expect(await chat.evaluate((el) => el.scrollWidth <= el.clientWidth), `${crowded}`).toBe(true);
      await send(page);
      await chat.getByRole("button", { name: "Ver conversación (1)" }).waitFor();
      await page.reload();
      await chat.getByRole("button", { name: "Ver conversación (1)" }).click();
      await chat.getByText("Otra consulta").waitFor();
      expect(await old.count(), `${mixed}`).toBe(0);
      expect(await undo.count(), `${mixed}`).toBe(0);
      const { messages } = (await (await page.request.get(url)).json()) as { messages: ChatMessage[] };
      expect(messages, `${mixed}`).toHaveLength(3);
      expect(messages.at(-1)?.thread, `${mixed}`).toMatch(/^[a-f0-9]{12}$/);
    } finally {
      await browser.close();
    }
  }, 60000);

  it("muestra el modelo pedido en la respuesta de Codex y aclara qué falta confirmar", async () => {
    const browser = await engine.launch();
    try {
      const attribution =
        "ERROR: Faro no distingue el modelo solicitado del efectivo. POR QUÉ: Codex no confirma cuál respondió. " +
        "CÓMO: revisá Message en app/document-chat/document-chat.tsx.";
      const page = await browser.newPage({ viewport: NARROW });
      const id = `20261229-19${tag}000`;
      await addScript(page, id, "modelo de la respuesta");
      await choose(page, "codex");
      const chatUrl = `${app.url}/api/preproduction/scripts/${id}/chat`;
      const request = { id: "badecafe1234", text: "¿Se entiende?", provider: "codex" };
      expect((await page.request.post(chatUrl, { data: request })).status(), `${resent}`).toBe(200);
      const data = {
        answers: request.id,
        message: "Sí.",
        requestedModel: "gpt-6.3-astra",
        requestedEffort: "medium",
      };
      expect((await page.request.post(`${chatUrl}/reply`, { data })).status(), `${resent}`).toBe(200);

      await page.goto(`${app.url}/preproduction#/g/${id}`);
      const model = chatOf(page).getByRole("button", { name: "gpt-6.3-astra solicitado" });
      await model.waitFor();
      const title = chatOf(page).getByText("modelo de la respuesta", { exact: true });
      const metadata = page.locator("[data-atento-abrir]").getByText("ChatGPT", { exact: true });
      await expect.poll(() => metadata.isVisible(), { message: crowded }).toBe(true);
      expect(await metadata.evaluate((element) => element.scrollWidth <= element.clientWidth), `${crowded}`).toBe(true);
      const minimize = chatOf(page).getByRole("button", { name: "Minimizar la última respuesta" });
      const box = boxOf(page);
      const sendButton = chatOf(page).getByRole("button", { name: "Mandar" });
      const rowHeight = (await sendButton.boundingBox())!.height;
      expect((await box.boundingBox())!.height, `${crowded}`).toBe(rowHeight);
      await box.fill("Primera línea\nSegunda línea");
      expect((await box.boundingBox())!.height, `${crowded}`).toBeGreaterThan(rowHeight);
      expect(await bottomOf(sendButton), `${crowded}`).toBe(await bottomOf(minimize));
      expect((await box.boundingBox())!.width, `${crowded}`).toBeGreaterThan(200);
      await box.fill("");
      expect(await chatOf(page).innerText(), `${crowded}`).not.toContain("ChatGPT");
      const detailsBox = (await metadata.boundingBox())!;
      expect((await minimize.boundingBox())!.height, `${crowded}`).toBeGreaterThanOrEqual(40);
      expect((await title.boundingBox())!.width, `${crowded}`).toBeGreaterThan(0);
      expect(detailsBox.x + detailsBox.width, `${crowded}`).toBeLessThanOrEqual((await minimize.boundingBox())!.x);
      await model.press("Enter");
      const details = page.getByRole("dialog", { name: "Modelo solicitado" });
      await details.waitFor();
      expect(await details.innerText(), `${attribution}`).toContain("Esfuerzo solicitado: medium.");
      expect(await details.innerText(), `${attribution}`).toContain("Codex no confirmó qué modelo respondió.");
      expect(await chatOf(page).evaluate((chat) => chat.scrollWidth <= chat.clientWidth), `${crowded}`).toBe(true);
      await page.keyboard.press("Escape");
      await details.waitFor({ state: "hidden" });
      await page.setViewportSize(COMPUTER);
      await expect.poll(async () => (await title.boundingBox())?.width, { message: crowded }).toBeLessThanOrEqual(1);
      await chatOf(page).getByRole("button", { name: "Ver conversación (2)" }).click();
      expect(await model.count(), `${attribution}`).toBe(1);
      await model.click();
      await details.waitFor();
    } finally {
      await browser.close();
    }
  }, 60_000);
});
