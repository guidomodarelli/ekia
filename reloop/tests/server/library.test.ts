// @vitest-environment node
/** The library's routes: videos, folders, bulk actions, trash, storage and the robots' statuses. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;
let online: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
  online = await startTestServer({ LOCAL_MODE: "0", SESSION_SECRET: "secret" });
});
afterAll(async () => {
  await reloop.stop();
  await online.stop();
});

type Row = {
  vid: string;
  title: string;
  status: string | null;
  folder: string | null;
  pinnedAt: string | null;
  size: number;
};

describe("videos", () => {
  it("lists what was uploaded, newest first, with its size", async () => {
    const first = await addVideo(reloop, { created: "2026-11-01T10:00:00.000Z" });
    const second = await addVideo(reloop, { created: "2026-11-02T10:00:00.000Z" });
    const [status, rows] = await reloop.json<Row[]>("GET", "/api/videos");
    expect(status).toBe(200);
    expect(rows.filter((row) => [first, second].includes(row.vid)).map((row) => row.vid)).toEqual([second, first]);
    expect(rows.find((row) => row.vid === first)).toMatchObject({ title: "Video de prueba", status: null, size: 18 });
  });

  it("needs the owner off the computer", async () => {
    expect(await online.json("GET", "/api/videos")).toEqual([401, { error: "clave incorrecta" }]);
  });

  it("answers the statuses robots ask for, only for the ids given", async () => {
    const vid = await addVideo(reloop, { status: "review" });
    await reloop.request("GET", "/api/videos");
    const [status, body] = await reloop.json("GET", `/api/statuses?vids=${vid},zzz`);
    expect([status, body]).toEqual([200, { [vid]: { status: "review", comments: 0 } }]);
  });
});

describe("folders", () => {
  it("creates, refuses a duplicate name, renames and deletes moving its videos up", async () => {
    const [created, folder] = await reloop.json<{ id: string; name: string }>("POST", "/api/folders", {
      json: { name: "  Mis   reels " },
    });
    expect([created, folder.name]).toEqual([200, "Mis reels"]);
    expect(await reloop.json("POST", "/api/folders", { json: { name: "mis reels" } })).toEqual([
      409,
      { error: 'Ya tenés una carpeta "Mis reels" acá' },
    ]);
    const [renamed, renamedFolder] = await reloop.json("PATCH", `/api/folders/${folder.id}`, {
      json: { name: "Otros" },
    });
    expect([renamed, renamedFolder]).toMatchObject([200, { id: folder.id, name: "Otros" }]);
    const vid = await addVideo(reloop, { folder: folder.id });
    expect(await reloop.json("DELETE", `/api/folders/${folder.id}`)).toEqual([200, { ok: true }]);
    const [, meta] = await reloop.json<{ folder: string | null }>("GET", `/api/meta/${vid}`);
    expect(meta.folder).toBeNull();
  });

  it("refuses a name over its limit instead of cutting it, when creating and when renaming", async () => {
    const refusal = [
      400,
      { error: "El nombre de la carpeta tiene 61 caracteres y se admiten hasta 60: acortá el texto" },
    ];
    expect(await reloop.json("POST", "/api/folders", { json: { name: `  ${"c".repeat(61)} ` } })).toEqual(refusal);
    expect(await reloop.json("PATCH", "/api/folders/reels", { json: { name: "c".repeat(61) } })).toEqual(refusal);
  });

  it("starts with the seed folders", async () => {
    const [status, folders] = await reloop.json<{ id: string }[]>("GET", "/api/folders");
    expect(status).toBe(200);
    expect(folders.map((folder) => folder.id)).toEqual(expect.arrayContaining(["reels", "podcast", "anuncios"]));
  });

  it("refuses an empty name and an unknown folder", async () => {
    expect(
      await reloop.json("POST", "/api/folders", { body: "{ roto", headers: { "content-type": "application/json" } }),
    ).toEqual([400, { error: "Poné un nombre para la carpeta" }]);
    expect(await reloop.json("PATCH", "/api/folders/noexiste", { json: { name: "X" } })).toEqual([
      404,
      { error: "Esa carpeta no existe" },
    ]);
  });
});

describe("bulk actions and trash", () => {
  it("moves, pins, changes the status, trashes, restores and purges", async () => {
    const vid = await addVideo(reloop);
    const bulk = (json: unknown) => reloop.json("POST", "/api/videos/bulk", { json });
    expect(await bulk({ vids: [vid], action: "move", value: "reels" })).toEqual([200, { ok: true, n: 1 }]);
    expect(await bulk({ vids: [vid], action: "pin" })).toEqual([200, { ok: true, n: 1 }]);
    expect(await bulk({ vids: [vid], action: "status", value: "approved" })).toEqual([200, { ok: true, n: 1 }]);
    const [, meta] = await reloop.json<{ folder: string; pinnedAt: string; status: string }>("GET", `/api/meta/${vid}`);
    expect([meta.folder, typeof meta.pinnedAt, meta.status]).toEqual(["reels", "string", "approved"]);

    expect(await bulk({ vids: [vid], action: "delete" })).toEqual([200, { ok: true, n: 1, trashed: true, days: 30 }]);
    const [, rows] = await reloop.json<Row[]>("GET", "/api/videos");
    expect(rows.some((row) => row.vid === vid)).toBe(false);
    const [trashStatus, trash] = await reloop.json<{ days: number; purged: number; videos: Row[] }>(
      "GET",
      "/api/trash",
    );
    expect([trashStatus, trash.days, trash.videos.some((row) => row.vid === vid)]).toEqual([200, 30, true]);

    expect(await bulk({ vids: [vid], action: "restore" })).toEqual([200, { ok: true, n: 1, trashed: false, days: 30 }]);
    expect(await bulk({ vids: [vid], action: "purge" })).toEqual([200, { ok: true, n: 0 }]);
    await bulk({ vids: [vid], action: "delete" });
    expect(await bulk({ vids: [vid], action: "purge" })).toEqual([200, { ok: true, n: 1 }]);
    expect(await reloop.json("GET", `/api/meta/${vid}`)).toEqual([404, { error: "no existe" }]);
  });

  it("refuses no videos, an unknown action, a missing folder and an unknown status", async () => {
    const vid = await addVideo(reloop);
    const bulk = (json: unknown) => reloop.json("POST", "/api/videos/bulk", { json });
    expect(await bulk({ vids: [], action: "pin" })).toEqual([400, { error: "No elegiste videos" }]);
    expect(await bulk({ vids: [vid], action: "volar" })).toEqual([
      400,
      { error: "Acción desconocida «volar»: puede ser move, pin, unpin, status, delete, restore o purge" },
    ]);
    expect(await bulk({ vids: [vid], action: "move", value: "nada" })).toEqual([
      400,
      { error: "Esa carpeta no existe" },
    ]);
    expect(await bulk({ vids: [vid], action: "status", value: "x" })).toEqual([400, { error: "estado" }]);
  });

  it("DELETE of one video sends it to the trash, and says when it does not exist", async () => {
    const vid = await addVideo(reloop);
    expect(await reloop.json("DELETE", `/api/videos/${vid}`)).toEqual([200, { ok: true, trashed: true, days: 30 }]);
    expect(await reloop.json("DELETE", "/api/videos/0000000000")).toEqual([404, { error: "no existe" }]);
    expect(await reloop.json("DELETE", "/api/videos/nope")).toEqual([400, { error: "id" }]);
  });
});

describe("storage and log", () => {
  it("adds up the bucket and the hidden uploads", async () => {
    await reloop.bucket.put("v/aaaaaaaaaa", "12345", { customMetadata: { hidden: "1" } });
    const [status, body] = await reloop.json<{ bytes: number; hiddenBytes: number; limit: number }>(
      "GET",
      "/api/storage",
    );
    expect(status).toBe(200);
    expect(body.hiddenBytes).toBe(5);
    expect(body.bytes).toBeGreaterThanOrEqual(5);
    expect(body.limit).toBe(10 * 1024 ** 3);
  });

  it("keeps what the recorder logs", async () => {
    expect(await reloop.json("POST", "/api/log", { body: "algo pasó" })).toEqual([200, { ok: true }]);
    const logs = await reloop.bucket.list({ prefix: "log/" });
    expect(logs.objects.length).toBeGreaterThan(0);
  });
});
