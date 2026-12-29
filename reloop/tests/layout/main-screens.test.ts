// @vitest-environment node
/**
 * «Lo principal primero» (`AGENTS.md`), measured in Chromium on the screens of the registry (`main-screens.ts`):
 * the protagonist in view without scrolling, the clicks of the most frequent task, the buttons with only an icon and
 * what is written inside a fold. jsdom has no layout, so none of this can be checked in the page tests.
 */
import { EMPTY_RESOURCES } from "../../web/src/server/storage/script-resources.ts";
import type { Browser, Page } from "playwright-core";
import { afterAll, assert, beforeAll, describe, expect, it, vi, type TestContext } from "vitest";
import { CHROME_WITHOUT_TOOLTIP, gapNameOf, ICON_BUTTONS_WITHOUT_TOOLTIP } from "./icon-button-gaps.ts";
import {
  findIconOnlyControls,
  inViewWithoutScrolling,
  mainActionsInView,
  tooltipOf,
  typography,
} from "./in-page-checks.ts";
import { MAIN_SCREENS, type MainScreen } from "./main-screens.ts";
import {
  clicksOn,
  launchChromium,
  openScreen,
  startApp,
  VIEWPORTS,
  type TestApp,
  type ViewportSize,
} from "./real-browser.ts";
import { screenRoutes } from "./screen-fixtures.ts";

// A page load, its task and the tooltips of its buttons take longer than Vitest's 5 s. Each test of the registry opens
// its own context, so they run at the same time: most of a visit is waiting for the page to settle.
vi.setConfig({ testTimeout: 180_000, maxConcurrency: 6 });

const REGISTRY_FILE = "reloop/tests/layout/main-screens.ts";
const DESKTOP = VIEWPORTS[0]!;

let app: TestApp;
let browser: Browser;

