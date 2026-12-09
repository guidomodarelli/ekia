/**
 * What the layout checks need to measure a screen for real: Reloop's own dev server (the app compiled by Vite, served
 * on the routes of `app-routes.json` like Reloop serves it) and Chromium, driven with Playwright. jsdom has no layout,
 * so «está a la vista», el scroll y el tooltip de un botón solo se miden acá.
 *
 * The API is answered in the browser (`page.route`) from the fixtures of each screen (`main-screens.ts`): the server
 * under the page only serves the HTML and the scripts, and its store is a temporary folder, never `reloop/data`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { createServer, type ViteDevServer } from "vite";
import type { FakeAnswer, FakeRequest, FakeRoutes } from "../app/fake-reloop.ts";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A running dev server and its store. */
export interface DevApp {
  url: string;
  stop: () => Promise<void>;
}

/** A free port of 127.0.0.1 (the usual dev port may belong to the person's own `bun run dev`). */
async function freePort(): Promise<number> {
  const probe = createTcpServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/**
 * Starts the dev server as `bun run dev` does, with a temporary store (`RELOOP_DEV_DATA_DIR`).
 *
 * @returns its URL and how to stop it.
 */
export async function startDevApp(): Promise<DevApp> {
  const dataDir = mkdtempSync(path.join(tmpdir(), "reloop-layout-"));
  const previous = process.env.RELOOP_DEV_DATA_DIR;
  process.env.RELOOP_DEV_DATA_DIR = dataDir;
  let vite: ViteDevServer;
  try {
    vite = await createServer({
      configFile: path.join(RELOOP_DIR, "vite.config.ts"),
      logLevel: "silent",
      // its own dependency cache, not `node_modules/.vite`: another dev server of the suite (reloop-dev-server.test.ts)
      // runs at the same time, and two servers preparing the same cache clobber each other's dependency versions, so the
      // page asks for scripts the server answers with «504 Outdated Optimize Dep» and never draws
      cacheDir: path.join(dataDir, "vite-cache"),
      server: { port: await freePort(), open: false },
    });
    await vite.listen();
  } finally {
    if (previous === undefined) delete process.env.RELOOP_DEV_DATA_DIR;
    else process.env.RELOOP_DEV_DATA_DIR = previous;
  }
  const address = vite.httpServer?.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    stop: async () => {
      await vite.close();
      // Vite may still be writing its dependency cache (inside this folder) when it closes: ENOTEMPTY until it stops
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

/**
 * Opens Chromium.
 *
 * @returns the browser.
 * @throws with what to do when Playwright has no Chromium installed.
 */
export async function launchChromium(): Promise<Browser> {
  try {
    return await chromium.launch();
  } catch (launchError) {
    throw new Error(
      "ERROR: no se pudo abrir Chromium para medir las pantallas. POR QUÉ: sin un navegador real no hay layout y el " +
        "chequeo de «lo principal primero» no puede comprobar nada. CÓMO: instalalo una vez con " +
        "`cd reloop && bunx playwright-core install chromium` (con el Bun del kit).",
      { cause: launchError },
    );
  }
}

/** A viewport the screens are measured at. */
export interface ViewportSize {
  name: string;
  width: number;
  height: number;
}

/** The desktop and the phone of the rule «Lo principal primero». */
export const VIEWPORTS: readonly ViewportSize[] = [
  { name: "escritorio 1440x900", width: 1440, height: 900 },
  { name: "celular 390x844", width: 390, height: 844 },
];

async function answerOf(routes: FakeRoutes, request: FakeRequest): Promise<FakeAnswer> {
  const route =
    routes[`${request.method} ${request.path}`] ?? routes[`${request.method} ${request.path.split("?")[0]}`];
  const answer = await (typeof route === "function" ? route(request) : route);
  return answer ?? { status: 404, body: { error: "no existe" } };
}

/**
 * A page of a new context at `viewport` whose `/api/*` calls are answered by `routes` (anything else, a 404 like
 * Reloop's).
 *
 * @param appUrl the dev server, for the app shell of `/v/<id>`.
 * @returns the page, the paths it asked for and how to close its context.
 */
export async function openScreen(
  browser: Browser,
  viewport: ViewportSize,
  routes: FakeRoutes,
  appUrl: string,
): Promise<{ page: Page; context: BrowserContext; asked: string[] }> {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.width < 600,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  // the clicks a person would make: only the browser's own (trusted) ones, never a script's `element.click()`
  await context.addInitScript(() => {
    // a person who already uses Reloop: the first-time tips (a dialog over the video page) were seen
    for (const tip of ["tip_tools_seen", "tip_claude_seen", "tip_dictation_seen"]) localStorage.setItem(tip, "1");
    (window as unknown as { layoutCheckClicks: number }).layoutCheckClicks = 0;
    document.addEventListener(
      "click",
      (event) => {
        if (event.isTrusted) (window as unknown as { layoutCheckClicks: number }).layoutCheckClicks++;
      },
      true,
    );
  });
  const page = await context.newPage();
  const asked: string[] = [];
  // `/v/<id>` is served by Reloop only when the video is in its store (`server/routes/pages.ts`), and this server has
  // none: the same app shell comes from a route the server always serves, and the page reads the video from the API.
  await page.route(
    (url) => url.pathname.startsWith("/v/"),
    async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      await route.fulfill({ response: await route.fetch({ url: `${appUrl}/prueba-app` }) });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      const body = route.request().postData() ?? undefined;
      const request: FakeRequest = {
        method,
        path: url.pathname + url.search,
        authorization: undefined,
        ...(body ? { body, json: safeJson(body) } : {}),
      };
      asked.push(`${method} ${url.pathname}`);
      const answer = await answerOf(routes, request);
      await route.fulfill({
        status: answer.status,
        ...(answer.headers ? { headers: answer.headers } : {}),
        contentType: typeof answer.body === "string" ? "text/plain" : "application/json",
        body: typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body),
      });
    },
  );
  return { page, context, asked };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** How many clicks the person made on `page` since it opened. */
export const clicksOn = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { layoutCheckClicks: number }).layoutCheckClicks);
