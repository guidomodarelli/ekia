/**
 * The React app's API client (the typed Hono client of `web/src/server`) against a real HTTP server that answers like
 * Reloop: what reaches the person when Reloop answers well, answers an error, answers something that is not JSON or is off.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError, createApiClient } from "../../web/src/app/api/api-client.ts";
import { closedReloopUrl, startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

describe("createApiClient", () => {
  let reloop: FakeReloop;

  it.each([200, 503])("espera la confirmación de Faro antes del envío con respuesta %s", async (status) => {
    const issue =
      "ERROR: Otro asistente pudo tomar el material. POR QUÉ: El cambio de motor seguía pendiente. CÓMO: Esperá la respuesta de Faro y cancelá el pedido si el cambio falla.";
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const server = await startFakeReloop({
      "PUT /api/watch": async () => {
        await pending;
        return { status, body: status === 200 ? { provider: "codex" } : { error: "No se pudo cambiar el asistente." } };
      },
      "GET /api/me": { status: 200, body: { name: "Local" } },
      "POST /api/watch/request": { status: 200, body: { ok: true } },
      "PATCH /api/production/jobs/activo": { status: 200, body: { state: "cancelling" } },
    });
    try {
      const api = createApiClient({ baseUrl: server.baseUrl });
      const actions = Promise.allSettled([
        api.call(api.rpc.api.watch.$put({ json: { provider: "codex" } })),
        api.call(api.rpc.api.watch.request.$post({ json: { vid: "abc1234567" } })),
        api.call(
          api.rpc.api.production.jobs[":id"].$patch({
            param: { id: "activo" },
            json: { revision: 1, action: "cancel" },
          }),
        ),
      ]);
      const requests = () => server.requests.filter((request) => request.method === "POST");
      try {
        await api.call(api.rpc.api.me.$get());
        expect.soft(requests(), `${issue}`).toHaveLength(0);
      } finally {
        finish();
      }
      const [, job, cancel] = await actions;
      expect(cancel.status, `${issue}`).toBe("fulfilled");
      expect(job.status, `${issue}`).toBe(status === 200 ? "fulfilled" : "rejected");
      expect(requests(), `${issue}`).toHaveLength(status === 200 ? 1 : 0);
    } finally {
      finish();
      await server.stop();
    }
  });

  beforeAll(async () => {
    reloop = await startFakeReloop({
      "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
      "GET /api/styles": { status: 200, body: "<html>no es JSON</html>" },
      "GET /api/storage": { status: 500, body: { error: "R2 no respondió" }, headers: { "cf-ray": "8f00abc-EZE" } },
      "PATCH /api/meta/abc1234567": { status: 200, body: { vid: "abc1234567", title: "Nuevo" } },
      "POST /api/dictate": { status: 200, body: { text: "hola" } },
      "POST /api/watch/request": {
        status: 409,
        body: { error: "Faro está apagado: prendelo y probá de nuevo" },
      },
    });
  });

  afterAll(async () => {
    await reloop.stop();
  });

  it("returns the parsed JSON and sends the same authorization as the old pages, never from the cache", async () => {
    localStorage.setItem("auth_token", "local");
    const api = createApiClient({ baseUrl: reloop.baseUrl });

    await expect(api.call(api.rpc.api.me.$get())).resolves.toEqual({ email: "local", name: "Guido" });

    expect(reloop.requests.at(-1)).toMatchObject({ method: "GET", path: "/api/me", authorization: "Bearer local" });
  });

  it("sends a JSON body with the route's method and params", async () => {
    const api = createApiClient({ baseUrl: reloop.baseUrl });

    await expect(
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid: "abc1234567" }, json: { title: "Nuevo" } })),
    ).resolves.toEqual({ vid: "abc1234567", title: "Nuevo" });

    expect(reloop.requests.at(-1)).toMatchObject({
      method: "PATCH",
      json: { title: "Nuevo" },
      contentType: "application/json",
    });
  });

  it("sends a Blob as it is, with its own type (the dictation's audio), keeping the authorization", async () => {
    const api = createApiClient({ baseUrl: reloop.baseUrl });
    const audio = new Blob(["audio crudo"], { type: "audio/mp4" });

    await expect(api.call(api.rpc.api.dictate.$post(undefined, { init: { body: audio } }))).resolves.toEqual({
      text: "hola",
    });

    expect(reloop.requests.at(-1)).toMatchObject({
      body: "audio crudo",
      contentType: "audio/mp4",
      authorization: "Bearer local",
    });
  });

  it("turns Reloop's error answer into an ApiError with the server message, the route and the status", async () => {
    const api = createApiClient({ baseUrl: reloop.baseUrl });

    const error = await api.call(api.rpc.api.trash.$get()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      method: "GET",
      path: "/api/trash",
      status: 404,
      serverMessage: "Ruta desconocida: GET /api/trash",
      userMessage: "Reloop respondió: Ruta desconocida: GET /api/trash (error 404).",
    });
  });

  it("gives the person Reloop's own message of a 409", async () => {
    const api = createApiClient({ baseUrl: reloop.baseUrl });

    const error = await api
      .call(api.rpc.api.watch.request.$post({ json: { vid: "abc1234567" } }))
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ method: "POST", path: "/api/watch/request", status: 409 });
    expect((error as ApiError).userMessage).toBe(
      "Reloop respondió: Faro está apagado: prendelo y probá de nuevo (error 409).",
    );
  });

  it("keeps the request id Reloop sends so the person can pass it on", async () => {
    const api = createApiClient({ baseUrl: reloop.baseUrl });

    const error = await api.call(api.rpc.api.storage.$get()).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 500, requestId: "8f00abc-EZE" });
    expect((error as ApiError).userMessage).toBe("Reloop respondió: R2 no respondió (error 500, pedido 8f00abc-EZE).");
  });

  it("says Reloop answered something that is not JSON instead of failing to parse", async () => {
    const api = createApiClient({ baseUrl: reloop.baseUrl });

    const error = await api.call(api.rpc.api.styles.$get()).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 200, path: "/api/styles" });
    expect((error as ApiError).userMessage).toBe("Reloop respondió algo que no es JSON en /api/styles.");
    expect((error as ApiError).cause).toBeInstanceOf(SyntaxError);
  });

  it("says Reloop is off, and how to turn it on, when nothing answers", async () => {
    const api = createApiClient({ baseUrl: await closedReloopUrl() });

    const error = await api.call(api.rpc.api.me.$get()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, method: "GET", path: "/api/me" });
    expect((error as ApiError).userMessage).toBe(
      "No hay conexión con Reloop. Fijate que esté prendido (python tools/reloop.py open) y probá de nuevo.",
    );
    expect((error as ApiError).message).toContain("ApiClient:request failed: GET /api/me");
  });
});
