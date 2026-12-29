// @vitest-environment node
/**
 * Hearing a script on the real page, on a phone and on a computer, with the keyboard. The voice of the browser is a fake
 * one that takes the same time for each word: a browser without a window may not have any.
 */
import { chromium, webkit, type Browser, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatMessage } from "../../web/src/comun/document-chat.ts";
import { versionStamp } from "../../web/src/comun/document-selection.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const SCREENS = [
  ["celular", { width: 375, height: 812 }],
  ["computadora", { width: 1280, height: 800 }],
] as const;
const asClaude = { "x-reloop-author": "claude" };
const issue =
  "ERROR: la escucha no hizo lo que la persona pidió. POR QUÉ: con lo que oye elige una apertura, y escuchar nunca cambia " +
  "el guion. CÓMO: revisá app/listening/ y app/routes/preproduction/script-listening.tsx.";

const WORD_MS = 300;
const LONG_OPENING = "Todos los días alguien abre la planilla equivocada y nadie se da cuenta hasta el final.";
const SCRIPT = {
  titulo: "Dos planillas",
  ganchos: [
    { dice: `[mirá a cámara] ${LONG_OPENING}`, tomas: [{ accion: "Tira dos planillas iguales sobre la mesa" }] },
  ],
  variantes: [{ dice: "¿Cuál es la última?" }],
  partes: [{ texto: "Abrí las dos planillas." }, { texto: "Compará <em>la hora</em> y el nombre." }],
  cierre: "¿Cómo las distinguís?",
};

interface Said {
  elapsedMs?: number;
  text: string;
  voice: string;
  rate: number;
}
type Listened = typeof globalThis & { said: Said[]; stopped: number };
type FakeVoice = { name: string; lang: string; localService: boolean };
const DEVICE_VOICES: FakeVoice[] = [
  { name: "Paulina", lang: "es-MX", localService: true },
  { name: "Diego", lang: "es-AR", localService: true },
  { name: "Google español", lang: "es-US", localService: false },
];

type Positions = "word" | "sentence" | "none";

/** Puts a voice in the browser before the page loads. */
const withVoices = (page: Page, voices: FakeVoice[], mode: Positions) =>
  page.addInitScript(
    ({ available, wordMs, positions }) => {
      const log = window as unknown as Listened;
      log.said = [];
      log.stopped = 0;
      let timers: ReturnType<typeof setTimeout>[] = [];
      class Utterance extends EventTarget {
        voice: FakeVoice | null = null;
        lang = "";
        rate = 1;
        constructor(readonly text: string) {
          super();
        }
      }
      const synthesis = Object.assign(new EventTarget(), {
        getVoices: () => available,
        cancel: () => {
          log.stopped += 1;
          timers.forEach(clearTimeout);
          timers = [];
        },
        speak: (utterance: Utterance) => {
          const entry: Said = { text: utterance.text, voice: utterance.voice?.name ?? "", rate: utterance.rate };
          log.said.push(entry);
          let started = 0;
          utterance.addEventListener("start", () => {
            started = performance.now();
          });
          utterance.addEventListener("end", () => {
            entry.elapsedMs = performance.now() - started;
          });
          const words = [...utterance.text.matchAll(/\S+/g)];
          const tell = (event: string, extra: object, at: number) =>
            setTimeout(() => utterance.dispatchEvent(Object.assign(new Event(event), extra)), at);
          timers = [
            tell("start", {}, 50),
            ...(positions === "none" ? [] : positions === "sentence" ? words.slice(0, 1) : words).map((word, index) =>
              tell("boundary", { name: positions, charIndex: word.index }, 51 + index * wordMs),
            ),
            tell("end", {}, 50 + words.length * wordMs),
          ];
        },
      });
      Object.defineProperty(window, "speechSynthesis", { value: synthesis, configurable: true });
      Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Utterance, configurable: true });
    },
    { available: voices, wordMs: WORD_MS, positions: mode },
  );

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const said = (page: Page) => page.evaluate(() => (window as unknown as Listened).said);
/** Check the displayed tenth against the actual voice events, including browser timer delays. */
async function checkShortOpening(page: Page, region: Locator) {
  const label = await region.getByText(/^Terminó en [0-9]+(?:,[0-9])? s\.$/).innerText({ timeout: 10_000 });
  const spoken = (await said(page)).at(-1)!;
  expect(spoken.text, `${issue}`).toBe("¿Cuál es la última?");
  const seconds = Number(label.split(" ")[2]!.replace(",", "."));
  expect(seconds, `${issue}`).toBeLessThan(3);
  expect(Math.abs(seconds * 1000 - spoken.elapsedMs!), `${issue}`).toBeLessThanOrEqual(55);
}

