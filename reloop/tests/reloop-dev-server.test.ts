// @vitest-environment node
/**
 * `bun run dev`'s server (also behind `reloop.py dev`): the real Vite dev server with reloop/vite.config.ts, which runs
 * Reloop's server in the same process (`@cloudflare/vite-plugin`) with a store of its own. It serves the app with HMR,
 * answers the API itself, reloads a server route when it is saved, keeps Reloop's rules (only this computer, writes only
 * from its own pages) and never takes the running Reloop's ports.
 *
 * It runs on a copy of `web/` and `wrangler.toml` in a temporary folder (`RELOOP_WEB_DIR`), so a test can edit a route,
 * and with its store in another temporary folder (`RELOOP_DEV_DATA_DIR`): never `reloop/web`, `reloop/dev-data` nor `reloop/data`.
 */
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { closeViteDevServer } from "./vite-dev-server-close.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_DEV_PORT, PROTECTED_PORTS } from "../vite-plugins/dev-port.ts";
import { launchChromium } from "./layout/real-browser.ts";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const RELOAD_TIMEOUT_MS = 30_000;

interface DevCopy {
  folder: string;
  webDir: string;
  dataDir: string;
}

/** A copy of Reloop's sources and config, and an empty store, in a temporary folder. */
function devCopy(): DevCopy {
  const folder = mkdtempSync(path.join(tmpdir(), "reloop-dev-server-"));
  const webDir = path.join(folder, "web");
  cpSync(path.join(RELOOP_DIR, "web"), webDir, {
    recursive: true,
    filter: (source) => !source.includes(`${path.sep}.wrangler`),
  });
  copyFileSync(path.join(RELOOP_DIR, "wrangler.toml"), path.join(folder, "wrangler.toml"));
  return { folder, webDir, dataDir: path.join(folder, "dev-data") };
}

