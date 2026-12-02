/**
 * What the camera viewer loads when it opens (`load-camera-stage.ts`), against a real server with Reloop's models
 * (`web/public`): the room (the places the shots use, the furniture and the mannequin) when they all load, and today's
 * set, with a short notice for the person, when a place or the furniture does not (the mannequin is enough for it).
 * The realistic props (the alarm clock) load only when a shot has them, and one that does not load is left out.
 * The server sends the places without their texture (jsdom decodes no images: the browser does).
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadCameraStage } from "../../web/src/app/routes/preproduction/camera/load-camera-stage.ts";
import { withoutTexture } from "./room-model-files.ts";

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "public");
let server: Server;
let base = "";
/** The files the server pretends it does not have (a Reloop compiled without them). */
const missing = new Set<string>();

beforeAll(async () => {
  server = createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const file = path.join(PUBLIC_DIR, ...name.split("/").filter(Boolean));
    if (missing.has(name) || !file.startsWith(PUBLIC_DIR) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    // the places and the furniture without their texture: jsdom decodes no images (the browser does)
    const bytes = readFileSync(file);
    response.writeHead(200, { "content-type": "model/gltf-binary" });
    response.end(name.includes("mannequin") ? bytes : withoutTexture(bytes));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("loading the camera viewer's 3D", () => {
  it("loads the room when the places of its shots, the furniture and the mannequin load", async () => {
    missing.clear();
    const loaded = await loadCameraStage(["living", "abierto"], base);
    expect(loaded.kind).toBe("room");
    if (loaded.kind !== "room") return;
    expect([...loaded.models.places.keys()].sort()).toEqual(["abierto", "living"]);
    expect(loaded.models.furniture.getObjectByName("furniture-desk")).toBeTruthy();
    expect(loaded.models.mannequin.getObjectByName("mannequin")).toBeTruthy();
  }, 30_000);

  it("loads the alarm clock only when a shot has it, and the room without it when it does not load", async () => {
    missing.clear();
    const loaded = await loadCameraStage(["estudio"], base, ["alarmClock"]);
    expect(loaded.kind).toBe("room");
    if (loaded.kind !== "room") return;
    expect(loaded.models.props.get("alarmClock")?.getObjectByName("prop-clock-lying")).toBeTruthy();
    const withoutClock = await loadCameraStage(["estudio"], base);
    expect(withoutClock.kind === "room" && withoutClock.models.props.size).toBe(0);

    missing.add("/models/prop-clock.glb");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = await loadCameraStage(["estudio"], base, ["alarmClock"]);
    expect(broken.kind, "sin el reloj, la habitación sigue: no vuelve el set").toBe("room");
    if (broken.kind !== "room") return;
    expect(broken.models.props.size).toBe(0);
    // the console says which file, what the server answered and how to make it again
    expect(String(error.mock.calls[0]?.[0])).toMatch(
      /load-camera-stage.*alarmClock.*prop-clock\.glb.*404.*simready\.py/,
    );
    error.mockRestore();
  }, 30_000);

  it("goes back to today's set, saying so, when a place does not load", async () => {
    missing.clear();
    missing.add("/models/place-living.glb");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const loaded = await loadCameraStage(["living"], base);
    expect(loaded.kind).toBe("set");
    if (loaded.kind !== "set") return;
    expect(loaded.notice).toMatch(/habitación.*set de siempre/);
    expect(loaded.mannequinModel.getObjectByName("mannequin")).toBeTruthy();
    // the console says which file and what the server answered, for whoever fixes it
    expect(String(error.mock.calls[0]?.[0])).toMatch(/load-camera-stage.*place-living\.glb.*404/);
    error.mockRestore();
  }, 30_000);
});
