/**
 * Reloop's server (`web/src/server`) answering real requests, for the contract tests of each route module.
 *
 * No mocks: the server runs in the Workers runtime (workerd, through wrangler's `createTestHarness`), with a real R2
 * bucket in memory and the real static assets binding, the same pieces `wrangler dev` gives Reloop. Each test file starts
 * its own server with an empty bucket and stops it at the end.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestHarness } from "wrangler";
import type { Bindings } from "../../web/src/server/env.ts";

const RELOOP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The server's entry, the same `main` as `reloop/wrangler.toml`. */
const SERVER_ENTRY = path.join(RELOOP_DIR, "web", "src", "server", "index.ts");
/** The build id the test server answers in `/api/server-build`. */
export const TEST_SERVER_BUILD = "test-build";
/** The origin of a page of Reloop itself: the server only answers on this computer. */
export const LOCAL_ORIGIN = "http://127.0.0.1:8795";

/** What a test sends: a JSON body, a raw body or extra headers. */
export interface TestRequest {
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  /** `"half"` for a body that is a stream (what a page sends a big file as). */
  duplex?: "half";
}

/** The part of the R2 binding the tests read and write directly (what Claude's scripts write straight to R2). */
export interface BucketAccess {
  delete(key: string): Promise<unknown>;
  put(key: string, value: string, options?: object): Promise<unknown>;
  get(key: string): Promise<{ etag: string; text(): Promise<string>; json<T>(): Promise<T> } | null>;
  list(options?: object): Promise<{ objects: { key: string }[] }>;
}

/** A running server: `request` calls it like a page of Reloop does, `bucket` is its storage. */
export interface TestServer {
  request(method: string, pathAndQuery: string, init?: TestRequest): Promise<Response>;
  /** `request` and its body as JSON (`null` when it has none). */
  json<T = Record<string, unknown>>(method: string, pathAndQuery: string, init?: TestRequest): Promise<[number, T]>;
  bucket: BucketAccess;
  /** The real runtime bindings for integration tests of storage operations. */
  bindings: Bindings;
  stop(): Promise<void>;
}

/**
 * Starts the server with an empty bucket.
 *
 * @param vars the server's variables (by default `LOCAL_MODE=1`, as in `wrangler.toml`).
 * @returns the running server.
 */
export async function startTestServer(vars: Record<string, string> = { LOCAL_MODE: "1" }): Promise<TestServer> {
  const folder = mkdtempSync(path.join(tmpdir(), "reloop-server-test-"));
  const assets = path.join(folder, "assets");
  mkdirSync(assets);
  // the app's shell, with its reloop:head marks, and the 404 page: the files the server asks the assets for
  copyFileSync(path.join(RELOOP_DIR, "web", "reloop-app.html"), path.join(assets, "reloop-app.html"));
  copyFileSync(path.join(RELOOP_DIR, "web", "404.html"), path.join(assets, "404.html"));
  writeFileSync(path.join(assets, "tw.css"), "body {}");
  // a binary file of web/public, as Vite ships it: the camera viewer's mannequin
  mkdirSync(path.join(assets, "models"));
  copyFileSync(
    path.join(RELOOP_DIR, "web", "public", "models", "mannequin.glb"),
    path.join(assets, "models", "mannequin.glb"),
  );
  const configPath = path.join(folder, "wrangler.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      name: "reloop-test",
      main: SERVER_ENTRY,
      compatibility_date: "2026-10-01",
      // what `vite build` writes (vite-plugins/server-build.ts): here a fixed id
      define: { RELOOP_SERVER_BUILD: JSON.stringify(TEST_SERVER_BUILD) },
      assets: { directory: "./assets", binding: "ASSETS", run_worker_first: true, not_found_handling: "404-page" },
      vars,
      r2_buckets: [{ binding: "VIDEOS", bucket_name: "videos" }],
    }),
  );
  const harness = createTestHarness({ workers: [{ configPath }] });
  await harness.listen();
  const env = await harness.getWorker<Bindings & { VIDEOS: BucketAccess }>().getEnv();

  async function request(method: string, pathAndQuery: string, init: TestRequest = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    let body = init.body;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
    }
    const url = pathAndQuery.startsWith("http") ? pathAndQuery : LOCAL_ORIGIN + pathAndQuery;
    const answer = await harness.fetch(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
      ...(init.duplex ? { duplex: init.duplex } : {}),
    } as never);
    return answer as unknown as Response;
  }

  return {
    request,
    async json<T>(method: string, pathAndQuery: string, init?: TestRequest): Promise<[number, T]> {
      const answer = await request(method, pathAndQuery, init);
      const text = await answer.text();
      try {
        return [answer.status, (text ? JSON.parse(text) : null) as T];
      } catch (parseError) {
        throw new Error(
          `server-harness: ${method} ${pathAndQuery} respondió ${answer.status} sin JSON: ${text.slice(0, 200)}`,
          {
            cause: parseError,
          },
        );
      }
    },
    bucket: env.VIDEOS,
    bindings: env,
    async stop() {
      await harness.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

/** A new video in the library (like the recorder does), with `meta` merged into its saved meta. Returns its id. */
export async function addVideo(testServer: TestServer, meta: Record<string, unknown> = {}): Promise<string> {
  const [status, started] = await testServer.json<{ vid: string }>("POST", "/api/upload/start", {
    json: { title: "Video de prueba", type: "video/mp4", duration: 12 },
  });
  if (status !== 200) throw new Error(`server-harness:addVideo POST /api/upload/start respondió ${status}`);
  await testServer.bucket.put(`v/${started.vid}`, "not really a video", { httpMetadata: { contentType: "video/mp4" } });
  if (Object.keys(meta).length) {
    const stored = await testServer.bucket.get(`m/${started.vid}.json`);
    if (!stored) throw new Error(`server-harness:addVideo no encontré m/${started.vid}.json después de crearlo`);
    await testServer.bucket.put(`m/${started.vid}.json`, JSON.stringify({ ...(await stored.json<object>()), ...meta }));
  }
  return started.vid;
}

/** Uploads another file over the one a video has, the way the page and `reloop.py` do it. */
export async function replaceFile(testServer: TestServer, vid: string, content: string): Promise<void> {
  const step = async <Answer>(method: string, action: string, sent: object = {}): Promise<Answer> => {
    const [status, answer] = await testServer.json<Answer>(method, `/api/upload/${action}`, sent);
    if (status !== 200)
      throw new Error(`server-harness:replaceFile ${method} /api/upload/${action} respondió ${status}`);
    return answer;
  };
  const { uploadId } = await step<{ uploadId: string }>("POST", `open?vid=${vid}&type=video/mp4`);
  const query = `part?vid=${vid}&uploadId=${encodeURIComponent(uploadId)}&n=1`;
  const part = await step<object>("PUT", query, { body: new Blob([content]) });
  await step("POST", "finish", { json: { vid, uploadId, parts: [part] } });
}
