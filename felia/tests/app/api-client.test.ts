/**
 * The Solid app's API client against a real HTTP server that answers like Felia: what reaches the person when Felia
 * answers well, answers an error, answers something that is not JSON or is off.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError, createApiClient } from "../../web/src/app/api/api-client.ts";
import { closedFeliaUrl, startFakeFelia, type FakeFelia } from "./fake-felia.ts";

describe("createApiClient", () => {
  let felia: FakeFelia;

  beforeAll(async () => {
    felia = await startFakeFelia({
      "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
      "GET /api/roto": { status: 200, body: "<html>no es JSON</html>" },
      "GET /api/falla": { status: 500, body: { error: "R2 no respondió" }, headers: { "cf-ray": "8f00abc-EZE" } },
      "PATCH /api/meta/abc1234567": { status: 200, body: { ok: true } },
      "POST /api/dictate": { status: 200, body: { text: "hola" } },
    });
  });

  afterAll(async () => {
    await felia.stop();
  });

  it("returns the parsed JSON and sends the same authorization as the old pages", async () => {
    localStorage.setItem("felia_token", "local");
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(api.get("/api/me")).resolves.toEqual({ email: "local", name: "Guido" });

    expect(felia.requests.at(-1)).toMatchObject({ method: "GET", path: "/api/me", authorization: "Bearer local" });
  });

  it("sends a JSON body with the method it was given", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(api.send("PATCH", "/api/meta/abc1234567", { title: "Nuevo" })).resolves.toEqual({ ok: true });
  });

  it("sends a Blob (the dictation's audio) as is, with its own type, not as JSON", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(api.send("POST", "/api/dictate", new Blob(["audio"], { type: "audio/webm" }))).resolves.toEqual({
      text: "hola",
    });

    expect(felia.requests.at(-1)).toMatchObject({ contentType: "audio/webm", body: "audio" });
  });

  it("turns Felia's error answer into an ApiError with the server message, the route and the status", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api.get("/api/no-existe").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      method: "GET",
      path: "/api/no-existe",
      status: 404,
      serverMessage: "Ruta desconocida: GET /api/no-existe",
      userMessage: "Felia respondió: Ruta desconocida: GET /api/no-existe (error 404).",
    });
  });

  it("keeps the request id Felia sends so the person can pass it on", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api.get("/api/falla").catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 500, requestId: "8f00abc-EZE" });
    expect((error as ApiError).userMessage).toBe("Felia respondió: R2 no respondió (error 500, pedido 8f00abc-EZE).");
  });

  it("says Felia answered something that is not JSON instead of failing to parse", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    const error = await api.get("/api/roto").catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 200, path: "/api/roto" });
    expect((error as ApiError).userMessage).toBe("Felia respondió algo que no es JSON en /api/roto.");
    expect((error as ApiError).cause).toBeInstanceOf(SyntaxError);
  });

  it("says Felia is off, and how to turn it on, when nothing answers", async () => {
    const api = createApiClient({ baseUrl: await closedFeliaUrl() });

    const error = await api.get("/api/me").catch((caught: unknown) => caught);

    expect(error).toMatchObject({ status: 0, path: "/api/me" });
    expect((error as ApiError).userMessage).toBe(
      "No hay conexión con Felia. Fijate que esté prendida (python tools/felia.py open) y probá de nuevo.",
    );
    expect((error as ApiError).message).toContain("ApiClient:request failed: GET /api/me");
  });
});
