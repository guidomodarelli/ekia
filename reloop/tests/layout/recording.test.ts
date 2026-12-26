// @vitest-environment node
/** Block visibility, trusted clicks and the browser's real Web Audio graph, all against synthetic media. */
import type { Browser } from "playwright-core";
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
import { newScript } from "../../web/src/server/storage/preproduction.ts";
import { recordingView } from "../../web/src/server/storage/recording-session.ts";
import { inViewWithoutScrolling } from "./in-page-checks.ts";
import { clicksOn, launchChromium, openScreen, startApp, VIEWPORTS, type TestApp } from "./real-browser.ts";
import { FIXTURE_IDS, screenRoutes } from "./screen-fixtures.ts";

const { SCRIPT_ID, VIDEO_ID } = FIXTURE_IDS;
const title = "Prueba de sonido";
const phrase = "¿Cuánto tiempo perdés buscando el archivo que te mandaron ayer?";
const session = recordingView(
  newScript(
    {
      titulo: "Encontrá el archivo",
      ganchos: [{ dice: phrase, tomas: [{ plano: "medio", accion: "Mostrá el teléfono" }] }],
      partes: [{ texto: "Primero, abrí la carpeta.", pantalla: "Ubicación de la carpeta" }],
      cierre: "¿Cómo lo buscás vos?",
    },
    SCRIPT_ID,
    null,
  ),
);

let browser: Browser;
let app: TestApp;
beforeAll(async () => {
  app = await startApp();
  browser = await launchChromium();
}, 120_000);
afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

function fixtures() {
  return {
    ...screenRoutes("scripts"),
    [`GET /api/recording/${SCRIPT_ID}`]: { status: 200, body: { ...session, videoIds: [VIDEO_ID] } },
    [`GET /api/recording/${SCRIPT_ID}/takes`]: {
      status: 200,
      body: {
        videos: [{ id: VIDEO_ID, title, transcript: "missing", width: 1920, height: 1080 }],
        blocks: [],
        suggestions: [],
      },
    },
  };
}

/** Two seconds of a 440 Hz mono tone at one quarter of full scale (−12 dBFS peak). */
function tone() {
  const sampleRate = 16000;
  const sampleCount = sampleRate * 2;
  const headerSize = 44;
  const bytes = Buffer.alloc(headerSize + sampleCount * 2);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(sampleCount * 2, 40);
  for (let i = 0; i < sampleCount; i++)
    bytes.writeInt16LE(Math.round(8192 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)), headerSize + i * 2);
  return bytes;
}

