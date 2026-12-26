// @vitest-environment node
/**
 * The upload (start, multipart, thumbnail), the files (`/raw`, `/cam`, `/thumb`, with ranges) and the pages: the app's
 * shell with each route's `<head>` (the link preview of `/v/<id>`) and the 404 page for the rest.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MANNEQUIN_MODEL_PATH } from "../../web/src/app/routes/preproduction/camera/mannequin-model.ts";
import { MANNEQUIN_MODEL_FILE } from "../app/mannequin-model-file.ts";
import { addVideo, startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;

beforeAll(async () => {
  reloop = await startTestServer({ LOCAL_MODE: "1", OWNER_NAME: "Guido" });
});
afterAll(() => reloop.stop());

/** Uploads `bytes` as the screen video of a new video, in one multipart part. Returns its id. */
async function uploadVideo(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const [, started] = await reloop.json<{ vid: string }>("POST", "/api/upload/start", {
    json: { title: 'Con "comillas" <b>', duration: 1 },
  });
  const [opened, upload] = await reloop.json<{ uploadId: string }>(
    "POST",
    `/api/upload/open?vid=${started.vid}&type=video/mp4`,
  );
  expect(opened).toBe(200);
  const [parted, part] = await reloop.json(
    "PUT",
    `/api/upload/part?vid=${started.vid}&uploadId=${encodeURIComponent(upload.uploadId)}&n=1`,
    {
      body: new Blob([bytes]),
    },
  );
  expect(parted).toBe(200);
  const [finished, done] = await reloop.json("POST", "/api/upload/finish", {
    json: { vid: started.vid, uploadId: upload.uploadId, parts: [part] },
  });
  expect([finished, done]).toEqual([200, { url: `http://127.0.0.1:8795/v/${started.vid}` }]);
  return started.vid;
}

describe("upload and files", () => {
  it("serves the uploaded video whole and by ranges", async () => {
    const bytes = new Uint8Array(1000).map((_, index) => index % 256);
    const vid = await uploadVideo(bytes);
    const whole = await reloop.request("GET", `/raw/${vid}`);
    expect([
      whole.status,
      whole.headers.get("content-type"),
      whole.headers.get("content-length"),
      whole.headers.get("access-control-allow-origin"),
    ]).toEqual([200, "video/mp4", "1000", "*"]);
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(bytes);
    const range = await reloop.request("GET", `/raw/${vid}`, { headers: { range: "bytes=10-19" } });
    expect([range.status, range.headers.get("content-range"), range.headers.get("content-length")]).toEqual([
      206,
      "bytes 10-19/1000",
      "10",
    ]);
    expect([...new Uint8Array(await range.arrayBuffer())]).toEqual(Array.from(bytes.slice(10, 20)));
    const download = await reloop.request("GET", `/raw/${vid}?download=1`);
    expect(download.headers.get("content-disposition")).toBe(`attachment; filename="reloop-${vid}.mp4"`);
  });

  it("refuses a title over its limit without creating the video, and takes one just at it", async () => {
    const count = async () => (await reloop.json<unknown[]>("GET", "/api/videos"))[1].length;
    const before = await count();
    expect(await reloop.json("POST", "/api/upload/start", { json: { title: "T".repeat(201) } })).toEqual([
      400,
      { error: "El título tiene 201 caracteres y se admiten hasta 200: acortá el texto" },
    ]);
    expect(await count()).toBe(before);
    const [status, started] = await reloop.json<{ vid: string }>("POST", "/api/upload/start", {
      json: { title: "T".repeat(200) },
    });
    expect(status).toBe(200);
    expect((await reloop.json<{ title: string }>("GET", `/api/meta/${started.vid}`))[1].title).toHaveLength(200);
  });

  it("refuses a file type the browser could run, and answers 404 for a missing file", async () => {
    const vid = await addVideo(reloop);
    expect(await reloop.json("POST", `/api/upload/open?vid=${vid}&type=text/html`)).toEqual([
      400,
      { error: "Ese tipo de archivo no se puede subir" },
    ]);
    expect(await reloop.json("POST", "/api/upload/open?vid=nope")).toEqual([400, { error: "id" }]);
    const missing = await reloop.request("GET", "/raw/0123456789");
    expect([missing.status, await missing.text()]).toEqual([404, "No existe"]);
    const noThumb = await reloop.request("GET", "/thumb/0123456789");
    expect([noThumb.status, await noThumb.text()]).toEqual([404, "sin miniatura"]);
  });

  it("keeps and serves the thumbnail", async () => {
    const vid = await addVideo(reloop);
    expect(await reloop.json("PUT", `/api/thumb/${vid}`, { body: "jpeg" })).toEqual([200, { ok: true }]);
    const thumb = await reloop.request("GET", `/thumb/${vid}`);
    expect([
      thumb.status,
      thumb.headers.get("content-type"),
      thumb.headers.get("cache-control"),
      await thumb.text(),
    ]).toEqual([200, "image/jpeg", "public, max-age=86400", "jpeg"]);
  });

  it("never serves a stored page as a page", async () => {
    await reloop.bucket.put("v/abcdefabcd", "<script>alert(1)</script>", {
      httpMetadata: { contentType: "text/html" },
    });
    const raw = await reloop.request("GET", "/raw/abcdefabcd");
    expect(raw.headers.get("content-security-policy")).toBe("sandbox");
  });
});

