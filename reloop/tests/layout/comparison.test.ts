// @vitest-environment node
/** The API, storage, native player and two real routes share the same isolated app. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { launchChromium, startApp, type TestApp } from "./real-browser.ts";

vi.setConfig({ testTimeout: 60_000 });

let app: TestApp;
let browser: Browser;
let baseId: string;
let alternativeId: string;
let streamingId: string;
const title = "Cambios en el sonido del final y en la apertura de la entrevista con un título largo para celular";
const kit = resolve(import.meta.dirname, "../../..");
const python = [join(kit, "python/Scripts/python.exe"), join(kit, "python/bin/python")].find(existsSync) ?? "python3";

/** Generate small seekable fixtures with distinct pictures and audio, including on CI without system ffmpeg. */
function sample(ffmpeg: string, directory: string, color: string, tone: number, live = false) {
  const filename = join(directory, color + ".webm");
  const seconds = live ? 2 : 4;
  execFileSync(ffmpeg, [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    `color=c=${color}:s=180x320:d=${seconds}:r=25`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=${tone}:duration=${seconds}`,
    "-threads",
    "1",
    "-c:v",
    "libvpx",
    "-c:a",
    "libopus",
    ...(live ? ["-live", "1"] : []),
    filename,
  ]);
  return readFileSync(filename);
}

async function upload(name: string, video: Buffer) {
  const endpoint = app.url + "/api/upload/";
  const response = await fetch(endpoint + "start", {
    method: "POST",
    body: JSON.stringify({ title: name, type: "video/webm", w: 180, h: 320, fps: 25 }),
  });
  const { vid } = (await response.json()) as { vid: string };
  const opening = await fetch(`${endpoint}open?vid=${vid}&type=video/webm`, { method: "POST" });
  const { uploadId } = (await opening.json()) as { uploadId: string };
  const part = await fetch(`${endpoint}part?vid=${vid}&uploadId=${encodeURIComponent(uploadId)}&n=1`, {
    method: "PUT",
    body: new Uint8Array(video),
  });
  const finish = await fetch(endpoint + "finish", {
    method: "POST",
    body: JSON.stringify({ vid, uploadId, parts: [await part.json()] }),
  });
  expect(
    finish.status,
    "ERROR: No se cargó el video. POR QUÉ: la comparación necesita las dos ediciones. CÓMO: revisá el flujo de /api/upload en tests/layout/comparison.test.ts.",
  ).toBe(200);
  return vid;
}

beforeAll(async () => {
  app = await startApp();
  browser = await launchChromium();
  const directory = mkdtempSync(join(tmpdir(), "reloop-comparison-"));
  try {
    const ffmpeg = execFileSync(python, ["-I", "-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"], {
      encoding: "utf8",
    }).trim();
    baseId = await upload("Entrevista inicial", sample(ffmpeg, directory, "indigo", 440));
    alternativeId = await upload(title, sample(ffmpeg, directory, "green", 880));
    streamingId = await upload("Grabación del navegador", sample(ffmpeg, directory, "blue", 550, true));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

async function visit(touch = false, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: touch ? 844 : 900 }, hasTouch: touch });
  await page.addInitScript(() => {});
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/compare/")) requests.push(request.method());
  });
  await page.goto(`${app.url}/v/${baseId}?compare=${alternativeId}`);
  await page.waitForFunction(() => {
    const players = document.querySelectorAll<HTMLVideoElement>('[role="dialog"] video');
    return (
      players.length === 2 && [...players].every((video) => Number.isFinite(video.duration) && video.readyState >= 1)
    );
  });
  return { page, requests };
}

async function assertLayout(page: Page) {
  const clipping = await page.getByRole("dialog").evaluate((dialog) => {
    return [dialog, ...dialog.querySelectorAll("section, form, fieldset, ol, li")]
      .filter((node) => node.scrollWidth > node.clientWidth + 1)
      .map((node) => node.nodeName);
  });
  expect(
    clipping,
    "ERROR: El comparador desborda la pantalla. POR QUÉ: se pierden controles en el celular. CÓMO: revisá los anchos mínimos de las columnas en compare-content.tsx.",
  ).toStrictEqual([]);
}

it("keeps one active audio track, shared listening settings and a precise repeat interval", async () => {
  const { page, requests } = await visit();
  try {
    await assertLayout(page);
    const first = page.getByLabel("Video A", { exact: true });
    const second = page.getByLabel("Video B", { exact: true });
    await first.evaluate((video: HTMLVideoElement) => {
      video.volume = 0.36;
      video.muted = false;
      video.playbackRate = 1.25;
    });
    await page.getByLabel("Inicio en segundos").fill("1");
    await page.getByLabel("Fin en segundos").fill("2.5");
    await page.getByRole("button", { name: "Repetir tramo" }).click();
    await page.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('video[aria-label="Video A"]')!.currentTime > 1.1,
    );
    await page.getByRole("button", { name: "Ver edición B" }).click();
    const previous = await first.evaluate((video: HTMLVideoElement) => ({
      time: video.currentTime,
      paused: video.paused,
    }));
    const active = await second.evaluate((video: HTMLVideoElement) => ({
      time: video.currentTime,
      paused: video.paused,
      volume: video.volume,
      muted: video.muted,
      speed: video.playbackRate,
    }));
    expect(
      [previous.paused, active.paused, active.volume, active.muted, active.speed],
      "ERROR: Se modificó la escucha o suenan dos videos. POR QUÉ: se compara un solo cambio. CÓMO: pausá A y copiá el estado al alternar en comparison-player.tsx.",
    ).toStrictEqual([true, false, 0.36, false, 1.25]);
    expect(
      Math.abs(active.time - previous.time),
      "ERROR: Se perdió el instante al alternar. POR QUÉ: los dos clips están alineados. CÓMO: copiá el tiempo del video pausado antes de iniciar el otro.",
    ).toBeLessThan(0.3);
    await second.evaluate((video: HTMLVideoElement) => {
      video.currentTime = 2.49;
    });
    await page.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('video[aria-label="Video B"]')!.currentTime < 1.5,
    );
    await page.getByRole("button", { name: "Detener repetición" }).click();
    expect(
      await second.evaluate(
        (video: HTMLVideoElement) => video.paused && video.currentTime >= 1 && video.currentTime < 2.5,
      ),
      "ERROR: El tramo no se repitió o siguió sonando. POR QUÉ: solo se escuchan los segundos marcados. CÓMO: revisá los límites de comparison-player.tsx.",
    ).toBe(true);
    expect(
      requests,
      "ERROR: Se volvió a leer el par. POR QUÉ: alternar es local. CÓMO: mantené la consulta en OpenComparison.",
    ).toStrictEqual(["GET"]);
  } finally {
    await page.close();
  }
});

it("keeps repeating when the selected range ends at the native end of the video", async () => {
  const { page } = await visit(true, 390);
  try {
    await assertLayout(page);
    await page.getByLabel("Inicio en segundos").fill("3.25");
    await page.getByRole("button", { name: "Repetir tramo" }).click();
    const repeats = await page.getByLabel("Video A", { exact: true }).evaluate(
      (video: HTMLVideoElement) =>
        new Promise<number>((finish) => {
          let count = 0;
          let last = video.currentTime;
          const timer = setTimeout(() => finish(count), 4500);
          const measure = () => {
            if (last > video.currentTime) count++;
            last = video.currentTime;
            if (count >= 2) {
              clearTimeout(timer);
              finish(count);
            } else requestAnimationFrame(measure);
          };
          measure();
        }),
    );
    expect(
      repeats,
      "ERROR: Se cortó la repetición al final del archivo. POR QUÉ: buscar el inicio borra ended. CÓMO: reanudá el video después de volver al inicio en comparison-player.tsx.",
    ).toBeGreaterThanOrEqual(2);
  } finally {
    await page.close();
  }
});

it("keeps the chooser unobstructed on open and focuses the action again after Escape", async () => {
  const { page } = await visit(true, 320);
  try {
    const focused = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    expect(
      focused,
      "ERROR: El tooltip de Cerrar tapa Elegir otra edición al abrir. POR QUÉ: el diálogo enfoca el único botón durante la carga. CÓMO: iniciá el foco en el contenido de compare-button.tsx.",
    ).not.toBe("Cerrar");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "ERROR: El foco se perdió al cerrar. POR QUÉ: quien usa teclado vuelve al video. CÓMO: enfocá Comparar ediciones en compare-button.tsx.",
    ).toBe("Comparar ediciones");
  } finally {
    await page.close();
  }
});

it("saves once on desktop, shows that revision on a phone and fits the narrow player", async () => {
  const desktop = await visit();
  const reason = "La melodía deja escuchar el cierre y la voz se entiende mejor.";
  try {
    await desktop.page.getByLabel("Inicio en segundos").fill("1.25");
    await desktop.page.getByLabel("Fin en segundos").fill("2.75");
    await desktop.page.getByRole("button", { name: "Conservar Mezcla de audio de B" }).click();
    await desktop.page.getByRole("textbox", { name: "Motivo" }).fill(reason);
    await desktop.page.getByRole("button", { name: "Guardar decisión" }).click();
    await desktop.page.getByRole("link", { name: "Pedir versión integrada" }).waitFor();
    expect(
      desktop.requests,
      "ERROR: Se pidieron datos de más. POR QUÉ: el guardado ya devuelve el historial. CÓMO: actualizá la caché de TanStack Query con el PUT.",
    ).toStrictEqual(["GET", "PUT"]);
  } finally {
    await desktop.page.close();
  }
  const { page } = await visit(true, 320);
  try {
    await page.getByRole("button", { name: /Historial/ }).click();
    await page.getByRole("listitem").getByText(reason).waitFor();
    await assertLayout(page);
    expect(
      await page.getByRole("link", { name: "Pedir versión integrada" }).getAttribute("href"),
      "ERROR: El celular recuperó otro pedido. POR QUÉ: la revisión es común. CÓMO: comprobá la ruta común de decision-editor.tsx.",
    ).toBe(`/crear?comparison=${baseId}&revision=1&alternative=${alternativeId}`);
    await page.getByRole("link", { name: "Pedir versión integrada" }).click();
    const input = page.getByLabel("Tu pedido");
    expect(
      await input.inputValue(),
      "ERROR: El pedido expone una dirección interna. POR QUÉ: El texto se va a compartir con el asistente. CÓMO: Revisá la propuesta de texto en create.tsx.",
    ).not.toContain("/api/");
    await page.getByText(/1.25–2.75 s · Mezcla de audio de B/).waitFor();
    await input.fill("Mantené la apertura de la primera versión.");
    await page.getByRole("button", { name: "Enviar pedido" }).click();
    await page.getByRole("button", { name: "Pasar a otro asistente" }).click();
    await page.getByRole("button", { name: "Copiar pedido" }).waitFor();
    const jobId = new URL(page.url()).searchParams.get("job");
    const saved = await (await fetch(app.url + "/api/production/jobs/" + jobId)).json();
    expect(
      saved,
      "ERROR: Cambió el montaje al crear el pedido. POR QUÉ: Los tramos y la revisión deben coincidir con las decisiones guardadas. CÓMO: Revisá el contexto de comparación en production/resources.ts.",
    ).toMatchObject({
      kind: "compare",
      comparisonRevision: 1,
      context: { comparison: { segments: [{ start: 1.25, end: 2.75, mix: "alternative" }] } },
      resources: ["video:" + baseId, "video:" + alternativeId],
    });
    expect(
      await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
      "ERROR: El pedido desborda el celular. POR QUÉ: Las dos versiones tienen que poder revisarse en el celular. CÓMO: Revisá los anchos de create.tsx.",
    ).toBe(true);
  } finally {
    await page.close();
  }
});

it("puts the integrated request in reach after saving on a short screen", async () => {
  const { page } = await visit(true, 320);
  try {
    await page.setViewportSize({ width: 320, height: 600 });
    await assertLayout(page);
    const choices = page.getByRole("form", { name: "Decisión de edición" });
    const editor = await choices.evaluate((form) => ({
      fits: form.getBoundingClientRect().height <= window.innerHeight,
      smallTargets: Array.from(form.querySelectorAll("fieldset button"))
        .filter((button) => {
          const box = button.getBoundingClientRect();
          return box.width < 44 || box.height < 44;
        })
        .map((button) => button.getAttribute("aria-label")),
    }));
    expect(
      editor,
      "ERROR: hay que desplazar la pantalla entre las opciones y Guardar, o los botones quedan chicos. POR QUÉ: en el celular la decisión debe caber en una pantalla de 320 × 600 con controles de 44 px. CÓMO: revisá las opciones de imagen de decision-editor.tsx.",
    ).toEqual({ fits: true, smallTargets: [] });
    await page.getByRole("button", { name: "Conservar Mezcla de audio de B" }).click();
    await page.getByRole("textbox", { name: "Motivo" }).fill("Se escucha mejor.");
    await page.getByRole("button", { name: "Guardar decisión" }).click();
    const request = page.getByRole("link", { name: "Pedir versión integrada" });
    await request.waitFor();
    expect(
      await request.evaluate((button) => button.getBoundingClientRect().bottom <= window.innerHeight),
      "ERROR: El pedido queda fuera de pantalla al guardar. POR QUÉ: es el paso siguiente. CÓMO: mostrá el enlace en el lugar del botón de guardado en decision-editor.tsx.",
    ).toBe(true);
    await page.getByRole("button", { name: /Historial/ }).click();
    await page
      .getByRole("button", { name: /Revisar tramo/ })
      .first()
      .click();
    expect(
      await page.getByLabel("Video A", { exact: true }).evaluate((video) => video.getBoundingClientRect().top >= 0),
      "ERROR: El video sigue fuera de pantalla tras saltar al tramo. POR QUÉ: en el celular el historial está abajo. CÓMO: al elegir un tramo poné el reproductor a la vista en comparison-player.tsx.",
    ).toBe(true);
  } finally {
    await page.close();
  }
});

it("explica el icono de comparación al enfocarlo en una ventana angosta", async () => {
  const { page } = await visit(false, 390);
  try {
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    const compare = page.getByRole("button", { name: "Comparar ediciones" });
    await compare.focus();
    await page.getByRole("tooltip").filter({ hasText: "Comparar ediciones" }).waitFor({ timeout: 3000 });
    expect(
      await compare.getAttribute("aria-describedby"),
      "ERROR: Falta la ayuda de Comparar. POR QUÉ: En la barra angosta solo queda el icono. CÓMO: Mostrá su función al enfocarlo.",
    ).toBeTruthy();
  } finally {
    await page.close();
  }
});

it("enters from the playing review in two clicks, without starting a second player underneath", async () => {
  const { page } = await visit(true, 390);
  try {
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    const video = page.locator("video").first();
    expect(
      await video.getAttribute("src"),
      "ERROR: El reproductor del celular quedó sin archivo. POR QUÉ: React repite el efecto al montar en desarrollo. CÓMO: liberá src solo cuando el video salió del DOM en video-page.tsx.",
    ).toBe(`/raw/${baseId}`);
    await video.evaluate(async (player: HTMLVideoElement) => {
      player.muted = true;
      player.volume = 0.42;
      player.currentTime = 1;
      await player.play();
    });
    await page.getByRole("button", { name: "Comparar ediciones" }).click();
    const start = await video.evaluate((player: HTMLVideoElement) => ({
      paused: player.paused,
      time: player.currentTime,
    }));
    await page.getByRole("button", { name: new RegExp(title) }).click();
    await page.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('video[aria-label="Video A"]')?.readyState,
    );
    const current = await page.getByLabel("Video A", { exact: true }).evaluate((player: HTMLVideoElement) => ({
      time: player.currentTime,
      muted: player.muted,
      volume: player.volume,
    }));
    expect(
      [start.paused, current.muted, current.volume],
      "ERROR: Se perdió la escucha de la revisión o suena el fondo. POR QUÉ: al abrir se mantiene el contexto. CÓMO: detené el reproductor del celular y copiá sus parámetros en compare-button.tsx.",
    ).toStrictEqual([true, true, 0.42]);
    expect(
      Math.abs(start.time - current.time),
      "ERROR: La comparación volvió al inicio. POR QUÉ: se abrió en un momento concreto. CÓMO: conservá la posición de la revisión en comparison-player.tsx.",
    ).toBeLessThan(0.05);
    await page.goBack();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(
      await video.evaluate((player: HTMLVideoElement) => Math.round(player.currentTime * 100)),
      "ERROR: El comparador movió la revisión. POR QUÉ: se debe poder retomar el comentario. CÓMO: mantené el reproductor original montado en video-page.tsx.",
    ).toBe(Math.round(start.time * 100));
    await video.evaluate(async (player: HTMLVideoElement) => {
      player.currentTime = 0.5;
      await player.play();
    });
    await page.goForward();
    await page.getByRole("dialog").waitFor();
    expect(
      await video.evaluate((player: HTMLVideoElement) => player.paused),
      "ERROR: La revisión siguió sonando debajo del comparador. POR QUÉ: se abrió desde el historial del navegador. CÓMO: pausá el video al abrir el diálogo en compare-button.tsx.",
    ).toBe(true);
  } finally {
    await page.close();
  }
});

it("stops repeating as soon as someone edits either boundary", async () => {
  const { page } = await visit();
  try {
    await page.getByRole("button", { name: "Repetir tramo" }).click();
    const video = page.getByLabel("Video A", { exact: true });
    await page.waitForFunction(
      () => document.querySelector<HTMLVideoElement>('video[aria-label="Video A"]')!.currentTime > 0.1,
    );
    await page.getByLabel("Fin en segundos").fill("3");
    expect(
      await video.evaluate((player: HTMLVideoElement) => player.paused),
      "ERROR: Se escucha el resto del video al editar el tramo. POR QUÉ: se desactiva el bucle sin detener el reproductor. CÓMO: pausá al cambiar el rango en comparison-player.tsx.",
    ).toBe(true);
  } finally {
    await page.close();
  }
});

it("keeps a long comment's whole interval visible before scrolling on a narrow phone", async () => {
  const response = await fetch(`${app.url}/api/comment/${baseId}`, {
    method: "POST",
    body: JSON.stringify({
      name: "Ari",
      t: 1.2,
      out: 2.8,
      text: "Acá la música tapa la voz. ".repeat(20),
    }),
  });
  expect(
    response.status,
    "ERROR: El comentario no se guardó. POR QUÉ: la marca tiene dos límites. CÓMO: revisá POST /api/comment en tests/layout/comparison.test.ts.",
  ).toBe(200);
  const { page } = await visit(true, 320);
  try {
    await page.getByRole("button", { name: /Tramos comentados/ }).click();
    const timing = page.getByText(/A · 1\.2/);
    const visible = await timing.evaluate((label) => {
      const list = label.closest("ul")!;
      return label.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom;
    });
    expect(
      [visible, await timing.textContent()],
      "ERROR: No se ve el intervalo del comentario. POR QUÉ: el contenido largo tapa los segundos. CÓMO: ubicá ambos límites al inicio de la fila en comparison-player.tsx.",
    ).toStrictEqual([true, "A · 1.2–2.8 s"]);
    await page.getByRole("button", { name: /Acá la música/ }).click();
    expect(
      [await page.getByLabel("Inicio en segundos").inputValue(), await page.getByLabel("Fin en segundos").inputValue()],
      "ERROR: El tramo no coincide con la marca. POR QUÉ: el comentario fijó 1,2 a 2,8 segundos. CÓMO: usá los tiempos de /api/compare en comparison-player.tsx.",
    ).toStrictEqual(["1.2", "2.8"]);
  } finally {
    await page.close();
  }
});

it("discovers the end of a short WebM without a duration header in the inactive player", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${app.url}/v/${baseId}?compare=${streamingId}`);
    const end = page.getByLabel("Fin en segundos");
    await end.waitFor();
    const measured = await page.waitForFunction(
      () => {
        const alternative = document.querySelector<HTMLVideoElement>('[role="dialog"] video[aria-label="Video B"]');
        const input = document.querySelector<HTMLInputElement>('[aria-label="Fin en segundos"]');
        return (
          alternative &&
          input &&
          Number.isFinite(alternative.duration) &&
          alternative.currentTime < 0.1 &&
          Number(input.value) === alternative.duration &&
          alternative.duration
        );
      },
      undefined,
      { timeout: 6000 },
    );
    expect(
      await measured.jsonValue(),
      "ERROR: Se usó el video más largo. POR QUÉ: El WebM sin duración termina primero. CÓMO: revisá la medición en comparison-player.tsx.",
    ).toBeCloseTo(2, 1);
    await end.fill("3");
    expect(
      await page.getByRole("button", { name: "Repetir tramo" }).isDisabled(),
      "ERROR: Se habilitó un tramo inexistente. POR QUÉ: La toma B dura dos segundos. CÓMO: revisá el máximo en compare-content.tsx.",
    ).toBe(true);
  } finally {
    await page.close();
  }
});
