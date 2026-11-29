// @vitest-environment node
/**
 * `bun run dev`'s server (also behind `felia.py dev`): the real Vite dev server with felia/vite.config.ts, in front of a
 * real HTTP server that plays the running Felia (found by `FELIA_PORT`). The app's routes come from Vite (with HMR);
 * everything else goes to Felia untouched, without opening the door for another site to write in it. It never takes
 * Felia's ports and it does not start when Felia is off.
 */
import { createServer as createHttpServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_DEV_PORT, PROTECTED_PORTS } from "../vite-plugins/dev-port.ts";
import { closedFeliaUrl } from "./app/fake-felia.ts";

const FELIA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
/** What the running Felia injects right after <head> on its pages (`localJs` in `_worker.js`). */
const LOCAL_SCRIPT =
  '<script>window.FELIA_LOCAL=1;window.FELIA_OWNER="Guido";try{localStorage.setItem("felia_token","local")}catch(e){}</script>';

interface SeenRequest {
  method: string;
  url: string;
  origin: string | undefined;
  host: string | undefined;
  body: string;
}

async function startUpstream(seen: SeenRequest[]): Promise<{ server: Server; url: string }> {
  const server = createHttpServer((request: IncomingMessage, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      seen.push({
        method: request.method ?? "",
        url: request.url ?? "",
        origin: request.headers.origin,
        host: request.headers.host,
        body,
      });
      const isPage = !(request.url ?? "").startsWith("/api/");
      response.writeHead(200, { "content-type": isPage ? "text/html; charset=utf-8" : "application/json" });
      response.end(
        isPage
          ? `<!doctype html><html lang="es"><head>${LOCAL_SCRIPT}<title>Página vieja</title>`
          : JSON.stringify({ name: "Guido" }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/**
 * Starts the dev server as `bun run dev` does (no port given unless `port` says one), pointing at the Felia of
 * `FELIA_PORT`.
 */
async function startDevServer(
  upstream: string,
  port?: number,
): Promise<{ vite: ViteDevServer; url: string; port: number }> {
  process.env.FELIA_PORT = new URL(upstream).port;
  try {
    const vite = await createServer({
      configFile: path.join(FELIA_DIR, "vite.config.ts"),
      logLevel: "silent",
      server: { ...(port === undefined ? {} : { port }), open: false, hmr: false },
    });
    await vite.listen();
    const address = vite.httpServer?.address() as AddressInfo;
    return { vite, url: `http://127.0.0.1:${address.port}`, port: address.port };
  } finally {
    delete process.env.FELIA_PORT;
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

describe("dev server", () => {
  const seen: SeenRequest[] = [];
  let upstream: { server: Server; url: string };
  let dev: { vite: ViteDevServer; url: string };

  beforeAll(async () => {
    upstream = await startUpstream(seen);
    dev = await startDevServer(upstream.url);
  }, 60_000);

  afterAll(async () => {
    await dev?.vite.close();
    await new Promise((resolve) => upstream?.server.close(resolve));
  });

  it("serves the app on a listed route, with that route's title and Vite's live reload", async () => {
    const response = await fetch(`${dev.url}/prueba-app`, { headers: { accept: "text/html" } });
    const page = await response.text();

    expect(response.status).toBe(200);
    expect(page).toContain("<title>Prueba de la app | Felia</title>");
    expect(page).toContain("/@vite/client");
    expect(page).toContain('src="/src/app/main.tsx"');
    expect(page).not.toContain("<!--felia:head-->");
    // the same local script Felia gives its pages: without it the app and «Claude atento» have no session
    expect(page).toContain(`<head>${LOCAL_SCRIPT}`);
    expect(seen.some((request) => request.url === "/prueba-app")).toBe(false);
  });

  it("sends a route that is not migrated to the running Felia (its old page)", async () => {
    // an address that is not in app-routes.json (the pages still to migrate change as they move to the app)
    const response = await fetch(`${dev.url}/pagina-sin-migrar`);

    expect(await response.text()).toContain("Página vieja");
    expect(seen.at(-1)).toMatchObject({ method: "GET", url: "/pagina-sin-migrar" });
  });

  it("sends the API to Felia as if the page were Felia's own", async () => {
    const response = await fetch(`${dev.url}/api/me?x=1`);

    expect(await response.json()).toEqual({ name: "Guido" });
    expect(seen.at(-1)).toMatchObject({ method: "GET", url: "/api/me?x=1", host: new URL(upstream.url).host });
  });

  it("lets the app write through the proxy, with Felia's origin so Felia accepts it", async () => {
    const response = await fetch(`${dev.url}/api/meta/abc1234567`, {
      method: "PATCH",
      headers: { origin: dev.url, "content-type": "application/json" },
      body: JSON.stringify({ title: "Nuevo" }),
    });

    expect(response.status).toBe(200);
    expect(seen.at(-1)).toMatchObject({ method: "PATCH", origin: upstream.url, body: '{"title":"Nuevo"}' });
  });

  it("refuses a write from another site, like Felia does, before it reaches Felia", async () => {
    const before = seen.length;
    const response = await fetch(`${dev.url}/api/meta/abc1234567`, {
      method: "PATCH",
      headers: { origin: "https://otro-sitio.example", "content-type": "application/json" },
      body: "{}",
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "origen no permitido" });
    expect(seen.length).toBe(before);
  });

  it("never serves the server's source code", async () => {
    await fetch(`${dev.url}/_worker.js`);

    expect(seen.at(-1)).toMatchObject({ url: "/_worker.js" }); // Felia answers it (with its 404), not Vite
  });
});

describe("dev server ports", () => {
  let upstream: { server: Server; url: string };

  beforeAll(async () => {
    upstream = await startUpstream([]);
  });

  afterAll(async () => {
    await new Promise((resolve) => upstream?.server.close(resolve));
  });

  it("takes another free port, never Felia's, when its own is busy", async () => {
    const busy = await occupy(DEFAULT_DEV_PORT);
    try {
      const dev = await startDevServer(upstream.url);
      await dev.vite.close();

      expect(dev.port).not.toBe(DEFAULT_DEV_PORT);
      expect(PROTECTED_PORTS.has(dev.port)).toBe(false);
    } finally {
      await new Promise((resolve) => busy.close(resolve));
    }
  }, 60_000);

  it.each([...PROTECTED_PORTS])("refuses to listen on %i, a port of the running Felia", async (port) => {
    await expect(startDevServer(upstream.url, port)).rejects.toThrow(
      `el servidor de desarrollo no puede usar el puerto ${port}`,
    );
  });
});

describe("dev server with Felia off when it starts", () => {
  it("does not start, and says Felia is off and how to turn it on", async () => {
    const felia = await closedFeliaUrl();

    await expect(startDevServer(felia)).rejects.toThrow(
      `Felia está apagada (${felia}): prendela con python tools/felia.py start`,
    );
  });
});

describe("dev server when Felia turns off after it started", () => {
  let dev: { vite: ViteDevServer; url: string };
  let felia: string;

  beforeAll(async () => {
    const upstream = await startUpstream([]);
    felia = upstream.url;
    dev = await startDevServer(felia);
    upstream.server.closeAllConnections();
    await new Promise((resolve) => upstream.server.close(resolve));
  }, 60_000);

  afterAll(async () => {
    await dev?.vite.close();
  });

  it("answers the API with an error that says Felia is off and how to turn it on", async () => {
    const response = await fetch(`${dev.url}/api/me`);
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(502);
    expect(body.error).toBe(`Felia está apagada (${felia}): prendela con python tools/felia.py start`);
  });

  it("still serves the app itself, which then shows that error", async () => {
    const response = await fetch(`${dev.url}/prueba-app`, { headers: { accept: "text/html" } });

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("/src/app/main.tsx");
  });
});
