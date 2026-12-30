// @vitest-environment node
/**
 * Choosing what the person wants back from Faro, on the real page: what it says before sending, what it sends and what
 * the conversation keeps. `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: el modo del chat no es el que la persona eligió o no dice qué va a hacer. POR QUÉ: decide si Faro puede proponer " +
  "cambios. CÓMO: revisá app/document-chat/chat-mode-line.tsx y chat-draft.ts.";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const boxOf = (page: Page) => page.getByRole("textbox", { name: "Tu mensaje para Faro" });
const modeOf = (page: Page) => chatOf(page).getByRole("button", { name: /^Modo: / });
const says = (page: Page) =>
  chatOf(page)
    .getByRole("status", { name: "Qué va a hacer Faro" })
    .evaluate((line) => [...line.children].map(({ textContent }) => textContent).join(" "));
const chatPath = (id: string) => `${app.url}/api/preproduction/scripts/${id}/chat`;
const messagesOf = async (page: Page, id: string): Promise<ChatMessage[]> =>
  (await (await page.request.get(chatPath(id))).json()).messages;

async function openScript(page: Page, id: string): Promise<void> {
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
}
const selectLine = (page: Page) =>
  page.getByRole("textbox", { name: "Línea 1" }).evaluate((line) => window.getSelection()!.selectAllChildren(line));
async function choose(page: Page, mode: string): Promise<void> {
  await modeOf(page).click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${mode}`) }).click();
  await page.getByRole("menu").waitFor({ state: "detached" });
}
const send = (page: Page) => chatOf(page).getByRole("button", { name: "Mandar" }).click();

describe.each(Object.entries(BROWSERS))("Los modos del chat en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";

  it.each([320, 375, 1280])(
    "a %i px se elige con el teclado, vale para un mensaje y entra en la pantalla",
    async (width) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const id = `20261229-3${tag}${String(width).padStart(4, "0")}`;
        await openScript(page, id);
        expect(await says(page), `${issue}`).toBe("Interpreta tu pedido sobre todo el guion");

        await boxOf(page).fill("¿Aguanta el final?");
        await modeOf(page).focus();
        await page.keyboard.press("Enter");
        const focused = () => page.evaluate(() => document.activeElement?.textContent ?? "");
        await expect.poll(focused, { message: issue }).toContain("Automático");
        for (const next of ["Conversar", "Criticar"]) {
          await page.keyboard.press("ArrowDown");
          await expect.poll(focused, { message: issue }).toContain(next);
        }
        const group = page.getByRole("group", { name: "Con diagnóstico y propuesta" });
        expect(await group.getByRole("menuitemradio").allTextContents(), `${issue}`).toMatchObject([
          expect.stringContaining("Criticar"),
          expect.stringContaining("Revisar"),
        ]);
        expect(
          await page
            .getByRole("menu")
            .getByRole("menuitemradio")
            .filter({ has: page.locator('svg[aria-hidden="true"]') })
            .count(),
          "ERROR: faltan íconos del menú. POR QUÉ: distinguen acciones de Faro. CÓMO: revisá chat-modes.test.ts.",
        ).toBe(6);
        const menu = (await page.getByRole("menu").boundingBox())!;
        expect(menu.x, `${issue}`).toBeGreaterThanOrEqual(0);
        expect(menu.x + menu.width, `${issue}`).toBeLessThanOrEqual(width);
        await page.keyboard.press("Enter");
        // while it closes, the page behind is hidden from whoever reads it by role
        await page.getByRole("menu").waitFor({ state: "detached" });
        await expect.poll(() => says(page), { message: issue }).toBe("Propone mejoras en todo el guion");
        expect(await messagesOf(page, id), `${issue}`).toEqual([]);

        expect(await boxOf(page).inputValue(), `${issue}`).toBe("¿Aguanta el final?");
        await send(page);
        await chatOf(page).getByRole("button", { name: "Modo: Automático" }).waitFor();
        expect(await messagesOf(page, id), `${issue}`).toMatchObject([
          { text: "¿Aguanta el final?", mode: "critique" },
        ]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(width);

        // the longest scope leaves its button free
        await selectLine(page);
        const drop = chatOf(page).getByRole("button", { name: "Quitar el fragmento elegido" });
        await drop.waitFor();
        const scope = chatOf(page).getByRole("status", { name: "Qué va a hacer Faro" });
        const right = await scope.evaluate((line) =>
          Math.max(...[...line.children].map((part) => part.getBoundingClientRect().right)),
        );
        expect(right, `${issue}`).toBeLessThanOrEqual((await drop.boundingBox())!.x);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("el modo sigue al recargar, y Revisar es de todo el guion sin perder el fragmento", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-3${tag}2000`;
      await openScript(page, id);
      await selectLine(page);
      const requests = page.getByRole("group", { name: "Pedidos sobre el fragmento" });
      await requests.waitFor();
      await choose(page, "Explorar");
      const fragment = await says(page);
      expect(fragment, `${issue}`).toContain("Propone alternativas para Línea 1");
      expect(fragment, `${issue}`).toContain("«Compará la hora.»");
      await page.reload();
      await modeOf(page).waitFor();
      await expect.poll(() => says(page), { message: issue }).toBe(fragment);

      await boxOf(page).fill("¿Está para grabar?");
      await choose(page, "Revisar");
      expect(await says(page), `${issue}`).toBe("Revisa a ciegas todo el guion");
      expect(await requests.count(), `${issue}`).toBe(0);
      await send(page);
      await requests.waitFor();
      const [sent] = await messagesOf(page, id);
      expect(sent, `${issue}`).toMatchObject({ mode: "review", text: "¿Está para grabar?" });
      expect(sent, `${issue}`).not.toHaveProperty("quote");
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("Revisar envía una sola lectura completa sin escribir y Criticar conserva el alcance de la selección", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
      const id = `20261229-3${tag}6000`;
      await openScript(page, id);
      await selectLine(page);
      await expect.poll(() => says(page), { message: issue }).toContain("Línea 1");
      await choose(page, "Revisar");
      await expect
        .poll(async () => messagesOf(page, id), { message: issue })
        .toMatchObject([{ mode: "review", text: expect.stringContaining("lectura independiente") }]);
      expect((await messagesOf(page, id))[0], `${issue}`).not.toHaveProperty("quote");
      await expect.poll(() => boxOf(page).inputValue(), { message: issue }).toBe("");
      await choose(page, "Criticar");
      expect(await messagesOf(page, id), `${issue}`).toHaveLength(1);
      expect(await says(page), `${issue}`).toContain("Línea 1");
      await boxOf(page).fill("Mi borrador");
      await choose(page, "Revisar");
      await choose(page, "Criticar");
      const free = await modeOf(page).evaluate(async (button) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const rect = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      });
      expect(
        free,
        "ERROR: otro control intercepta el modo. POR QUÉ: cambia el alto del chat. CÓMO: revisá fitToPage en attentive-dock/install.ts.",
      ).toBe(true);
      const scope = chatOf(page).getByRole("status", { name: "Qué va a hacer Faro" });
      expect(
        await scope.evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth && node.children[1]!.scrollWidth <= node.children[1]!.clientWidth,
        ),
        `${issue}`,
      ).toBe(true);
    } finally {
      await browser.close();
    }
  }, 90000);

  it("cada pedido sobre un fragmento manda su modo y no toca el elegido", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-3${tag}3000`;
      await openScript(page, id);
      await choose(page, "Conversar");
      await boxOf(page).fill("Un borrador mío");
      const requests = page.getByRole("group", { name: "Pedidos sobre el fragmento" });
      for (const request of ["Acortar", "Alternativas"]) {
        await selectLine(page);
        await requests.getByRole("button", { name: request, exact: true }).click();
        await requests.waitFor({ state: "detached" });
      }
      expect(
        (await messagesOf(page, id)).map(({ mode }) => mode),
        `${issue}`,
      ).toEqual(["edit", "explore"]);
      expect(await boxOf(page).inputValue(), `${issue}`).toBe("Un borrador mío");
      expect(await says(page), `${issue}`).toBe("Solo responde sobre todo el guion");

      await choose(page, "Automático");
      await selectLine(page);
      await requests.getByRole("button", { name: "Preguntar" }).click();
      await chatOf(page).getByRole("button", { name: "Modo: Conversar" }).waitFor();
      const inBox = () => boxOf(page).evaluate((box) => box === document.activeElement);
      await expect.poll(inBox, { message: issue }).toBe(true);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("la respuesta dice si es una opinión informal o si necesita una precisión", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-3${tag}4000`;
      await openScript(page, id);
      const answer = async (message: string, more: object = {}) => {
        await expect.poll(async () => (await messagesOf(page, id)).at(-1)?.author, { message: issue }).toBe("person");
        const answers = (await messagesOf(page, id)).at(-1)!.id;
        const response = await page.request.post(`${chatPath(id)}/reply`, { data: { answers, message, ...more } });
        expect(response.status(), `${issue}`).toBe(200);
        await chatOf(page).getByText(message).waitFor({ timeout: 15_000 });
      };
      const last = chatOf(page).getByRole("group", { name: "Última respuesta de Faro" });
      await modeOf(page).click();
      await page
        .getByRole("group", { name: "Enviar ahora" })
        .getByRole("menuitemradio", { name: /^Criticar/ })
        .click();
      await expect
        .poll(async () => messagesOf(page, id), { message: issue })
        .toMatchObject([{ mode: "critique", text: expect.stringContaining("proponé") }]);
      const script = await (await page.request.get(app.url + "/api/preproduction/scripts/" + id)).json();
      await answer("Falta decir dónde mirar. Nombraría la columna.", {
        version: String(script.editado),
        alternatives: [{ approach: "Ubicación", partes: [{ texto: "Buscá la columna Hora." }] }],
      });
      await last.getByRole("button", { name: "Ver el cambio" }).waitFor({ timeout: 10000 });
      expect(await page.getByRole("textbox", { name: "Línea 1" }).innerText(), `${issue}`).toContain(
        "Compará la hora.",
      );
      expect(await last.innerText(), `${issue}`).toContain("opinión informal");

      await boxOf(page).fill("Cambialo");
      await send(page);
      await answer("¿Qué parte querés cambiar?", { clarify: true });
      expect(await last.innerText(), `${issue}`).toContain("necesita una precisión");
      expect(await last.innerText(), `${issue}`).not.toContain("opinión informal");
      await chatOf(page).getByRole("button", { name: "Ver conversación (4)" }).click();
      const talk = chatOf(page).getByRole("list", { name: "Conversación con Faro" });
      expect(await talk.getByText("· Criticar").count(), `${issue}`).toBe(1);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
