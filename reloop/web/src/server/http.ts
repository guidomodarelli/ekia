/**
 * How Reloop's routes answer and read what comes in.
 *
 * - Every JSON answer goes with `cache-control: no-store` ({@link sendJson}): going back in the browser must not show
 *   an old answer.
 * - An expected failure (a 404 of a video that is not there, a 409 of two crossed changes) is thrown as
 *   {@link ApiFailure} anywhere in a route; `app.ts` turns it into that JSON with that status. So a route only returns
 *   its success, and the typed client (`hc` in `web/src/app/api`) knows its shape.
 * - The JSON body is read with {@link jsonBody}: it declares what the page sends (the client's type) and gives the route
 *   the parsed value as `unknown`, because what arrives is never trusted. It is parsed whatever the `content-type`
 *   (Claude's scripts and the old pages do not always send it), as the server always did.
 */
import type { Context, MiddlewareHandler, TypedResponse } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { validator } from "hono/validator";
import type { ReloopEnv } from "./env.ts";

/** An expected failure: the status and the JSON the page (or Claude's script) gets, with its message for the person. */
export class ApiFailure extends Error {
  override readonly name = "ApiFailure";
  readonly status: ContentfulStatusCode;
  readonly body: Record<string, unknown>;

  constructor(status: ContentfulStatusCode, body: Record<string, unknown> & { error: string }, options?: ErrorOptions) {
    super(`ApiFailure ${status}: ${body.error}`, options);
    this.status = status;
    this.body = body;
  }
}

/**
 * Stops the route with `status` and `{error: message, ...extra}`.
 *
 * @throws always, an {@link ApiFailure}.
 */
export function fail(status: ContentfulStatusCode, message: string, extra: Record<string, unknown> = {}): never {
  throw new ApiFailure(status, { error: message, ...extra });
}

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * A JSON answer that the browser never keeps in its cache.
 *
 * @param c the request's context.
 * @param data what to send.
 * @returns the typed answer.
 */
export function sendJson<T>(c: Context<ReloopEnv>, data: T): Response & TypedResponse<T, 200, "json"> {
  return c.json(data as never, 200, NO_STORE) as unknown as Response & TypedResponse<T, 200, "json">;
}

/** A JSON answer with an error status (the ones the routes return instead of throwing, such as the 409 with data). */
export function sendJsonStatus(
  c: Context<ReloopEnv>,
  data: Record<string, unknown>,
  status: ContentfulStatusCode,
): Response {
  return c.json(data, status, NO_STORE);
}

/** Plain text for the programs of the computer (the listener of «Claude atento» reads lines). */
export function sendText(c: Context<ReloopEnv>, text: string): Response {
  return c.body(text, 200, { "content-type": "text/plain; charset=utf-8", ...NO_STORE });
}

/** What {@link jsonBody} leaves for the route: the parsed body, or the parser's error when it was not JSON. */
export interface ReceivedJson {
  value: unknown;
  malformed: Error | null;
}

/**
 * Reads the JSON body. `Sent` is what the page sends (the typed client checks it); the route gets {@link ReceivedJson}.
 *
 * @returns the middleware for the route.
 */
export function jsonBody<Sent>(): MiddlewareHandler<
  ReloopEnv,
  string,
  { in: { json: Sent }; out: { json: ReceivedJson } }
> {
  return async (c, next) => {
    let received: ReceivedJson;
    try {
      received = { value: JSON.parse(await c.req.text()), malformed: null };
    } catch (parseError) {
      received = {
        value: undefined,
        malformed: parseError instanceof Error ? parseError : new Error(String(parseError)),
      };
    }
    c.req.addValidatedData("json", received as never);
    await next();
  };
}

/**
 * The query string, as the page sends it (`Sent`, for the typed client). The route reads it with `c.req.query()`.
 *
 * @returns the middleware for the route.
 */
export function queryOf<Sent extends Record<string, string | undefined>>() {
  return validator("query", (value) => value as unknown as Sent);
}

/** The body as an object, or `{}` when it was not JSON or was `null` (what most routes did with a bad body). */
export function objectOrEmpty(received: ReceivedJson): Record<string, unknown> {
  return isPlainObject(received.value) ? received.value : {};
}

/** The body as an object, or null when it was not JSON or not an object (the route answers its own 400). */
export function objectOrNull(received: ReceivedJson): Record<string, unknown> | null {
  return isPlainObject(received.value) ? received.value : null;
}

/** The body as it came, or the parser's error thrown again (the route lets it reach its own handler). */
export function parsedOrThrow(received: ReceivedJson): unknown {
  if (received.malformed) throw received.malformed;
  return received.value;
}

/** True for `{...}`, never for an array or null. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