const textsSaid = async (page: Page) => (await said(page)).map(({ text }) => text);
const bar = (page: Page) => page.getByRole("region", { name: "Escuchar el guion" });
const inBar = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
const scriptPath = (id: string) => `${app.url}/api/preproduction/scripts/${id}`;
const scriptOf = async (page: Page, id: string) => (await page.request.get(scriptPath(id))).json();
async function listen(page: Page, what: string): Promise<void> {
  await page.getByRole("button", { name: "Escuchar", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: what }).press("Enter");
}
/** What the page paints as being said. */
const painted = (page: Page) =>
  page.evaluate(() => [...(CSS.highlights.get("listening") ?? [])].map((range) => String(range)).join(""));
const waitForSaid = (page: Page, text: string) =>
  page.waitForFunction((wanted) => (window as unknown as Listened).said.at(-1)?.text === wanted, text);

async function openScript(
  browser: Browser,
  viewport: { width: number; height: number },
  id: string,
  voices = DEVICE_VOICES,
  positions: Positions = "word",
) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(12_000);
  await withVoices(page, voices, positions);
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(scriptPath(id), { data: SCRIPT, headers: asClaude });
  expect(saved.status(), `${issue} ${await saved.text()}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).waitFor();
  return page;
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/listening-${name}.png` });
};
const fitsTheScreen = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${issue}`).toBeLessThanOrEqual(
    0,
  );
async function selectAcross(from: Locator, to: Locator): Promise<void> {
  const last = await to.elementHandle();
  await from.evaluate((start, end) => {
    const range = document.createRange();
    range.setStart(start, 0);
    range.setEnd(end!, end!.childNodes.length);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  }, last);
}

describe.each(Object.entries(BROWSERS))("Escuchar en %s", (name, engine) => {
  const tag = name === "webkit" ? 1 : 0;

  it.each(["none", "sentence"] as const)(
    "sin posiciones de palabra (%s), se sigue desde un punto estimado",
    async (positions) => {
      const browser = await engine.launch();
      try {
        const id = `20261229-42${tag}01${positions === "none" ? 1 : 2}`;
        const page = await openScript(browser, SCREENS[0][1], id, DEVICE_VOICES, positions);
        const before = await scriptOf(page, id);
        await listen(page, "Primeros 3 segundos");
        const more = inBar(page, "Seguir escuchando");
        await more.waitFor();
        await shot(page, `${name}-${positions}-cut`);
        const status = await bar(page).getByRole("status").first().innerText();
        await more.press("Enter");
        await page.waitForFunction(() => (window as unknown as Listened).said.length > 1);
        expect((await textsSaid(page))[1], `${issue}`).toMatch(/^(nadie )?se da cuenta hasta el final\.$/);
        expect(status, `${issue}`).toContain("punto aproximado");
        expect(await scriptOf(page, id), `${issue}`).toEqual(before);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  it.each(SCREENS)(
    "tres segundos, seguir y otra apertura, sin tocar el texto (%s)",
    async (screen, viewport) => {
      const browser = await engine.launch();
      try {
        const id = `20261229-41${tag}00${screen === "celular" ? 1 : 2}`;
        const page = await openScript(browser, viewport, id);
        const before = await scriptOf(page, id);

        await listen(page, "Primeros 3 segundos");
        await waitForSaid(page, LONG_OPENING);
        expect(await painted(page), `${issue}`).toBe(LONG_OPENING);
        expect((await said(page))[0]!.voice, `${issue}`).toBe("Diego");
        const main = bar(page).locator("[data-listening-main]");
        expect(await main.evaluate((button) => button === document.activeElement), `${issue}`).toBe(true);
        await bar(page).getByText("Se detuvo a los 3 segundos.").waitFor();
        await fitsTheScreen(page);
        await shot(page, `${name}-${screen}-cut`);
        expect(await textsSaid(page), `${issue}`).toHaveLength(1);
        const visible = await inBar(page, "Seguir escuchando").evaluate((button) => {
          const rect = button.getBoundingClientRect();
          return [...document.querySelectorAll('[data-slot="tooltip-content"]')].every((tooltip) => {
            const tip = tooltip.getBoundingClientRect();
            return tip.bottom <= rect.top || tip.top >= rect.bottom || tip.left >= rect.right || tip.right <= rect.left;
          });
        });
        expect(visible, `${issue}`).toBe(true);

        await inBar(page, "Seguir escuchando").press("Enter");
        await waitForSaid(page, "Abrí las dos planillas.");
        // ten words were heard, so it went on from the one that was cut
        expect((await textsSaid(page))[1], `${issue}`).toMatch(/^(nadie )?se da cuenta hasta el final\.$/);
        await shot(page, `${name}-${screen}-playing`);

        await listen(page, "Primeros 3 segundos");
        await bar(page).getByText("Se detuvo a los 3 segundos.").waitFor();
        await inBar(page, "Probar otra apertura").press("Enter");
        await waitForSaid(page, "¿Cuál es la última?");
        await page.getByRole("textbox", { name: "Gancho 2" }).waitFor();
        // four words: it ends when the voice ends
        await checkShortOpening(page, bar(page));
        expect(await scriptOf(page, id), `${issue}`).toEqual(before);

        await inBar(page, "Escuchar de nuevo").focus();
        await page.keyboard.press("Escape");
        await bar(page).waitFor({ state: "detached" });
        expect(await painted(page), `${issue}`).toBe("");
        const opener = page.getByRole("button", { name: "Escuchar", exact: true });
        expect(await opener.evaluate((button) => button === document.activeElement), `${issue}`).toBe(true);
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("cambiar el texto que suena lo detiene, y cambiar otro no", async () => {
    const browser = await engine.launch();
    try {
      const page = await openScript(browser, SCREENS[1][1], `20261229-42${tag}001`);
      await listen(page, "Gancho");
      await waitForSaid(page, LONG_OPENING);
      await page.getByRole("textbox", { name: "Línea 2" }).click();
      await page.keyboard.type("Ya. ");
      await inBar(page, "Pausar").waitFor();

      await page.getByRole("textbox", { name: "Gancho", exact: true }).click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" y listo");
      await bar(page).getByText("Cambiaste el texto y se detuvo.").waitFor();
      const spoken = await textsSaid(page);
      expect(await page.evaluate(() => (window as unknown as Listened).stopped), `${issue}`).toBeGreaterThan(0);
      await page.waitForTimeout(1500);
      expect(await textsSaid(page), `${issue}`).toEqual(spoken);
      expect(await painted(page), `${issue}`).toBe("");
      await inBar(page, "Escuchar de nuevo").click();
      await waitForSaid(page, `${LONG_OPENING} y listo`);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("escucha lo elegido y marca una frase para Faro", async () => {
    const browser = await engine.launch();
    try {
      const id = `20261229-43${tag}001`;
      const page = await openScript(browser, SCREENS[0][1], id);
      const line = page.getByRole("textbox", { name: "Línea 1" });
      const listenSelected = page.getByRole("button", { name: "Escuchar el fragmento elegido" });
      await selectAcross(line, page.getByRole("textbox", { name: "Línea 2" }));
      await listenSelected.click();
      await waitForSaid(page, "Compará la hora y el nombre.");
      // neither the times nor the names of the lines
      expect(await textsSaid(page), `${issue}`).toEqual(["Abrí las dos planillas.", "Compará la hora y el nombre."]);

      // the chat remembers it when the selection goes to its box
      await selectAcross(line, line);
      await page.getByRole("textbox", { name: "Tu mensaje para Faro" }).click();
      await listenSelected.click();
      await waitForSaid(page, "Abrí las dos planillas.");
      await shot(page, `${name}-selection`);

      await inBar(page, "Marcar esta frase").press("Enter");
      await page.getByRole("menuitem", { name: "No deja respirar" }).press("Enter");
      const messages = async (): Promise<ChatMessage[]> =>
        (await (await page.request.get(`${scriptPath(id)}/chat`)).json()).messages;
      await expect.poll(async () => (await messages()).length, { timeout: 8000 }).toBe(1);
      expect((await messages())[0], `${issue}`).toMatchObject({
        text: "Esta frase no deja lugar para respirar. Proponeme una con una pausa natural.",
        quote: "Abrí las dos planillas.",
        place: { field: "body-1" },
      });
    } finally {
      await browser.close();
    }
  }, 60_000);

  it.each(SCREENS)(
    "compara dos aperturas con la misma voz y guarda lo que se nota (%s)",
    async (screen, viewport) => {
      const browser = await engine.launch();
      try {
        const id = `20261229-44${tag}00${screen === "celular" ? 1 : 2}`;
        const page = await openScript(browser, viewport, id);
        const before = await scriptOf(page, id);
        await listen(page, "Comparar aperturas");
        const panel = page.getByRole("dialog", { name: "Comparar aperturas" });
        const [first, second] = [
          panel.getByRole("region", { name: "Opción A" }),
          panel.getByRole("region", { name: "Opción B" }),
        ];
        await first.getByText("Tira dos planillas iguales sobre la mesa").waitFor();
        await panel.getByRole("button", { name: "Las dos seguidas" }).press("Enter");
        await checkShortOpening(page, second);
        await first.getByText("Se detuvo a los 3 segundos.").waitFor();
        const [one, two] = await said(page);
        expect([one!.text, two!.text], `${issue}`).toEqual([LONG_OPENING, "¿Cuál es la última?"]);
        expect([two!.voice, two!.rate], `${issue}`).toEqual([one!.voice, one!.rate]);

        const alone = first.getByRole("textbox", { name: /voz sola/ });
        await alone.fill("Alguien abre la que no es.");
        await alone.press("Tab");
        await first.getByRole("textbox", { name: /primera imagen/ }).fill("Se ven dos iguales.");
        await second.getByRole("button", { name: "Escuchar B" }).focus();
        await fitsTheScreen(page);
        await shot(page, `${name}-${screen}-compare`);
        const notes = async () => (await (await page.request.get(`${scriptPath(id)}/opening-notes`)).json()).notes;
        await expect
          .poll(notes, { timeout: 8000 })
          .toEqual([expect.objectContaining({ voice: "Alguien abre la que no es.", image: "Se ven dos iguales." })]);
        expect(await scriptOf(page, id), `${issue}`).toEqual(before);

        await page.reload();
        await listen(page, "Comparar aperturas");
        await expect
          .poll(() => first.getByRole("textbox", { name: /voz sola/ }).inputValue())
          .toBe("Alguien abre la que no es.");
        expect(await second.getByRole("textbox", { name: /voz sola/ }).inputValue(), `${issue}`).toBe("");
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("compara las opciones de Faro dentro de Versiones, también enteras", async () => {
    const browser = await engine.launch();
    try {
      const id = `20261229-45${tag}001`;
      const page = await openScript(browser, SCREENS[1][1], id);
      const original = await scriptOf(page, id);
      await page.request.post(`${scriptPath(id)}/chat`, {
        data: { id: "eeeeeeeeee09", text: "Dame dos", provider: "claude" },
      });
      const reply = await page.request.post(`${scriptPath(id)}/chat/reply`, {
        data: {
          answers: "eeeeeeeeee09",
          message: "Van.",
          version: versionStamp("scripts", original),
          alternatives: [
            { approach: "Con una pregunta", ganchos: [{ dice: "¿Mandaste la vieja?" }] },
            { approach: "Desde el error", ganchos: [{ dice: "Mandé la vieja." }] },
          ],
        },
        headers: asClaude,
      });
      expect(reply.status(), `${issue} ${await reply.text()}`).toBe(200);
      await page.getByRole("button", { name: /^Versiones, / }).click();
      const dialog = page.getByRole("dialog", { name: "Versiones" });
      await dialog.getByRole("button", { name: /^Opción 1 · / }).click();
      await dialog.getByRole("button", { name: "Escuchar y comparar" }).click();
      const second = dialog.getByRole("region", { name: "Opción B" });
      const first = dialog.getByRole("region", { name: "Opción A" });
      await first.getByRole("combobox").selectOption({ index: 2 });
      await dialog.getByRole("radio", { name: "Guion entero" }).click();
      await dialog.getByRole("button", { name: "Las dos seguidas" }).click();
      await second.getByText(/^Terminó en /).waitFor({ timeout: 30_000 });
      const rest = ["Abrí las dos planillas.", "Compará la hora y el nombre.", "¿Cómo las distinguís?"];
      expect(await textsSaid(page), `${issue}`).toEqual(["Mandé la vieja.", ...rest, "¿Mandaste la vieja?", ...rest]);
      await shot(page, `${name}-versions`);
      expect(await scriptOf(page, id), `${issue}`).toEqual(original);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it.each([
    ["ninguna", [], "Este dispositivo no tiene una voz en español."],
    ["solo de internet", DEVICE_VOICES.slice(2), "mandan el texto a internet"],
    ["de otra región", DEVICE_VOICES.slice(0, 1), "no tiene una voz rioplatense. Voz de prueba: Paulina, de México."],
  ] as const)(
    "explica qué voz hay: %s",
    async (which, voices, text) => {
      const browser = await engine.launch();
      try {
        const page = await openScript(browser, SCREENS[0][1], `20261229-46${tag}00${voices.length}`, [...voices]);
        await listen(page, "Gancho");
        await bar(page).getByText(text).waitFor();
        await fitsTheScreen(page);
        await shot(page, `${name}-voice-${voices.length}`);
        expect(
          (await said(page)).map(({ voice }) => voice),
          `${issue}`,
        ).toEqual(which === "de otra región" ? ["Paulina"] : []);
      } finally {
        await browser.close();
      }
    },
    60_000,
  );
});