beforeAll(async () => {
  app = await startApp();
  browser = await launchChromium();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

/** Opens `screen` at `viewport` and waits until the page has drawn. */
async function visit(screen: MainScreen, viewport: ViewportSize) {
  const opened = await openScreen(browser, viewport, screenRoutes(screen.fixture), app.url);
  await opened.page.goto(`${app.url}${screen.url}`);
  await opened.page.waitForLoadState("networkidle");
  return opened;
}

/** What is wrong with the buttons and links of only an icon in `page`: no name, no tooltip, or a stale debt entry. */
async function iconButtonProblems(page: Page, screen: MainScreen): Promise<string[]> {
  const known = new Set([...CHROME_WITHOUT_TOOLTIP, ...(ICON_BUTTONS_WITHOUT_TOOLTIP[screen.routePath] ?? [])]);
  const problems: string[] = [];
  for (const control of await findIconOnlyControls(page)) {
    if (!control.accessibleName) {
      problems.push(`${control.description}: no tiene nombre accesible`);
      continue;
    }
    if (control.disabled) continue; // a disabled control gets no pointer nor focus: its name is enough
    if (await tooltipOf(page, control)) {
      if (
        known.has(gapNameOf(control.accessibleName)) &&
        !CHROME_WITHOUT_TOOLTIP.includes(gapNameOf(control.accessibleName))
      ) {
        problems.push(
          `«${control.accessibleName}» ya tiene tooltip y sigue en la lista de pendientes (icon-button-gaps.ts): sacala de ahí`,
        );
      }
      continue;
    }
    if (!known.has(gapNameOf(control.accessibleName)))
      problems.push(`«${control.accessibleName}» no muestra tooltip al apuntarlo ni al enfocarlo`);
  }
  return problems;
}

/** The failure message for {@link iconButtonProblems}. */
const iconButtonMessage = (screen: MainScreen, situation: string, problems: string[]): string =>
  `ERROR: en ${screen.routePath} ${situation} hay botones o links de solo ícono sin nombre o sin tooltip: ${problems.join("; ")}. ` +
  "POR QUÉ: sin texto, el ícono es lo único que dice qué hace el botón: lo necesita quien no lo reconoce y quien usa un lector de pantalla. " +
  "CÓMO: usá IconButton (reloop/web/src/ui/button.tsx), que pide el nombre y pone el tooltip, o envolvé el control en Tooltip (reloop/web/src/ui/tooltip.tsx); en un Dialog o un Sheet, el ✕ sale de reloop/web/src/ui/dialog.tsx.";

it("reserva Bricolage Grotesque 800 y el espaciado compacto para los títulos de pantalla y diálogo", async ({
  onTestFinished,
}) => {
  const routes = { ...screenRoutes("scale"), "GET /api/scale": { status: 200, body: [] } };
  const { page, context } = await openScreen(browser, DESKTOP, routes, app.url);
  onTestFinished(() => context.close());
  await page.goto(`${app.url}/scale`);
  const heading = page.getByRole("heading", { name: "Todavía no armaste ningún proyecto" });
  const titleStyle = { family: "Bricolage Grotesque", weight: "800", tracking: expect.closeTo(-0.035, 4) };
  const message =
    "ERROR: la tipografía de /scale cambió. POR QUÉ: los títulos de página y diálogo deben distinguirse del párrafo. CÓMO: revisá los estilos de título en reloop/web/src/ui/theme.css.";
  expect.soft(await typography(heading), message).toEqual(titleStyle);
  expect
    .soft(await typography(page.getByText(/^Cargá una grabación/)), message)
    .toEqual({ family: "Bricolage Grotesque", weight: "400", tracking: 0 });
  await page.getByRole("button", { name: "+ Nuevo proyecto", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo proyecto" });
  expect.soft(await typography(dialog.getByRole("heading", { name: "Nuevo proyecto" })), message).toEqual(titleStyle);
});

it.for([
  { from: "/memoria", to: "/crear" },
  { from: "/proyectos", to: "/crear" },
  { from: "/", to: "/crear" },
])("abre el mismo menú desde $from y llega a Crear en dos toques", async ({ from, to }, { onTestFinished }) => {
  const message =
    "ERROR: el celular perdió un destino . POR QUÉ: en cualquier ancho se tiene que poder encontrar y retomar cualquier pieza. CÓMO: revisá el menú compartido en app-sidebar.tsx y los enlaces de producción.";
  const folders = Array.from({ length: 30 }, (_, index) => ({
    id: "folder" + index,
    name: "Temas pendientes " + index,
  }));
  const routes = {
    ...screenRoutes("production"),
    "GET /api/folders": { status: 200, body: folders },
  };
  const viewport = from === "/memoria" ? { name: "celular angosto", width: 320, height: 844 } : VIEWPORTS[1]!;
  const { page, context, asked } = await openScreen(browser, viewport, routes, app.url);
  onTestFinished(() => context.close());
  await page.goto(app.url + from);
  await page.waitForLoadState("networkidle");
  assert.isFalse(
    asked.includes("GET /api/storage") || asked.includes("GET /api/folders"),
    "ERROR: se carga el almacenamiento o las carpetas con el menú cerrado. POR QUÉ: suma esperas a cada pantalla del celular. CÓMO: montá los datos de AppSidebar dentro del panel de sidebar.tsx.",
  );
  const toggle = page.getByRole("button", { name: "Abrir el menú" });
  assert.isTrue(await toggle.isVisible(), message);
  await toggle.click();
  const panel = page.getByRole("navigation", { name: "Reloop", exact: true });
  await panel.waitFor();
  await panel.getByRole("link", { name: "Temas pendientes 29", exact: true }).waitFor();
  const storage = panel.getByRole("region", { name: "Almacenamiento" });
  const storageIssue =
    "ERROR: Las carpetas desplazan Almacenamiento. POR QUÉ: El uso debe estar siempre a la vista. CÓMO: Separá el pie del contenido desplazable en SidebarColumn.";
  assert.isTrue(await storage.isVisible(), storageIssue);
  assert.isTrue((await inViewWithoutScrolling(storage)).inView, storageIssue);
  const library = panel.getByRole("link", { name: /^Biblioteca/ });
  await expect
    .poll(async () => (await inViewWithoutScrolling(library)).inView, {
      message:
        "ERROR: con muchas carpetas las herramientas desaparecen de la vista. POR QUÉ: abrir el menú no alcanza para encontrar la otra sección. CÓMO: en app-sidebar.tsx mantené primero los destinos del menú del celular.",
    })
    .toBe(true);
  for (const name of ["Hoy", "Crear", "Guiones", "Ideas"]) {
    assert.isTrue(await panel.getByRole("link", { name, exact: true }).isVisible(), message);
  }
  const rowHeight = await library.evaluate((link) => link.getBoundingClientRect().height);
  assert.isAtLeast(
    rowHeight,
    32,
    "ERROR: las carpetas comprimen los enlaces del menú. POR QUÉ: se superponen los íconos y cuesta tocarlos. CÓMO: conservá la altura de las filas en ui/sidebar.tsx y dejá desplazar el panel.",
  );
  await panel.getByRole("link", { name: "Temas pendientes 29", exact: true }).scrollIntoViewIfNeeded();
  assert.isTrue((await inViewWithoutScrolling(storage)).inView, storageIssue);
  await panel.getByRole("link", { name: "Crear" }).click();
  await page.getByRole("textbox", { name: "Tu pedido" }).waitFor();
  assert.equal(new URL(page.url()).pathname, to, message);
  assert.equal(await clicksOn(page), 2, message);
  await panel.waitFor({ state: "hidden" });
  await toggle.click();
  const current = panel.locator('a[aria-current="page"]');
  await panel.waitFor();
  assert.deepEqual(await current.allTextContents(), ["Crear"], message);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await expect
    .poll(() => toggle.evaluate((element) => element === document.activeElement), {
      message:
        "ERROR: se pierde el foco al cerrar el menú. POR QUÉ: la persona que usa el teclado tiene que volver a buscar el botón. CÓMO: devolvé el foco al disparador en ui/sidebar.tsx.",
    })
    .toBe(true);
});

it("mantiene el foco en Pedir o buscar cuando termina de cerrarse el menú", async ({ onTestFinished }) => {
  const { page, context } = await openScreen(browser, VIEWPORTS[1]!, screenRoutes("production"), app.url);
  onTestFinished(() => context.close());
  await page.goto(app.url + "/");
  await page.getByRole("button", { name: "Abrir el menú" }).click();
  const menu = page.getByRole("dialog", { name: "Menú de Reloop" });
  await menu.getByRole("button", { name: /Pedir o buscar/ }).click();
  const request = page.getByRole("dialog", { name: "Pedir o buscar" });
  const input = request.getByRole("textbox", { name: "Tu pedido" });
  await input.waitFor();
  await page.getByText("Menú de Reloop", { exact: true }).waitFor({ state: "detached" });
  await page.keyboard.type("Mate");
  assert.equal(
    await input.inputValue(),
    "Mate",
    "ERROR: al cerrar el menú se pierde lo escrito. POR QUÉ: el foco vuelve al botón aunque ya se abrió el pedido. CÓMO: respetá el foco de la nueva hoja al cerrar el panel de ui/reui/sidebar.tsx.",
  );
  await page.keyboard.press("Escape");
  await request.waitFor({ state: "hidden" });
});

it("muestra la ficha sin reservar espacio para una miniatura rota", async ({ onTestFinished }) => {
  const { context, page } = await openScreen(browser, VIEWPORTS[1]!, screenRoutes("scale"), app.url);
  onTestFinished(() => context.close());
  await page.route("**/thumb/*", (route) => route.fulfill({ status: 404 }));
  await page.goto(app.url + "/scale");
  await page.getByRole("button", { name: "Versión A", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  const broken = await page.evaluate(
    () =>
      Array.from(document.images).filter((image) => image.complete && !image.naturalWidth && image.offsetHeight).length,
  );
  assert.equal(
    broken,
    0,
    "ERROR: la miniatura de la grabación ocupa espacio aunque no se pudo cargar. POR QUÉ: se ve un recuadro roto y la lista de videos se aleja. CÓMO: revisá la imagen de source-block.tsx en /scale.",
  );
  const row = page.getByRole("button", { name: "Versión A", exact: true });
  const reachable = await inViewWithoutScrolling(row);
  assert.isTrue(
    reachable.inView && !reachable.coveredBy,
    "ERROR: la primera variante está fuera de alcance en el celular. POR QUÉ: la ficha breve y el armador vacío dejan el video debajo del botón fijo. CÓMO: revisá source-block.tsx y builder.tsx a 390 × 844.",
  );
  await row.click();
  const action = await inViewWithoutScrolling(page.getByRole("button", { name: "Generar con Faro", exact: true }));
  assert.isTrue(
    action.inView && !action.coveredBy,
    "ERROR: se abre la fila y la acción queda fuera de la vista. POR QUÉ: hay que buscar el botón aunque se acaba de elegir el video. CÓMO: en video-row.tsx mantené a la vista las acciones al desplegar.",
  );
  assert.deepEqual(
    await mainActionsInView(page),
    ["Generar con Faro"],
    "ERROR: se destacan a la vez la versión y el lote. POR QUÉ: es fácil pedir todos los videos sin querer. CÓMO: en source-block.tsx dejá la acción del lote en segundo plano al desplegar una versión pendiente.",
  );
});

it.for(VIEWPORTS)(
  "al armar una variante en $name se puede pedir sin tocar el lote",
  async (viewport, { onTestFinished }) => {
    const { context, page } = await openScreen(browser, viewport, screenRoutes("scale"), app.url);
    onTestFinished(() => context.close());
    await page.goto(app.url + "/scale");
    const sheet = page.getByRole("list", { name: /Piezas de Mate/ });
    await sheet.getByRole("button", { name: /^Gancho 1/ }).click();
    await sheet.getByRole("button", { name: /^Cierre 1/ }).click();
    const generate = page.getByRole("button", { name: "Generar con Faro", exact: true });
    // the row under it gets its summary a moment after the click and moves the button
    await expect
      .poll(
        async () => {
          const { bottom, viewportHeight, ...action } = await inViewWithoutScrolling(generate);
          return { ...action, spare: Math.min(0, viewportHeight - bottom) };
        },
        {
          message:
            "ERROR: no se puede tocar Generar con Faro sin desplazar la ficha. POR QUÉ: Generar todos tapa la acción de la variante. CÓMO: revisá el orden de builder.tsx y el alcance del botón de lote en source-block.tsx.",
          timeout: 10_000,
        },
      )
      .toMatchObject({ inView: true, coveredBy: null, spare: 0 });
    assert.deepEqual(
      await mainActionsInView(page),
      ["Generar con Faro"],
      "ERROR: hay más de una acción principal al armar una variante. POR QUÉ: Generar todos manda otro pedido. CÓMO: mantené la acción del lote como secundaria en source-block.tsx.",
    );
    await page.getByRole("button", { name: "Vaciar", exact: true }).click();
    assert.isTrue(
      (await inViewWithoutScrolling(page.getByRole("button", { name: /Generar todos/ }))).inView,
      "ERROR: al vaciar el armador desaparece el botón de lote. POR QUÉ: se pierde el atajo para generar el proyecto. CÓMO: conservá Generar todos en source-block.tsx.",
    );
  },
);

for (const when of ["antes", "después"]) {
  it(`sigue una entrega pedida en otra pantalla ${when} de detectar el borrado`, async ({ onTestFinished }) => {
    const routes = screenRoutes("scale");
    const queue = "GET /api/scale/mate/render";
    const job = {
      id: "r000000000b",
      fuente: "f1",
      nombre: "Mi combinación",
      piezas: ["H1", "CTA1"],
      creado: "2026-11-29T10:00:00Z",
    };
    const helper = "GET /api/scale-helper?board=mate";
    routes[helper] = { status: 200, body: { alive: false, queueVersion: "original" } };
    routes[queue] = {
      status: 200,
      body: { queueVersion: "original", trabajos: [{ ...job, estado: "revisar", vid: "a000000001" }] },
    };
    const { page, context, asked } = await openScreen(browser, DESKTOP, routes, app.url);
    onTestFinished(() => context.close());
    await page.clock.install();
    await page.goto(app.url + "/scale");
    const row = page.getByRole("listitem", { name: "Mi combinación" });
    const review = row.getByRole("link", { name: /Revisar/ }).first();
    await review.waitFor();

    routes["GET /api/videos"] = { status: 200, body: [] };
    if (when === "después") {
      const library = page.waitForResponse("**/api/videos");
      await page.clock.fastForward("01:02");
      await library;
      await row.getByText("Sin hacer").waitFor();
      await page.waitForLoadState("networkidle");
    }
    routes[helper] = { status: 200, body: { alive: false, queueVersion: "pedido" } };
    routes[queue] = {
      status: 200,
      body: { queueVersion: "pedido", trabajos: [{ ...job, estado: "renderizando", motor: "Claude" }] },
    };
    const refresh = page.waitForResponse("**/api/videos");
    await page.clock.fastForward("01:02");
    await refresh;
    await expect
      .poll(() => row.getByText("En proceso").isVisible(), {
        message:
          "ERROR: al borrar y regenerar desde el celular la compu ofrece generar otra vez. POR QUÉ: la cola conserva la entrega anterior. CÓMO: en scale-controller.tsx consultá la cola al perder una entrega de la biblioteca.",
      })
      .toBe(true);
    assert.deepEqual(
      asked.filter((request) => request === queue),
      [queue, queue],
      "ERROR: al desaparecer una entrega la cola no se actualizó una sola vez. POR QUÉ: releer no debe reiniciar el sondeo de pedidos terminados. CÓMO: revisá las transiciones en scale-controller.tsx.",
    );

    const replacement = { vid: "b000000003", title: "Mi combinación", created: "2026-12-08T10:00:00Z" };
    routes[helper] = { status: 200, body: { alive: false, queueVersion: "reemplazo" } };
    routes["GET /api/videos"] = { status: 200, body: [replacement] };
    routes[queue] = {
      status: 200,
      body: { queueVersion: "reemplazo", trabajos: [{ ...job, estado: "revisar", vid: replacement.vid }] },
    };
    const progress = page.waitForResponse("**/api/scale/mate/render");
    await page.clock.fastForward("00:10");
    await progress;
    await page.waitForLoadState("networkidle");
    assert.equal(
      await review.getAttribute("href"),
      "/v/" + replacement.vid,
      "ERROR: la fila no abre la entrega nueva. POR QUÉ: la anterior ya está en la papelera. CÓMO: en scale-controller.tsx actualizá la biblioteca cuando la cola entregue un video.",
    );
    assert.deepEqual(
      asked.filter((request) => request === queue),
      [queue, queue, queue],
      "ERROR: se vuelve a descargar una cola que ya se recibió. POR QUÉ: el indicador de la entrega anterior puede quedar en caché. CÓMO: en scale-controller.tsx compará la versión solo con un indicador actualizado.",
    );
  });
}

it("deja de consultar la cola cuando el único video entregado se borró", async ({ onTestFinished }) => {
  const queue = "GET /api/scale/mate/render";
  const delivered = {
    id: "r000000000a",
    estado: "revisar",
    fuente: "f1",
    codigo: "mate_a",
    vid: "b000000002",
    nombre: "Versión A",
    piezas: ["H1", "C1", "CTA1"],
    creado: "2026-11-29T10:00:00Z",
  };
  const routes = {
    ...screenRoutes("scale"),
    [queue]: { status: 200, body: { queueVersion: "sin-cambios", trabajos: [delivered] } },
    "GET /api/scale-helper?board=mate": { status: 200, body: { alive: false, queueVersion: "sin-cambios" } },
  };
  const { page, context, asked } = await openScreen(browser, DESKTOP, routes, app.url);
  onTestFinished(() => context.close());
  await page.clock.install();
  await page.goto(app.url + "/scale");
  await page.getByRole("listitem", { name: "Versión A" }).waitFor();
  await page.waitForLoadState("networkidle");
  assert.lengthOf(
    asked.filter((request) => request === "GET /api/scale-helper"),
    1,
    "ERROR: abrir el proyecto consulta dos veces el proceso automático. POR QUÉ: se puede pedir su estado y la versión de la cola juntos. CÓMO: en scale-controller.tsx esperá la biblioteca y los trabajos antes de consultar scale-helper.",
  );
  // The helper's heartbeat keeps running on the same interval and confirms a poll would have reached the server.
  const heartbeat = page.waitForResponse("**/api/scale-helper*");
  await page.clock.fastForward("00:30");
  await heartbeat;
  await page.waitForLoadState("networkidle");
  expect(
    asked.filter((request) => request === queue),
    "ERROR: la cola sigue consultándose con todos los pedidos terminados. POR QUÉ: un video en la papelera nunca vuelve por consultar la cola. CÓMO: en scale-controller.tsx limitá el sondeo a los pedidos activos.",
  ).toEqual([queue]);
});

it("conserva las métricas al girar el teléfono con Resultados abierto", async ({ onTestFinished }) => {
  const screen = MAIN_SCREENS.find((candidate) => candidate.routePath === "/v/$id")!;
  const { page, context } = await visit(screen, VIEWPORTS[1]!);
  onTestFinished(() => context.close());
  await page.getByRole("button", { name: "Resultados" }).click();
  const dialog = page.getByRole("dialog", { name: "Resultados" });
  const views = dialog.getByLabel("Reproducciones", { exact: true });
  await views.fill("730");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  expect(
    await views.inputValue(),
    "ERROR: Se perdió el borrador al girar. POR QUÉ: El formulario no se guardó todavía. CÓMO: Conservá el diálogo abierto al cambiar el ancho.",
  ).toBe("730");
});

it.for(["/preproduction", "/v/$id"])(
  "respeta los bordes del teléfono en %s y en el menú",
  async (routePath, { onTestFinished }) => {
    const screen = MAIN_SCREENS.find((candidate) => candidate.routePath === routePath)!;
    const { page, context } = await visit(screen, VIEWPORTS[1]!);
    onTestFinished(() => context.close());
    const devTools = await context.newCDPSession(page);
    const top = 47;
    const bottom = 34;
    await devTools.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom } });
    const toggle = page.getByRole("button", { name: "Abrir el menú" });
    const issue =
      "ERROR: Un borde de la pantalla tapa la navegación. POR QUÉ: La hora y la barra de inicio ocupan espacio real. CÓMO: Respetá el área segura de la cabecera y del menú.";
    expect((await toggle.boundingBox())!.y, `${issue}`).toBeGreaterThanOrEqual(top);
    await toggle.click();
    const menu = page.getByRole("navigation", { name: "Reloop" });
    await menu.waitFor();
    const edges = await menu.evaluate((element) => {
      const first = element.querySelector("a,button")!.getBoundingClientRect();
      const storage = element.querySelector("section")!.lastElementChild!.getBoundingClientRect();
      return { first: first.top, last: window.innerHeight - storage.bottom };
    });
    expect(edges.first, `${issue}`).toBeGreaterThanOrEqual(top);
    expect(edges.last, `${issue}`).toBeGreaterThanOrEqual(bottom);
  },
);

it("deja la ✕ de un panel lateral debajo de la barra de estado del iPhone", async ({ onTestFinished }) => {
  const statusBar = 47;
  const screen = MAIN_SCREENS.find((candidate) => candidate.routePath === "/v/$id")!;
  const { page, context } = await visit(screen, VIEWPORTS[1]!);
  onTestFinished(() => context.close());
  const devTools = await context.newCDPSession(page);
  await devTools.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: statusBar } });
  await page.getByRole("button", { name: "Resultados" }).click();
  const close = page.getByRole("dialog", { name: "Resultados" }).getByRole("button", { name: /Cerrar/ });
  await close.waitFor({ state: "visible" });
  expect(
    (await close.boundingBox())!.y,
    "ERROR: la ✕ queda debajo de la hora y la batería del iPhone. POR QUÉ: ahí no se puede tocar. CÓMO: sumá env(safe-area-inset-top) a la ✕ de Sheet (reloop/web/src/ui/dialog.tsx).",
  ).toBeGreaterThanOrEqual(statusBar);
});

