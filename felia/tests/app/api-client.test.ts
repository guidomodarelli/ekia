/**
 * The Solid app's API client against a real HTTP server that answers like Felia: what reaches the person when Felia
 * answers well, answers an error, answers something that is not JSON or is off.
 */
import { Blob as NodeBlob } from "node:buffer";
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
      "PUT /api/upload/part?vid=abc1234567": { status: 200, body: { etag: "e1" } },
    });
  });

  afterAll(async () => {
    await felia.stop();
  });

  it("returns the parsed JSON and sends the same authorization as the old pages", async () => {
    localStorage.setItem("felia_token", "local");
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(api.get("/api/me")).resolves.toEqual({ email: "local", name: "Guido" });

    expect(felia.requests.at(-1)).toEqual({
      method: "GET",
      path: "/api/me",
      authorization: "Bearer local",
      body: null,
    });
  });

  it("sends a JSON body with the method it was given", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });

    await expect(api.send("PATCH", "/api/meta/abc1234567", { title: "Nuevo" })).resolves.toEqual({ ok: true });
    expect(felia.requests.at(-1)?.body).toEqual({ title: "Nuevo" });
  });

  it("sends a file as it is (a recording's piece), not as JSON", async () => {
    const api = createApiClient({ baseUrl: felia.baseUrl });
    // Node's Blob: fetch in the tests is Node's, which cannot read jsdom's Blob (the browser's fetch reads its own)
    const piece = new NodeBlob([new Uint8Array(1234)], { type: "video/mp4" }) as unknown as Blob;

    await expect(api.sendBlob("PUT", "/api/upload/part?vid=abc1234567", piece)).resolves.toEqual({ etag: "e1" });
    expect(felia.requests.at(-1)).toMatchObject({ method: "PUT", body: { bytes: 1234 } });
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
