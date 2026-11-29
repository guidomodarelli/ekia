import { existsSync, readFileSync, statSync } from "node:fs";
import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { TITLE_SUFFIX, matchAppRoute, readAppRoutes, type AppRoute } from "./app-routes.ts";
import { DEV_HOST, FELIA_PORT, pickDevPort } from "./dev-port.ts";

/** `feliaDevServer` options. */
export interface FeliaDevServerOptions {
  /** The sources folder: `felia/web`. */
  webDir: string;
  /** The running Felia (`http://127.0.0.1:8795`, see `runningFeliaUrl`). */
  upstream: string;
}

/** The route that tells whether Felia is on (the same `felia.py` and the sandbox ask). */
const FELIA_HEALTH_ROUTE = "/api/me";
const FELIA_HEALTH_TIMEOUT_MS = 3000;

/**
 * The running Felia, with `tools/felia.py`'s rule: `FELIA_URL`, else 127.0.0.1 on `FELIA_PORT` (8795 by default).
 *
 * @param environment the process environment.
 * @returns Felia's base URL, without a trailing slash.
 */
export function runningFeliaUrl(environment: NodeJS.ProcessEnv): string {
  const url = environment.FELIA_URL || `http://${DEV_HOST}:${environment.FELIA_PORT || FELIA_PORT}`;
  return url.replace(/\/+$/, "");
}

/** What the person reads when Felia is off: what is off and how to turn it on. */
function feliaOffMessage(origin: string): string {
  return `Felia está apagada (${origin}): prendela con python tools/felia.py start`;
}

/**
 * Fails when the running Felia does not answer: without it the app has no API, and the dev server never starts
 * another one.
 */
async function requireRunningFelia(upstream: URL): Promise<void> {
  try {
    await fetch(new URL(FELIA_HEALTH_ROUTE, upstream), { signal: AbortSignal.timeout(FELIA_HEALTH_TIMEOUT_MS) });
  } catch (fetchError) {
    throw new Error(
      `felia:dev-server: ${feliaOffMessage(upstream.origin)}. El servidor de desarrollo le pasa la API a esa ` +
        "Felia y no prende otra.",
      { cause: fetchError },
    );
  }
}

/** The app's shell, at the root of `web/`. */
const APP_SHELL_FILE = "felia-app.html";
/** What the server (`_worker.js`) replaces with each route's `<title>` and `<meta>`; here, with the title. */
const HEAD_REGION = /<!--felia:head-->[\s\S]*?<!--\/felia:head-->/;
/** Same rule as `_worker.js`: Felia only answers on this computer (no DNS rebinding through the dev server). */
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
/** The public file Vite must never serve: Felia's server source code. */
const SERVER_SOURCE = "/_worker.js";
const VITE_PREFIXES = ["/@", "/src/", "/node_modules/", "/__"];
const SAFE_METHODS = new Set(["GET", "HEAD"]);

