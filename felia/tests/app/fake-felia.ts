/**
 * A tiny real HTTP server that answers like Felia's API (`_worker.js`) for the Solid app's tests: no `fetch` mock, the
 * client talks HTTP to it exactly as it does to Felia.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** What a route answers: status, body (an object goes out as JSON, a string as is) and extra headers. */
export interface FakeAnswer {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

/** A running fake Felia: its base URL, the requests it got and how to stop it. */
export interface FakeFelia {
  baseUrl: string;
  requests: { method: string; path: string; authorization: string | undefined }[];
  stop: () => Promise<void>;
}

/** The routes a test uses: `"GET /api/me"` → answer. Anything else gets Felia's own 404 for an unknown route. */
export type FakeRoutes = Record<string, FakeAnswer>;

/**
 * Starts the fake Felia on a free port of 127.0.0.1.
 *
 * @param routes the answers by `"METHOD /path"`.
 * @returns the running server.
 */
export async function startFakeFelia(routes: FakeRoutes): Promise<FakeFelia> {
  const requests: FakeFelia["requests"] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const method = request.method ?? "GET";
    const path = request.url ?? "/";
    requests.push({ method, path, authorization: request.headers.authorization });
    const answer = routes[`${method} ${path}`] ?? {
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
    stop: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

/**
 * A base URL where nothing listens (a port that was free a moment ago): what the app sees with Felia off.
 *
 * @returns the URL of the closed port.
 */
export async function closedFeliaUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}
