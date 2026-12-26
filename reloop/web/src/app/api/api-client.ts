/**
 * The React app's only way to talk to Reloop's API: the typed Hono client (`hc`) of the server itself
 * (`web/src/server/app.ts`, `AppType`), so a route, a method, a param, a query or a body field that does not match does
 * not compile. Same authorization as the old pages, never from the browser cache, and every failure turned into an
 * {@link ApiError} that carries a message for the person and the context for the log.
 *
 * ```ts
 * const meta = await api.call(api.rpc.api.meta[":vid"].$get({ param: { vid } }));
 * ```
 */
import { hc, type ClientResponse } from "hono/client";
import type { AppType } from "../../server/app.ts";
import { RELOOP_OFF_MESSAGE, apiErrorMessage, notJsonMessage } from "./api-messages.ts";

/** The HTTP methods the API uses. */
export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Request id headers Reloop (or Cloudflare in front of it) may answer with, in order of preference. */
const REQUEST_ID_HEADERS = ["x-request-id", "cf-ray"] as const;
/** Where the old pages keep the session token; on the computer the server sets it to `local` (`localScript`). */
const TOKEN_STORAGE_KEY = "auth_token";

/** What went wrong in a call to Reloop's API. `status` 0 means Reloop did not answer at all. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly method: ApiMethod;
  readonly path: string;
  readonly status: number;
  /** The `error` field Reloop answered with, when it did. */
  readonly serverMessage: string | null;
  readonly requestId: string | null;
  /** Short and safe to show on the page. */
  readonly userMessage: string;

  constructor(details: {
    method: ApiMethod;
    path: string;
    status: number;
    serverMessage: string | null;
    requestId: string | null;
    userMessage: string;
    cause?: unknown;
  }) {
    super(
      `ApiClient:request failed: ${details.method} ${details.path} → ${details.status || "sin respuesta"}` +
        (details.serverMessage ? ` (${details.serverMessage})` : "") +
        (details.requestId ? ` [request ${details.requestId}]` : ""),
      { cause: details.cause },
    );
    this.method = details.method;
    this.path = details.path;
    this.status = details.status;
    this.serverMessage = details.serverMessage;
    this.requestId = details.requestId;
    this.userMessage = details.userMessage;
  }
}

/** The typed routes of Reloop's API: `rpc.api.videos.$get()`, `rpc.api.meta[":vid"].$patch({ param, json })`… */
export type ReloopRpc = ReturnType<typeof hc<AppType>>;

/** A call already sent through {@link ReloopRpc}. */
type SentCall = Promise<ClientResponse<unknown, number, "json">>;
/** What the call answers when it goes well. */
type AnswerOf<Call> = Call extends Promise<ClientResponse<infer Data, number, "json">> ? Data : never;

/** The app's client: the typed routes, and `call` to get each answer (or an {@link ApiError}). */
export interface ApiClient {
  /** Where Reloop is (empty: the page's own origin). For what is not an API call, like reading a file with `fetch`. */
  baseUrl: string;
  rpc: ReloopRpc;
  /** The answer of a call made with `rpc`, parsed; any failure is an {@link ApiError}. */
  call<Call extends SentCall>(request: Call): Promise<AnswerOf<Call>>;
}

/** `createApiClient` options. */
export interface ApiClientOptions {
  /** Where Reloop is. Empty (the default) is the page's own origin, as in Reloop and in `reloop.py dev`. */
  baseUrl?: string;
}

function readToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch (storageError) {
    // A browser that blocks storage: the computer does not need the token (LOCAL_MODE), so the call still goes out.
    console.warn("ApiClient:readToken: no se pudo leer auth_token de localStorage", storageError);
    return "";
  }
}

function requestIdOf(response: Response): string | null {
  for (const header of REQUEST_ID_HEADERS) {
    const value = response.headers.get(header);
    if (value) return value;
  }
  return null;
}

function serverMessageOf(parsedBody: unknown): string | null {
  if (parsedBody && typeof parsedBody === "object" && "error" in parsedBody) {
    const message = (parsedBody as { error: unknown }).error;
    if (typeof message === "string" && message.trim()) return message.trim().slice(0, 300);
  }
  return null;
}