it("la página del video sigue bajando hasta el cuadro para comentar cuando se arrastra sobre la lista", async ({
  onTestFinished,
}) => {
  const screen = MAIN_SCREENS.find((candidate) => candidate.routePath === "/v/$id")!;
  const { page, context } = await visit(screen, VIEWPORTS[1]!);
  onTestFinished(() => context.close());
  const list = page.getByRole("tabpanel", { name: /^Comentarios/ });
  await list.evaluate((pane) => window.scrollBy(0, pane.getBoundingClientRect().top - window.innerHeight + 90));
  const box = (await list.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 1000);
  await expect
    .poll(() => page.evaluate(() => window.scrollY), {
      message:
        "ERROR: arrastrar sobre los comentarios no mueve la página en el celu. POR QUÉ: el cuadro para comentar está más abajo y parece que no existe. CÓMO: en PanelTabs (reloop/web/src/app/routes/video/video-page.tsx) usá overscroll-contain solo desde lg.",
    })
    .toBeGreaterThan(before);
});

it.for(["rejected", "approved", "redo"])(
  "mantiene accesible el tema con pausas y estado %s en la barra angosta del reel",
  async (status, { onTestFinished }) => {
    const viewport = { name: "teléfono angosto", width: 320, height: 720 };
    const screen = MAIN_SCREENS.find((entry) => entry.routePath === "/v/$id")!;
    const vid = screen.url.split("/").at(-1)!;
    const { page, context } = await openScreen(
      browser,
      viewport,
      {
        [`GET /api/meta/${vid}`]: {
          status: 200,
          body: { vid, status, title: "Un video con pausas para revisar", hasPauses: true, comments: [], duration: 68 },
        },
        [`GET /api/pauses/${vid}`]: { status: 200, body: { sources: [], marks: [] } },
      },
      app.url,
    );
    onTestFinished(() => context.close());
    await page.goto(app.url + screen.url);
    await page.getByRole("tab", { name: /Pausas/ }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    const toggle = page.getByRole("button", { name: "Cambiar a modo claro", exact: true });
    const right = await toggle.evaluate((button) => button.getBoundingClientRect().right);
    const issue =
      "ERROR: La barra del reel desborda. POR QUÉ: El estado y las pausas dejan el botón de tema fuera de la pantalla. CÓMO: Reservá espacio para todas las acciones del video.";
    expect(right, `${issue}`).toBeLessThanOrEqual(viewport.width);
    const label = status === "rejected" ? "Rechazado" : status === "redo" ? "Hacer de nuevo" : "Aprobado";
    const current = page.getByRole("button", { name: new RegExp(label) }).first();
    await current.waitFor();
    expect(await current.isVisible(), `${issue}`).toBe(true);
    await toggle.click();
    await page.getByRole("button", { name: "Cambiar a modo oscuro", exact: true }).waitFor();
  },
);

const ownerVideoPath = MAIN_SCREENS.find((screen) => screen.routePath === "/v/$id")!.url;

const themePaths = [
  "/",
  "/memoria",
  "/ideas",
  "/series",
  "/stories",
  "/crear",
  "/preproduction#/all",
  "/biblioteca",
  ownerVideoPath,
];

it.for(themePaths)("mantiene el tema arriba a la derecha en %s a 320 px", async (path, { onTestFinished }) => {
  const viewport = { name: "teléfono angosto", width: 320, height: 720 };
  const { page, context } = await openScreen(
    browser,
    viewport,
    { ...screenRoutes("stories"), ...screenRoutes("production"), ...screenRoutes("scripts"), ...screenRoutes("video") },
    app.url,
  );
  onTestFinished(() => context.close());
  await page.goto(app.url + path);
  if (path === ownerVideoPath) {
    await page.getByRole("button", { name: "Más opciones", exact: true }).waitFor({ timeout: 5000 });
    const logo = page.getByRole("link", { name: "Biblioteca", exact: true }).locator("img");
    const logoFits = await logo.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const box = image.getBoundingClientRect();
      return box.width >= box.height * (image.naturalWidth / image.naturalHeight) - 1;
    });
    assert.isTrue(
      logoFits,
      "ERROR: el logo de la biblioteca se comprime. POR QUÉ: la barra de quien subió el video tiene más acciones. CÓMO: ajustá los espacios de la barra en teléfonos angostos.",
    );
  }
  const toggle = page.getByRole("button", { name: "Cambiar a modo claro", exact: true });
  await toggle.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const fits = await toggle.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const topBar = element.closest("header");
    return (
      bounds.top >= 0 &&
      bounds.bottom <= 66 &&
      bounds.right <= window.innerWidth &&
      bounds.right >= window.innerWidth - 24 &&
      !!topBar &&
      topBar.scrollWidth <= topBar.clientWidth
    );
  });
  assert.isTrue(
    fits,
    "ERROR: El tema no quedó al extremo derecho de la barra. POR QUÉ: En un teléfono chico puede perderse fuera de la pantalla o tapar otras acciones. CÓMO: Revisá los anchos de la cabecera y sus acciones a 320 px.",
  );
  await toggle.click();
  await page.getByRole("button", { name: "Cambiar a modo oscuro", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Cambiar a modo oscuro", exact: true }).waitFor();
});

