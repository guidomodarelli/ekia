// @vitest-environment node
/** Block visibility, trusted clicks and the browser's real Web Audio graph, all against synthetic media. */
import type { Browser } from "playwright-core";
import { afterAll, assert, beforeAll, describe, expect, it } from "vitest";
import { newScript } from "../../web/src/server/storage/preproduction.ts";
import { recordingView } from "../../web/src/server/storage/recording-session.ts";
import { inViewWithoutScrolling } from "./in-page-checks.ts";
import { clicksOn, launchChromium, openScreen, startApp, VIEWPORTS, type TestApp } from "./real-browser.ts";
import { FIXTURE_IDS, screenRoutes } from "./screen-fixtures.ts";

import { tone } from "./tone.ts";

const { SCRIPT_ID, VIDEO_ID } = FIXTURE_IDS;
const title = "Prueba de sonido";
const phrase = "¿Cuánto tiempo perdés buscando el archivo que te mandaron ayer?";
const session = recordingView(
  newScript(
    {
      estado: "por grabar",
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

it("muestra en el teleprónter las comparaciones y omite las indicaciones de cámara", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const id = "20261230-115025";
  try {
    const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
      headers: { "x-reloop-author": "claude" },
      data: {
        titulo: "Comparar números",
        ganchos: [{ dice: "[mirá a cámara] Si a < 3 y b > 2 funciona." }],
        partes: [{ texto: "[pausa] Probá otra vez." }],
      },
    });
    expect(saved.status()).toBe(200);
    await page.goto(`${app.url}/preproduction#/g/${id}`);
    await page.getByRole("button", { name: "Listo para grabar" }).click();
    await page.getByRole("button", { name: "Leer mientras grabo" }).click();
    const reader = page.getByRole("dialog", { name: "Leer mientras grabo" });
    await reader.getByText("Si a < 3 y b > 2 funciona.", { exact: true }).waitFor();
    await reader.getByText("Probá otra vez.", { exact: true }).waitFor();
    expect(await reader.innerText()).not.toMatch(/\[mirá a cámara\]|\[pausa\]/);
  } finally {
    await page.close();
  }
}, 30000);

it.each(VIEWPORTS.map((viewport, index) => ({ ...viewport, id: `20261231-12450${index + 1}` })))(
  "keeps both support lines distinct in recording on $name",
  async ({ id, width, height }) => {
    const page = await browser.newPage({ viewport: { width, height } });
    const firstFact = "Martes: mandar la prueba para aprobar";
    const secondFact = "Entrega: por confirmar";
    const spoken = "Compará los dos renglones de la ficha.";
    try {
      const saved = await page.request.put(`${app.url}/api/preproduction/scripts/${id}`, {
        headers: { "x-reloop-author": "claude" },
        data: {
          titulo: "La ficha de la imprenta",
          ganchos: [{ dice: "¿Qué están confirmando?" }],
          partes: [{ texto: spoken, pantalla: `${firstFact}<br>${secondFact}` }],
        },
      });
      assert.strictEqual(
        saved.status(),
        200,
        "ERROR: Preproducción rechazó la ficha. POR QUÉ: Grabación necesita el guion guardado. " +
          "CÓMO: revisá PUT /api/preproduction/scripts/:id.",
      );
      await page.goto(`${app.url}/preproduction#/g/${id}`);
      await page.getByRole("button", { name: "Listo para grabar" }).click();
      await page.getByRole("button", { name: "Guía de grabación" }).click();
      await page.getByRole("button", { name: "Siguiente" }).click();

      assert.strictEqual(
        await page.getByText(spoken, { exact: true }).innerText(),
        spoken,
        "ERROR: cambió la locución. POR QUÉ: quien graba necesita leer su frase completa. " +
          "CÓMO: revisá recording-reader.tsx.",
      );
      const support = page.getByText(/Apoyo pendiente · Martes:/);
      assert.include(
        await support.innerText(),
        `${firstFact}\n${secondFact}`,
        "ERROR: el lector juntó los renglones. POR QUÉ: el martes corresponde solo a la prueba. " +
          "CÓMO: revisá el texto del apoyo en recording-reader.tsx.",
      );
      await page.getByRole("button", { name: /^Apoyos/ }).click();
      const panel = page.getByRole("dialog", { name: "Apoyos y dirección" });
      const panelSupport = panel.getByText(/Martes: mandar la prueba para aprobar/);
      assert.include(
        await panelSupport.innerText(),
        `${firstFact}\n${secondFact}`,
        "ERROR: el panel Apoyos juntó los renglones. POR QUÉ: tienen que leerse igual que en el lector. " +
          "CÓMO: revisá la etiqueta del apoyo en recording-preparation.tsx.",
      );
    } finally {
      await page.close();
    }
  },
  30_000,
);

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

describe("recording layout", () => {
  it.each([...VIEWPORTS, { name: "celular angosto", width: 320, height: 570 }])(
    "keeps the line and the controls in sight on $name",
    async (viewport) => {
      const { page, context, asked } = await openScreen(browser, viewport, fixtures(), app.url);
      try {
        const path = `/preproduction#/g/${SCRIPT_ID}`;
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
        await page.goto(`${app.url}/preproduction?record=1#/g/${SCRIPT_ID}`);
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
