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
        await dialog.getByText("Pendientes · 2 de 4").waitFor();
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
        expect(messages.at(-1), `${issue}`).toMatchObject({ mode: "explore", variantOf: left.candidates[0]!.id });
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

describe.each(Object.entries(BROWSERS))("Exploración en %s", (name, engine) => {
  it("pide una demostración entre los cinco enfoques sin cambiar el guion", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = name === "webkit" ? "20261230-153001" : "20261230-153002";
      const script = "/api/preproduction/scripts/" + id;
      const saved = await page.request.put(app.url + script, {
        data: {
          titulo: "Qué mostrar después",
          ganchos: [{ dice: "¿Por qué no se lee el número?" }],
          partes: partes("Compará lo que se publicó con lo que se ve en la foto."),
          cierre: "Mostrá el dato que faltó.",
        },
        headers: asClaude,
      });
      expect(saved.status()).toBe(200);
      await post(page, "/api/history/scripts/" + id, {});
      const original = await (await page.request.get(app.url + script)).json();
      await page.request.put(app.url + "/api/watch", { data: { provider: "claude" } });
      await page.goto(app.url + "/preproduction#/g/" + id);
      await page.getByRole("button", { name: /^Versiones, V1/ }).press("Enter");
      const dialog = page.getByRole("dialog", { name: "Versiones" });
      await dialog.getByText("Explorar otra dirección", { exact: true }).press("Enter");
      await dialog.getByRole("button", { name: "Ver cinco enfoques" }).press("Enter");
      await dialog.getByText("Le pediste a Faro otra dirección desde V1.").waitFor();
      const { messages } = await (await page.request.get(app.url + script + "/chat")).json();
      const request = messages.at(-1);
      expect(request).toMatchObject({ mode: "explore", exploreFrom: 1 });
      expect(request.text, "El pedido de Versiones debe incluir la demostración entre los cinco enfoques.").toMatch(
        /demostración, relato, humor, explicación y oferta/i,
      );
      expect(await (await page.request.get(app.url + script)).json()).toEqual(original);
    } finally {
      await browser.close();
    }
  }, 45_000);

  it.each(["ideas", "scripts"] as const)(
    "explora desde V1 sin cambiar el original de %s",
    async (kind) => {
      const browser = await engine.launch();
      try {
        const idea = kind === "ideas";
        const page = await browser.newPage({ viewport: { width: idea ? 320 : 1280, height: 812 } });
        page.setDefaultTimeout(7000);
        const title = "Dos títulos en " + name;
        const input = { title, body: "Veamos la portada. Elegí la más clara." };
        const id = idea
          ? (await post(page, "/api/ideas", input, asClaude)).id
          : `20261229-15100${name === "webkit" ? 1 : 2}`;
        const live = idea ? "/api/ideas/" + id : "/api/preproduction/scripts/" + id;
        const history = "/api/history/" + kind + "/" + id;
        const get = async (path: string) => (await page.request.get(app.url + path)).json();
        const status = idea
          ? 200
          : (
              await page.request.put(app.url + live, {
                data: {
                  titulo: title,
                  ganchos: [{ dice: "Compará estos dos títulos." }],
                  partes: partes("Veamos la portada.", "Elegí la más clara."),
                  cierre: "Probalo.",
                },
                headers: asClaude,
              })
            ).status();
        expect(status).toBe(200);
        await post(page, history, {});
        await page.request.put(app.url + "/api/watch", { data: { provider: "claude" } });
        await page.goto(app.url + (idea ? "/ideas" : "/preproduction#/g/" + id));
        const open = page.getByRole("button", { name: idea ? "Versiones de «" + title + "»" : /^Versiones, V1/ });
        await open.press("Enter");
        const dialog = page.getByRole("dialog", { name: "Versiones" });
        await dialog.getByText("Explorar otra dirección", { exact: true }).press("Enter");
        await dialog.getByRole("button", { name: "Comparar dos desarrollos" }).press("Enter");
        await dialog.getByText("Le pediste a Faro otra dirección desde V1.").waitFor();
        const messages = idea
          ? (await get("/api/ideas")).ideas.find((one: { id: string }) => one.id === id).messages
          : (await get(live + "/chat")).messages;
        expect(messages.at(-1)).toMatchObject({ mode: "explore", exploreFrom: 1 });
        const options = [
          ["Relato", "Hay un solo título.", "Elegí la más clara."],
          ["Ejemplo", "Veamos la portada.", "Buscá la diferencia."],
        ].map(([approach, a, b]) => ({ approach, ...(idea ? { body: a + " " + b } : { partes: partes(a!, b!) }) }));
        await post(
          page,
          live + (idea ? "/reply" : "/chat/reply"),
          { answers: messages.at(-1).id, message: "El ejemplo muestra qué mirar.", alternatives: options },
          asClaude,
        );
        await page.reload();
        await open.press("Enter");
        const press = (label: string | RegExp) => dialog.getByRole("button", { name: label }).press("Enter");
        await press(/^Opción 1 · Relato/);
        await press("Combinar opciones");
        await dialog.getByText("Marcá qué sumar de cada opción.", { exact: false }).waitFor();
        const boxes = dialog.getByRole("checkbox");
        await boxes.first().waitFor();
        expect(await boxes.count()).toBeGreaterThan(0);
        for (const box of await dialog.getByRole("checkbox").all()) await box.press("Space");
        await dialog.getByText(/^Cambios elegidos: \d+ de la 1$/).waitFor();
        await press("Opción siguiente");
        await dialog.getByRole("heading", { name: "Opción 2 · Ejemplo" }).waitFor();
        for (const box of await dialog.getByRole("checkbox").all()) await box.press("Space");
        await dialog.getByText(/^Cambios elegidos: \d+ de la 1, \d+ de la 2$/).waitFor();
        await press("Ver la combinación");
        await dialog.getByText("Origen de los cambios").press("Enter");
        const origins = dialog.getByRole("region", { name: "Comparación" });
        await origins.getByText(/Opción 1 · Relato/).waitFor();
        await origins.getByText(/Opción 2 · Ejemplo/).waitFor();
        await press("Ver cómo queda");
        if (!idea)
          await dialog.getByText("El comienzo promete dos títulos y el desarrollo menciona uno solo.").waitFor();
        expect((await get(history)).revisions).toHaveLength(1);
        expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
        if (process.env.SHOT)
          await page.screenshot({ path: process.env.SHOT + "/explore-" + kind + "-" + name + ".png" });
        await press("Guardar como V2");
        await dialog.getByText(/Guardaste V2/).waitFor();
        const mixed = await get(history + "/2");
        expect(mixed.content).toMatchObject(
          idea
            ? { body: "Hay un solo título. Buscá la diferencia." }
            : {
                ganchos: [{ dice: "Compará estos dos títulos." }],
                partes: partes("Hay un solo título.", "Buscá la diferencia."),
                cierre: "Probalo.",
              },
        );
        await press("Deshacer");
        await press("Guardar como V3");
        await dialog.getByText(/Guardaste V3/).waitFor();
        const stored = await get(history);
        await app.restart();
        expect(await get(history)).toEqual(stored);
        expect(await get(history + "/2")).toEqual(mixed);
        await page.reload();
        expect((await get(history + "/3")).content).toEqual((await get(history + "/1")).content);
        expect((await get(history)).revisions).toHaveLength(3);
        await page
          .getByRole("button", { name: idea ? "Versiones de «" + title + "»" : /^Versiones, V3/ })
          .press("Enter");
        await dialog.getByLabel("Hasta", { exact: true }).selectOption("2");
        await dialog.getByText("Origen de la propuesta", { exact: true }).press("Enter");

        const evidence = dialog.getByRole("complementary", { name: "Detalles de las versiones" });
        await evidence.getByText(/Opción 1 · Relato/).waitFor();
        await evidence.getByText(/Opción 2 · Ejemplo/).waitFor();
        expect(await evidence.textContent()).toContain("Relato");
        expect(await evidence.textContent()).toContain("Ejemplo");
        const spacing =
          "ERROR: los detalles de Versiones se mezclan con sus títulos. POR QUÉ: deben mostrar qué controla cada botón. CÓMO: revisá la sangría y la separación de Collapsible en history.";
        const notes = evidence.getByRole("button", { name: "Nombre y notas de la V2" });
        await notes.press("Enter");
        await evidence.getByText("Explorar otra dirección", { exact: true }).press("Enter");
        await evidence.getByText(/Faro parte de V2/).waitFor();
        expect(await evidence.getByRole("button", { name: /^Nombre y notas/ }).count(), `${spacing}`).toBe(1);
        const headers = evidence.getByRole("button", { expanded: true });
        const items = [
          evidence.getByText("Nombre", { exact: true }),
          evidence.getByText(/Partió de V/),
          evidence.getByText(/Faro parte de V2/),
        ];
        await evidence.scrollIntoViewIfNeeded();
        if (process.env.SHOT)
          await page.screenshot({ path: process.env.SHOT + "/sections-" + kind + "-" + name + ".png" });
        expect(await headers.count(), `${spacing}`).toBe(3);
        for (const [index, item] of items.entries()) {
          const head = (await headers.nth(index).boundingBox())!;
          const body = (await item.boundingBox())!;
          expect(body.x - head.x, `${spacing}`).toBeGreaterThanOrEqual(20);
          expect(body.y - head.y - head.height, `${spacing}`).toBeGreaterThanOrEqual(6);
        }
        expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth), `${spacing}`).toBeLessThanOrEqual(
          0,
        );
      } finally {
        await browser.close();
      }
    },
    90000,
  );
});
