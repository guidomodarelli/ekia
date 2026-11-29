/**
 * Uploading a recording of «Nuevo video» to Felia, against a server that answers like `_worker.js`: the video is
 * created, its thumbnail goes up, the file goes in pieces (a piece that fails is tried again) and the upload is
 * closed. A retry after a failure continues where it stopped instead of creating another video.
 */
import { Blob as NodeBlob } from "node:buffer";
import { afterEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { createUploadJob, uploadRecording } from "../../web/src/app/routes/library/recorder/upload.ts";
import { startFakeFelia, type FakeFelia, type FakeRoutes } from "./fake-felia.ts";

/** Node's Blob: Node's fetch (the one the tests use) cannot read jsdom's. */
const blobOf = (bytes: number, type: string) => new NodeBlob([new Uint8Array(bytes)], { type }) as unknown as Blob;

let felia: FakeFelia | null = null;

async function startUploadFelia(extra: FakeRoutes = {}): Promise<FakeFelia> {
  felia = await startFakeFelia({
    "POST /api/upload/start": { status: 200, body: { vid: "d000000001" } },
    "PUT /api/thumb/d000000001": { status: 200, body: { ok: true } },
    "POST /api/upload/open?vid=d000000001&kind=v&type=video%2Fmp4": { status: 200, body: { uploadId: "up 1" } },
    "PUT /api/upload/part?vid=d000000001&kind=v&uploadId=up%201&n=1": {
      status: 200,
      body: { partNumber: 1, etag: "a" },
    },
    "PUT /api/upload/part?vid=d000000001&kind=v&uploadId=up%201&n=2": {
      status: 200,
      body: { partNumber: 2, etag: "b" },
    },
    "POST /api/upload/finish": { status: 200, body: { ok: true } },
    ...extra,
  });
  return felia;
}

afterEach(async () => {
  await felia?.stop();
  felia = null;
});

describe("uploadRecording", () => {
  it("creates the video, uploads its thumbnail and the file in pieces, and closes the upload", async () => {
    const server = await startUploadFelia();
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
    expect(server.requests[0]?.body).toEqual({
      title: "Mi video",
      type: "video/mp4",
      duration: 12.5,
      camIn: true,
      w: 1920,
      h: 1080,
      fps: 30,
      folder: "reels",
    });
    expect(server.requests[5]?.body).toEqual({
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
    const server = await startUploadFelia({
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
      userMessage: "Felia respondió: R2 no respondió (error 500).",
    });
    await expect(uploadRecording(api, job, options)).resolves.toBe("d000000001");

    expect(server.requests.filter((request) => request.path === "/api/upload/start")).toHaveLength(1);
    expect(job.title).toMatch(/^Video del /); // an empty title gets the day's
  });
});