/** Solo las acciones que pueden iniciar trabajo necesitan la nueva elección. Cancelar siempre queda disponible. */
function canStartAssistant(method: ApiMethod, path: string, body: RequestInit["body"]) {
  if (method === "GET" || method === "DELETE") return false;
  if (/^\/api\/production\/jobs\/[^/]+$/.test(path)) {
    if (method === "PUT") return true;
    if (method !== "PATCH" || typeof body !== "string") return false;
    const { action } = JSON.parse(body);
    return action === "resume" || action === "reply";
  }
  if (method === "PATCH") return /^\/api\/(?:scale|meta)\//.test(path);
  return (
    method === "POST" &&
    /^\/api\/(?:watch\/request|ideas(?:\/[^/]+\/messages)?|scale(?:\/.*)?|videos\/bulk)$/.test(path)
  );
}

/**
 * Reloop's `fetch` for the typed client: it never uses the browser cache (going back must not show a stale answer), and
 * it turns Reloop off, an error status or a body that is not JSON into an {@link ApiError}, with the method and the route
 * (it is the only place that sees both). A good answer goes on with its JSON (`null` when it has no body).
 */
function reloopFetch(baseUrl: string): typeof fetch {
  const prefix = baseUrl.replace(/\/+$/, "");
  let changingAssistant: Promise<Response> | undefined;
  const send: typeof fetch = async (input, init) => {
    const method = (init?.method ?? "GET").toUpperCase() as ApiMethod;
    const url = String(input instanceof Request ? input.url : input);
    const path = url.startsWith(prefix) ? url.slice(prefix.length) : url;
    // Estos pedidos pueden despertar a Faro. No entregues material al asistente anterior mientras se confirma el cambio.
    if (changingAssistant && canStartAssistant(method, path, init?.body)) {
      try {
        await changingAssistant;
      } catch (error) {
        const reason =
          "El pedido no se envió porque no se pudo guardar la configuración de Faro. Revisá el asistente y volvé a intentar.";
        throw new ApiError({
          method,
          path,
          status: 0,
          serverMessage: reason,
          userMessage: reason,
          requestId: null,
          cause: error,
        });
      }
    }
    // a Blob (the dictation's audio, a video part, a thumbnail) goes as its bytes, with its own type: every fetch takes an
    // ArrayBuffer, not every one a Blob of another realm
    const headers = new Headers(init?.headers);
    let body = init?.body;
    if (body instanceof Blob) {
      if (!headers.has("content-type")) headers.set("content-type", body.type || "application/octet-stream");
      body = await body.arrayBuffer();
    }
    let response: Response;
    try {
      response = await fetch(input, { ...init, headers, ...(body === undefined ? {} : { body }), cache: "no-store" });
    } catch (networkError) {
      throw new ApiError({
        method,
        path,
        status: 0,
        serverMessage: null,
        requestId: null,
        userMessage: RELOOP_OFF_MESSAGE,
        cause: networkError,
      });
    }
    const requestId = requestIdOf(response);
    const text = await response.text();
    let parsedBody: unknown = null;
    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch (parseError) {
        throw new ApiError({
          method,
          path,
          status: response.status,
          serverMessage: null,
          requestId,
          userMessage: response.ok
            ? notJsonMessage(path)
            : apiErrorMessage({ status: response.status, serverMessage: null, requestId }),
          cause: parseError,
        });
      }
    }
    if (!response.ok) {
      const serverMessage = serverMessageOf(parsedBody);
      throw new ApiError({
        method,
        path,
        status: response.status,
        serverMessage,
        requestId,
        userMessage: apiErrorMessage({ status: response.status, serverMessage, requestId }),
      });
    }
    return new Response(JSON.stringify(parsedBody), { status: response.status, headers: response.headers });
  };
  return async (input, init) => {
    const request = send(input, init);
    if (init?.method?.toUpperCase() !== "PUT" || String(input) !== prefix + "/api/watch") return request;
    changingAssistant = request;
    try {
      return await request;
    } finally {
      if (changingAssistant === request) changingAssistant = undefined;
    }
  };
}

/**
 * Creates the client the app shares through {@link ApiProvider}.
 *
 * @param options where Reloop is (only tests change it).
 * @returns the client.
 */
export function createApiClient({ baseUrl = "" }: ApiClientOptions = {}): ApiClient {
  const rpc = hc<AppType>(baseUrl, {
    fetch: reloopFetch(baseUrl),
    headers: () => ({ authorization: `Bearer ${readToken()}` }),
  });
  return {
    baseUrl,
    rpc,
    call: async (request) => (await (await request).json()) as never,
  };
}
