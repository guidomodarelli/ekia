// @vitest-environment node
/** Recorre las notas de Comparar aperturas sin acciones de puntero. */
import assert from "node:assert/strict";
import { chromium, webkit, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const fixture = {
  titulo: "Dos planillas ficticias",
  ganchos: [{ dice: "Revisá la hora del archivo.", tomas: [{ accion: "Aparecen dos planillas" }] }],
  variantes: [{ dice: "¿Cuál elegirías?", placa: "Dos planillas" }],
  partes: [{ texto: "Compará las horas de guardado." }],
  cierre: "Abrí la última.",
};
const notes = [
  { voice: "Entiendo que hay dos archivos.", image: "Las dos planillas ocupan el centro." },
  { voice: "Queda abierta la pregunta.", image: "El texto muestra las dos opciones." },
];
const screens = [
  ["celular", { width: 375, height: 812 }, 1],
  ["computadora", { width: 1280, height: 800 }, 2],
] as const;

const focusIssue =
  "ERROR: se interrumpió el recorrido con teclado. POR QUÉ: el foco debe seguir la comparación y volver al botón. CÓMO: revisá ResponsivePanel y el foco de Comparar aperturas.";
const noteIssue =
  "ERROR: se perdió una nota o cambió el guion. POR QUÉ: voz e imagen deben quedar en su apertura al volver. CÓMO: revisá el guardado y la lectura de las notas.";
let app: TestApp;

beforeAll(async () => {
  app = await startApp();
  if ([5173, 8795, 8796].includes(Number(new URL(app.url).port))) {
    throw new Error(
      "ERROR: puerto fuera del entorno de prueba. POR QUÉ: la biblioteca real usa ese puerto. CÓMO: usá el servidor aislado del arnés.",
    );
  }
}, 120_000);
afterAll(async () => {
  await app?.stop();
});

/** Busca un control mediante Tab a partir del foco que ya tiene la página. */
async function tabTo(page: Page, target: Locator) {
  for (let count = 0; count < 85; count += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(focusIssue);
}

/** Ingresa al panel por teclado y comprueba que recibe foco. */
async function openPanel(page: Page) {
  const hooks = page.getByRole("button", { name: /^Otro(s [0-9]+)? gancho/ });
  if ((await hooks.getAttribute("aria-expanded")) === "false") {
    await tabTo(page, hooks);
    await page.keyboard.press("Enter");
  }
  const compare = page.getByRole("button", { name: "Comparar aperturas", exact: true });
  await compare.waitFor();
  await tabTo(page, compare);
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Comparar aperturas" });
  await panel.waitFor();
  await expect
    .poll(() => panel.evaluate((element) => element.contains(document.activeElement)), { message: focusIssue })
    .toBe(true);
  return { compare, panel };
}

/** Obtiene los controles de la nota y conserva su asociación con la opción visible. */
function fields(panel: Locator, letter: "A" | "B") {
  const side = panel.getByRole("region", { name: `Opción ${letter}` });
  return {
    voice: side.getByRole("textbox", { name: /voz sola/ }),
    image: side.getByRole("textbox", { name: /primera imagen/ }),
  };
}

/** Ingresa el texto de una nota por teclado y la guarda al salir del campo. */
async function writeNotes(page: Page, targets: ReturnType<typeof fields>, texts: (typeof notes)[number]) {
  await expect.poll(() => targets.voice.isEnabled(), { message: noteIssue }).toBe(true);
  await tabTo(page, targets.voice);
  await page.keyboard.type(texts.voice);
  await page.keyboard.press("Tab");
  assert.equal(await targets.image.evaluate((element) => element === document.activeElement), true, focusIssue);
  await page.keyboard.type(texts.image);
  await page.keyboard.press("Tab");
}

const browsers = [
  ["Chromium", chromium, 1],
  ...(process.env.RELOOP_TEST_WEBKIT === "1" ? ([["WebKit", webkit, 2]] as const) : []),
] as const;
describe.each(browsers)("Comparar aperturas en %s", (_, engine, code) => {
  it.each(screens)(
    "recupera voz e imagen tras guardar por teclado en %s",
    async (_screen, viewport, suffix) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(8500);
        const id = `20261230-474${code}0${suffix}`;
        const scriptUrl = `${app.url}/api/preproduction/scripts/${id}`;
        const seed = await page.request.put(scriptUrl, { headers: { "x-reloop-author": "claude" }, data: fixture });
        assert.equal(seed.status(), 200, noteIssue);
        const before = await (await page.request.get(scriptUrl)).json();
        await page.goto(`${app.url}/preproduction#/g/${id}`);
        const { panel, compare } = await openPanel(page);
        await writeNotes(page, fields(panel, "A"), notes[0]!);
        await writeNotes(page, fields(panel, "B"), notes[1]!);
        const persisted = async () => (await (await page.request.get(`${scriptUrl}/opening-notes`)).json()).notes;
        const expected = notes.map((text, index) =>
          expect.objectContaining({
            ...text,
            opening: [fixture.ganchos[0]!.dice, fixture.variantes[0]!.dice][index],
          }),
        );
        await expect.poll(persisted, { message: noteIssue }).toEqual(expect.arrayContaining(expected));
        assert.equal((await persisted()).length, 2, noteIssue);

        await tabTo(page, panel.getByRole("button", { name: "Cerrar", exact: true }));
        await page.keyboard.press("Enter");
        await panel.waitFor({ state: "hidden" });
        await expect
          .poll(() => compare.evaluate((element) => element === document.activeElement), { message: focusIssue })
          .toBe(true);
        await page.keyboard.press("Enter");
        await panel.waitFor();
        await tabTo(page, panel.getByRole("button", { name: "Cerrar", exact: true }));
        const closeTip = page.getByRole("tooltip").filter({ hasText: /^Cerrar$/ });
        await closeTip.waitFor();
        await page.keyboard.press("Escape");
        await closeTip.waitFor({ state: "hidden" });
        assert.equal(await panel.isVisible(), true, focusIssue);
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        await expect
          .poll(() => compare.evaluate((element) => element === document.activeElement), { message: focusIssue })
          .toBe(true);
        await page.reload();

        const reopened = await openPanel(page);
        await expect
          .poll(() => fields(reopened.panel, "A").voice.inputValue(), { message: noteIssue })
          .toBe(notes[0]!.voice);
        assert.equal(await fields(reopened.panel, "A").image.inputValue(), notes[0]!.image, noteIssue);
        assert.equal(await fields(reopened.panel, "B").voice.inputValue(), notes[1]!.voice, noteIssue);
        assert.equal(await fields(reopened.panel, "B").image.inputValue(), notes[1]!.image, noteIssue);
        assert.deepEqual(await (await page.request.get(scriptUrl)).json(), before, noteIssue);
        await expect.poll(persisted, { message: noteIssue }).toEqual(expect.arrayContaining(expected));
      } finally {
        await browser.close();
      }
    },
    45_000,
  );
});
