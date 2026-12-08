// @vitest-environment node
/**
 * Los archivos de las pantallas de una historia (`/api/stories/:id/files`): la foto o el video de cada una. El tipo sale
 * de los primeros bytes (nunca de lo que dice quien lo manda), los videos no se cargan enteros en memoria (se escriben
 * por partes) y se leen con `Range`. Un archivo se sube antes de que la pantalla lo nombre y no se borra mientras su
 * historia exista: se va al vaciar la papelera.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { refuseHeavyStoryFile } from "../../web/src/server/storage/story-files.ts";
import { ApiFailure } from "../../web/src/server/http.ts";
import { startTestServer, type TestServer } from "./server-harness.ts";

let reloop: TestServer;

beforeAll(async () => {
  reloop = await startTestServer();
});
afterAll(async () => {
  await reloop.stop();
});

type Media = { id: string; name: string; type: string; bytes: number };
type Story = { id: string; updatedAt: string; frames: { id: string; media: Media | null }[] };

const MEGABYTE = 1024 * 1024;
const HEX_FILE_ID = /^[a-f0-9]{32}$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
/** Bytes that begin like a file of that type and go on with a pattern a test can check. */
function fileBytes(signature: number[], length: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index++) bytes[index] = (index * 7 + seed) % 251;
  bytes.set(signature);
  return bytes;
}
const png = (length = 64, seed = 1) => fileBytes(PNG_SIGNATURE, length, seed);
const jpeg = (length = 64) => fileBytes([0xff, 0xd8, 0xff, 0xe0], length);
const webp = (length = 64) => fileBytes([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP")], length);
const mp4 = (length = 64) => fileBytes([0, 0, 0, 0x18, ...ascii("ftypisom")], length);
const mov = (length = 64) => fileBytes([0, 0, 0, 0x14, ...ascii("ftypqt  ")], length);
const sha = (bytes: Uint8Array | ArrayBuffer) => createHash("sha256").update(new Uint8Array(bytes)).digest("hex");

const get = async (path: string) => (await reloop.request("GET", path)).status;

async function createStory(): Promise<Story> {
  const [status, story] = await reloop.json<Story>("POST", "/api/stories", {
    json: { title: "Con archivos", frames: [{ visual: "Una foto" }, { visual: "Un video" }] },
  });
  expect(status).toBe(200);
  return story;
}

/** Sube un archivo como lo hace la página: el archivo mismo como cuerpo y su nombre en la query. */
async function upload(storyId: string, bytes: Uint8Array, name = "archivo", headers: Record<string, string> = {}) {
  const answer = await reloop.request("POST", `/api/stories/${storyId}/files?name=${encodeURIComponent(name)}`, {
    body: bytes as BodyInit,
    headers,
  });
  const text = await answer.text();
  return { status: answer.status, body: JSON.parse(text) as Media & { error?: string } };
}

/** Uploads a body that arrives in chunks and never says its size (what a page sends a big file as). */
async function uploadInChunks(storyId: string, chunks: Uint8Array[]) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const answer = await reloop.request("POST", `/api/stories/${storyId}/files?name=grande`, {
    body: stream as unknown as BodyInit,
    duplex: "half",
  });
  return { status: answer.status, body: JSON.parse(await answer.text()) as Media & { error?: string } };
}

describe("uploading a file of a story", () => {
  it("keeps a photo under its story, named by what is in it: the type comes from its bytes, never from what the sender says", async () => {
    const story = await createStory();
    const bytes = png(200);
    // the sender says it is a web page: the bytes say PNG
    const { status, body } = await upload(story.id, bytes, "foto del día.png", { "content-type": "text/html" });
    expect(status).toBe(200);
    expect(body).toEqual({
      id: expect.stringMatching(HEX_FILE_ID),
      name: "foto del día.png",
      type: "image/png",
      bytes: 200,
    });
    expect(body.id).toBe(sha(bytes).slice(0, 32));
    const stored = await reloop.bucket.get(`stories/files/${story.id}/${body.id}`);
    expect(sha(await (stored as unknown as { arrayBuffer(): Promise<ArrayBuffer> }).arrayBuffer())).toBe(sha(bytes));
  });

  it("finds the same photo when it is uploaded twice, and a different one when its content differs", async () => {
    const story = await createStory();
    const first = await upload(story.id, png(80, 1), "a.png");
    const again = await upload(story.id, png(80, 1), "otro-nombre.png");
    const other = await upload(story.id, png(80, 2), "b.png");
    expect(again.body.id).toBe(first.body.id);
    expect(other.body.id).not.toBe(first.body.id);
  });

  it.each([
    ["a JPEG", jpeg(), "image/jpeg", "foto.JPG", "foto.jpg"],
    ["a WebP", webp(), "image/webp", "foto", "foto.webp"],
    ["an MP4 video", mp4(), "video/mp4", "clip.mp4", "clip.mp4"],
    ["a QuickTime video", mov(), "video/quicktime", "Mi video.MOV", "Mi video.mov"],
    ["a PNG with the extension of another type", png(), "image/png", "foto.jpg", "foto.jpg.png"],
  ])("takes %s, and gives its name the extension of its type", async (_label, bytes, type, sent, shownName) => {
    const story = await createStory();
    const { status, body } = await upload(story.id, bytes, sent);
    expect([status, body.type, body.name]).toEqual([200, type, shownName]);
    const folder = type.startsWith("video/") ? "videos" : "files";
    expect(await reloop.bucket.get(`stories/${folder}/${story.id}/${body.id}`)).not.toBeNull();
  });

  it("cleans the name: no path, no characters a file cannot have, and a name when nothing is left", async () => {
    const story = await createStory();
    expect((await upload(story.id, png(), "C:\\fotos\\..\\una:foto?.png")).body.name).toBe("una foto.png");
    expect((await upload(story.id, png(70), "")).body.name).toBe("archivo.png");
    expect((await upload(story.id, png(71), `${"n".repeat(300)}.png`)).body.name.length).toBe(120);
  });

  it.each([
    ["a GIF", new Uint8Array([...ascii("GIF89a"), 1, 2, 3, 4, 5, 6, 7, 8])],
    ["a PDF", new Uint8Array([...ascii("%PDF-1.7 "), 1, 2, 3, 4])],
    ["a web page", new Uint8Array(ascii("<html><script>alert(1)</script></html>"))],
    ["an SVG", new Uint8Array(ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))],
    ["an iPhone photo (HEIC)", fileBytes([0, 0, 0, 0x18, ...ascii("ftypheic")], 64)],
    ["text", new Uint8Array(ascii("una foto, de verdad"))],
    ["a file too short to have a type", new Uint8Array([0x89, 0x50])],
  ])("refuses %s, whatever type the sender says, and keeps nothing", async (_label, bytes) => {
    const story = await createStory();
    const { status, body } = await upload(story.id, bytes, "foto.png", { "content-type": "image/png" });
    expect([status, body.error]).toEqual([
      400,
      expect.stringContaining("tiene que ser una foto (PNG, JPG o WEBP) o un video (MP4 o MOV)"),
    ]);
    const kept = await reloop.bucket.list({ prefix: `stories/files/${story.id}/` });
    expect(kept.objects).toEqual([]);
  });

  it("refuses an empty file", async () => {
    const story = await createStory();
    const { status, body } = await upload(story.id, new Uint8Array(0), "vacio.png");
    expect([status, body.error]).toEqual([400, "El archivo está vacío"]);
  });

  it("refuses a photo over 20 MB saying the limit, and takes one of exactly 20 MB", async () => {
    const story = await createStory();
    const heavy = await upload(story.id, png(20 * MEGABYTE + 1));
    expect([heavy.status, heavy.body.error]).toEqual([413, expect.stringContaining("20 MB")]);
    expect((await reloop.bucket.list({ prefix: `stories/files/${story.id}/` })).objects).toEqual([]);
    expect((await upload(story.id, png(20 * MEGABYTE, 3))).status).toBe(200);
  });

  it("refuses a photo that grows past 20 MB without having said its size, and keeps nothing", async () => {
    const story = await createStory();
    const { status, body } = await uploadInChunks(story.id, [png(10 * MEGABYTE), fileBytes([], 10 * MEGABYTE + 1)]);
    expect([status, body.error]).toEqual([413, expect.stringContaining("20 MB")]);
    expect((await reloop.bucket.list({ prefix: `stories/files/${story.id}/` })).objects).toEqual([]);
  });

  it("refuses a video that grows past 100 MB, stops writing it and leaves no part behind", async () => {
    const story = await createStory();
    const parts = [mp4(8 * MEGABYTE), ...Array.from({ length: 12 }, () => fileBytes([], 8 * MEGABYTE))];
    const { status, body } = await uploadInChunks(story.id, parts);
    expect([status, body.error]).toEqual([413, expect.stringContaining("100 MB")]);
    expect((await reloop.bucket.list({ prefix: `stories/videos/${story.id}/` })).objects).toEqual([]);
  });

  it("answers 404 for a story that is not there", async () => {
    const { status, body } = await upload("000000000000", png());
    expect([status, body.error]).toEqual([404, "Esa historia no existe (¿la borraste?)"]);
  });

  it("writes a video bigger than one part by parts, and reads it back identical", async () => {
    const story = await createStory();
    const bytes = mp4(17 * MEGABYTE + 5);
    const { status, body } = await upload(story.id, bytes, "largo.mp4");
    expect([status, body.bytes, body.type]).toEqual([200, bytes.length, "video/mp4"]);
    const answer = await reloop.request("GET", `/api/stories/${story.id}/files/${body.id}`);
    expect(answer.status).toBe(200);
    const received = await answer.arrayBuffer();
    expect(received.byteLength).toBe(bytes.length);
    expect(sha(received)).toBe(sha(bytes));
  });
});