it.for([{ width: 1440 }, { width: 320 }, { width: 390 }])(
  "muestra el principio de cada pestaña del guion a $width px",
  async ({ width }, { onTestFinished }) => {
    const id = "20261128-120000";
    const script = {
      id,
      titulo: "Preparar una clase",
      recursos: EMPTY_RESOURCES,
      ganchos: [{ dice: "Así preparo mis clases." }],
      partes: Array.from({ length: 30 }, (_, index) => ({ texto: `Parte ${index + 1} de la clase de hoy.` })),
      cierre: "¿Y vos?",
      pedido: { tipo: "comenta", palabra: "CLASE", que: "el material" },
      descripcion: "¿Cómo preparás una clase? 📚 #Docencia",
      editado: 1,
    };
    const routes = {
      ...screenRoutes("scripts"),
      [`GET /api/preproduction/scripts/${id}`]: { status: 200, body: script },
    };
    const { page, context } = await openScreen(browser, { name: "Guiones", width, height: 720 }, routes, app.url);
    onTestFinished(() => context.close());
    await page.goto(app.url + `/preproduction#/g/${id}`);
    if (width < 1280) await page.getByRole("button", { name: "Detalles del guion" }).click();
    const tabs = page.getByRole("tablist", { name: "Partes del guion" });
    await tabs.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const fits = await tabs
      .getByRole("tab")
      .evaluateAll((items) =>
        items.every(
          (item) =>
            item.getBoundingClientRect().top === items[0]!.getBoundingClientRect().top &&
            item.scrollWidth <= item.clientWidth + 1,
        ),
      );
    expect(
      fits,
      "ERROR: se cortó una pestaña o pasó a otra fila. POR QUÉ: las secciones deben entrar sin desplazar la fila. CÓMO: ajustá los nombres y el espacio entre pestañas al ancho disponible.",
    ).toBe(true);
    const initialTab = "Resumen";
    const scriptTab = tabs.getByRole("tab", { name: initialTab, exact: true });
    await scriptTab.focus();
    await page.keyboard.press("ArrowRight");
    await tabs.getByRole("tab", { name: "Descripción", selected: true }).waitFor();
    expect(
      await page.getByRole("tooltip").isVisible(),
      "ERROR: la ayuda tapa la descripción al abrirla con la flecha. POR QUÉ: la primera indicación debe quedar visible al cambiar de pestaña. CÓMO: reservá la ayuda flotante para las pestañas inactivas.",
    ).toBe(false);
    const underlinedTabs = () =>
      tabs.getByRole("tab").evaluateAll((items) =>
        items
          .filter((item) => {
            const line = getComputedStyle(item, "::after");
            return line.opacity === "1" && Number.parseFloat(line.height) > 0;
          })
          .map((item) => item.textContent?.trim()),
      );
    await expect
      .poll(underlinedTabs, {
        message:
          "ERROR: el subrayado no sigue a Descripción. POR QUÉ: la ayuda comparte el botón con la pestaña. CÓMO: conservá la marca de selección aunque cambie el estado de la ayuda.",
      })
      .toEqual(["Descripción"]);
    await page.keyboard.press("ArrowRight");
    await tabs.getByRole("tab", { name: /Para compartir/, selected: true }).waitFor();
    expect(
      await page.getByRole("tooltip").isVisible(),
      "ERROR: reapareció la ayuda de una pestaña anterior. POR QUÉ: distrae al recorrer el guion con flechas. CÓMO: mantené oculta la ayuda también mientras se cierra.",
    ).toBe(false);
    await page.keyboard.press("Home");
    await tabs.getByRole("tab", { name: initialTab, selected: true }).waitFor();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const tab = tabs.getByRole("tab", { name: "Descripción" });
    await tab.click();
    const panel = page.getByRole("tabpanel", { name: "Descripción" });
    await panel.waitFor();
    // When a short section replaces a long one, the browser can clamp the scroll between two measurements.
    const gap = await panel.evaluate(
      (section, tabBar) => section.getBoundingClientRect().top - tabBar.getBoundingClientRect().bottom,
      await tabs.elementHandle(),
    );
    expect(
      gap,
      "ERROR: se oculta el comienzo de la descripción. POR QUÉ: las pestañas quedan fijas al desplazarse. CÓMO: revisá selectSection en script-panels.tsx.",
    ).toBeGreaterThanOrEqual(-1);
  },
);