/** Starts the dev server as `bun run dev` does (no port given unless `port` says one), on `copy`. */
async function startDevServer(
  copy: DevCopy,
  port?: number,
): Promise<{ vite: ViteDevServer; url: string; port: number }> {
  const previous = { web: process.env.RELOOP_WEB_DIR, data: process.env.RELOOP_DEV_DATA_DIR };
  process.env.RELOOP_WEB_DIR = copy.webDir;
  process.env.RELOOP_DEV_DATA_DIR = copy.dataDir;
  try {
    const vite = await createServer({
      configFile: path.join(RELOOP_DIR, "vite.config.ts"),
      logLevel: "silent",
      // its own dependency cache: servers of other tests running at the same time (the layout checks) would rewrite the shared one
      cacheDir: path.join(copy.folder, "vite-cache"),
      server: { ...(port === undefined ? {} : { port }), open: false },
    });
    await vite.listen();
    const address = vite.httpServer?.address() as AddressInfo;
    return { vite, url: `http://127.0.0.1:${address.port}`, port: address.port };
  } finally {
    for (const [name, value] of [
      ["RELOOP_WEB_DIR", previous.web],
      ["RELOOP_DEV_DATA_DIR", previous.data],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** Keeps `port` busy on 127.0.0.1 (or leaves it as it is, when another program already has it). */
async function occupy(port: number): Promise<Server> {
  const server = createHttpServer();
  await new Promise<void>((resolve) => {
    server.once("error", () => resolve());
    server.listen(port, "127.0.0.1", resolve);
  });
  return server;
}

/** A login with no user: the dev server answers its 401 (the message the reload test edits). */
const logIn = (url: string) => fetch(`${url}/api/login`, { method: "POST", headers: { origin: url }, body: "{}" });

describe("dev server", () => {
  const copy = devCopy();
  let dev: { vite: ViteDevServer; url: string };

  beforeAll(async () => {
    dev = await startDevServer(copy);
  }, 90_000);

  afterAll(async () => {
    if (dev) await closeViteDevServer(dev.vite);
    rmSync(copy.folder, { recursive: true, force: true });
  });

  it("serves the app on a listed route, with that route's title, the local script and Vite's live reload", async () => {
    const response = await fetch(`${dev.url}/prueba-app`, { headers: { accept: "text/html" } });
    const page = await response.text();

    expect(response.status).toBe(200);
    expect(page).toContain("<title>Prueba de la app | Reloop</title>");
    expect(page).toContain("/@vite/client");
    expect(page).toContain('src="/src/app/main.tsx"');
    expect(page).not.toContain("<!--reloop:head-->");
    expect(page).toMatch(/^<!doctype html><html lang="es"><head><script>window\.RELOOP_LOCAL=1;/);
  });

  it("mantiene abierto el guion y sus diálogos al recargar el proveedor en desarrollo", async ({ onTestFinished }) => {
    const issue =
      "ERROR: La recarga dejó al guion sin sus diálogos. POR QUÉ: El editor y el proveedor necesitan compartir contexto. CÓMO: Aislá el contexto de los componentes que actualiza Vite.";
    const browser = await launchChromium();
    onTestFinished(() => browser.close());
    const page = await browser.newPage();
    const id = "20261226-231830";
    const saved = await page.request.put(`${dev.url}/api/preproduction/scripts/${id}`, {
      data: {
        titulo: "Prueba de recarga",
        ganchos: [{ dice: "Primer gancho" }],
        partes: [{ texto: "Una línea" }],
        cierre: "Probalo",
      },
    });
    expect(saved.status(), `${issue}`).toBe(200);
    const invalidations: string[] = [];
    page.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => {
        if (typeof payload === "string" && payload.includes("vite:invalidate")) invalidations.push(payload);
      }),
    );
    await page.goto(dev.url + "/preproduction#/g/" + id);
    const hook = page.getByRole("textbox", { name: "Gancho", exact: true });
    await hook.waitFor();
    const mounted = await hook.elementHandle();
    const provider = path.join(copy.webDir, "src/app/components/project-dialogs.tsx");
    const refreshed = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/project-dialogs.tsx"),
    );
    writeFileSync(provider, readFileSync(provider, "utf8") + "\n");
    await (await refreshed).finished();
    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("menuitem", { name: "Crear variantes" }).click();
    await page.getByRole("dialog").waitFor();
    expect(await mounted?.evaluate((line) => line.isConnected), `${issue}`).toBe(true);
    expect(invalidations, `${issue}`).toStrictEqual([]);
  }, 90_000);

  it("serves the classic scripts compiled from their TypeScript", async () => {
    const response = await fetch(`${dev.url}/comun.js`);
    const script = await response.text();

    expect([response.status, response.headers.get("content-type")]).toEqual([200, "text/javascript; charset=utf-8"]);
    expect(script).not.toMatch(/^\s*(import|export)\s/m);
  });

  it("answers the API itself and keeps what it saves in its own store", async () => {
    const created = await fetch(`${dev.url}/api/folders`, {
      method: "POST",
      headers: { origin: dev.url, "content-type": "application/json" },
      body: JSON.stringify({ name: "Carpeta de desarrollo" }),
    });
    expect(created.status).toBe(200);
    const folders = (await (await fetch(`${dev.url}/api/folders`)).json()) as { name: string }[];
    expect(folders.map((folder) => folder.name)).toContain("Carpeta de desarrollo");
    expect(
      existsSync(path.join(copy.dataDir, "v3", "r2")) && readdirSync(path.join(copy.dataDir, "v3", "r2")).length > 0,
      "ERROR: el servidor de desarrollo no guardó en su almacén (RELOOP_DEV_DATA_DIR). POR QUÉ: si guarda en otro lado puede ser el del Reloop real. CÓMO: revisá persistState en reloop/vite.config.ts.",
    ).toBe(true);
  });

  it("refuses a write from another site, like Reloop does", async () => {
    const response = await fetch(`${dev.url}/api/folders`, {
      method: "POST",
      headers: { origin: "https://otro-sitio.example", "content-type": "application/json" },
      body: "{}",
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "origen no permitido" });
  });

  it("reloads a server route when it is saved, without restarting", async () => {
    const route = path.join(copy.webDir, "src", "server", "routes", "session.ts");
    expect(await (await logIn(dev.url)).json()).toEqual({ error: "Mail o contraseña incorrectos" });

    writeFileSync(
      route,
      readFileSync(route, "utf8").replace(
        '"Mail o contraseña incorrectos"',
        '"Mail o contraseña incorrectos (recargado)"',
      ),
    );
    const deadline = Date.now() + RELOAD_TIMEOUT_MS;
    let answer: unknown;
    while (Date.now() < deadline) {
      answer = await (await logIn(dev.url)).json();
      if (JSON.stringify(answer).includes("recargado")) break;
      await new Promise((wake) => setTimeout(wake, 200));
    }
    expect(
      answer,
      "ERROR: el servidor de desarrollo no recargó la ruta guardada. CÓMO: revisá @cloudflare/vite-plugin en reloop/vite.config.ts.",
    ).toEqual({
      error: "Mail o contraseña incorrectos (recargado)",
    });
  }, 60_000);
});

describe("dev server ports", () => {
  const copy = devCopy();

  afterAll(() => rmSync(copy.folder, { recursive: true, force: true }));

  it("takes another free port, never Reloop's, when its own is busy", async () => {
    const busy = await occupy(DEFAULT_DEV_PORT);
    try {
      const dev = await startDevServer(copy);
      await closeViteDevServer(dev.vite);

      expect(dev.port).not.toBe(DEFAULT_DEV_PORT);
      expect(PROTECTED_PORTS.has(dev.port)).toBe(false);
    } finally {
      await new Promise((resolve) => busy.close(resolve));
    }
  }, 90_000);

  it.each([...PROTECTED_PORTS])("refuses to listen on %i, a port of the running Reloop", async (port) => {
    await expect(startDevServer(copy, port)).rejects.toThrow(
      `el servidor de desarrollo no puede usar el puerto ${port}`,
    );
  });
});
