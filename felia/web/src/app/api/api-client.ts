/**
 * The Solid app's only way to talk to Felia's API (`_worker.js`): same authorization as the old pages, JSON in and out,
 * and every failure turned into an {@link ApiError} that carries a message for the person and the context for the log.
 */
import { FELIA_OFF_MESSAGE, apiErrorMessage, notJsonMessage } from "./api-messages.ts";

/** The HTTP methods the API uses. */
export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Request id headers Felia (or Cloudflare in front of it) may answer with, in order of preference. */
const REQUEST_ID_HEADERS = ["x-request-id", "cf-ray"] as const;
/** Where the old pages keep the session token; on the computer the server sets it to `local` (`localJs`). */
const TOKEN_STORAGE_KEY = "felia_token";

/** What went wrong in a call to Felia's API. `status` 0 means Felia did not answer at all. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly method: ApiMethod;
  readonly path: string;
  readonly status: number;
  /** The `error` field Felia answered with, when it did. */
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

/** The calls the pages make. Paths are Felia's, starting with `/api/`. */
export interface ApiClient {
  get<T>(path: string): Promise<T>;
  /** Sends `body` as JSON, or as it is when it is a `Blob` (with the Blob's type). */
  send<T>(method: Exclude<ApiMethod, "GET">, path: string, body?: unknown, options?: SendOptions): Promise<T>;
}

/** How a change goes out. */
export interface SendOptions {
  /** It keeps going if the person leaves the page right after (a status chosen just before going to the library). */
  keepalive?: boolean;
}

/** `createApiClient` options. */
export interface ApiClientOptions {
  /** Where Felia is. Empty (the default) is the page's own origin, as in Felia and in `felia.py dev`. */
  baseUrl?: string;
}

function readToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch (storageError) {
    // A browser that blocks storage: the computer does not need the token (LOCAL_MODE), so the call still goes out.
    console.warn("ApiClient:readToken: no se pudo leer felia_token de localStorage", storageError);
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

/**
 * Creates the client the app shares through {@link ApiProvider}.
 *
 * @param options where Felia is (only tests change it).
 * @returns the client.
 */
export function createApiClient({ baseUrl = "" }: ApiClientOptions = {}): ApiClient {
  async function request<T>(method: ApiMethod, path: string, body?: unknown, options: SendOptions = {}): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${readToken()}` };
    // a Blob (the dictation's audio) goes as it is, with its own type; anything else, as JSON
    const isBlob = body instanceof Blob;
    if (body !== undefined)
      headers["content-type"] = isBlob ? body.type || "application/octet-stream" : "application/json";
    // the Blob's bytes, read before sending: every fetch takes an ArrayBuffer
    const payload = body === undefined ? undefined : isBlob ? await body.arrayBuffer() : JSON.stringify(body);
    let response: Response;
    try {
      response = await fetch(baseUrl + path, {
        method,
        headers,
        cache: "no-store", // like the old pages: going back must not show a stale answer
        ...(options.keepalive ? { keepalive: true } : {}),
        ...(payload === undefined ? {} : { body: payload }),
      });
    } catch (networkError) {
      throw new ApiError({
        method,
        path,
        status: 0,
        serverMessage: null,
        requestId: null,
        userMessage: FELIA_OFF_MESSAGE,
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
    return parsedBody as T;
  }

  return {
    get: (path) => request("GET", path),
    send: (method, path, body, options) => request(method, path, body, options),
  };
}