it("al reabrir el comentario durante el cierre recupera el foco y guarda con Ctrl+Enter sin mover el guion", async ({
  onTestFinished,
}) => {
  const issue =
    "ERROR: El comentario perdió el foco o desplazó el cierre. POR QUÉ: Debe poder retomarse y guardarse sin interrumpir la lectura. CÓMO: Revisá la reapertura del popover en PhraseReview.";
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  onTestFinished(() => page.close());
  const id = "20261226-193501";
  const url = app.url + "/api/preproduction/scripts/" + id;
  const created = await page.request.put(url, {
    data: {
      titulo: "Una frase",
      estado: "en revisión",
      ganchos: [{ dice: "El resultado." }],
      partes: [{ texto: "Una explicación." }],
      cierre: "El cierre.",
    },
  });
  expect(created.status(), `${issue}`).toBe(200);
  await page.goto(app.url + "/preproduction#/g/" + id);
  const open = page.getByRole("button", { name: "Comentar la línea 1", exact: true });
  const field = page.getByRole("textbox", { name: "Comentario sobre la línea 1", exact: true });
  const closing = page.getByRole("textbox", { name: "Cierre", exact: true });
  await open.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const position = await closing.evaluate((node) => node.getBoundingClientRect().top);
  await open.click();
  await field.fill("Falta la prueba.");
  expect(await closing.evaluate((node) => node.getBoundingClientRect().top), `${issue}`).toBe(position);
  await page.keyboard.press("Escape");
  await open.click();
  expect(await field.inputValue(), `${issue}`).toBe("Falta la prueba.");
  await expect.poll(() => field.evaluate((node) => node === document.activeElement), { message: issue }).toBe(true);
  await page.keyboard.press("Control+Enter");
  await expect
    .poll(async () => (await (await page.request.get(url)).json()).phraseReviews?.["body-1"]?.comment, {
      message: issue,
    })
    .toBe("Falta la prueba.");
});