async function uploadedVideo() {
  const story = await createStory();
  const bytes = mp4(1000);
  const { body } = await upload(story.id, bytes, "Mi video ñandú.mp4");
  return { story, bytes, media: body, url: `/api/stories/${story.id}/files/${body.id}` };
}

describe("a size that is declared too big", () => {
  it("is refused before reading the file, with the limits of both kinds of file", () => {
    expect(() => refuseHeavyStoryFile(100 * MEGABYTE)).not.toThrow();
    let refused: unknown;
    try {
      refuseHeavyStoryFile(100 * MEGABYTE + 1);
    } catch (caught) {
      refused = caught;
    }
    expect(refused).toBeInstanceOf(ApiFailure);
    expect((refused as ApiFailure).status).toBe(413);
    expect((refused as ApiFailure).body.error).toContain("hasta 20 MB las fotos y 100 MB los videos");
  });
});

describe("a video that says its size is over 100 MB", () => {
  it("is refused with 413 once the sender has finished (not a reset connection), and nothing is kept", async () => {
    const story = await createStory();
    const { status, body } = await upload(story.id, mp4(100 * MEGABYTE + 1));
    expect([status, body.error]).toEqual([413, expect.stringContaining("hasta 20 MB las fotos y 100 MB los videos")]);
    expect((await reloop.bucket.list({ prefix: `stories/videos/${story.id}/` })).objects).toEqual([]);
  });
});

