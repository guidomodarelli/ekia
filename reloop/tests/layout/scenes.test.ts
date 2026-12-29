// @vitest-environment node
/**
 * «Escenas» of the video page against the real server: from a phrase to its scene and back to the video, another channel
 * and undoing it, a datum that reaches several scenes and the pictures that get old. `RELOOP_TEST_WEBKIT=1` repeats it
 * in WebKit.
 */
import { chromium, webkit, type Browser, type Page } from "playwright-core";
import { afterAll, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BoardView } from "../../web/src/comun/scenes.ts";
import { startApp, type TestApp } from "./real-browser.ts";

const BROWSERS = process.env.RELOOP_TEST_WEBKIT === "1" ? { chromium, webkit } : { chromium };
const SHOT = process.env.SHOT;
const issue =
  "ERROR: «Escenas» no muestra lo que hay o no deja volver atrás. POR QUÉ: la persona decide un plano mirando esta lista. " +
  "CÓMO: revisá app/routes/video/scenes/ y server/storage/scenes.ts.";
const asClaude = { "x-reloop-author": "claude" };

const NAMED = "la marca, el modelo y el año";
const ANSWERED = "les mandás el precio";
const MEETING = "agendás la visita";
const upload = {
  cases: {
    auto: {
      concept: "El auto de una consulta",
      origin: "example",
      identified: "Cliente de ejemplo",
      values: { marca: "Audi", modelo: "A3", año: "2020", precio: "$ 45.000" },
    },
    visita: { concept: "Un turno", origin: "example", identified: "Cliente de ejemplo", values: { día: "jueves" } },
  },
  scenes: [
    {
      phrase: NAMED,
      case: "auto",
      shows: { marca: "marca", modelo: "modelo", año: "año" },
      component: "comment",
      screen: {
        name: "Cliente de ejemplo",
        channel: "instagram",
        text: "¿Cuánto sale asegurar un {marca} {modelo} {año}?",
      },
      purpose: "Identificar el auto",
      action: "Entra el comentario",
      result: "De qué auto se habla",
    },
    {
      phrase: ANSWERED,
      case: "auto",
      component: "message",
      screen: { name: "Vos", channel: "whatsapp", state: "sent", text: "Tu {modelo} {año} sale {precio}." },
      purpose: "Mostrar la respuesta",
      action: "Sale el mensaje",
      result: "Recibe el precio",
    },
    {
      phrase: MEETING,
      case: "visita",
      component: "notice",
      screen: { name: "Agenda", channel: "web", text: "Visita el {día}" },
      purpose: "Cerrar",
      action: "Aparece el aviso",
      result: "Hay un turno",
    },
  ],
  shown: "render",
  draftFile: "/proyecto/v1/reel.work/draft.json",
  times: [
    { link: NAMED, start: 1, end: 4, said: 3.5, at: { marca: 1.5, modelo: 2, año: 3 }, rhythm: "original", look: "a" },
    { link: ANSWERED, start: 5, end: 7, said: 6.5, at: {}, rhythm: "original", look: "a" },
    { link: MEETING, start: 8, end: 9, said: 9, at: {}, rhythm: "original", look: "a" },
  ],
};

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
}, 120_000);
afterAll(async () => {
  await app.stop();
});

/** A picture like the kit's, with the scene's name on it. */
const drawPicture = (page: Page, text: string) =>
  page.evaluate(async (words) => {
    const canvas = document.createElement("canvas");
    canvas.width = 540;
    canvas.height = 960;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#274060";
    pen.fillRect(0, 0, 540, 960);
    pen.fillStyle = "#fff";
    pen.font = "36px sans-serif";
    pen.fillText(words, 40, 480, 460);
    return canvas.toDataURL("image/jpeg").split(",")[1]!;
  }, text);