it("reordena ganchos y cierres desde el texto, permite deshacer y conserva el orden al volver", async ({
  onTestFinished,
}) => {
  const issue =
    "ERROR: Se perdió el orden de los ganchos o cierres. POR QUÉ: El bloque completo debe mover la opción y conservar su contenido. CÓMO: Probá el arrastre, el menú y el guardado en ScriptEditor.";
  // tall enough for the last closing to be away from the edge: a drag that starts there scrolls the page
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  onTestFinished(() => page.close());
  const id = "20261226-201027";
  const url = app.url + "/api/preproduction/scripts/" + id;
  const created = await page.request.put(url, {
    data: {
      titulo: "Cambiar el comienzo",
      estado: "en revisión",
      ganchos: [{ dice: "Primera apertura" }],
      variantes: [{ dice: "Segunda apertura" }, { dice: "Tercera apertura", tomas: [{ plano: "medio" }] }],
      partes: [{ texto: "Contenido fijo" }],
      cierre: "Primera despedida",
      cierres_extra: ["Segunda despedida", "Tercera despedida"],
    },
  });
  expect(created.status(), `${issue}`).toBe(200);
  await page.goto(app.url + "/preproduction#/g/" + id);
  const first = page.getByRole("textbox", { name: "Gancho", exact: true });
  const hooks = page.getByRole("button", { name: "Otros 2 ganchos" });
  const closings = page.getByRole("button", { name: "Otros 2 cierres" });
  const second = page.getByRole("textbox", { name: "Gancho 2", exact: true });
  const third = page.getByRole("textbox", { name: "Gancho 3", exact: true });
  await hooks.click();
  await closings.click();
  await third.dragTo(page.getByText("Contenido fijo"));
  expect(await first.innerText(), `${issue}`).toBe("Primera apertura");
  let finishMove!: () => void;
  const pendingMove = new Promise<void>((resolve) => {
    finishMove = resolve;
  });
  await page.route(url, async (route) => {
    if (route.request().method() === "POST") await pendingMove;
    await route.continue();
  });
  try {
    await third.dragTo(first, { sourcePosition: { x: 9, y: 12 }, targetPosition: { x: 8, y: 2 } });
    await expect
      .poll(() => page.getByRole("button", { name: "Copiar guion" }).isDisabled(), { message: issue })
      .toBe(true);
  } finally {
    finishMove();
  }
  await expect.poll(() => first.innerText(), { message: issue }).toBe("Tercera apertura");
  expect(await second.innerText(), `${issue}`).toBe("Primera apertura");
  const undo = page.getByRole("button", { name: "Deshacer", exact: true });
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => first.innerText(), { message: issue }).toBe("Primera apertura");
  const restored = page.getByRole("button", { name: "Ordenar gancho 3" });
  await expect
    .poll(() => restored.evaluate((button) => button === document.activeElement), { message: issue })
    .toBe(true);
  await second.fill("Otra apertura");
  await page.keyboard.press("Enter");
  // nothing can be moved while that text is being saved
  await expect
    .poll(async () => (await (await page.request.get(url)).json()).variantes[0].dice, { message: issue })
    .toBe("Otra apertura");
  await expect
    .poll(() => page.getByRole("button", { name: "Copiar guion" }).isDisabled(), { message: issue })
    .toBe(false);
  await second.dragTo(first, { sourcePosition: { x: 10, y: 12 }, targetPosition: { x: 8, y: 2 } });
  await expect.poll(() => first.innerText(), { message: issue }).toBe("Otra apertura");
  const closing = page.getByRole("textbox", { name: "Cierre", exact: true });
  await page.getByText("Tercera despedida").dragTo(closing, { targetPosition: { x: 8, y: 2 } });
  await expect.poll(() => closing.innerText(), { message: issue }).toBe("Tercera despedida");
  const move = page.getByRole("button", { name: "Ordenar cierre 3" });
  await move.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Mover arriba" }).waitFor();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await (await page.request.get(url)).json()).cierres_extra, { message: issue })
    .toStrictEqual(["Segunda despedida", "Primera despedida"]);
  await page.reload();
  await first.waitFor();
  expect(await first.innerText(), `${issue}`).toBe("Otra apertura");
  expect(await closing.innerText(), `${issue}`).toBe("Tercera despedida");
  expect(await page.getByText("Contenido fijo").count(), `${issue}`).toBe(1);
});

it("los borradores de revisión siguen al gancho al reordenar opciones con idéntico texto", async ({
  onTestFinished,
}) => {
  const issue =
    "ERROR: El comentario se asoció a otra toma. POR QUÉ: Dos ganchos con el mismo texto pueden tener distintas indicaciones. CÓMO: Mové los borradores junto con los ganchos.";
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  onTestFinished(() => page.close());
  const id = "20261226-201028";
  const url = app.url + "/api/preproduction/scripts/" + id;
  const created = await page.request.put(url, {
    data: {
      titulo: "Mismo texto, otra cámara",
      estado: "en revisión",
      ganchos: [{ dice: "Mismo comienzo" }],
      variantes: [{ dice: "Mismo comienzo", angulo: "Perfil" }],
      partes: [{ texto: "Una explicación." }],
      cierre: "El final.",
    },
  });
  expect(created.status(), `${issue}`).toBe(200);
  await page.goto(app.url + "/preproduction#/g/" + id);
  await page.getByRole("button", { name: "Otro gancho", exact: true }).click();
  await page.getByRole("button", { name: "Comentar el gancho 2" }).click();
  await page.getByRole("textbox", { name: "Comentario sobre el gancho 2" }).fill("Mirar a la cámara del costado");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Ordenar gancho 2" }).click();
  await page.getByRole("menuitem", { name: "Mover arriba" }).click();
  await page.getByText("Gancho reordenado.").waitFor();
  await page.getByRole("button", { name: "Comentar el gancho", exact: true }).click();
  const comment = page.getByRole("textbox", { name: "Comentario sobre el gancho", exact: true });
  expect(await comment.inputValue(), `${issue}`).toBe("Mirar a la cámara del costado");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Comentar el gancho 2" }).click();
  expect(await page.getByRole("textbox", { name: "Comentario sobre el gancho 2" }).inputValue(), `${issue}`).toBe("");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Gancho extra", exact: true }).click();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    if (route.request().method() === "POST") await pending;
    await route.continue();
  });
  const saved = page.waitForResponse((response) => response.url() === url && response.request().method() === "POST");
  const draft = page.getByRole("textbox", { name: "Comentario sobre el gancho 3" });
  try {
    await page.getByRole("textbox", { name: "Gancho 3", exact: true }).fill("Una apertura nueva");
    await page.getByRole("button", { name: "Comentar el gancho 3" }).click();
    await draft.fill("Mientras se guarda");
  } finally {
    release();
  }
  await (await saved).finished();
  await expect.poll(() => page.getByText("Guardando…", { exact: true }).count(), { message: issue }).toBe(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Comentar el gancho 3" }).click();
  expect(await draft.inputValue(), `${issue}`).toBe("Mientras se guarda");
});

it("recupera los borradores al cambiar el orden desde otro dispositivo y al normalizar una placa", async ({
  onTestFinished,
}) => {
  const issue =
    "ERROR: El borrador cambió de frase. POR QUÉ: Una placa automática o el orden de otro dispositivo no cambian la toma. CÓMO: Verificá la identificación por texto, énfasis e indicaciones.";
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  onTestFinished(() => page.close());
  const id = "20261226-201052";
  const url = app.url + "/api/preproduction/scripts/" + id;
  const created = await page.request.put(url, {
    data: {
      titulo: "Orden entre dispositivos",
      estado: "en revisión",
      ganchos: [{ dice: "El primer comienzo" }],
      variantes: [{ dice: "Otro comienzo" }],
      partes: [{ texto: "Una explicación." }],
      cierre: "Mirá <em>esto</em>.",
      cierres_extra: ["<em>Mirá</em> esto."],
    },
  });
  expect(created.status(), `${issue}`).toBe(200);
  await page.goto(app.url + "/preproduction#/g/" + id);
  for (const name of ["gancho", "cierre"]) {
    await page.getByRole("button", { name: "Otro " + name, exact: true }).click();
    await page.getByRole("button", { name: "Comentar el " + name + " 2" }).click();
    await page.getByRole("textbox", { name: "Comentario sobre el " + name + " 2" }).fill("Mi comentario del " + name);
    await page.keyboard.press("Escape");
  }
  for (const group of ["hook", "closing"]) {
    const prior = await (await page.request.get(url)).json();
    const moved = await page.request.post(url, {
      data: { editado_base: prior.editado, moveOption: { group, from: 1, to: 0 } },
    });
    expect(moved.status(), `${issue}`).toBe(200);
  }
  const current = await (await page.request.get(url)).json();
  const updated = await page.request.put(url, { data: { ...current, editado_base: current.editado } });
  expect(updated.status(), `${issue}`).toBe(200);
  await page.reload();
  for (const name of ["gancho", "cierre"]) {
    await page.getByRole("button", { name: "Comentar el " + name, exact: true }).click();
    const comment = page.getByRole("textbox", { name: "Comentario sobre el " + name, exact: true });
    expect.soft(await comment.inputValue(), `${issue}`).toBe("Mi comentario del " + name);
    await page.keyboard.press("Escape");
  }
});

