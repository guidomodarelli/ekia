/**
 * A tiny real HTTP server that answers like Reloop's API (`web/src/server/`) for the React app's tests: no `fetch` mock, the
 * client talks HTTP to it exactly as it does to Reloop.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** What a route answers: status, body (an object goes out as JSON, a string as is) and extra headers. */
export interface FakeAnswer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

/**
 * A request the fake Reloop got. `body` (the raw text) and its `contentType` only when it carried a body; `json`, that
 * body parsed when it is JSON.
 */
export interface FakeRequest {
  method: string;
  path: string;
  authorization: string | undefined;
  body?: string;
  contentType?: string | undefined;
  json?: unknown;
}

/** A running fake Reloop: its base URL, the requests it got, its routes and how to stop it. */
export interface FakeReloop {
  baseUrl: string;
  /** Every request, in order. */
  requests: FakeRequest[];
  routes: FakeRoutes;
  stop: () => Promise<void>;
}

/**
 * The routes a test uses: `"GET /api/me"` → answer, or a function of the request when the answer depends on what was
 * sent (a comment that comes back in the video's meta). A key without query (`"POST /api/upload/open"`) answers that
 * path with any query the exact key does not cover. One that ends in `/*` answers any last segment (an id the page makes). Anything else gets Reloop's own 404 for an unknown route. The
 * object is read on every request, so a test can change an answer halfway (`routes["GET /api/x"] = …`). A function may
 * answer later (return a promise): a test holds a save open to see what the page does meanwhile.
 */
export type FakeRoutes = Record<string, FakeAnswer | ((request: FakeRequest) => FakeAnswer | Promise<FakeAnswer>)>;

function parsedJson(text: string, contentType: string | undefined): unknown {
  if (!contentType?.includes("json")) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // not JSON after all: the test still has the raw `body`
  }
}

/**
 * Starts the fake Reloop on a free port of 127.0.0.1.
 *
 * @param routes the answers by `"METHOD /path"`.
 * @returns the running server.
 */
export async function startFakeReloop(routes: FakeRoutes): Promise<FakeReloop> {
  const requests: FakeRequest[] = [];
  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const method = request.method ?? "GET";
    const path = request.url ?? "/";
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString("utf8");
    const contentType = request.headers["content-type"];
    const received: FakeRequest = {
      method,
      path,
      authorization: request.headers.authorization,
      ...(body ? { body, contentType, json: parsedJson(body, contentType) } : {}),
    };
    requests.push(received);
    // the exact path first; then the path without its query, for calls whose query carries a fresh id (an upload)
    const route =
      routes[`${method} ${path}`] ??
      routes[`${method} ${path.split("?")[0]}`] ??
      routes[`${method} ${path.slice(0, path.lastIndexOf("/"))}/*`];
    const answer = (await (typeof route === "function" ? route(received) : route)) ?? {
      status: 404,
      body: { error: `Ruta desconocida: ${method} ${path}` },
    };
    const isText = typeof answer.body === "string";
    response.writeHead(answer.status, {
      "content-type": isText ? "text/plain; charset=utf-8" : "application/json",
      ...answer.headers,
    });
    response.end(isText ? answer.body : JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    routes,
    stop: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

/**
 * A base URL where nothing listens (a port that was free a moment ago): what the app sees with Reloop off.
 *
 * @returns the URL of the closed port.
 */
export async function closedReloopUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}
