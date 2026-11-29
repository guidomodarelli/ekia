/**
 * The Solid app's API client (the typed Hono client of `web/src/server`) against a real HTTP server that answers like
 * Felia: what reaches the person when Felia answers well, answers an error, answers something that is not JSON or is off.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError, createApiClient } from "../../web/src/app/api/api-client.ts";
import { closedFeliaUrl, startFakeFelia, type FakeFelia } from "./fake-felia.ts";

describe("createApiClient", () => {
  let felia: FakeFelia;

  beforeAll(async () => {
    felia = await startFakeFelia({
      "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
      "GET /api/styles": { status: 200, body: "<html>no es JSON</html>" },
      "GET /api/storage": { status: 500, body: { error: "R2 no respondió" }, headers: { "cf-ray": "8f00abc-EZE" } },
      "PATCH /api/meta/abc1234567": { status: 200, body: { vid: "abc1234567", title: "Nuevo" } },
      "POST /api/dictate": { status: 200, body: { text: "hola" } },
      "POST /api/watch/request": {
        status: 409,
        body: { error: "Claude atento está apagado: prendelo y probá de nuevo" },
      },
    });
  });

  afterAll(async () => {
    await felia.stop();
  });

  it("returns the parsed JSON and sends the same authorization as the old pages, never from the cache", async () => {
    localStorage.setItem("auth_token", "local");
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(api.call(api.rpc.api.me.$get())).resolves.toEqual({ email: "local", name: "Guido" });

    expect(felia.requests.at(-1)).toMatchObject({ method: "GET", path: "/api/me", authorization: "Bearer local" });
  });

  it("sends a JSON body with the route's method and params", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: "abc1234567" }, json: { title: "Nuevo" } })),
    ).resolves.toEqual({ vid: "abc1234567", title: "Nuevo" });

    expect(felia.requests.at(-1)).toMatchObject({
      method: "PATCH",
      json: { title: "Nuevo" },
      contentType: "application/json",
    });
  });

  it("sends a Blob as it is, with its own type (the dictation's audio), keeping the authorization", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });
    const audio = new Blob(["audio crudo"], { type: "audio/mp4" });

    await expect(api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).resolves.toEqual({
      text: "hola",
    });

    expect(felia.requests.at(-1)).toMatchObject({
      body: "audio crudo",
      contentType: "audio/mp4",
      authorization: "Bearer local",
    });
  });

  it("turns Felia's error answer into an ApiError with the server message, the route and the status", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api.call(api.rpc.api.trash.$get()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      method: "GET",
      path: "/api/trash",
      status: 404,
      serverMessage: "Ruta desconocida: GET /api/trash",
      userMessage: "Felia respondió: Ruta desconocida: GET /api/trash (error 404).",
    });
  });

  it("gives the person Felia's own message of a 409", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api
      .call(api.rpc.api.watch.request.$post({ json: { vid: "abc1234567" } }))
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ method: "POST", path: "/api/watch/request", status: 409 });
    expect((error as ApiError).userMessage).toBe(
      "Felia respondió: Claude atento está apagado: prendelo y probá de nuevo (error 409).",
    );
  });

  it("keeps the request id Felia sends so the person can pass it on", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api.call(api.rpc.api.storage.$get()).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 500, requestId: "8f00abc-EZE" });
    expect((error as ApiError).userMessage).toBe("Felia respondió: R2 no respondió (error 500, pedido 8f00abc-EZE).");
  });

  it("says Felia answered something that is not JSON instead of failing to parse", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api.call(api.rpc.api.styles.$get()).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 200, path: "/api/styles" });
    expect((error as ApiError).userMessage).toBe("Felia respondió algo que no es JSON en /api/styles.");
    expect((error as ApiError).cause).toBeInstanceOf(SyntaxError);
  });

  it("says Felia is off, and how to turn it on, when nothing answers", async () => {
    const api = createApiClient({ baseUrl: await closedFeliaUrl() });

    const error = await api.call(api.rpc.api.me.$get()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, method: "GET", path: "/api/me" });
    expect((error as ApiError).userMessage).toBe(
      "No hay conexión con Felia. Fijate que esté prendida (python tools/felia.py open) y probá de nuevo.",
    );
    expect((error as ApiError).message).toContain("ApiClient:request failed: GET /api/me");
  });
});
