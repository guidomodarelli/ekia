/**
 * What the layout checks need to measure a screen for real: Reloop as `bun run build` leaves it, served by its own server
 * on the routes of `app-routes.json`, and Chromium, driven with Playwright. jsdom has no layout, so «está a la vista»,
 * el scroll y el tooltip de un botón solo se miden acá.
 *
 * The compiled app, never the dev server: `vite dev` hands each source module on its own, and a new context has no
 * cache, so every visit downloaded hundreds of files.
 *
 * The API is answered in the browser (`page.route`) from the fixtures of each screen (`main-screens.ts`): the server
 * under the page only serves the HTML and the scripts, and its store is a temporary folder, never `reloop/data`.
 */
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer as createTcpServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import type { FakeAnswer, FakeRequest, FakeRoutes } from "../app/fake-reloop.ts";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const VITE_CONFIG = path.join(RELOOP_DIR, "vite.config.ts");
const VITE_COMMAND = path.join(RELOOP_DIR, "node_modules", "vite", "bin", "vite.js");

/** A running Reloop and its store. */
export interface TestApp {
  url: string;
  /** Turns the server off and on over the same store, at the same URL. */
  restart: () => Promise<void>;
  stop: () => Promise<void>;
}

/** A free port of 127.0.0.1 (the usual ones may belong to the person's own servers). */
async function freePort(): Promise<number> {
  const probe = createTcpServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Compiles a copy of the sources into `folder`, apart from `reloop/dist` and `web/.wrangler`. */
async function buildCopy(folder: string): Promise<{ RELOOP_WEB_DIR: string; RELOOP_OUT_DIR: string }> {
  const folders = { RELOOP_WEB_DIR: path.join(folder, "web"), RELOOP_OUT_DIR: path.join(folder, "dist") };
  cpSync(path.join(RELOOP_DIR, "web"), folders.RELOOP_WEB_DIR, {
    recursive: true,
    filter: (source) => path.basename(source) !== ".wrangler",
  });
  cpSync(path.join(RELOOP_DIR, "wrangler.toml"), path.join(folder, "wrangler.toml"));
  // a process of its own: Vitest's NODE_ENV would compile the development React
  await promisify(execFile)(process.execPath, [VITE_COMMAND, "build", "--config", VITE_CONFIG], {
    cwd: RELOOP_DIR,
    env: { ...process.env, ...folders, NODE_ENV: "production" },
  });
  return folders;
}

/**
 * Compiles Reloop and serves it (`vite preview`), with a temporary store (`RELOOP_DEV_DATA_DIR`).
 *
 * @returns its URL and how to stop it.
 */
export async function startApp(): Promise<TestApp> {
  const folder = mkdtempSync(path.join(tmpdir(), "reloop-layout-"));
  const removeFolder = () => rmSync(folder, { recursive: true, force: true });
  let server: PreviewServer;
  let settings: Record<string, string>;
  const serve = async (port: number): Promise<PreviewServer> => {
    const previous = Object.keys(settings).map((name) => [name, process.env[name]] as const);
    Object.assign(process.env, settings);
    try {
      return await preview({
        configFile: VITE_CONFIG,
        logLevel: "silent",
        preview: { host: "127.0.0.1", port, strictPort: true, open: false },
      });
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  };
  try {
    settings = { ...(await buildCopy(folder)), RELOOP_DEV_DATA_DIR: path.join(folder, "data") };
    server = await serve(await freePort());
  } catch (startError) {
    removeFolder();
    throw new Error(
      "ERROR: no se pudo compilar o prender Reloop para medir las pantallas. POR QUÉ: sin la app no hay nada que " +
        "medir. CÓMO: corré `cd reloop && bun run build` y corregí lo que diga.",
      { cause: startError },
    );
  }
  const { port } = server.httpServer.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    restart: async () => {
      await server.close();
      server = await serve(port);
    },
    stop: async () => {
      await server.close();
      removeFolder();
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
 * @param appUrl the running app, for the app shell of `/v/<id>`.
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
