// @vitest-environment node
/**
 * Commenting some words, resolving several comments with one proposal and what happens with the ones that stay.
 * `RELOOP_TEST_WEBKIT=1` repeats it in WebKit.
 */
import { chromium, webkit, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: un comentario se perdió, cambió de frase o se dio por resuelto sin estarlo. POR QUÉ: la persona cuenta con " +
  "encontrar cada pedido donde lo dejó. CÓMO: revisá app/document-chat/document-comments.tsx y server/storage/document-comments.ts.";
const SHOT = process.env.SHOT;

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const asClaude = { "x-reloop-author": "claude" };
const LINES = [
  "Abrí las dos planillas.",
  "Compará la hora y el nombre.",
  "Borrá la vieja.",
  "Avisale al equipo.",
  "Guardá la nueva.",
];
const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const bubble = (page: Page) =>
  page.getByRole("dialog", { name: "Selección de texto" }).getByRole("button", { name: "Comentar", exact: true });
const listButton = (page: Page) => chatOf(page).getByRole("button", { name: /Comentarios/ });
const openList = (page: Page) => page.getByRole("list", { name: "Comentarios abiertos" });
const box = (page: Page) => page.getByRole("textbox", { name: "¿Qué cambiarías?" });
const select = (element: Locator) => element.evaluate((root) => window.getSelection()!.selectAllChildren(root));
const isFocused = (element: Locator) => element.evaluate((node) => node === document.activeElement);
interface Kept {
  id: string;
  text: string;
  resolved?: object;
  field: string | null;
  revision: number;
}
const commentsOf = async (page: Page, kind: string, id: string): Promise<Kept[]> =>
  (await (await page.request.get(`${app.url}/api/history/${kind}/${id}`)).json()).comments;

async function openScript(page: Page, id: string, extra: object = {}): Promise<void> {
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: "Dos planillas",
      ganchos: [{ dice: "¿Cuál es la última?" }],
      partes: LINES.map((texto) => ({ texto })),
      ...extra,
    },
    headers: asClaude,
  });
  expect(saved.status(), `${issue}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).waitFor();
}
/** Comments a whole line with the keyboard. */
async function commentLine(page: Page, line: number, text: string): Promise<void> {
  await select(page.getByRole("textbox", { name: `Línea ${line}`, exact: true }));
  await bubble(page).waitFor();
  await page.keyboard.press("Tab");
  await expect.poll(() => isFocused(bubble(page)), { message: issue }).toBe(true);
  await page.keyboard.press("Enter");
  await expect.poll(() => isFocused(box(page)), { message: issue }).toBe(true);
  await page.keyboard.type(text);
  await page.keyboard.press("Control+Enter");
  await box(page).waitFor({ state: "detached" });
}

describe.each(Object.entries(BROWSERS))("Los comentarios en %s", (name, engine) => {
  it("selecciona texto desde el primer arrastre sin mover el gancho ni el cierre", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      await openScript(page, `20261230-1${tag}2345`, {
        estado: "en revisión",
        variantes: [{ dice: "Otra forma de empezar." }],
        cierre: "Guardá el archivo.",
        cierres_extra: ["Cerrá la carpeta."],
      });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.getByRole("button", { name: "Otro gancho", exact: true }).click();
      await page.getByRole("button", { name: "Otro cierre", exact: true }).click();
      await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).fill("Leé el guion");
      await chatOf(page).getByRole("button", { name: "Modo: Automático" }).click();
      await page.getByRole("menuitemradio", { name: /^Revisar/ }).click();
      const dragText = async (field: string, words: string) => {
        const line = page.getByRole("textbox", { name: field, exact: true });
        await line.evaluate((el) => el.scrollIntoView({ block: "center" }));
        const rect = await line.evaluate((el, fragment) => {
          const text = el.firstChild!;
          const i = text.textContent!.indexOf(fragment);
          const range = document.createRange();
          range.setStart(text, i);
          range.setEnd(text, i + fragment.length);
          const { left, right, top, height } = range.getBoundingClientRect();
          return { left, right, y: top + height / 2 };
        }, words);
        await page.mouse.move(rect.left + 0.5, rect.y);
        await page.mouse.down();
        await page.mouse.move(rect.right - 0.5, rect.y, { steps: 16 });
        await page.mouse.up();
        await shoot(page, "selection-" + field);
        expect(
          await page.evaluate(() => String(getSelection())),
          `ERROR: selección incompleta en ${field}. POR QUÉ: impide comentar una parte. CÓMO: revisá el gesto de arrastre en option-order.tsx y la selección del chat.`,
        ).toBe(words);
      };
      await dragText("Línea 1", "las dos");
      const comment = bubble(page);
      const missing =
        "ERROR: falta Comentar en la primera selección. POR QUÉ: Revisar debe permitir anotar un fragmento sin cambiar la lectura completa. CÓMO: revisá DocumentChat en document-chat.tsx.";
      await expect.poll(() => comment.isVisible(), { message: missing }).toBe(true);
      await comment.hover();
      const marked = await page.evaluate(() => {
        const { bottom, left, right } = getSelection()!.getRangeAt(0).getBoundingClientRect();
        return { bottom, left, right };
      });
      const bounds = (await comment.boundingBox())!;
      expect(bounds.y - marked.bottom, `${missing}`).toBeGreaterThanOrEqual(0);
      expect(bounds.y - marked.bottom, `${missing}`).toBeLessThan(16);
      expect(Math.abs(bounds.x + bounds.width / 2 - (marked.left + marked.right) / 2), `${missing}`).toBeLessThan(2);
      expect(await page.getByRole("button", { name: /^Comentar (el|la) / }).count(), `${missing}`).toBe(0);
      expect(await chatOf(page).getByRole("button", { name: "Comentar", exact: true }).count(), `${missing}`).toBe(0);
      await shoot(page, "bubble");
      await comment.click();
      await expect.poll(() => isFocused(box(page)), { message: missing }).toBe(true);
      expect(await page.getByRole("dialog", { name: "Selección de texto" }).innerText(), `${missing}`).toContain(
        "«las dos»",
      );
      expect(await chatOf(page).getByRole("textbox", { name: "¿Qué cambiarías?" }).count(), `${missing}`).toBe(0);
      await shoot(page, "inline");
      await box(page).press("Escape");
      await dragText("Gancho", "es la última");
      await dragText("Gancho 2", "forma de");
      await dragText("Cierre", "el archivo");
      await page.setViewportSize({ width: 375, height: 844 });
      await page.getByRole("button", { name: "Ordenar gancho 2" }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: "Mover arriba" }).waitFor();
      await page.getByRole("menuitem", { name: "Mover arriba" }).hover();
      await shoot(page, "order-narrow");
      await page.keyboard.press("Escape");
    } finally {
      await browser.close();
    }
  }, 30000);
  const tag = name === "chromium" ? "0" : "1";
  const shoot = async (page: Page, shot: string) => {
    if (SHOT) await page.screenshot({ path: `${SHOT}/comments-${shot}-${name}.png` });
  };

  it("mantiene el comentario al seleccionar una frase completa de dos líneas y libera Tab al salir de pantalla", async () => {
    const browser = await engine.launch();
    const failure =
      "ERROR: el globo desaparece o captura el teclado fuera de pantalla. POR QUÉ: se pierde el acceso al comentario o al guion. CÓMO: probá el arrastre y Tab en selection-comment.tsx.";
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
      const texto = "Compará la hora y el nombre de cada archivo.";
      await openScript(page, `20261230-2${tag}2338`, {
        estado: "en revisión",
        partes: Array.from({ length: 20 }, () => ({ texto })),
      });
      const line = page.getByRole("textbox", { name: "Línea 1", exact: true });
      const points = await line.evaluate(async (el) => {
        await document.fonts.ready;
        el.scrollIntoView({ block: "center" });
        window.scrollBy(0, el.getBoundingClientRect().top - 150);
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = Array.from(range.getClientRects());
        const first = rects[0]!,
          last = rects.at(-1)!;
        return {
          start: first.left + 1,
          top: first.top + first.height / 2,
          end: last.right + 2,
          bottom: last.top + last.height / 2,
        };
      });
      expect(points.bottom, `${failure}`).toBeGreaterThan(points.top);
      await page.mouse.move(points.start, points.top);
      await page.mouse.down();
      await page.mouse.move(points.end, points.bottom, { steps: 16 });
      await page.mouse.up();
      await bubble(page).hover();
      expect(await page.evaluate(() => String(getSelection()).trim()), `${failure}`).toBe(texto);
      await shoot(page, "full-narrow");
      await page.evaluate(() => window.scrollBy({ top: 510, behavior: "instant" }));
      await expect.poll(() => bubble(page).isVisible(), { message: failure }).toBe(false);
      await page.keyboard.press("Tab");
      await expect
        .poll(() => isFocused(page.getByRole("button", { name: "Me gusta la línea 1", exact: true })), {
          message: failure,
        })
        .toBe(true);
      await page.keyboard.press("Escape");
      const dislike = page.getByRole("button", { name: "No me gusta la línea 1", exact: true });
      await dislike.scrollIntoViewIfNeeded();
      await dislike.click();
      await expect.poll(() => dislike.getAttribute("aria-pressed"), { message: failure }).toBe("true");
    } finally {
      await browser.close();
    }
  }, 30000);
  it("cancelar un comentario limpia la selección sin perder el borrador de Faro", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await openScript(page, `20261230-1${tag}3217`);
      const draft = page.getByRole("textbox", { name: "Tu mensaje para Faro" });
      const problem =
        "ERROR: cancelar dejó una selección invisible. POR QUÉ: el próximo pedido se aplica a otra frase. CÓMO: revisá el cierre de CommentForm en document-chat.tsx.";
      await draft.fill("Revisá todo el guion");
      for (const action of ["Cancelar", "Escape"]) {
        await select(page.getByRole("textbox", { name: "Línea 1", exact: true }));
        await bubble(page).click();
        await box(page).fill("Descartar esto");
        if (action === "Escape") await box(page).press("Escape");
        else
          await page
            .getByRole("dialog", { name: "Selección de texto" })
            .getByRole("button", { name: "Cancelar" })
            .click();
        await box(page).waitFor({ state: "detached" });
        expect(await page.evaluate(() => getSelection()?.toString()), `${problem}`).toBe("");
        expect(
          await chatOf(page).getByRole("group", { name: "Pedidos sobre el fragmento" }).count(),
          `${problem}`,
        ).toBe(0);
        expect(
          await chatOf(page).getByRole("status", { name: "Qué va a hacer Faro" }).innerText(),
          `${problem}`,
        ).toContain("todo el guion");
        expect(await draft.inputValue(), `${problem}`).toBe("Revisá todo el guion");
      }
    } finally {
      await browser.close();
    }
  }, 30000);

  it("comenta el gancho y las líneas en Revisar aunque se minimice la respuesta o se cambie de conversación", async () => {
    const browser = await engine.launch();
    const missingForm =
      "ERROR: Comentar no abrió el campo en la frase elegida. POR QUÉ: Revisar abarca el guion entero, pero un comentario pertenece a una frase. CÓMO: revisá openComment y CommentForm en document-chat.tsx.";
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      const id = `20261229-5${tag}0300`;
      await openScript(page, id, { estado: "en revisión" });
      const chatUrl = `${app.url}/api/preproduction/scripts/${id}/chat`;
      const question = { id: "ca11ab1e1234", text: "¿Qué cambiarías?", provider: "claude" };
      expect((await page.request.post(chatUrl, { data: question })).status(), `${missingForm}`).toBe(200);
      const answer = { answers: question.id, message: "Respuesta anterior" };
      expect(
        (await page.request.post(chatUrl + "/reply", { data: answer, headers: asClaude })).status(),
        `${missingForm}`,
      ).toBe(200);
      await page.reload();
      const chat = chatOf(page);
      const button = (label: string) => chat.getByRole("button", { name: label, exact: true });
      await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).fill("Leé el guion");
      await button("Modo: Automático").click();
      await page.getByRole("menuitemradio", { name: /^Revisar/ }).click();
      await button("Minimizar la última respuesta").click();
      const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
      await hook.dblclick({ position: { x: 20, y: 10 } });
      const comment = bubble(page);
      await expect.poll(() => comment.isVisible(), { message: missingForm }).toBe(true);
      await comment.hover();
      await shoot(page, "word");
      await page.getByRole("heading", { name: "Dos planillas", exact: true }).click();
      await expect.poll(() => comment.isVisible(), { message: missingForm }).toBe(false);
      await hook.dblclick({ position: { x: 20, y: 10 } });
      await expect.poll(() => comment.isVisible(), { message: missingForm }).toBe(true);
      // The next click expands the native selection while the word's popover is already listening.
      await page.mouse.down({ clickCount: 3 });
      await expect
        .poll(() => page.evaluate(() => String(getSelection()).trim()), { message: missingForm })
        .toBe("¿Cuál es la última?");
      await page.mouse.up({ clickCount: 3 });
      expect(await page.evaluate(() => String(getSelection()).trim()), `${missingForm}`).toBe("¿Cuál es la última?");
      await expect.poll(() => comment.isVisible(), { message: missingForm }).toBe(true);
      await shoot(page, "whole");
      await bubble(page).click();
      const checkComment = async (quote: string) => {
        await expect.poll(() => box(page).count(), { message: missingForm }).toBe(1);
        await expect.poll(() => isFocused(box(page)), { message: missingForm }).toBe(true);
        expect(await page.getByRole("dialog", { name: "Selección de texto" }).innerText(), `${missingForm}`).toContain(
          quote,
        );
        expect(await page.evaluate(() => String(getSelection())), `${missingForm}`).toBe("");
        expect(
          await box(page).evaluate(
            (node) => node.getBoundingClientRect().top >= 0 && node.getBoundingClientRect().bottom <= innerHeight,
          ),
          `${missingForm}`,
        ).toBe(true);
      };
      await checkComment("¿Cuál es la última?");
      await shoot(page, "hook");
      await page.keyboard.press("Escape");
      await button("Mostrar la última respuesta").press("Enter");
      await button("Nueva conversación").press("Enter");
      await button("Volver a la conversación anterior").waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await select(page.getByRole("textbox", { name: "Línea 1", exact: true }));
      await bubble(page).press("Enter");
      await checkComment(LINES[0]!);
      await page.keyboard.type("Mostrá las dos");
      await button("Volver a la conversación anterior").press("Enter");
      await chat.getByText("Respuesta anterior").waitFor();
      expect(await box(page).inputValue(), `${missingForm}`).toBe("Mostrá las dos");
      await checkComment(LINES[0]!);
      await shoot(page, "previous");
      await box(page).press("Control+Enter");
      await expect
        .poll(() => commentsOf(page, "scripts", id), { message: missingForm })
        .toMatchObject([{ field: "body-1", text: "Mostrá las dos" }]);
      expect(await chat.getByRole("status", { name: "Qué va a hacer Faro" }).innerText(), `${missingForm}`).toContain(
        "todo el guion",
      );
    } finally {
      await browser.close();
    }
  }, 90000);

  it("resuelve juntos los que entran y deja a la vista el conflicto y el que quedó afuera", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-5${tag}0000`;
      await openScript(page, id);
      const asked = ["Más corto", "Falta el tamaño", "Decí cuál", "Nombrá a quién", "Dónde"];
      for (const [index, text] of asked.entries()) await commentLine(page, index + 1, text);
      await expect.poll(async () => (await commentsOf(page, "scripts", id)).length, { message: issue }).toBe(5);

      await listButton(page).focus();
      await page.keyboard.press("Enter");
      await openList(page).getByText("Falta el tamaño").waitFor();
      await shoot(page, "list");
      await page.getByRole("button", { name: "Resolver 5 con Faro" }).click();
      await chatOf(page)
        .getByText("Faro está contestando…")
        .or(chatOf(page).getByText(/Faro está apagado/))
        .waitFor();
      const kept = await commentsOf(page, "scripts", id);
      const chat = `${app.url}/api/preproduction/scripts/${id}/chat`;
      const { messages } = await (await page.request.get(chat)).json();
      expect(messages.at(-1).comments, `${issue}`).toEqual(kept.map((one) => one.id));
      await listButton(page).click();
      expect(await openList(page).getByText("Faro lo está viendo.").count(), `${issue}`).toBe(5);
      await page.keyboard.press("Escape");

      // the person rewrites one of the phrases before the answer
      const fourth = page.getByRole("textbox", { name: "Línea 4", exact: true });
      await fourth.fill("Contale al equipo por mensaje.");
      await fourth.blur();
      await expect.poll(async () => (await commentsOf(page, "scripts", id))[3]!.field, { message: issue }).toBeNull();
      const answered = await page.request.post(`${chat}/reply`, {
        data: {
          answers: messages.at(-1).id,
          message: "Resolví tres. Uno cambió mientras tanto y el otro lo decidís vos.",
          resolve: [
            { comments: [kept[0]!.id], text: "Abrí las dos." },
            { comments: [kept[1]!.id], text: "Compará la hora, el nombre y el tamaño." },
            { comments: [kept[2]!.id], text: "Borrá la que tiene menos filas." },
            { comments: [kept[3]!.id], text: "Avisale a Ana." },
          ],
          leave: [{ comment: kept[4]!.id, reason: "¿En qué carpeta la guardás?" }],
        },
        headers: asClaude,
      });
      expect(answered.status(), `${issue}`).toBe(200);
      await page.reload();
      await chatOf(page).getByRole("button", { name: "Ver el cambio" }).click();
      const versions = page.getByRole("dialog", { name: "Versiones" });
      await versions.getByText("Resuelve tu comentario «Falta el tamaño»").waitFor();
      await shoot(page, "proposal");
      // the first one stays out
      await versions.getByRole("checkbox", { name: "Sumar el cambio de «Abrí las dos.»" }).click();
      await versions.getByRole("button", { name: "Ver cómo queda" }).click();
      await versions.getByRole("button", { name: /^Guardar/ }).click();
      await versions.getByText("Resolviste 2 comentarios. Quedan 3 abiertos.").waitFor();
      await shoot(page, "saved");
      await page.keyboard.press("Escape");

      const after = await commentsOf(page, "scripts", id);
      expect(
        after.map((one) => !!one.resolved),
        `${issue}`,
      ).toEqual([false, true, true, false, false]);
      await listButton(page).click();
      await openList(page).getByText("¿En qué carpeta la guardás?").waitFor();
      await openList(page)
        .getByRole("button", { name: `Ver V${kept[3]!.revision}` })
        .waitFor();
      await openList(page)
        .getByText(`Esas palabras cambiaron. El comentario quedó en V${kept[3]!.revision}.`)
        .waitFor();
      await shoot(page, "left");
    } finally {
      await browser.close();
    }
  }, 120_000);

  it("en el celu, responde, edita, resuelve, reabre y borra", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
      const id = `20261229-5${tag}0100`;
      await openScript(page, id, { estado: "en revisión" });
      await select(page.getByRole("textbox", { name: "Línea 2", exact: true }));
      await shoot(page, "small-selection");
      await bubble(page).click();
      await expect.poll(() => isFocused(box(page)), { message: issue }).toBe(true);
      await box(page).fill("Falta el tamaño");
      await shoot(page, "form");
      await select(page.getByRole("textbox", { name: "Línea 4", exact: true }));
      expect(await bubble(page).count(), `${issue}`).toBe(0);
      expect(await page.getByRole("dialog", { name: "Selección de texto" }).innerText(), `${issue}`).toContain(
        LINES[1],
      );
      expect(await box(page).inputValue(), `${issue}`).toBe("Falta el tamaño");
      await box(page).press("Escape");
      await box(page).waitFor({ state: "detached" });
      await select(page.getByRole("textbox", { name: "Línea 2", exact: true }));
      await shoot(page, "small-selection");
      await bubble(page).click();
      await box(page).fill("Falta el tamaño");
      await page.getByRole("button", { name: "Guardar comentario" }).click();
      await listButton(page).click();
      const list = openList(page);
      await list.getByRole("button", { name: "Responder" }).click();
      await page.getByRole("textbox", { name: "Tu respuesta" }).press("Escape");
      await expect
        .poll(() => isFocused(list.getByRole("button", { name: "Responder" })), { message: issue })
        .toBe(true);
      await list.getByRole("button", { name: "Responder" }).click();
      await page.getByRole("textbox", { name: "Tu respuesta" }).fill("Y la fecha");
      await page.getByRole("button", { name: "Responder", exact: true }).click();
      await list.getByText("Y la fecha").waitFor();
      await expect
        .poll(() => isFocused(list.getByRole("button", { name: "Responder" })), { message: issue })
        .toBe(true);
      await shoot(page, "phone");
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(320);

      const more = () => list.getByRole("button", { name: /^Más para el comentario/ }).click();
      await more();
      await page.getByRole("menuitem", { name: "Editar" }).click();
      await page.getByRole("textbox", { name: "Tu comentario" }).fill("Falta el tamaño del archivo");
      await page.getByRole("button", { name: "Guardar", exact: true }).click();
      await list.getByText("Falta el tamaño del archivo").waitFor();
      await list.getByRole("button", { name: "Resolver" }).click();
      await page.getByText("No quedan comentarios abiertos.").waitFor();
      await expect.poll(() => isFocused(page.getByText("Resueltos (1)")), { message: issue }).toBe(true);
      await page.getByText("Resueltos (1)").click();
      await page.getByRole("button", { name: /^Reabrir/ }).click();
      await list.getByText("Falta el tamaño del archivo").waitFor();

      // the words are marked where they are
      await list.getByRole("button", { name: "Ver en el texto" }).click();
      await expect
        .poll(() => page.evaluate(() => CSS.highlights.has("commented-words")), { message: issue })
        .toBe(true);
      await page.reload();
      await listButton(page).click();
      await more();
      await page.getByRole("menuitem", { name: "Borrar" }).click();
      const cancel = page
        .getByRole("group", { name: "Borrar el comentario" })
        .getByRole("button", { name: "Cancelar" });
      await expect.poll(() => isFocused(cancel), { message: issue }).toBe(true);
      await page.keyboard.press("Escape");
      await expect
        .poll(() => isFocused(list.getByRole("button", { name: /^Más para el comentario/ })), { message: issue })
        .toBe(true);
      await more();
      await page.getByRole("menuitem", { name: "Borrar" }).click();
      await page.getByRole("button", { name: "Borrar", exact: true }).click();
      await expect.poll(async () => (await commentsOf(page, "scripts", id)).length, { message: issue }).toBe(0);
    } finally {
      await browser.close();
    }
  }, 120_000);

  it("si la frase se borra, el comentario sigue en su versión y no pasa a la que quedó en su lugar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const id = `20261229-5${tag}0200`;
      await openScript(page, id);
      await commentLine(page, 3, "Decí cuál");
      const partes = LINES.filter((_, index) => index !== 2).map((texto) => ({ texto }));
      await openScript(page, id, { partes });
      await page.reload();
      await listButton(page).click();
      await openList(page).getByRole("button", { name: "Ver V1" }).click();
      const versions = page.getByRole("dialog", { name: "Versiones" });
      await versions.getByText("Borrá la vieja.").first().waitFor();
      await shoot(page, "gone");
      expect(
        (await commentsOf(page, "scripts", id)).map(({ field, revision }) => ({ field, revision })),
        `${issue}`,
      ).toEqual([{ field: null, revision: 1 }]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