describe("recording layout", () => {
  it.each([...VIEWPORTS, { name: "celular angosto", width: 320, height: 570 }])(
    "keeps the line and the controls in sight on $name",
    async (viewport) => {
      const { page, context, asked } = await openScreen(browser, viewport, fixtures(), app.url);
      try {
        const path = viewport.width < 600 ? `/lite/g/${SCRIPT_ID}` : `/preproduction#/g/${SCRIPT_ID}`;
        await page.goto(app.url + path);
        const start = page.getByRole("button", { name: "Guía de grabación" });
        const visible =
          "ERROR: el bloque necesita scroll. POR QUÉ: al grabar hay que leer y avanzar sin perder el encuadre. CÓMO: revisá el espacio de la frase y los controles de grabación.";
        assert.isTrue((await inViewWithoutScrolling(start)).inView, visible);
        const dock = page.locator("[data-atento-abrir]");
        // On narrow screens the dock makes room for the words underneath and returns in the free space at the end.
        if (viewport.width < 600) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await dock.waitFor({ state: "visible", timeout: 5000 });
        await start.click();
        assert.isTrue((await inViewWithoutScrolling(page.getByText(phrase))).inView, visible);
        for (const name of ["Repetir", "Siguiente"]) {
          assert.isTrue((await inViewWithoutScrolling(page.getByRole("button", { name }))).inView, visible);
        }
        expect(
          await clicksOn(page),
          "ERROR: tomó más de un toque. POR QUÉ: el guion ya estaba abierto. CÓMO: abrí el primer bloque con la acción principal.",
        ).toBe(1);
        assert.isTrue(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), visible);
        assert.isTrue(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight), visible);
        expect(
          await dock.isVisible(),
          "ERROR: el botón flotante tapa la indicación. POR QUÉ: la grabación usa la ventana entera. CÓMO: usá el modo de ventana completa de Reloop hasta volver al guion.",
        ).toBe(false);
        expect(
          asked.filter((route) => route.includes("/api/recording/")),
          "ERROR: se pidieron datos extra. POR QUÉ: solo necesitamos la sesión para leer. CÓMO: revisá use-recording.ts.",
        ).toStrictEqual([`GET /api/recording/${SCRIPT_ID}`]);
        await page.getByRole("button", { name: "Volver al guion" }).click();
        await start.waitFor();
        if (viewport.width < 600) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await dock.waitFor({ state: "visible", timeout: 5000 });
      } finally {
        await context.close();
      }
    },
    100_000,
  );

  it.each([true, false])(
    "measures a known signal only after the owner enables the meter (already playing %s)",
    async (playing) => {
      const { page, context } = await openScreen(browser, VIEWPORTS[1]!, fixtures(), app.url);
      try {
        await page.route(`**/raw/${VIDEO_ID}`, (route) => route.fulfill({ contentType: "audio/wav", body: tone() }));
        await page.goto(`${app.url}/lite/g/${SCRIPT_ID}?record=1`);
        await page.getByRole("button", { name: /Tomas/ }).click();
        await page.getByRole("button", { name: `Revisar ${title}` }).click();
        await page.getByRole("button", { name: "Probar encuadre vertical" }).click();
        const player = page.locator("video");
        const play = async () => {
          await player.evaluate((video: HTMLVideoElement) => video.play());
          await page.waitForFunction(() => (document.querySelector("video")?.currentTime ?? 0) > 0);
        };
        if (playing) await play();
        const meter = page.getByRole("meter", { name: "Pico de audio" });
        expect(
          await meter.count(),
          "ERROR: el medidor se activó solo. POR QUÉ: requiere una acción. CÓMO: revisá Medir audio en recording-preview.tsx.",
        ).toBe(0);
        await page.getByRole("button", { name: "Medir audio" }).click();
        if (!playing) await page.getByText("Dale play para medir el audio.").waitFor();
        const measuredWhilePaused = !playing && (await meter.count()) > 0;
        expect(
          measuredWhilePaused,
          "ERROR: se mostró una medida en pausa. POR QUÉ: WebKit puede frenar la toma al conectar el analizador antes de reproducir. CÓMO: esperá la primera muestra de audio.",
        ).toBe(false);
        if (!playing) await play();
        await expect
          .poll(async () => meter.getAttribute("value", { timeout: 350 }).then(Number), {
            timeout: 2800,
            message:
              "ERROR: el medidor no registra el audio real. POR QUÉ: la señal de prueba tiene un pico de −12 dB. CÓMO: conectá el analizador al reproductor activo y revisá su escala.",
          })
          .toBeCloseTo(-12, 0);
        const mediaVisible =
          "ERROR: se perdió un control al encuadrar. POR QUÉ: hay que ver el audio y la toma sin desplazarse. CÓMO: mantené a la vista la cabecera y el medidor de la vista previa.";
        assert.isTrue((await inViewWithoutScrolling(meter)).inView, mediaVisible);
        assert.isTrue(
          (await inViewWithoutScrolling(page.getByRole("button", { name: "Cerrar", exact: true }))).inView,
          mediaVisible,
        );
        assert.isTrue((await inViewWithoutScrolling(player)).inView, mediaVisible);
        await page.getByRole("button", { name: "Cerrar vista previa" }).click();
        expect(
          await meter.count(),
          "ERROR: el medidor sigue abierto. POR QUÉ: el audio se libera al cerrar. CÓMO: revisá la salida de recording-preview.tsx.",
        ).toBe(0);
      } finally {
        await context.close();
      }
    },
    100_000,
  );
});
