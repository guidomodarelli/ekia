// @vitest-environment node
/**
 * Dictating a long remark to Faro on the real page: opening the microphone, telling its instructions apart, choosing
 * some and keeping what has to stay. The microphone is Chromium's fake device, never a real voice; what Reloop would
 * have understood is answered by the test. `RELOOP_TEST_WEBKIT=1` repeats it in WebKit, which has no fake device.
 */
import { chromium, webkit, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const SHOT = process.env.SHOT;
const lost =
  "ERROR: el dictado perdió o cambió lo que la persona había escrito, o mandó algo que no eligió. POR QUÉ: lo dictado " +
  "se corrige y se elige antes de pedir nada. CÓMO: revisá app/lib/dictation.ts, app/components/dictated-box.tsx y " +
  "app/document-chat/instruction-list.tsx.";
const cramped =
  "ERROR: el dictado o la lista de indicaciones no entra en la pantalla. POR QUÉ: tiene que usarse con el pulgar y ver el " +
  "guion. CÓMO: revisá app/components/dictation-line.tsx y app/document-chat/instruction-list.tsx.";

const SAID = "Dejá el gancho, hacé más cotidiana la línea 1, mostrá un WhatsApp y no toques el cierre.";
const HOOK = "¿Cuál es la última?";
const CLOSING = "¿Cuál borrarías vos?";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

const chatOf = (page: Page) => page.getByRole("region", { name: "Chat con Faro" });
const boxOf = (page: Page) => page.getByRole("textbox", { name: "Tu mensaje para Faro" });
const micOf = (page: Page) => chatOf(page).getByRole("button", { name: "Dictar el mensaje" });
const listOf = (page: Page) => chatOf(page).getByRole("form", { name: "Indicaciones para Faro" });
const messagesOf = async (page: Page, id: string): Promise<{ text: string }[]> =>
  (await (await page.request.get(`${app.url}/api/preproduction/scripts/${id}/chat`)).json()).messages;
const protectedIn = async (page: Page, id: string): Promise<string[]> =>
  (await (await page.request.get(`${app.url}/api/history/scripts/${id}`)).json()).protections.map(
    ({ quote }: { quote: string }) => quote,
  );

/** WebKit has no fake device: the narrowest stand-in of the two APIs that need one. It records nothing. */
function withoutDevice(): void {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
  });
  class SilentRecorder {
    static isTypeSupported = () => true;
    state = "inactive";
    mimeType = "audio/mp4";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start(): void {
      this.state = "recording";
    }
    stop(): void {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["silencio"]) });
      this.onstop?.();
    }
  }
  Object.assign(window, { MediaRecorder: SilentRecorder });
}

/** A browser without its own dictation, so the text comes from Reloop. Answers how much audio Reloop was sent. */
async function dictating(context: BrowserContext, engine: string): Promise<{ audios: number[] }> {
  const sent = { audios: [] as number[] };
  await context.addInitScript(() => {
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition"])
      Object.defineProperty(window, name, { configurable: true, value: undefined });
  });
  if (engine === "webkit") await context.addInitScript(withoutDevice);
  await context.route("**/api/dictate", async (route) => {
    sent.audios.push(route.request().postDataBuffer()?.length ?? 0);
    await route.fulfill({ json: { text: SAID } });
  });
  return sent;
}

async function openScript(page: Page, id: string): Promise<void> {
  await page.request.put(`${app.url}/api/watch`, { data: { provider: "claude" } });
  const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
    data: {
      titulo: "Dos planillas",
      ganchos: [{ dice: HOOK }],
      partes: [{ texto: "Compará la hora, el nombre y el tamaño." }, { texto: "Borrá la vieja." }],
      cierre: CLOSING,
    },
    headers: { "x-reloop-author": "claude" },
  });
  expect(saved.status(), `${lost}`).toBe(200);
  await page.goto(`${app.url}/preproduction#/g/${id}`);
  await boxOf(page).waitFor();
}