describe("Resumen del guion", () => {
  const issue =
    "ERROR: El resumen desplaza la lectura. POR QUÉ: Los tiempos deben quedar al lado del guion o plegados en una pantalla angosta. CÓMO: Revisá el panel de ScriptEditor.";
  async function openSummary(width: number, onTestFinished: TestContext["onTestFinished"]) {
    const id = "20261128-120000";
    const script = {
      id,
      titulo: "Preparar una clase",
      intencion: "educar",
      forma: "antes_despues",
      idea: "Mostrar el ejercicio. ".repeat(100),
      descripcion: "La introducción. ".repeat(112),
      recursos: EMPTY_RESOURCES,
      ganchos: [{ dice: "Así preparo mis clases." }],
      variantes: [{ dice: "Este es el resultado." }, { dice: "¿Cómo se hace?" }],
      partes: Array.from({ length: 30 }, (_, index) => ({ texto: `Parte ${index + 1} de la clase de hoy.` })),
      cierre: "¿Y vos?",
      editado: 1,
    };
    const routes = {
      ...screenRoutes("scripts"),
      [`GET /api/preproduction/scripts/${id}`]: { status: 200, body: script },
    };
    const { page, context } = await openScreen(browser, { name: "Guiones", width, height: 720 }, routes, app.url);
    onTestFinished(() => context.close());
    await page.goto(app.url + `/preproduction#/g/${id}`);
    const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
    await hook.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const summary = page.getByRole("complementary", { name: "Resumen del guion" });
    expect(await summary.isVisible(), `${issue}`).toBe(true);
    const times = summary.getByRole("table", { name: "Duración por versión" });
    const expand = summary.getByRole("button", { name: "Detalles del guion" });
    return { page, hook, summary, times, expand };
  }

  it("deja los detalles plegados y respeta el ancho del teléfono", async ({ onTestFinished }) => {
    const width = 320;
    const { page, summary, times, expand } = await openSummary(width, onTestFinished);

    expect(await times.isVisible(), `${issue}`).toBe(false);
    for (const label of ["Enseñar", "Antes y después", "Mostrar el ejercicio."]) {
      expect(await summary.getByText(label).filter({ visible: true }).count(), `${issue}`).toBe(1);
    }
    expect((await summary.boundingBox())!.height, `${issue}`).toBeLessThan(172);
    await expand.click();
    expect(await times.isVisible(), `${issue}`).toBe(true);
    expect(await summary.getByText("Mostrar el ejercicio.").filter({ visible: true }).count(), `${issue}`).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${issue}`).toBeLessThanOrEqual(width);
    await expand.click();
    expect(await times.isVisible(), `${issue}`).toBe(false);
  });

  it.for([390, 1440])(
    "abre cada pestaña por el comienzo a %i px sin mover el guion de escritorio",
    async (width, { onTestFinished }) => {
      const { page, summary, expand } = await openSummary(width, onTestFinished);
      if (width < 1280) await expand.click();
      await summary.evaluate((node) => {
        if (node.clientHeight < node.scrollHeight) node.scrollTo(0, 250);
        else window.scrollTo(0, node.getBoundingClientRect().top + 280);
      });
      const position = await page.evaluate(() => window.scrollY);
      const tabs = summary.getByRole("tablist");
      await summary.getByRole("tab", { name: "Descripción" }).click();
      const content = summary.getByRole("tabpanel");
      await content.waitFor();
      const tabBox = (await tabs.boundingBox())!;
      expect((await content.boundingBox())!.y, `${issue}`).toBeGreaterThanOrEqual(tabBox.y + tabBox.height - 1);
      expect(await page.evaluate(() => window.scrollY), `${issue}`).toBeLessThanOrEqual(position);
    },
  );

  it("mantiene los tiempos a la derecha y a la misma altura al desplazarse", async ({ onTestFinished }) => {
    const { page, hook, summary, times, expand } = await openSummary(1280, onTestFinished);

    expect(await expand.isVisible(), `${issue}`).toBe(false);
    expect(await times.isVisible(), `${issue}`).toBe(true);
    const line = (await hook.boundingBox())!;
    const position = (await summary.boundingBox())!;
    expect(position.x, `${issue}`).toBeGreaterThanOrEqual(line.x + line.width);
    await page.evaluate(() => window.scrollTo(0, 500));
    expect((await summary.boundingBox())!.y, `${issue}`).toBe(position.y);
    expect((await summary.boundingBox())!.y, `${issue}`).toBeGreaterThanOrEqual(
      (await page.getByRole("banner").boundingBox())!.height,
    );
  });
});

it.for([320, 1360])(
  "mantiene la misma altura de intención, formato y duración a %i px",
  async (width, { onTestFinished }) => {
    const { page, context } = await openScreen(
      browser,
      { name: "guiones", width, height: 844 },
      screenRoutes("scripts"),
      app.url,
    );
    onTestFinished(() => context.close());
    await page.goto(app.url + "/preproduction#/all");
    const duration = page.getByRole("button", { name: "Cuánto dura el video", exact: true });
    await duration.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const controls = [
      page.getByRole("button", { name: /^¿Para qué es\?/ }),
      page.getByRole("button", { name: /^Formato:/ }),
      duration,
    ];
    for (const mode of ["rango", "libre"]) {
      if (mode === "libre") {
        await duration.click();
        await page.getByRole("switch", { name: "Duración libre" }).click();
        await page.keyboard.press("Escape");
        await duration.filter({ hasText: "Libre" }).waitFor();
      }
      const heights = await Promise.all(
        controls.map((control) => control.evaluate((element) => element.getBoundingClientRect().height)),
      );
      expect(
        new Set(heights).size,
        `ERROR: los selectores de guiones miden ${heights.join(", ")} px en modo ${mode}. POR QUÉ: la duración debe alinearse con las opciones de la misma fila. CÓMO: usá el tamaño común de Button en LengthPicker y ChoiceMenu.`,
      ).toBe(1);
    }
  },
);

it.for([
  { path: "/preproduction#/all", width: 390 },
  { path: "/preproduction#/all", width: 330 },
])("mantiene juntos los dos extremos y la unidad en la lista de $path", async ({ path, width }, { onTestFinished }) => {
  const summary = {
    id: "20261221-100000",
    titulo: "Dos retratos junto a la ventana",
    intencion: "educar",
    forma: "comparacion",
    segundos: 60,
    palabras: 100,
    ganchos: 3,
  };
  const routes = {
    ...screenRoutes("scripts"),
    "GET /api/preproduction": { status: 200, body: { guiones: [summary], ritmo: { valor: 2 } } },
  };
  const { page, context } = await openScreen(browser, { name: "celular", width, height: 844 }, routes, app.url);
  onTestFinished(() => context.close());
  await page.goto(`${app.url}${path}`);
  const row = page.getByRole("button", { name: /Dos retratos junto a la ventana/ });
  await row.waitFor();
  const lines = await row.evaluate(async (button) => {
    await document.fonts.ready;
    const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const match = /50–70 s/.exec(node.textContent ?? "");
      if (!match) continue;
      const selection = document.createRange();
      selection.setStart(node, match.index);
      selection.setEnd(node, match.index + match[0].length);
      return new Set(Array.from(selection.getClientRects(), (rect) => rect.top)).size;
    }
    return 0;
  });
  expect(
    lines,
    `ERROR: el rango de ${path} ocupa ${lines} líneas a ${width} px. POR QUÉ: los dos extremos y la unidad se leen juntos. CÓMO: agrupá el rango sin impedir que el resto del resumen se acomode al ancho.`,
  ).toBe(1);
});

it.for([{ path: "/stories", fixture: "stories" }] as const)(
  "separa los filtros de historias a 320 px en $path",
  async ({ path, fixture }, { onTestFinished }) => {
    const { page, context } = await openScreen(
      browser,
      { name: "celular", width: 320, height: 720 },
      screenRoutes(fixture),
      app.url,
    );
    onTestFinished(() => context.close());
    await page.goto(app.url + path);
    const filters = page.getByRole("radiogroup", { name: "Qué historias ver" });
    await filters.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const fits = await filters
      .getByRole("radio")
      .evaluateAll((items) =>
        items.every(
          (item) => item.scrollWidth <= item.clientWidth + 1 && item.getBoundingClientRect().right <= window.innerWidth,
        ),
      );
    expect(
      fits,
      `ERROR: se superponen los filtros en ${path}. POR QUÉ: «Descartadas» invade la opción vecina. CÓMO: repartí el ancho según el texto en story-filters.tsx.`,
    ).toBe(true);
  },
);

describe.concurrent.each(MAIN_SCREENS)("pantalla $routePath", (screen) => {
  it.each(VIEWPORTS)("tiene una sola acción principal en $name", async (viewport) => {
    const { page, context } = await visit(screen, viewport);
    try {
      await screen.protagonist(page).first().waitFor();
      const actions = await mainActionsInView(page);
      assert.isAtMost(
        actions.length,
        1,
        `ERROR: en ${screen.routePath} hay ${actions.length} acciones principales a la vista en ${viewport.name}: ${actions.join(", ")}. ` +
          "POR QUÉ: si todo se destaca, no se ve qué hacer primero. " +
          'CÓMO: dejá el Button por defecto en una sola y pasá las demás a variant="outline" o "secondary".',
      );
    } finally {
      await context.close();
    }
  });
  it.each(VIEWPORTS)("muestra lo principal sin scroll en $name", async (viewport) => {
    const { page, context } = await visit(screen, viewport);
    try {
      const result = await inViewWithoutScrolling(screen.protagonist(page));
      assert.isTrue(
        result.inView,
        `ERROR: en ${screen.routePath} (${screen.url}) ${screen.protagonistIs} no está a la vista sin scroll en ${viewport.name} ` +
          `(empieza en y=${result.top}, la ventana mide ${result.viewportHeight}` +
          `${result.coveredBy ? `, lo tapa ${result.coveredBy}` : ""}). ` +
          "POR QUÉ: la regla «Lo principal primero» pide que lo que la persona viene a ver o hacer aparezca apenas entra, " +
          "sin buscar ni bajar. CÓMO: subí al protagonista (pasá lo secundario a un panel, una hoja, un plegable o un menú «⋯» " +
          `en el componente de la pantalla) o, si el protagonista de la pantalla es otro, corregilo en ${REGISTRY_FILE}.`,
      );
    } finally {
      await context.close();
    }
  });

  it.each(VIEWPORTS)("la tarea más frecuente no pasa de su máximo de clics en $name", async (viewport) => {
    const { page, context, asked } = await visit(screen, viewport);
    try {
      await inViewWithoutScrolling(screen.protagonist(page)); // the page is drawn
      const before = await clicksOn(page);
      await screen.frequentTask.run(page, asked);
      const clicks = (await clicksOn(page)) - before;
      assert.isAtMost(
        clicks,
        screen.frequentTask.maxClicks,
        `ERROR: en ${screen.routePath}, «${screen.frequentTask.description}» llevó ${clicks} clics en ${viewport.name} y el máximo es ${screen.frequentTask.maxClicks}. ` +
          "POR QUÉ: la regla «Lo principal primero» pide que la tarea que se repite en cada visita salga con pocos clics, y un cambio no puede encarecerla. " +
          `CÓMO: dejá la tarea a un clic de la pantalla (lo frecuente visible, lo ocasional en un menú «⋯»); si el flujo cambió a propósito y baja los clics, actualizá maxClicks en ${REGISTRY_FILE}.`,
      );
    } finally {
      await context.close();
    }
  });

  it("todo botón o link de solo ícono tiene nombre accesible y tooltip", async () => {
    const { page, context } = await visit(screen, DESKTOP);
    try {
      await inViewWithoutScrolling(screen.protagonist(page));
      const problems = await iconButtonProblems(page, screen);
      assert.deepEqual(problems, [], iconButtonMessage(screen, "con la pantalla sola", problems));
    } finally {
      await context.close();
    }
  });

  it.each(screen.openedSurfaces ?? [])(
    "los botones de solo ícono de $description tienen nombre accesible y tooltip",
    async (surface) => {
      const { page, context } = await visit(screen, DESKTOP);
      try {
        await inViewWithoutScrolling(screen.protagonist(page));
        await surface.open(page);
        const problems = await iconButtonProblems(page, screen);
        assert.deepEqual(problems, [], iconButtonMessage(screen, `con ${surface.description} abierto`, problems));
      } finally {
        await context.close();
      }
    },
  );
});

describe.concurrent.each(MAIN_SCREENS.filter((screen) => screen.foldedFields))(
  "pantalla $routePath con plegables",
  (screen) => {
    it("lo que se escribe en un plegable no se pierde al esconderlo", async () => {
      const { page, context, asked } = await visit(screen, DESKTOP);
      try {
        await inViewWithoutScrolling(screen.protagonist(page));
        const { written, found } = await screen.foldedFields!.run(page, asked);
        assert.equal(
          found,
          written,
          `ERROR: en ${screen.routePath}, ${screen.foldedFields!.description}: se escribió «${written}» y al plegar y abrir el campo quedó con «${found}». ` +
            "POR QUÉ: lo que la persona escribió y después escondió se perdió: esconder no es perder. " +
            "CÓMO: guardá el campo al perder el foco o al plegar (y dejalo montado si la página lo lee del DOM); mirá reloop/web/src/ui/collapsible.tsx.",
        );
      } finally {
        await context.close();
      }
    });
  },
);