describe("pages", () => {
  it("/v/<id> is the app with the video's title and link preview, and the local script first", async () => {
    const vid = await uploadVideo(new Uint8Array(10));
    const page = await reloop.request("GET", `/v/${vid}`);
    const html = await page.text();
    expect([page.status, page.headers.get("content-type"), page.headers.get("cache-control")]).toEqual([
      200,
      "text/html; charset=utf-8",
      "no-store",
    ]);
    expect(html).toContain("<title>Con comillas b · Reloop</title>");
    expect(html).toContain(`<meta property="og:image" content="http://127.0.0.1:8795/thumb/${vid}">`);
    expect(html).toMatch(
      /^<!doctype html><html lang="es"><head><script>window\.RELOOP_LOCAL=1;window\.RELOOP_OWNER="Guido";/,
    );
    expect(html).not.toContain("<!--reloop:head-->");
  });

  it("/v/<id> of a video that does not exist is a 404", async () => {
    const page = await reloop.request("GET", "/v/0123456789");
    const issue =
      "ERROR: El enlace va a una página vacía. POR QUÉ: Aunque el video no esté, se necesita una salida. CÓMO: Devolvé la app con estado 404 sin vista previa de un video inexistente.";
    expect(page.status, `${issue}`).toBe(404);
    expect(page.headers.get("content-type"), `${issue}`).toContain("text/html");
    const html = await page.text();
    expect(html, `${issue}`).toContain("<title>Video no disponible | Reloop</title>");
    expect(html, `${issue}`).not.toContain("og:image");
  });

  it("each route of app-routes.json gets the app with its title", async () => {
    const page = await reloop.request("GET", "/preproduction");
    expect([page.status, (await page.text()).includes("<title>Guiones | Reloop</title>")]).toEqual([200, true]);
  });

  it("serves the camera viewer's mannequin as the very file of web/public, and a 404 for a model that is not there", async () => {
    const model = await reloop.request("GET", MANNEQUIN_MODEL_PATH);
    expect([model.status, model.headers.get("content-type")]).toEqual([200, "model/gltf-binary"]);
    expect(
      Buffer.from(await model.arrayBuffer()).equals(readFileSync(MANNEQUIN_MODEL_FILE)),
      "ERROR: Reloop no sirve mannequin.glb tal cual está en web/public/models. POR QUÉ: el visor de cámara se queda sin maniquí. CÓMO: revisá que web/src/server/routes no atienda /models/* y que el archivo esté en web/public/models/.",
    ).toBe(true);
    const missing = await reloop.request("GET", "/models/no-existe.glb");
    expect(missing.status).toBe(404);
  });

  it("serves the static files and the 404 page for the rest", async () => {
    const css = await reloop.request("GET", "/tw.css");
    expect([css.status, await css.text()]).toEqual([200, "body {}"]);
    const missing = await reloop.request("GET", "/no-hay-nada", {
      headers: { accept: "text/html", "sec-fetch-mode": "navigate" },
    });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("<");
  });
});
