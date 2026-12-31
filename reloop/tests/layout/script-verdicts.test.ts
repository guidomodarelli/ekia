// @vitest-environment node
/**
 * On the real page, each opening says whether that exact version was read. Chromium always; `RELOOP_TEST_WEBKIT=1`
 * repeats it in WebKit (`bunx playwright-core install webkit`).
 */
import { chromium, webkit, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReadingObservation, ScriptVerdicts, ScriptVersion } from "../../web/src/comun/script-verdicts.ts";
import { inViewWithoutScrolling } from "./in-page-checks.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const issue =
  "ERROR: el dictamen no corresponde a la versión en pantalla. POR QUÉ: un borrador se confunde con una versión " +
  "aprobada. CÓMO: revisá version-verdict.tsx y server/storage/script-verdicts.ts.";
const NOTES_ISSUE =
  "ERROR: una observación no se distingue o su enlace no llega a la frase. POR QUÉ: una estimación parece un error y " +
  "hay que buscar la frase a mano. CÓMO: revisá passage-notes.tsx, reading-notes.ts y version-verdict.tsx.";
const UNREAD = "Borrador · nadie leyó esta versión";
const REJECTED = "Borrador · hay que corregir antes de grabar · 10 de 10 · leída en la V1";
const APPROVED = "Versión aprobada · lista para grabar · 8,4 de 10 · leída en la V1";

const readOver = (versions: readonly ScriptVersion[], observations: ReadingObservation[] = []) => ({
  versions: versions.map(({ opening, id }) => ({ opening, id })),
  impressions: Object.fromEntries(
    versions.map(({ opening }) => [
      opening,
      { understood: "Hay dos planillas.", expects: "Saber cuál es la última.", leave: "Si no lo muestra." },
    ]),
  ),
  observations,
  blind: true,
  missing: [],
});

const note = (changes: Pick<ReadingObservation, "at" | "kind" | "quote"> & Partial<ReadingObservation>) => ({
  field: "text" as const,
  reason: `Motivo de ${changes.quote}`,
  fix: `Cambio de ${changes.quote}`,
  ...changes,
});

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const texts = (page: Page) => page.getByText(/^(Borrador|Versión aprobada) · /).allTextContents();