describe("reading a file of a story", () => {
  it("serves it whole, with its type, nosniff and its name, to see or to download", async () => {
    const { bytes, url } = await uploadedVideo();
    const answer = await reloop.request("GET", url);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("video/mp4");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(answer.headers.get("accept-ranges")).toBe("bytes");
    expect(answer.headers.get("content-length")).toBe(String(bytes.length));
    expect(answer.headers.get("content-disposition")).toMatch(
      /^inline; filename="Mi video nandu.mp4"; filename\*=UTF-8''Mi%20video%20%C3%B1and%C3%BA\.mp4$/,
    );
    const download = await reloop.request("GET", `${url}?download=1`);
    expect(download.headers.get("content-disposition")).toMatch(/^attachment; /);
  });

  it("serves a photo that a browser can show but never run as a page", async () => {
    const story = await createStory();
    const { body } = await upload(story.id, png());
    const answer = await reloop.request("GET", `/api/stories/${story.id}/files/${body.id}`);
    expect(answer.headers.get("content-type")).toBe("image/png");
    expect(answer.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it.each([
    ["bytes=0-9", 0, 9],
    ["bytes=990-", 990, 999],
    ["bytes=-10", 990, 999],
    ["bytes=500-5000", 500, 999],
    ["bytes=999-999", 999, 999],
  ])("answers the range %s with 206 and exactly those bytes", async (range, start, end) => {
    const { bytes, url } = await uploadedVideo();
    const answer = await reloop.request("GET", url, { headers: { range } });
    expect(answer.status).toBe(206);
    expect(answer.headers.get("content-range")).toBe(`bytes ${start}-${end}/1000`);
    expect(answer.headers.get("content-length")).toBe(String(end - start + 1));
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(bytes.slice(start, end + 1));
  });

  it.each(["bytes=1000-", "bytes=5000-6000", "bytes=-0"])(
    "answers the range %s, which is outside the file, with 416 and its size",
    async (range) => {
      const { url } = await uploadedVideo();
      const answer = await reloop.request("GET", url, { headers: { range } });
      expect(answer.status).toBe(416);
      expect(answer.headers.get("content-range")).toBe("bytes */1000");
    },
  );

  it.each(["bytes=0-1,5-6", "items=0-5", "bytes=abc", "bytes=9-3", "bytes=-"])(
    "sends the whole file when the range is %s (one this server does not read)",
    async (range) => {
      const { bytes, url } = await uploadedVideo();
      const answer = await reloop.request("GET", url, { headers: { range } });
      expect(answer.status).toBe(200);
      expect((await answer.arrayBuffer()).byteLength).toBe(bytes.length);
    },
  );

  it("answers 404 for an id that is not one, a file that is not there and a story that is not there", async () => {
    const { story, media } = await uploadedVideo();
    expect(await get(`/api/stories/${story.id}/files/no-es-un-id`)).toBe(404);
    expect(await get(`/api/stories/${story.id}/files/${"0".repeat(32)}`)).toBe(404);
    expect(await get(`/api/stories/000000000000/files/${media.id}`)).toBe(404);
    // a file of another story is not this one's
    const other = await createStory();
    expect(await get(`/api/stories/${other.id}/files/${media.id}`)).toBe(404);
  });
});

describe("naming a file on a screen", () => {
  it("fills the file's name, type and size from what was uploaded, and keeps a name the person gave", async () => {
    const story = await createStory();
    const photo = await upload(story.id, png(300), "foto.png");
    const [status, saved] = await reloop.json<Story>("PATCH", `/api/stories/${story.id}`, {
      json: {
        frames: [
          { ...story.frames[0], media: { id: photo.body.id } },
          { ...story.frames[1], media: { id: photo.body.id, name: "Otro nombre", type: "video/mp4", bytes: 5 } },
        ],
        baseUpdatedAt: story.updatedAt,
      },
    });
    expect(status).toBe(200);
    expect(saved.frames[0]!.media).toEqual({ id: photo.body.id, name: "foto.png", type: "image/png", bytes: 300 });
    // what the sender says of the type and size does not count; the name does
    expect(saved.frames[1]!.media).toEqual({
      id: photo.body.id,
      name: "Otro nombre.png",
      type: "image/png",
      bytes: 300,
    });
  });

  it("refuses a file that is not uploaded in this story (another story's, or none), and saves nothing", async () => {
    const story = await createStory();
    const another = await createStory();
    const elsewhere = await upload(another.id, png(90));
    for (const id of [elsewhere.body.id, "f".repeat(32)]) {
      const [status, answer] = await reloop.json<{ error: string }>("PATCH", `/api/stories/${story.id}`, {
        json: { frames: [{ visual: "Con archivo", media: { id } }], baseUpdatedAt: story.updatedAt },
      });
      expect([status, answer.error]).toEqual([
        400,
        expect.stringContaining(`La pantalla 1: el archivo ${id} no está subido en esta historia`),
      ]);
    }
    const [, again] = await reloop.json<Story>("GET", `/api/stories/${story.id}`);
    expect(again.updatedAt).toBe(story.updatedAt);
    // a new story cannot name a file: it has none yet
    const [status] = await reloop.json("POST", "/api/stories", {
      json: { title: "Nueva", frames: [{ media: { id: elsewhere.body.id } }] },
    });
    expect(status).toBe(400);
  });

  it("keeps a screen's file when Claude replaces the story without saying it, and removes it only with null", async () => {
    const story = await createStory();
    const photo = await upload(story.id, png(120), "foto.png");
    const [, withFile] = await reloop.json<Story>("PATCH", `/api/stories/${story.id}`, {
      json: { frames: [{ ...story.frames[0], media: { id: photo.body.id } }], baseUpdatedAt: story.updatedAt },
    });
    const screenId = withFile.frames[0]!.id;
    const [, byClaude] = await reloop.json<Story>("PUT", `/api/stories/${story.id}`, {
      json: { title: "La reescribe Claude", frames: [{ id: screenId, visual: "Otro texto" }] },
    });
    expect(byClaude.frames[0]!.media).toEqual(withFile.frames[0]!.media);
    const [, removed] = await reloop.json<Story>("PUT", `/api/stories/${story.id}`, {
      json: { title: "Sin foto", frames: [{ id: screenId, visual: "Otro texto", media: null }] },
    });
    expect(removed.frames[0]!.media).toBeNull();
    // taking it off the screen never deletes it: the story still has it
    expect((await reloop.request("GET", `/api/stories/${story.id}/files/${photo.body.id}`)).status).toBe(200);
  });
});

describe("the files and the trash", () => {
  it("keeps them while the story is in the trash, so bringing it back finds them", async () => {
    const story = await createStory();
    const photo = await upload(story.id, png(130));
    const video = await upload(story.id, mp4(130));
    await reloop.json("DELETE", `/api/stories/${story.id}`);
    expect(await reloop.bucket.get(`stories/files/${story.id}/${photo.body.id}`)).not.toBeNull();
    await reloop.json("POST", `/api/stories/${story.id}/restore`);
    expect((await reloop.request("GET", `/api/stories/${story.id}/files/${photo.body.id}`)).status).toBe(200);
    expect((await reloop.request("GET", `/api/stories/${story.id}/files/${video.body.id}`)).status).toBe(200);
  });

  it("removes the photos and the videos of a story when its trash is emptied (7 days), and only theirs", async () => {
    const old = await createStory();
    const kept = await createStory();
    await upload(old.id, png(140));
    await upload(old.id, mp4(140));
    const keptPhoto = await upload(kept.id, png(141));
    await reloop.json("DELETE", `/api/stories/${old.id}`);
    const trashed = await (await reloop.bucket.get(`stories/trash/${old.id}.json`))!.json<object>();
    await reloop.bucket.put(
      `stories/trash/${old.id}.json`,
      JSON.stringify({ ...trashed, deletedAt: "2026-01-01T00:00:00.000Z" }),
    );
    const other = await createStory();
    await reloop.json("DELETE", `/api/stories/${other.id}`);
    expect((await reloop.bucket.list({ prefix: `stories/files/${old.id}/` })).objects).toEqual([]);
    expect((await reloop.bucket.list({ prefix: `stories/videos/${old.id}/` })).objects).toEqual([]);
    expect(await reloop.bucket.get(`stories/files/${kept.id}/${keptPhoto.body.id}`)).not.toBeNull();
  });
});
