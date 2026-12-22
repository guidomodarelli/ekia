/**
 * Uploading a recording of «Nuevo video» to Reloop, against a server that answers like `_worker.js`: the video is
 * created, its thumbnail goes up, the file goes in pieces (a piece that fails is tried again) and the upload is
 * closed. A retry after a failure continues where it stopped instead of creating another video.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { createUploadJob, titleOfFile, uploadRecording } from "../../web/src/app/lib/video-upload.ts";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

/** A file of `bytes` zeros with its type. */
const blobOf = (bytes: number, type: string) => new Blob([new Uint8Array(bytes)], { type });

let reloop: FakeReloop | null = null;

async function startUploadReloop(extra: FakeRoutes = {}): Promise<FakeReloop> {
  reloop = await startFakeReloop({
    "POST /api/upload/start": { status: 200, body: { vid: "d000000001" } },
    "PUT /api/thumb/d000000001": { status: 200, body: { ok: true } },
    "POST /api/upload/open?vid=d000000001&kind=v&type=video%2Fmp4": { status: 200, body: { uploadId: "up 1" } },
    "PUT /api/upload/part?vid=d000000001&kind=v&uploadId=up+1&n=1": {
      status: 200,
      body: { partNumber: 1, etag: "a" },
    },
    "PUT /api/upload/part?vid=d000000001&kind=v&uploadId=up+1&n=2": {
      status: 200,
      body: { partNumber: 2, etag: "b" },
    },
    "POST /api/upload/finish": { status: 200, body: { ok: true } },
    ...extra,
  });
  return reloop;
}

afterEach(async () => {
  await reloop?.stop();
  reloop = null;
});

describe("titleOfFile", () => {
  it("shortens a file's long name to what a title takes, without splitting an emoji", () => {
    expect(titleOfFile("crudo.mp4")).toBe("crudo.mp4");
    expect(
      titleOfFile("c".repeat(240)),
      "ERROR: el nombre del archivo pasa el tope del título. POR QUÉ: Reloop rechazaría la subida por un nombre que nadie escribió. CÓMO: titleOfFile en video-upload.ts.",
    ).toBe("c".repeat(200));
    expect(titleOfFile(`${"c".repeat(199)}😀 final`)).toBe("c".repeat(199));
  });
});

describe("uploadRecording", () => {
  it("creates the video, uploads its thumbnail and the file in pieces, and closes the upload", async () => {
    const server = await startUploadReloop();
    const job = createUploadJob({
      title: "Mi video",
      folder: "reels",
      duration: 12.5,
      width: 1920,
      height: 1080,
      withCamera: true,
      video: blobOf(15, "video/mp4"),
      audio: null,
      thumbnail: blobOf(3, "image/jpeg"),
    });
    const progress: string[] = [];

    const vid = await uploadRecording(createApiClient({ baseUrl: server.baseUrl }), job, {
      partBytes: 10,
      local: true,
      onProgress: (percent, text) => progress.push(`${percent} ${text}`),
    });

    expect(vid).toBe("d000000001");
    expect(server.requests.map((request) => `${request.method} ${request.path.split("?")[0]}`)).toEqual([
      "POST /api/upload/start",
      "PUT /api/thumb/d000000001",
      "POST /api/upload/open",
      "PUT /api/upload/part",
      "PUT /api/upload/part",
      "POST /api/upload/finish",
    ]);
    expect(server.requests[0]?.json).toEqual({
      title: "Mi video",
      type: "video/mp4",
      duration: 12.5,
      camIn: true,
      w: 1920,
      h: 1080,
      fps: 30,
      folder: "reels",
    });
    expect(server.requests[5]?.json).toEqual({
      vid: "d000000001",
      kind: "v",
      uploadId: "up 1",
      parts: [
        { partNumber: 1, etag: "a" },
        { partNumber: 2, etag: "b" },
      ],
    });
    expect(progress).toEqual(["50 VIDEO · 50%", "100 VIDEO · 100%"]);
  });

  it("tries a failed piece again, and a retry continues the same video instead of creating another", async () => {
    let finishCalls = 0;
    const server = await startUploadReloop({
      "POST /api/upload/finish": () => {
        finishCalls += 1;
        return finishCalls === 1
          ? { status: 500, body: { error: "R2 no respondió" } }
          : { status: 200, body: { ok: true } };
      },
    });
    const api = createApiClient({ baseUrl: server.baseUrl });
    const job = createUploadJob({
      title: "",
      folder: null,
      duration: 3,
      width: 640,
      height: 480,
      withCamera: false,
      video: blobOf(5, "video/mp4"),
      audio: null,
      thumbnail: null,
    });
    const options = { partBytes: 10, local: true, retryDelayMs: 0, onProgress: () => {} };

    await expect(uploadRecording(api, job, options)).rejects.toMatchObject({
      userMessage: "Reloop respondió: R2 no respondió (error 500).",
    });
    await expect(uploadRecording(api, job, options)).resolves.toBe("d000000001");

    expect(server.requests.filter((request) => request.path === "/api/upload/start")).toHaveLength(1);
    expect(job.title).toMatch(/^Video del /); // an empty title gets the day's
  });
});
