// @vitest-environment node
/**
 * On the real page, each opening says whether that exact version was read. Chromium always; `RELOOP_TEST_WEBKIT=1`
 * repeats it in WebKit (`bunx playwright-core install webkit`).
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScriptVerdicts } from "../../web/src/comun/script-verdicts.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: el dictamen no corresponde a la versión en pantalla. POR QUÉ: un borrador se confunde con una versión " +
  "aprobada. CÓMO: revisá version-verdict.tsx y server/storage/script-verdicts.ts.";
const UNREAD = "Borrador · nadie leyó esta versión";
const REJECTED = "Borrador · tiene un problema que la frena · 10 de 10 · leída en la V1";
const APPROVED = "Versión aprobada · lista para grabar · 8,4 de 10 · leída en la V1";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const texts = (page: Page) => page.getByText(/^(Borrador|Versión aprobada) · /).allTextContents();

describe.each(Object.entries(BROWSERS))("Dictámenes en %s", (name, engine) => {
  it.each([
    ["celular", { width: 375, height: 812 }],
    ["computadora", { width: 1280, height: 800 }],
  ])(
    "en %s, editar con el teclado vuelve la versión a borrador y deshacerlo recupera su dictamen",
    async (device, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await (await browser.newContext({ viewport })).newPage();
        const id = `20261229-21${name === "chromium" ? "0" : "1"}${device === "celular" ? "0" : "1"}00`;
        const path = `${app.url}/api/preproduction/scripts/${id}`;
        await page.request.put(path, {
          data: {
            titulo: "Dos planillas",
            ganchos: [{ dice: "¿Cuál es la última?" }],
            variantes: [{ dice: "Hay dos planillas iguales." }],
            partes: [{ texto: "Compará la hora." }],
            cierre: "¿Cómo las distinguís?",
          },
          headers: { "x-reloop-author": "claude" },
        });
        const { editado, versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
        const answer = await page.request.post(`${path}/verdicts`, {
          data: {
            editado_base: editado,
            fingerprint: id,
            decision: "candidate",
            score: 8.4,
            best: 1,
            versions: versions.slice(0, 1).map((version) => ({ opening: version.opening, id: version.id })),
          },
        });
        expect(answer.status(), `${issue}`).toBe(200);
        // the highest score with a rejection is still a draft
        const rejection = await page.request.post(`${path}/verdicts`, {
          data: {
            editado_base: editado,
            fingerprint: `${id}-2`,
            decision: "blocked",
            score: 10,
            best: 2,
            versions: versions.slice(1).map((version) => ({ opening: version.opening, id: version.id })),
          },
        });
        expect(rejection.status(), `${issue}`).toBe(200);

        await page.goto(`${app.url}/preproduction#/g/${id}`);
        const extras = page.getByRole("button", { name: "Otro gancho" }).first();
        if ((await extras.getAttribute("aria-expanded")) === "false") await extras.click();
        await expect.poll(() => texts(page), { message: issue, timeout: 10_000 }).toEqual([APPROVED, REJECTED]);

        const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
        await hook.focus();
        await page.keyboard.press("End");
        // what is on screen is a draft from the first key, before it is saved
        const gate: { open?: () => void } = {};
        const held = new Promise<void>((resolve) => (gate.open = resolve));
        await page.route(`**/api/preproduction/scripts/${id}`, async (route) => {
          await held;
          await route.continue();
        });
        await page.keyboard.type(" Mirá.");
        await expect.poll(() => texts(page), { message: issue, timeout: 5000 }).toEqual([UNREAD, REJECTED]);
        gate.open?.();
        // still a draft once it is saved, and after opening it again
        const saved = async () => (await (await page.request.get(path)).json()).ganchos[0].dice;
        await expect.poll(saved, { message: issue, timeout: 10_000 }).toBe("¿Cuál es la última? Mirá.");
        await page.reload();
        await expect.poll(async () => (await texts(page))[0], { message: issue, timeout: 10_000 }).toBe(UNREAD);

        await hook.focus();
        await page.keyboard.press("End");
        for (let index = 0; index < " Mirá.".length; index++) await page.keyboard.press("Backspace");
        await expect.poll(async () => (await texts(page))[0], { message: issue, timeout: 10_000 }).toBe(APPROVED);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${issue}`).toBeLessThanOrEqual(0);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("en un texto corto, editar la descripción vuelve la versión a borrador aunque no se pueda guardar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const id = `20261229-23${name === "chromium" ? "0" : "1"}000`;
      const path = `${app.url}/api/preproduction/scripts/${id}`;
      await page.request.put(path, {
        data: {
          titulo: "Un texto corto",
          forma: "texto_corto",
          ganchos: [{ dice: "Mirá la hora." }],
          partes: [{ texto: "Compará." }],
          descripcion: "Las dos planillas tienen la misma fecha.",
        },
        headers: { "x-reloop-author": "claude" },
      });
      const { editado, versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
      const answer = await page.request.post(`${path}/verdicts`, {
        data: {
          editado_base: editado,
          fingerprint: id,
          decision: "candidate",
          score: 8.4,
          best: 1,
          versions: versions.map((version) => ({ opening: version.opening, id: version.id })),
        },
      });
      expect(answer.status(), `${issue}`).toBe(200);
      await page.route(`**/api/preproduction/scripts/${id}`, (route) =>
        route.request().method() === "GET" ? route.continue() : route.fulfill({ status: 500, body: "{}" }),
      );
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await expect.poll(() => texts(page), { message: issue, timeout: 10_000 }).toEqual([APPROVED]);

      const description = page.getByRole("textbox", { name: "Descripción de la publicación" });
      if (!(await description.isVisible())) await page.getByRole("tab", { name: /Descripción/ }).click();
      await description.focus();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" Cambia la hora.");
      await expect.poll(() => texts(page), { message: issue, timeout: 5000 }).toEqual([UNREAD]);
      await page.keyboard.press("Tab");
      await page
        .getByText(/No se pudo guardar/)
        .first()
        .waitFor();
      expect(await texts(page), `${issue}`).toEqual([UNREAD]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("mientras llega el dictamen no mueve el texto, y si falla se puede volver a pedir", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-22${name === "chromium" ? "0" : "1"}000`;
      const path = `${app.url}/api/preproduction/scripts/${id}`;
      const saved = await page.request.put(path, {
        data: { titulo: "Un gancho", ganchos: [{ dice: "Mirá la hora." }], partes: [{ texto: "Compará." }] },
        headers: { "x-reloop-author": "claude" },
      });
      expect(saved.status(), `${issue}`).toBe(200);
      const gate: { open?: () => void } = {};
      const held = new Promise<void>((resolve) => (gate.open = resolve));
      await page.route("**/verdicts", async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
      await hook.waitFor();
      const top = async () => Math.round((await hook.boundingBox())!.y);
      const before = await top();
      expect(await texts(page), `${issue}`).toEqual([]);
      gate.open?.();
      await page.getByText(UNREAD).waitFor();
      expect(await top(), "ERROR: el dictamen empujó el texto al llegar.").toBe(before);

      await page.unroute("**/verdicts");
      await page.route("**/verdicts", (route) => route.fulfill({ status: 500, body: "{}" }));
      await page.reload();
      const retry = page.getByRole("button", { name: "Volver a intentar" });
      await retry.waitFor({ timeout: 30_000 });
      expect(await texts(page), `${issue}`).toEqual([]);
      await page.unroute("**/verdicts");
      await retry.press("Enter");
      await page.getByText(UNREAD).waitFor();
    } finally {
      await browser.close();
    }
  }, 90_000);
});