async function fits(page: Page): Promise<void> {
  const { width, height } = page.viewportSize()!;
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${cramped}`).toBeLessThanOrEqual(width);
  const chat = (await chatOf(page).boundingBox())!;
  // something of the document is still in view
  expect(chat.height, `${cramped}`).toBeLessThan(height * 0.85);
}

describe.each(Object.entries(BROWSERS))("Dictar indicaciones en %s", (name, engine) => {
  const tag = name === "chromium" ? "0" : "1";
  const launch = () =>
    engine.launch(
      name === "chromium"
        ? { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }
        : undefined,
    );

  it.each([
    [320, 640],
    [375, 812],
    [1280, 800],
  ])(
    "a %i px, dicta cuatro con el botón apretado, corrige una y manda dos",
    async (width, height) => {
      const browser = await launch();
      try {
        const context = await browser.newContext({ viewport: { width, height } });
        const sent = await dictating(context, name);
        const page = await context.newPage();
        const id = `20261229-6${tag}${String(width).padStart(4, "0")}`;
        await openScript(page, id);

        await micOf(page).click({ trial: true });
        const mic = (await micOf(page).boundingBox())!;
        await page.mouse.move(mic.x + mic.width / 2, mic.y + mic.height / 2);
        await page.mouse.down();
        await chatOf(page).getByText("Decile a Faro qué necesitás. Soltá cuando termines.").waitFor();
        await chatOf(page).getByText("Reloop pasa el audio a texto con Cloudflare y no lo guarda.").waitFor();
        await expect
          .poll(() => chatOf(page).getByRole("timer").textContent(), { message: `${lost}`, timeout: 3500 })
          .toBe("0:01");
        await fits(page);
        if (SHOT) await page.screenshot({ path: `${SHOT}/dictate-${name}-${width}.png` });
        await page.mouse.up();
        await expect.poll(() => boxOf(page).inputValue(), { message: `${lost}` }).toBe(SAID);
        // letting go is not another tap
        expect(await micOf(page).count(), `${lost}`).toBe(1);
        expect(sent.audios.length, `${lost}`).toBe(1);
        expect(await messagesOf(page, id), `${lost}`).toEqual([]);
        await fits(page);
        if (SHOT) await page.screenshot({ path: `${SHOT}/dictated-${name}-${width}.png` });

        await chatOf(page).getByRole("button", { name: "Separar en 4 indicaciones" }).focus();
        await page.keyboard.press("Enter");
        const list = listOf(page);
        const first = list.getByRole("checkbox", { name: "Mandar la indicación 1" });
        await expect
          .poll(() => first.evaluate((box) => box === document.activeElement), { message: `${lost}` })
          .toBe(true);
        await list.getByText("Gancho · queda palabra por palabra").waitFor();
        await list.getByText("Línea 1", { exact: true }).waitFor();
        await list.getByText("Todo el guion").waitFor();
        await page.keyboard.press("Space");
        await list.getByRole("checkbox", { name: "Mandar la indicación 3" }).focus();
        await page.keyboard.press("Space");
        await list.getByRole("textbox", { name: "Indicación 2" }).fill("hacé más cotidiana la línea 2");
        await list.getByText("Línea 2", { exact: true }).waitFor();
        await fits(page);
        // what is left out looks left out
        await expect
          .poll(() => first.evaluate((box) => getComputedStyle(box).backgroundColor), { message: `${lost}` })
          .not.toBe(
            await list
              .getByRole("checkbox", { name: "Mandar la indicación 2" })
              .evaluate((box) => getComputedStyle(box).backgroundColor),
          );
        if (SHOT) await page.waitForTimeout(500);
        if (SHOT) await page.screenshot({ path: `${SHOT}/instructions-${name}-${width}.png` });

        // it survives a reload
        await page.reload();
        await list.getByRole("button", { name: "Mandar 2" }).click();
        await boxOf(page).waitFor();
        await expect
          .poll(async () => (await messagesOf(page, id)).map(({ text }) => text), { message: `${lost}` })
          .toEqual(["Hacé estas indicaciones:\n1. hacé más cotidiana la línea 2\n2. no toques el cierre."]);
        // only what was chosen is protected
        expect(await protectedIn(page, id), `${lost}`).toEqual([CLOSING]);

        await page.getByRole("button", { name: "Deshacer" }).click();
        await expect
          .poll(
            () =>
              list.getByRole("textbox").evaluateAll((boxes) => boxes.map((box) => (box as HTMLTextAreaElement).value)),
            { message: `${lost}` },
          )
          .toEqual(["Dejá el gancho", "mostrá un WhatsApp"]);
        await list.getByRole("button", { name: "Volver al texto" }).click();
        expect(await boxOf(page).inputValue(), `${lost}`).toBe("Dejá el gancho\nmostrá un WhatsApp");
      } finally {
        await browser.close();
      }
    },
    90_000,
  );

  it("con el teclado, Escape cancela y deja lo que estaba escrito sin mandar el audio", async () => {
    const browser = await launch();
    try {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      const sent = await dictating(context, name);
      const page = await context.newPage();
      await openScript(page, `20261229-6${tag}0001`);
      await boxOf(page).fill("Lo que ya tenía");
      await micOf(page).focus();
      await page.keyboard.press("Enter");
      await chatOf(page).getByText("Te escucho…").waitFor();
      await page.keyboard.press("Escape");
      await micOf(page).waitFor();
      expect(await boxOf(page).inputValue(), `${lost}`).toBe("Lo que ya tenía");

      await micOf(page).click();
      await chatOf(page).getByRole("button", { name: "Cancelar" }).click();
      await micOf(page).waitFor();
      expect(await boxOf(page).inputValue(), `${lost}`).toBe("Lo que ya tenía");
      expect(sent.audios, `${lost}`).toEqual([]);

      await micOf(page).click();
      await chatOf(page).getByRole("button", { name: "Terminar de dictar" }).click();
      await expect.poll(() => boxOf(page).inputValue(), { message: `${lost}` }).toBe(`Lo que ya tenía ${SAID}`);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("lo elegido acompaña a las indicaciones, y deja de ser el único lugar si una nombra otro", async () => {
    const browser = await launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const id = `20261229-6${tag}0003`;
      await openScript(page, id);
      const sendTwo = async (text: string) => {
        await page
          .getByRole("textbox", { name: "Gancho", exact: true })
          .evaluate((root) => window.getSelection()!.selectAllChildren(root));
        await boxOf(page).fill(text);
        await chatOf(page).getByRole("button", { name: "Separar en 2 indicaciones" }).click();
        await listOf(page).getByRole("button", { name: "Mandar 2" }).click();
        await boxOf(page).waitFor();
      };
      await sendTwo("Acortá esto y sumá un ejemplo");
      await sendTwo("Acortá esto y poné una pregunta en el cierre");
      const sent = (await messagesOf(page, id)) as { quote?: string; place?: { field: string } }[];
      expect(
        sent.map(({ quote, place }) => [quote, place?.field]),
        `${lost}`,
      ).toEqual([
        [HOOK, "hook-1"],
        [HOOK, undefined],
      ]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("sin permiso para el micrófono, lo dice, conserva el borrador y se puede escribir y mandar", async () => {
    // without the fake device, a headless browser refuses the microphone
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      const id = `20261229-6${tag}0002`;
      await openScript(page, id);
      await boxOf(page).fill("Acortá el cierre");
      await micOf(page).click();
      await page.getByText(/^No (hay permiso para usar el|encontré un) micrófono\./).waitFor();
      if (SHOT) await page.screenshot({ path: `${SHOT}/dictate-denied-${name}.png` });
      expect(await boxOf(page).inputValue(), `${lost}`).toBe("Acortá el cierre");
      await boxOf(page).press("End");
      await boxOf(page).pressSequentially(" un poco");
      await chatOf(page).getByRole("button", { name: "Mandar" }).click();
      await expect
        .poll(async () => (await messagesOf(page, id)).map(({ text }) => text), { message: `${lost}` })
        .toEqual(["Acortá el cierre un poco"]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
