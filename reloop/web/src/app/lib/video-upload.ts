/**
 * Uploading a video to Reloop (`server/routes/upload.ts`): a recording of «Nuevo video», or a raw video dropped in a Contenido a
 * escala project (components/new-project-dialog.tsx). `POST /api/upload/start` creates the video, its thumbnail goes to
 * `PUT /api/thumb/<id>`, and the file goes in 10 MB pieces (`/api/upload/open`, `part`, `finish`). A piece that fails
 * is tried again three times. The job remembers what already went up, so «Reintentar» continues the same video.
 * Outside the computer, a light audio track also goes up and Reloop transcribes it.
 */
import { MAX_VIDEO_TITLE_LENGTH } from "../../comun/length-limits.ts";
import type { ApiClient } from "../api/api-client.ts";

/** What gets uploaded, and what already went up (filled in as it goes). */
export interface UploadJob {
  title: string;
  folder: string | null;
  duration: number;
  width: number;
  height: number;
  withCamera: boolean;
  video: Blob;
  audio: Blob | null;
  thumbnail: Blob | null;
  vid?: string;
  thumbnailDone?: boolean;
  videoDone?: boolean;
  audioDone?: boolean;
}

/** How to upload: the pieces' size, whether this is the computer (no transcription), the progress and the retries. */
export interface UploadOptions {
  partBytes?: number;
  local: boolean;
  retryDelayMs?: number;
  onProgress: (percent: number, text: string) => void;
}

const PART_BYTES = 10 * 1024 * 1024;
const PART_RETRIES = 3;
const RETRY_DELAY_MS = 1500;

/**
 * The title a video takes from its file's name. Nobody wrote it as a title, so one that is too long is shortened: a
 * file's name never stops its upload.
 */
export const titleOfFile = (name: string): string =>
  // a cut in the middle of an emoji would leave half of it
  name.slice(0, MAX_VIDEO_TITLE_LENGTH).replace(/[\uD800-\uDBFF]$/, "");

/**
 * A new upload job. An empty title becomes «Video del <día>».
 *
 * @param recording what was recorded.
 * @returns the job.
 */
export function createUploadJob(recording: Omit<UploadJob, "vid">): UploadJob {
  return {
    ...recording,
    title: recording.title.trim() || `Video del ${new Date().toLocaleDateString("es-AR")}`,
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One file in pieces: open, each piece (tried again on failure), finish. */
async function uploadFile(
  api: ApiClient,
  vid: string,
  kind: "v" | "a",
  file: Blob,
  label: string,
  options: UploadOptions,
): Promise<void> {
  const partBytes = options.partBytes ?? PART_BYTES;
  const { uploadId } = await api.call(api.rpc.api.upload.open.$post({ query: { vid, kind, type: file.type } }));
  const pieceCount = Math.max(1, Math.ceil(file.size / partBytes));
  const parts: { partNumber: number; etag: string }[] = [];
  for (let index = 0; index < pieceCount; index++) {
    const query = { vid, kind, uploadId, n: String(index + 1) };
    const piece = file.slice(index * partBytes, (index + 1) * partBytes);
    for (let attempt = 0; ; attempt++) {
      try {
        parts.push(await api.call(api.rpc.api.upload.part.$put({ query }, { init: { body: piece } })));
        break;
      } catch (partError) {
        if (attempt >= PART_RETRIES) throw partError;
        console.warn(
          `upload:uploadFile reintento ${attempt + 1} de la parte ${index + 1} (${kind}, ${vid})`,
          partError,
        );
        await sleep((options.retryDelayMs ?? RETRY_DELAY_MS) * (attempt + 1));
      }
    }
    const percent = Math.round(((index + 1) / pieceCount) * 100);
    options.onProgress(percent, `${label.toUpperCase()} · ${percent}%`);
  }
  await api.call(api.rpc.api.upload.finish.$post({ json: { vid, kind, uploadId, parts } }));
}

/**
 * Uploads (or continues uploading) a recording.
 *
 * @param api the app's client.
 * @param job the job (it keeps what already went up).
 * @param options see {@link UploadOptions}.
 * @returns the new video's id.
 */
export async function uploadRecording(api: ApiClient, job: UploadJob, options: UploadOptions): Promise<string> {
  if (!job.vid) {
    const started = await api.call(
      api.rpc.api.upload.start.$post({
        json: {
          title: job.title,
          type: job.video.type,
          duration: job.duration,
          camIn: job.withCamera,
          w: job.width,
          h: job.height,
          fps: 30,
          folder: job.folder,
        },
      }),
    );
    job.vid = started.vid;
  }
  const vid = job.vid;
  if (job.thumbnail && !job.thumbnailDone) {
    await api.call(api.rpc.api.thumb[":vid"].$put({ param: { vid } }, { init: { body: job.thumbnail } }));
    job.thumbnailDone = true;
  }
  if (!job.videoDone) {
    await uploadFile(api, vid, "v", job.video, "Video", options);
    job.videoDone = true;
  }
  if (job.audio && !job.audioDone && !options.local) {
    try {
      await uploadFile(api, vid, "a", job.audio, "Audio para transcribir", options);
      job.audioDone = true;
      void api
        .call(api.rpc.api.transcribe[":vid"].$post({ param: { vid } }))
        .catch((transcribeError: unknown) =>
          console.warn(`upload: no arrancó la transcripción de ${vid}`, transcribeError),
        );
    } catch (audioError) {
      // the video is up: without the audio it only has no transcription (as before)
      console.warn(`upload:uploadRecording no subió el audio de ${vid}`, audioError);
    }
  }
  return vid;
}