describe.each(Object.entries(BROWSERS))("Escenas en %s", (name, engine) => {
  let browser: Browser;
  let page: Page;
  let vid = "";
  beforeAll(async () => {
    browser = await engine.launch();
  });
  afterAll(async () => {
    await browser.close();
  });

  const board = async (): Promise<BoardView> => await (await page.request.get(`${app.url}/api/scenes/${vid}`)).json();
  const outdated = async () =>
    (await board()).views.filter(({ preview }) => preview?.changed.length).map(({ link }) => link);
  const row = (link: string) => page.locator(`[data-scene="${link}"]`);
  const focused = (label: string) => page.locator(`:focus[aria-label="${label}"]`).waitFor({ timeout: 5000 });
  const shot = async (what: string) => {
    if (SHOT) await page.screenshot({ path: `${SHOT}/scenes-${what}-${name}.png` });
  };
  const fits = async (width: number) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(width);
    const cut = await page
      .getByRole("tabpanel", { name: "Escenas" })
      .locator("button, [role=combobox], input, textarea, img")
      .evaluateAll(
        (items, limit) =>
          items
            .map((item) => ({
              name: item.getAttribute("aria-label") ?? item.textContent,
              box: item.getBoundingClientRect(),
            }))
            .filter(({ box }) => box.width && (box.left < 0 || box.right > limit))
            .map((item) => item.name),
        width,
      );
    expect(cut, `${issue}`).toEqual([]);
  };
  const openScenes = async () => {
    await page.goto(`${app.url}/v/${vid}`);
    await page.getByRole("tab", { name: "Escenas" }).click();
    await row(NAMED).waitFor();
  };

  beforeEach(async ({ onTestFinished }) => {
    page = await browser.newPage({ viewport: { width: 375, height: 812 } });
    onTestFinished(() => page.close());
    const started = await page.request.post(`${app.url}/api/upload/start`, {
      data: { title: "Cotizar un auto", type: "video/mp4", duration: 12 },
    });
    ({ vid } = await started.json());
    const saved = await page.request.put(`${app.url}/api/scenes/${vid}`, { data: upload, headers: asClaude });
    assert.equal(saved.status(), 200, issue);
    await page.goto(`${app.url}/prueba-app`);
    for (const { link, key } of (await board()).views) {
      const kept = await page.request.put(
        `${app.url}/api/scenes/${vid}/previews/${key}?link=${encodeURIComponent(link)}`,
        { data: Buffer.from(await drawPicture(page, link), "base64"), headers: asClaude },
      );
      assert.equal(kept.status(), 200, issue);
    }
  });

  it.each([320, 375])(
    "cambia un canal con el teclado y lo deshace a %i px",
    async (width) => {
      await page.setViewportSize({ width, height: 812 });
      await openScenes();
      const picture = row(NAMED).getByRole("img");
      const original = await picture.getAttribute("src");
      await row(MEETING)
        .getByRole("img", { name: `Vista previa de «${MEETING}»` })
        .waitFor();
      await fits(width);
      await shot(`list-${width}`);

      const channel = row(NAMED).getByRole("combobox", { name: `Canal de «${NAMED}»` });
      await channel.focus();
      await focused(`Canal de «${NAMED}»`);
      const before = await board();
      await page.route(
        "**/api/scenes/*/impact",
        async (route) => {
          await row(NAMED).getByText("Comprobando las vistas…").waitFor();
          await route.abort();
        },
        { times: 2 },
      );
      await channel.selectOption({ label: "WhatsApp" });
      const retry = row(NAMED).getByRole("button", { name: "Probar de nuevo" });
      await retry.focus();
      const failure = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/impact"));
      await page.keyboard.press("Enter");
      await failure;
      await page.unroute("**/api/scenes/*/impact");
      await expect
        .poll(() => retry.evaluate((button) => button === document.activeElement), { message: issue })
        .toBe(true);
      await page.keyboard.press("Enter");
      const trial = row(NAMED).getByRole("region", { name: "Antes de guardar" });
      await trial.getByText(/Hay que actualizar la vista/).waitFor({ timeout: 4000 });
      await trial.getByText("Las otras 2 escenas siguen igual.").waitFor();
      await expect
        .poll(
          () =>
            trial
              .getByRole("button", { name: "Guardar cambios" })
              .evaluate((button) => button === document.activeElement),
          { message: issue },
        )
        .toBe(true);
      await fits(width);
      await shot(`trial-${width}`);
      await trial.getByRole("button", { name: "Cancelar" }).click();
      expect(await channel.inputValue(), `${issue}`).toBe("instagram");
      expect(await board(), `${issue}`).toEqual(before);
      await channel.selectOption({ label: "WhatsApp" });
      await row(NAMED)
        .getByRole("combobox", { name: /Cómo se muestra/ })
        .focus();
      await row(NAMED)
        .getByRole("combobox", { name: /Cómo se muestra/ })
        .selectOption({ label: "Mensaje directo" });
      await trial.getByRole("button", { name: "Guardar cambios" }).click();
      await row(NAMED).getByText("Vista previa vieja. Cambió la pantalla.").waitFor();
      await row(NAMED).getByText("El video todavía muestra la escena anterior.").waitFor();
      await focused(`Cómo se muestra «${NAMED}»`);
      expect(await outdated(), `${issue}`).toEqual([NAMED]);
      expect((await board()).views[0], `${issue}`).toMatchObject({
        times: before.views[0]!.times,
        scene: { component: "message", screen: { ...upload.scenes[0]!.screen, channel: "whatsapp" } },
      });
      await row(ANSWERED).getByText("Vista previa del borrador.").waitFor();
      await fits(width);
      await shot(`old-${width}`);

      await page.getByRole("button", { name: "Deshacer", exact: true }).focus();
      await page.keyboard.press("Enter");
      await row(NAMED).getByText("Vista previa del borrador.").waitFor();
      expect(await channel.inputValue(), `${issue}`).toBe("instagram");
      expect(await picture.getAttribute("src"), `${issue}`).toBe(original);
      expect(await outdated(), `${issue}`).toEqual([]);
      await expect
        .poll(() => page.getByRole("button", { name: "Deshacer", exact: true }).isDisabled(), { message: issue })
        .toBe(true);
    },
    60_000,
  );

  it("anticipa las vistas del año compartido antes de aceptar una propuesta", async () => {
    const before = await board();
    const cases = structuredClone(upload.cases);
    cases.auto.values.año = "2021";
    const proposed = await page.request.post(`${app.url}/api/history/scenes/${vid}/candidates`, {
      headers: asClaude,
      data: { cases },
    });
    expect(proposed.status(), `${issue}`).toBe(200);
    await openScenes();
    await page.getByRole("button", { name: "Ver propuesta" }).click();
    await page.getByRole("button", { name: "Ver cómo queda" }).click();
    const impact = page.getByRole("region", { name: "Antes de guardar" });
    await impact.getByText("La otra escena sigue igual.").waitFor({ timeout: 4000 });
    expect(await impact.getByRole("listitem").allTextContents(), `${issue}`).toEqual(
      [NAMED, ANSWERED].map((link) => `«${link}» (año). Hay que actualizar la vista.`),
    );
    const previous = await page.locator("del").filter({ hasText: "2020" }).first().boundingBox();
    const next = await page.locator("ins").filter({ hasText: "2021" }).first().boundingBox();
    assert.isTrue(!!previous && !!next && (previous.y !== next.y || next.x > previous.x + previous.width), issue);
    await shot("proposal");
    await page.getByRole("button", { name: "Volver", exact: true }).click();
    expect(await board(), `${issue}`).toEqual(before);
  }, 60000);

  it("conserva los saltos al reabrir el texto", async () => {
    await openScenes();
    const edit = row(NAMED).getByRole("button", { name: /Editar el texto/ });
    await edit.click();
    const words = "¿Cuánto sale?\n{marca} {modelo}\n{año}";
    const field = row(NAMED).getByRole("textbox");
    await field.fill(words);
    await row(NAMED).getByRole("button", { name: "Guardar texto" }).click();
    await edit.waitFor();
    await openScenes();
    expect(await row(NAMED).innerText(), `${issue}`).toContain("¿Cuánto sale?\nAudi A3\n2020");
    await edit.click();
    expect(await field.inputValue(), `${issue}`).toBe(words);
  }, 60000);

  it("un dato avisa qué escenas alcanza, y protegido no se puede cambiar", async () => {
    await openScenes();
    const data = page.getByRole("region", { name: "Datos de El auto de una consulta" });
    const change = data.getByRole("button", { name: "Cambiar año" });
    await change.focus();
    await page.keyboard.press("Enter");
    const box = data.getByRole("textbox", { name: "Nuevo valor de año" });
    await data.getByText(`Se ve en «${NAMED}» y «${ANSWERED}».`).waitFor();
    await page.keyboard.press("Escape");
    await box.waitFor({ state: "detached" });
    await focused("Cambiar año");

    await page.keyboard.press("Enter");
    await box.fill("2021");
    await data.getByText(/Al guardar, revisá las vistas/).waitFor({ timeout: 4000 });
    await fits(375);
    await shot("value");
    await box.press("Enter");
    await box.waitFor({ state: "detached" });
    expect(await outdated(), `${issue}`).toEqual([NAMED, ANSWERED]);
    await row(NAMED).getByText("¿Cuánto sale asegurar un Audi A3 2021?").waitFor();
    await row(MEETING).getByText("Vista previa del borrador.").waitFor();

    await data.getByRole("button", { name: "Proteger año" }).click();
    await data.getByRole("button", { name: "Desbloquear año" }).waitFor();
    expect(await change.isDisabled(), `${issue}`).toBe(true);
    // the shared datum cannot leave by the text either
    await row(NAMED)
      .getByRole("button", { name: `Editar el texto de «${NAMED}»` })
      .click();
    const text = row(NAMED).getByRole("textbox", { name: "Texto de la pantalla" });
    await text.fill("¿Cuánto sale asegurar un {marca}?");
    await row(NAMED).getByRole("button", { name: "Guardar texto" }).click();
    await page.getByText(/No se guardó el cambio\./).waitFor();
    expect(await text.inputValue(), `${issue}`).toBe("¿Cuánto sale asegurar un {marca}?");
    await fits(375);
    await shot("refused");
    await text.fill("¿Cuánto cuesta un {marca} {modelo} {año}?");
    await row(NAMED).getByRole("button", { name: "Guardar texto" }).click();
    await row(NAMED).getByText("¿Cuánto cuesta un Audi A3 2021?").waitFor();
    await page.getByText(/No se guardó el cambio\./).waitFor({ state: "hidden", timeout: 3000 });
  }, 60_000);

  it("va del comentario a su escena, la amplía y vuelve con Escape", async () => {
    const commented = await page.request.post(`${app.url}/api/comment/${vid}`, {
      data: { name: "Ana", t: 6, text: "No se lee el precio", color: "#8B5CF6" },
    });
    expect(commented.status(), `${issue}`).toBe(200);
    await page.goto(`${app.url}/v/${vid}`);
    await page.getByRole("button", { name: "Ver escena" }).click();
    await focused(`Ver en el video «${ANSWERED}»`);
    const enlarge = row(ANSWERED).getByRole("button", { name: `Ampliar la vista previa de «${ANSWERED}»` });
    await enlarge.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Vista previa" });
    await dialog.getByRole("img").waitFor();
    await shot("enlarged");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await focused(`Ampliar la vista previa de «${ANSWERED}»`);
  }, 60_000);

  it("si no puede leer las escenas, lo dice y deja probar de nuevo", async () => {
    await page.route("**/api/scenes/**", (route) => route.abort());
    await page.goto(`${app.url}/v/${vid}`);
    await page.getByRole("tab", { name: "Escenas" }).click();
    await page.getByText("No se pudieron leer las escenas.").waitFor({ timeout: 30_000 });
    await shot("error");
    await page.unroute("**/api/scenes/**");
    await page.getByRole("button", { name: "Probar de nuevo" }).click();
    await row(NAMED).waitFor();
    expect(await page.getByText("No se pudieron leer las escenas.").count(), `${issue}`).toBe(0);
  }, 60_000);

  it("si otro las cambió, muestra lo que hay ahora en lugar de pisarlo", async () => {
    await openScenes();
    const { version } = await board();
    const other = await page.request.patch(`${app.url}/api/scenes/${vid}`, {
      data: { version, link: MEETING, channel: "email" },
    });
    expect(other.status(), `${issue}`).toBe(200);
    await row(NAMED)
      .getByRole("combobox", { name: `Canal de «${NAMED}»` })
      .selectOption({ label: "WhatsApp" });
    await page.getByText(/Las escenas cambiaron mientras elegías/).waitFor();
    await row(NAMED).getByRole("button", { name: "Probar de nuevo" }).click();
    await row(MEETING).getByText("Vista previa vieja. Cambió la pantalla.").waitFor();
    expect((await board()).scenes[0]!.screen!.channel, `${issue}`).toBe("instagram");
  }, 60_000);

  it("en la compu entra al lado del video", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScenes();
    await fits(1440);
    await shot("desktop");
    const channel = row(NAMED).getByRole("combobox", { name: /Canal de/ });
    await channel.focus();
    await channel.selectOption({ label: "WhatsApp" });
    const trial = row(NAMED).getByRole("region", { name: "Antes de guardar" });
    await trial.waitFor();
    await fits(1440);
    await shot("trial-desktop");
    await trial.getByRole("button", { name: "Cancelar" }).click();
    await focused(`Canal de «${NAMED}»`);
    expect(await row(MEETING).getByRole("img").count(), `${issue}`).toBe(1);
  }, 60_000);
});