describe.each(Object.entries(BROWSERS))("Dictámenes en %s", (name, engine) => {
  it("muestra la promesa y abre la comparación con la versión anterior desde el dictamen", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(6500);
      const id = name === "chromium" ? "20261229-121113" : "20261229-121114";
      const path = `${app.url}/api/preproduction/scripts/${id}`;
      const headers = { "x-reloop-author": "claude" };
      const draft = {
        titulo: "La hora de la planilla",
        ganchos: [{ dice: "¿Cuál es la última?" }],
        partes: [{ texto: "Mostrá la hora cerca del nombre." }],
        cierre: "Compará las dos planillas.",
      };
      const read = async (): Promise<ScriptVerdicts> => (await page.request.get(`${path}/verdicts`)).json();
      const grade = async (fingerprint: string, decision: string, score: number) =>
        page.request.post(`${path}/verdicts`, {
          data: {
            fingerprint,
            decision,
            score,
            best: 1,
            ...readOver((await read()).versions),
            guidance: {
              promises: { 1: "Ubicar la hora que identifica la copia." },
              priority: "Señalá la hora en pantalla.",
            },
          },
        });
      expect((await page.request.put(path, { data: draft, headers })).status()).toBe(200);
      expect((await grade(`${id}-1`, "candidate", 8.4)).status()).toBe(200);
      expect(
        (
          await page.request.put(path, {
            data: { ...draft, partes: [{ texto: "Miralas de nuevo." }] },
            headers,
          })
        ).status(),
      ).toBe(200);
      expect((await grade(`${id}-2`, "rewrite", 6)).status()).toBe(200);
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await page.getByRole("button", { name: /hay que reescribirla/ }).press("Enter");
      await page.getByText("Ubicar la hora que identifica la copia.", { exact: false }).waitFor();
      await page.getByText("Señalá la hora en pantalla.", { exact: false }).waitFor();
      await page.getByText("Si no lo muestra.", { exact: false }).waitFor();
      await page.getByRole("button", { name: "Comparar con la V1" }).press("Enter");
      const dialog = page.getByRole("dialog", { name: "Versiones" });
      await dialog.getByText("Mostrá la hora cerca del nombre.", { exact: false }).first().waitFor();
      expect(await dialog.getByLabel("Desde", { exact: true }).inputValue()).toBe("1");
      expect(
        (await read()).verdicts.some((verdict) => verdict.fingerprint === `${id}-1` && verdict.score === 8.4),
      ).toBe(true);
    } finally {
      await browser.close();
    }
  }, 60000);
  it("en Ideas y Guiones muestra el interés con teclado y conserva el original al reiniciar", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      page.setDefaultTimeout(6500);
      const id = name === "chromium" ? "20261229-121111" : "20261229-121112";
      const headers = { "x-reloop-author": "claude" };
      const idea = await (
        await page.request.post(app.url + "/api/ideas", {
          data: { title: "Comparar " + name, body: "Ver la condición." },
          headers,
        })
      ).json();
      const path = app.url + "/api/preproduction/scripts/" + id;
      const quote = "Hasta el veinte por ciento.";
      const data = {
        titulo: "Dos ofertas " + name,
        idea_id: idea.id,
        ganchos: [{ dice: "¿Qué diferencia hay?" }],
        partes: [{ texto: quote }],
        cierre: "Compará el descuento.",
      };
      await page.request.put(path, { data, headers });
      const read = async (): Promise<ScriptVerdicts> => (await page.request.get(path + "/verdicts")).json();
      const point = { at: "B1", field: "text", quote };
      const reading = {
        fingerprint: id,
        decision: "rewrite",
        score: 6,
        best: 1,
        ...readOver((await read()).versions),
        impressions: { 1: { understood: "Hay dos ofertas.", expects: "Ver qué cambia.", leave: "Si no se leen." } },
        interest: [
          {
            ...point,
            source: "prediction",
            reason: "No se ve la condición.",
            fix: "Mostrá las dos ofertas.",
            effect: "Se distingue el límite.",
          },
          {
            ...point,
            source: "progress",
            change: "reading",
            reason: "La pausa para comparar.",
            question: "¿Qué cambia?",
          },
          {
            ...point,
            source: "participant",
            opening: 1,
            mode: "free",
            group: "target",
            authorized: true,
            synthetic: true,
            reason: "Leí el límite sin problema.",
          },
        ],
      };
      const posted = await page.request.post(path + "/verdicts", { data: reading });
      expect(posted.status(), `${NOTES_ISSUE}`).toBe(200);
      const before = await read();
      await page.goto(app.url + "/ideas");
      const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: data.titulo }) });
      await row.locator("summary").filter({ hasText: "Interés del guion" }).press("Enter");
      await row.getByText(/Para revisar la idea/).waitFor();
      const original = row.locator("summary").filter({ hasText: "Original · V1 · G1 · B1" }).first();
      await original.press("Enter");
      await row.getByRole("status").filter({ hasText: quote }).waitFor();
      expect(await original.evaluate((el) => el === document.activeElement), `${NOTES_ISSUE}`).toBe(true);
      await original.press("Enter");
      await row.getByRole("link", { name: data.titulo }).press("Enter");
      await page
        .locator("summary")
        .filter({ hasText: /Interés por frase/ })
        .press("Enter");
      const table = page.getByRole("table", { name: /Interés por frase/ });
      await table.getByText(/Comprobar en móvil/).waitFor();
      await table.getByText(/simulación · libre · público buscado.*Leí el límite/).waitFor();
      expect(await table.innerText(), `${NOTES_ISSUE}`).not.toContain("%");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `${NOTES_ISSUE}`,
      ).toBeLessThanOrEqual(0);
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/interes-" + name + ".png" });
      await table.getByRole("button", { name: "Ir a B1" }).first().press("Enter");
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.textContent), { message: NOTES_ISSUE })
        .toContain("Interés");
      await page.goto("about:blank");
      await app.restart();
      expect(await read(), `${NOTES_ISSUE}`).toEqual(before);
      await page.request.put(path, { data: { ...data, partes: [{ texto: "Compará los dos títulos." }] }, headers });
      await page.goto(app.url + "/preproduction#/g/" + id);
      await page.getByText("Compará los dos títulos.").first().waitFor();
      expect(await page.getByText(/No se ve la condición/).count(), `${NOTES_ISSUE}`).toBe(0);
      expect((await read()).versions[0]?.verdict, `${NOTES_ISSUE}`).toBeNull();
      await page.request.put(path, { data, headers });
      await page.reload();
      await page
        .locator("summary")
        .filter({ hasText: /Interés por frase/ })
        .press("Enter");
      expect((await read()).verdicts, `${NOTES_ISSUE}`).toEqual(before.verdicts);
      expect(await table.count(), `${NOTES_ISSUE}`).toBe(1);
    } finally {
      await browser.close();
    }
  }, 60000);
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
        const { versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
        const answer = await page.request.post(`${path}/verdicts`, {
          data: {
            fingerprint: id,
            decision: "candidate",
            score: 8.4,
            best: 1,
            ...readOver(versions.slice(0, 1)),
          },
        });
        expect(answer.status(), `${issue}`).toBe(200);
        // the highest score with a rejection is still a draft
        const rejection = await page.request.post(`${path}/verdicts`, {
          data: {
            fingerprint: `${id}-2`,
            decision: "blocked",
            score: 10,
            best: 2,
            ...readOver(versions.slice(1)),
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
        await expect.poll(() => texts(page), { message: issue, timeout: 5000 }).toEqual([REJECTED]);
        gate.open?.();
        // still a draft once it is saved, and after opening it again
        const saved = async () => (await (await page.request.get(path)).json()).ganchos[0].dice;
        await expect.poll(saved, { message: issue, timeout: 10_000 }).toBe("¿Cuál es la última? Mirá.");
        await page.reload();
        const stale = "Borrador · cambió el gancho desde la V1";
        await expect.poll(async () => (await texts(page))[0], { message: issue, timeout: 10_000 }).toBe(stale);
        const why = page.getByRole("button", { name: stale });
        await why.focus();
        await page.keyboard.press("Enter");
        await page
          .getByText(
            "Nadie leyó esta versión. Hay que volver a mirar si el gancho engancha y promete lo que sigue, si el desarrollo cumple esa promesa, " +
              "si el cierre responde a lo que se contó y los tiempos. La lectura de la V1 sigue guardada: lista para " +
              "grabar · 8,4 de 10.",
          )
          .waitFor();
        if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/stale-${name}-${device}.png` });
        await page.keyboard.press("Enter");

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

  it.each([
    ["celular", { width: 375, height: 812 }],
    ["computadora", { width: 1280, height: 800 }],
  ])(
    "en %s, cada observación se distingue y su enlace lleva a la frase con el teclado",
    async (device, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        const id = `20261229-22${name === "chromium" ? "0" : "1"}${device === "celular" ? "0" : "1"}00`;
        const path = `${app.url}/api/preproduction/scripts/${id}`;
        await page.request.put(path, {
          data: {
            titulo: "Un texto con observaciones",
            forma: "texto_corto",
            ganchos: [{ dice: "Mirá la hora." }],
            partes: [{ texto: "Compará la fecha.", pantalla: "Ayer" }],
            descripcion: "Las dos planillas tienen la misma fecha.",
          },
          headers: { "x-reloop-author": "claude" },
        });
        const { versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
        const observations = [
          note({ at: "D", kind: "editorial", quote: "misma fecha" }),
          note({ at: "B1", kind: "error", quote: "Ayer", field: "card" }),
          note({ at: "B1", kind: "estimate", quote: "Compará la fecha." }),
          note({ at: "G", opening: 1, kind: "editorial", quote: "Mirá la hora." }),
        ];
        const answer = await page.request.post(`${path}/verdicts`, {
          data: {
            fingerprint: id,
            decision: "blocked",
            score: null,
            best: 1,
            ...readOver(versions, observations),
            blind: false,
            missing: ["credibility", "interaction"],
          },
        });
        expect(answer.status(), `${issue}`).toBe(200);
        await page.goto(`${app.url}/preproduction#/g/${id}`);
        const verdict = page.getByRole("button", { name: /^Borrador · / });
        await expect
          .poll(() => verdict.allTextContents(), { message: NOTES_ISSUE, timeout: 10_000 })
          .toEqual([
            "Borrador · hay que corregir antes de grabar · sin nota: falta evaluar credibilidad e interacción · leída en la V1",
          ]);
        await verdict.focus();
        await page.keyboard.press("Enter");
        // what stops it first, then one objection. The rest is a link for each phrase
        const found = page.getByRole("list", { name: /la lectura$/ }).getByRole("button");
        expect(await found.allTextContents(), `${NOTES_ISSUE}`).toEqual([
          "Línea 1",
          "Gancho",
          "Línea 1: 1 estimación",
          "Descripción: 1 objeción",
        ]);
        const impression = page.getByText(/^Primera impresión/).locator("..");
        expect(await impression.textContent(), `${NOTES_ISSUE}`).toBe(
          "Primera impresión, de alguien que ya conocía parte del guion. Hay dos planillas. Espera descubrir: Saber " +
            "cuál es la última. Se iría: Si no lo muestra.",
        );

        const focused = () => page.evaluate(() => document.activeElement?.textContent);
        await found.nth(0).focus();
        await page.keyboard.press("Enter");
        await expect.poll(focused, { message: NOTES_ISSUE, timeout: 5000 }).toBe("errorestimación");
        const error = page.getByText(/^Error comprobado en la placa · Bloquea la aprobación · «Ayer»/);
        const estimate = page.getByText(/^Estimación sin medir · «Compará la fecha\.»/);
        await expect
          .poll(() => inViewWithoutScrolling(error), { message: NOTES_ISSUE })
          .toMatchObject({ inView: true });
        expect(await estimate.textContent(), `${NOTES_ISSUE}`).toContain("Cambio: Cambio de Compará la fecha.");
        await page.keyboard.press("Enter");
        await expect.poll(() => error.count(), { message: NOTES_ISSUE }).toBe(0);

        await found.nth(3).focus();
        await page.keyboard.press("Enter");
        const description = page.getByText(/^Objeción de quien leyó · «misma fecha»/);
        await expect
          .poll(() => inViewWithoutScrolling(description), { message: NOTES_ISSUE, timeout: 5000 })
          .toMatchObject({ inView: true });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${NOTES_ISSUE}`).toBeLessThanOrEqual(0);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it.each([
    ["celular", { width: 375, height: 812 }],
    ["computadora", { width: 1280, height: 800 }],
  ])(
    "en %s abre la opción de cierre citada desde el dictamen",
    async (device, viewport) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        const id = `20261227-23${name === "chromium" ? "0" : "1"}${device === "celular" ? "0" : "1"}00`;
        const path = `${app.url}/api/preproduction/scripts/${id}`;
        const quote = "Mirá el ejemplo en el enlace.";
        const saved = await page.request.put(path, {
          data: {
            titulo: "Compará dos planillas",
            ganchos: [{ dice: "¿Cuál es la última?" }],
            partes: [{ texto: "Compará la fecha." }],
            cierre: "Guardá la planilla.",
            cierres_extra: [quote, "Revisá la hora de carga."],
          },
          headers: { "x-reloop-author": "claude" },
        });
        expect(saved.status()).toBe(200);
        const { versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
        const answer = await page.request.post(`${path}/verdicts`, {
          data: {
            fingerprint: id,
            decision: "rewrite",
            score: 7,
            best: 1,
            ...readOver(versions, [note({ at: "C2", kind: "editorial", quote })]),
          },
        });
        expect(answer.status(), `${NOTES_ISSUE}`).toBe(200);
        await page.goto(`${app.url}/preproduction#/g/${id}`);
        await page.getByRole("button", { name: /^Borrador · / }).press("Enter");
        const alternative = page.locator('[data-chat-field="closing-2"]');
        expect(await alternative.isVisible(), `${NOTES_ISSUE}`).toBe(false);
        await page.getByRole("button", { name: "Cierre 2", exact: true }).press("Enter");
        await alternative.waitFor({ state: "visible" });
        const observation = page.getByText(`Objeción de quien leyó · «${quote}»`, { exact: false });
        await expect
          .poll(() => inViewWithoutScrolling(observation), { message: NOTES_ISSUE })
          .toMatchObject({ inView: true });
        expect(await observation.textContent(), `${NOTES_ISSUE}`).toContain(`Cambio: Cambio de ${quote}`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

        const updated = await page.request.post(path, {
          data: { editado_base: (await saved.json()).editado, cierres_extra: ["Revisá la hora de carga.", quote] },
        });
        expect(updated.status(), `${NOTES_ISSUE}`).toBe(200);
        await page.reload();
        await page.getByRole("button", { name: "Borrador · cambió el cierre desde la V1" }).press("Enter");
        await page.getByRole("button", { name: "Cierre 2", exact: true }).press("Enter");
        const versionsDialog = page.getByRole("dialog", { name: "Versiones" });
        const historicalFinding = versionsDialog.getByRole("listitem").filter({
          hasText: `La lectura de la V1: Motivo de ${quote}`,
        });
        await historicalFinding.waitFor();
        expect(await historicalFinding.textContent(), `${NOTES_ISSUE}`).toContain(quote);
        await expect
          .poll(() => historicalFinding.evaluate((element) => document.activeElement === element), {
            message: NOTES_ISSUE,
          })
          .toBe(true);
      } finally {
        await browser.close();
      }
    },
    60_000,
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
      const { versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
      const answer = await page.request.post(`${path}/verdicts`, {
        data: {
          fingerprint: id,
          decision: "candidate",
          score: 8.4,
          best: 1,
          ...readOver(versions),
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
      const copy = page.getByRole("button", { name: "Copiar descripción" });
      const button = (await copy.boundingBox())!;
      const field = (await description.boundingBox())!;
      const placement =
        "ERROR: copiar quedó lejos de la pestaña. POR QUÉ: obliga a recorrer toda la descripción. " +
        "CÓMO: ubicá la acción arriba a la derecha en copyable-text.tsx.";
      expect(button.y + button.height, `${placement}`).toBeLessThanOrEqual(field.y);
      expect(button.x + button.width, `${placement}`).toBeCloseTo(field.x + field.width, 0);
      await description.focus();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" Cambia la hora.");
      await expect.poll(() => texts(page), { message: issue, timeout: 5000 }).toEqual([]);
      await page.keyboard.press("Tab");
      await page
        .getByText(/No se pudo guardar/)
        .first()
        .waitFor();
      expect(await texts(page), `${issue}`).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("mientras llega el dictamen no mueve el texto, y si falla se puede volver a pedir", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-25${name === "chromium" ? "0" : "1"}000`;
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
      const response = page.waitForResponse("**/verdicts");
      gate.open?.();
      await (await response).finished();
      expect(await page.getByText(UNREAD).count(), `${issue}`).toBe(0);
      expect(await top(), "ERROR: el dictamen empujó el texto al llegar.").toBe(before);

      await page.unroute("**/verdicts");
      await page.route("**/verdicts", (route) => route.fulfill({ status: 500, body: "{}" }));
      await page.reload();
      const retry = page.getByRole("button", { name: "Volver a intentar" });
      await retry.waitFor({ timeout: 30_000 });
      expect(await texts(page), `${issue}`).toEqual([]);
      await page.unroute("**/verdicts");
      await retry.press("Enter");
      await retry.waitFor({ state: "hidden" });
      expect(await page.getByText(UNREAD).count(), `${issue}`).toBe(0);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("lo que se podría recortar aparece bajo su frase, se va al editar y vuelve al deshacer", async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-24${name === "chromium" ? "0" : "1"}000`;
      const path = `${app.url}/api/preproduction/scripts/${id}`;
      const hint =
        "ERROR: la sugerencia no acompaña a su frase. POR QUÉ: se recorta otra versión. CÓMO: revisá passage-signals.tsx.";
      await page.request.put(path, {
        data: {
          titulo: "Una foto",
          ganchos: [{ dice: "¿Qué hora dice?" }],
          variantes: [{ dice: "Esta foto tiene una pista." }],
          partes: [
            { texto: "Antes de seguir con esto, prestá mucha atención a lo que viene." },
            { texto: "Son las once." },
          ],
        },
        headers: { "x-reloop-author": "claude" },
      });
      const { editado, versions } = (await (await page.request.get(`${path}/verdicts`)).json()) as ScriptVerdicts;
      const signal = {
        at: "B1",
        quote: "Antes de seguir con esto, prestá mucha atención a lo que viene.",
        reason: "No suma.",
        alternative: "Sacala.",
      };
      const answer = await page.request.post(`${path}/signals`, {
        data: {
          editado_base: editado,
          versions: versions.map((version) => ({
            opening: version.opening,
            id: version.id,
            signals: [{ ...signal, effect: `Demora ${version.opening} s.` }],
          })),
        },
      });
      expect(answer.status(), `${hint}`).toBe(200);
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      const shown = page.locator("p", { hasText: "Se podría recortar" });
      const mark = page.getByRole("button", { name: "Sugerencia opcional para recortar" });
      // only icons are in sight: pointing at them says what is inside
      await mark.hover();
      await page.getByRole("tooltip", { name: "Ver sugerencia para recortar" }).waitFor();
      await mark.waitFor({ timeout: 30_000 });
      // only the mark until the person asks, also with the keyboard
      expect(await shown.isVisible(), `${hint}`).toBe(false);
      await mark.press("Enter");
      await shown.waitFor();
      // the shared line is told once, with what it costs in each opening
      expect(await shown.allTextContents(), `${hint}`).toEqual([
        `Se podría recortar «Antes de seguir con […] a lo que viene.» No suma. Con G1: Demora 1 s. Con G2: Demora 2 s. Sacala. Tiempos estimados con tu ritmo.`,
      ]);
      const line = page.getByRole("textbox", { name: "Línea 1", exact: true });
      await line.focus();
      await page.keyboard.press("Control+End");
      // out of the way from the first key, before it is saved
      const gate: { open?: () => void } = {};
      const held = new Promise<void>((resolve) => (gate.open = resolve));
      await page.route(`**/api/preproduction/scripts/${id}`, async (route) => {
        await held;
        await route.continue();
      });
      await page.keyboard.type(" Dale.");
      await expect.poll(() => shown.count(), { message: hint, timeout: 5000 }).toBe(0);
      gate.open?.();
      const stored = async () => (await (await page.request.get(path)).json()).partes[0].texto;
      await expect.poll(stored, { message: hint, timeout: 10_000 }).toBe(`${signal.quote} Dale.`);
      await expect.poll(() => shown.count(), { message: hint, timeout: 10_000 }).toBe(0);
      for (let index = 0; index < " Dale.".length; index++) await page.keyboard.press("Backspace");
      await expect.poll(() => shown.count(), { message: hint, timeout: 10_000 }).toBe(1);
      const extra = async () => (await (await page.request.get(path)).json()).variantes[0].dice;
      expect(await extra(), `${hint}`).toBe("Esta foto tiene una pista.");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${hint}`).toBeLessThanOrEqual(0);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
