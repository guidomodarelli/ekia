// @vitest-environment node
/**
 * What every request goes through: only this computer (or the phone door) gets an answer, writes only from Reloop's own
 * pages, and the session (on the computer there is no login; off LOCAL_MODE a signed token).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer } from "./server-harness.ts";

let local: TestServer;
let online: TestServer;

beforeAll(async () => {
  local = await startTestServer({ LOCAL_MODE: "1", OWNER_NAME: "Guido <b>", PHONE_DOOR_KEY: "door-key" });
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret", USERS: "{}" });
});
afterAll(async () => {
  await local.stop();
  await online.stop();
});

describe("only this computer", () => {
  it("answers 403 to another host, also for the pages", async () => {
    const answer = await local.request("GET", "http://reloop.example.com/api/me");
    expect([answer.status, await answer.text()]).toEqual([403, "Reloop solo funciona en esta compu."]);
  });

  it("lets the phone door in with its key", async () => {
    const [status, me] = await local.json("GET", "http://192.168.1.5:8796/api/me", {
      headers: { "x-phone-door": "door-key" },
    });
    expect([status, me]).toEqual([200, { email: "local", name: "Guido b" }]);
  });

  it("refuses writes from another site", async () => {
    const [status, body] = await local.json("POST", "/api/folders", {
      json: { name: "X" },
      headers: { origin: "https://evil.example" },
    });
    expect([status, body]).toEqual([403, { error: "origen no permitido" }]);
  });
});

describe("session", () => {
  it("on the computer the owner is always in", async () => {
    const answer = await local.request("GET", "/api/me");
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(answer.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await answer.json()).toEqual({ email: "local", name: "Guido b" });
  });

  it("off the computer, without a token, /api/me is 401", async () => {
    expect(await online.json("GET", "/api/me")).toEqual([401, { error: "no" }]);
  });

  it("a wrong login is 401 with its message", async () => {
    expect(await online.json("POST", "/api/login", { json: { email: "a@b.c", password: "x" } })).toEqual([
      401,
      { error: "Mail o contraseña incorrectos" },
    ]);
  });

  it("a malformed login body is the same 401", async () => {
    expect(
      await online.json("POST", "/api/login", { body: "{ no json", headers: { "content-type": "application/json" } }),
    ).toEqual([401, { error: "Mail o contraseña incorrectos" }]);
  });
});

describe("server build and unknown routes", () => {
  it("/api/server-build answers the build id", async () => {
    const [status, body] = await local.json<{ id: unknown }>("GET", "/api/server-build");
    expect(status).toBe(200);
    expect(typeof body.id).toBe("string");
  });

  it("an unknown API route is a 404 that names it", async () => {
    expect(await local.json("DELETE", "/api/no-existe/x")).toEqual([
      404,
      { error: "Ruta desconocida: DELETE /api/no-existe/x" },
    ]);
  });
});