function escapeHtml(text: string): string {
  return text.replace(/[<>&"]/g, (character) => `&#${character.charCodeAt(0)};`);
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

/** Vite answers its own modules (`/src/...`, `/@vite/client`, `/node_modules/...`) and the files of `web/public`. */
function isViteOwned(pathname: string, webDir: string): boolean {
  if (VITE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  if (pathname === SERVER_SOURCE || pathname === "/") return false;
  const publicDir = path.resolve(webDir, "public");
  let file: string;
  try {
    file = path.resolve(publicDir, `.${decodeURIComponent(pathname)}`);
  } catch {
    return false; // a malformed escape: not a public file, Felia answers it
  }
  return file.startsWith(publicDir + path.sep) && existsSync(file) && statSync(file).isFile();
}

/** The local script Felia injects right after `<head>` (`localJs` in `_worker.js`): read from its library page. */
const FELIA_LOCAL_SCRIPT = /^<!doctype html><html[^>]*><head>(<script>window\.FELIA_LOCAL=1;[\s\S]*?<\/script>)/i;

/**
 * The same local script the running Felia gives its pages (session `local`, owner's name), so the app and «Claude
 * atento» run in dev as in Felia. Read from Felia every time: the server stays its only author.
 *
 * @param upstream the running Felia.
 * @returns the `<script>`, or "" when Felia is off or not local (the app then shows the API errors).
 */
async function feliaLocalScript(upstream: URL): Promise<string> {
  try {
    const page = await (await fetch(new URL("/", upstream))).text();
    const script = FELIA_LOCAL_SCRIPT.exec(page)?.[1];
    if (!script) console.warn(`felia:dev-server: ${upstream.origin}/ no trae el script local de Felia (localJs)`);
    return script ?? "";
  } catch (fetchError) {
    console.warn(`felia:dev-server: no pude leer el script local de ${upstream.origin}/`, fetchError);
    return "";
  }
}

async function serveAppShell(
  server: ViteDevServer,
  webDir: string,
  route: AppRoute,
  url: string,
  upstream: URL,
  response: ServerResponse,
) {
  const shellPath = path.join(webDir, APP_SHELL_FILE);
  const shell = readFileSync(shellPath, "utf8");
  if (!HEAD_REGION.test(shell)) {
    throw new Error(`felia:dev-server: ${shellPath} no tiene las marcas <!--felia:head--> … <!--/felia:head-->`);
  }
  const localScript = await feliaLocalScript(upstream);
  const html = shell.replace(HEAD_REGION, () => `<title>${escapeHtml(route.title + TITLE_SUFFIX)}</title>`);
  // after Vite's transform, so nothing goes before it: comun.js reads it while the page is read, as in Felia
  const transformed = (await server.transformIndexHtml(url, html)).replace("<head>", () => `<head>${localScript}`);
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  response.end(transformed);
}

/**
 * Forwards the request to the running Felia as it is, with Felia's host (and origin, for the app's own writes) so
 * Felia's checks see a page of its own.
 */
function proxyToFelia(request: IncomingMessage, response: ServerResponse, upstream: URL): void {
  const headers = { ...request.headers, host: upstream.host };
  if (request.headers.origin) headers.origin = upstream.origin;
  const forwarded = httpRequest(
    { hostname: upstream.hostname, port: upstream.port, method: request.method, path: request.url, headers },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    },
  );
  forwarded.on("error", (proxyError) => {
    const message = feliaOffMessage(upstream.origin);
    console.error(`felia:dev-server: ${request.method} ${request.url} → ${upstream.origin} falló`, proxyError);
    if (response.headersSent) {
      response.destroy(proxyError);
    } else if ((request.url ?? "").startsWith("/api/")) {
      sendJson(response, 502, { error: message });
    } else {
      response.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      response.end(message);
    }
  });
  request.pipe(forwarded);
}

/**
 * The dev server of `bun run dev` (and `felia.py dev`): Vite with HMR for the Solid app, in front of the running Felia.
 *
 * - It starts only when that Felia answers, and on a port of its own (`pickDevPort`): never 8795 or 8796.
 * - A route of `web/public/app-routes.json`: the app's shell (`felia-app.html`) with that route's title, through
 *   Vite (HMR client and the TypeScript of `web/src/app` compiled on the fly).
 * - Vite's modules and the files of `web/public` (except `_worker.js`): Vite.
 * - Everything else (`/api/*`, `/raw/*`, `/cam/*`, `/thumb/*`, `/v/<id>`, the old pages, `/comun.js`, the 404): the
 *   running Felia, as is. No other wrangler starts.
 *
 * Writes (`POST`, `PUT`, `PATCH`, `DELETE`) keep Felia's rule: only from a page of this same server, never from another
 * site.
 *
 * @param options the sources and the running Felia.
 * @returns the Vite plugin, active only in `vite` (serve).
 */
export function feliaDevServer({ webDir, upstream }: FeliaDevServerOptions): Plugin {
  const upstreamUrl = new URL(upstream);
  return {
    name: "felia:dev-server",
    apply: (_config, { command, isPreview }) => command === "serve" && !isPreview,
    async config(config) {
      await requireRunningFelia(upstreamUrl);
      return {
        server: {
          host: config.server?.host ?? DEV_HOST,
          port: await pickDevPort(config.server?.port),
          strictPort: true,
        },
      };
    },
    configureServer(server) {
      server.httpServer?.once("listening", () => {
        server.config.logger.info(
          `  Felia: la API, los videos y las páginas viejas van a la Felia de ${upstreamUrl.origin}. Ctrl+C lo apaga.`,
        );
      });
      server.middlewares.use((request, response, next) => {
        const host = request.headers.host ?? "";
        if (!LOCAL_HOST.test(host)) {
          response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
          response.end("Felia solo funciona en esta compu.");
          return;
        }
        const method = request.method ?? "GET";
        const origin = request.headers.origin;
        if (origin && origin !== `http://${host}` && !SAFE_METHODS.has(method)) {
          sendJson(response, 403, { error: "origen no permitido" });
          return;
        }
        const pathname = new URL(request.url ?? "/", "http://dev.invalid").pathname;
        if (isViteOwned(pathname, webDir)) {
          next();
          return;
        }
        const route = SAFE_METHODS.has(method) ? matchAppRoute(readAppRoutes(webDir), pathname) : null;
        if (route) {
          serveAppShell(server, webDir, route, request.url ?? pathname, upstreamUrl, response).catch(next);
          return;
        }
        proxyToFelia(request, response, upstreamUrl);
      });
    },
  };
}
