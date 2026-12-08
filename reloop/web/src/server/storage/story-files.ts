/**
 * The files of a story's screens: the photo or the video each one shows, to see and download from the computer or the
 * phone. They live in the bucket, never as a path of the computer; the story only lists them (id, name, type, size).
 *
 * - Images (PNG, JPEG, WebP) go under `stories/files/<story id>/<file id>`, up to {@link MAX_STORY_IMAGE_BYTES}; videos
 *   (MP4, MOV) under `stories/videos/<story id>/<file id>`, up to {@link MAX_STORY_VIDEO_BYTES}. The videos folder is the
 *   one the backups leave out, as they do the library's videos (`tools/backup.py`).
 * - The type is found in the file's own first bytes ({@link sniffStoryFileType}), never taken from what the sender says.
 * - A video is never held whole in memory: it is read from the request as it arrives and written to the bucket in
 *   parts ({@link storeVideo}). An image (20 MB at most) is read whole, as the script files are.
 * - A file is uploaded before a screen names it, and a removal only takes it off the screen. Nothing deletes a file
 *   while its story exists: they go when the trash is emptied ({@link deleteStoryFiles}). A story in the trash keeps
 *   its files, so bringing it back finds them.
 */
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { ascii, cleanNameWithExtensions, fileIdOf, startsWith } from "./script-files.ts";
import {
  MAX_STORY_FILE_NAME_LENGTH,
  MAX_STORY_IMAGE_BYTES,
  MAX_STORY_VIDEO_BYTES,
  STORY_FILE_TYPES,
  type StoryFileType,
} from "./stories-limits.ts";

export const STORY_FILES_PREFIX = "stories/files/";
export const STORY_VIDEOS_PREFIX = "stories/videos/";
const FILE_ID = /^[a-f0-9]{32}$/;
const MEGABYTE = 1024 * 1024;
/** Every part of a multipart upload but the last must be this size (the bucket's rule), and at least 5 MiB. */
const VIDEO_PART_BYTES = 8 * MEGABYTE;
/** Enough of the beginning of a file to know its type. */
const SNIFF_BYTES = 12;
/** What a screen lists for its file. */
export interface StoryMedia {
  id: string;
  name: string;
  type: string;
  bytes: number;
}

const REFUSED_TYPE = "Ese archivo no se puede subir: tiene que ser una foto (PNG, JPG o WEBP) o un video (MP4 o MOV)";

/** True for the id of a file. */
export const isStoryFileId = (id: string) => FILE_ID.test(id);
/** The key of an image of a story. */
export const imageKey = (storyId: string, fileId: string) => `${STORY_FILES_PREFIX}${storyId}/${fileId}`;
/** The key of a video of a story. */
export const videoKey = (storyId: string, fileId: string) => `${STORY_VIDEOS_PREFIX}${storyId}/${fileId}`;
/** Whether a type is a video's. */
export const isVideoType = (type: string) => type.startsWith("video/");

/** Brands of the `ftyp` box that are photos (HEIC, AVIF…), not video: the same box, another content. */
const STILL_PICTURE_BRANDS = ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "avif", "avis"] as const;

/**
 * The type of a file by its first bytes.
 *
 * @param bytes the beginning of the file (at least {@link SNIFF_BYTES} bytes, or the whole file when it is shorter).
 * @returns one of `STORY_FILE_TYPES`, or null for anything else.
 */
export function sniffStoryFileType(bytes: Uint8Array): StoryFileType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(bytes, ascii("ftyp"), 4)) {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (STILL_PICTURE_BRANDS.some((still) => brand.toLowerCase() === still)) return null;
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  return null;
}

/** The name of a file as the person reads it and a download is called by (its extension matches its type). */
export const cleanStoryFileName = (sent: string, type?: StoryFileType): string =>
  cleanNameWithExtensions(sent, MAX_STORY_FILE_NAME_LENGTH, type && STORY_FILE_TYPES[type]);

const megabytes = (bytes: number) => (bytes / MEGABYTE).toFixed(1).replace(".", ",");

/**
 * Stops a file over the biggest size a story takes.
 *
 * @param length its size in bytes.
 * @throws a 413 that says the limits.
 */
export function refuseHeavyStoryFile(length: number): void {
  if (length > MAX_STORY_VIDEO_BYTES)
    fail(
      413,
      `El archivo pesa ${megabytes(length)} MB y se admiten hasta ${MAX_STORY_IMAGE_BYTES / MEGABYTE} MB las fotos y ${MAX_STORY_VIDEO_BYTES / MEGABYTE} MB los videos`,
    );
}

/** How much of a refused file is read and dropped so the sender gets the refusal, not a reset connection. */
const DISCARD_LIMIT_BYTES = 500 * MEGABYTE;

/** Reads and drops what is left of the request (up to {@link DISCARD_LIMIT_BYTES}). */
async function discardRest(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  let dropped = 0;
  while (dropped < DISCARD_LIMIT_BYTES) {
    const { done, value } = await reader.read();
    if (done) return;
    dropped += value.length;
  }
}

/**
 * Refuses a file that is too big, after letting the sender finish sending it: a server that answers and hangs up in the
 * middle of a body gives the sender a reset connection instead of the reason.
 *
 * @throws always, a 413 that says the limit of its kind.
 */
async function refuseHeavy(type: StoryFileType, reader: ReadableStreamDefaultReader<Uint8Array>): Promise<never> {
  await discardRest(reader);
  return tooHeavy(type);
}

const tooHeavy = (type: StoryFileType): never =>
  fail(
    413,
    isVideoType(type)
      ? `El video pesa más de ${MAX_STORY_VIDEO_BYTES / MEGABYTE} MB, que es lo que se admite`
      : `La foto pesa más de ${MAX_STORY_IMAGE_BYTES / MEGABYTE} MB, que es lo que se admite`,
  );

const joined = (chunks: Uint8Array[], length: number): Uint8Array => {
  const whole = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.length;
  }
  return whole;
};

/** Reads from the stream until `wanted` bytes are in hand (or it ends). */
async function readAtLeast(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  wanted: number,
): Promise<{ chunks: Uint8Array[]; length: number; ended: boolean }> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length < wanted) {
    const { done, value } = await reader.read();
    if (done) return { chunks, length, ended: true };
    chunks.push(value);
    length += value.length;
  }
  return { chunks, length, ended: false };
}

/** The random id of a video (its content is never held whole, so it has no hash to be named by). */
const newVideoId = () => crypto.randomUUID().replace(/-/g, "");

/**
 * Writes a video to the bucket as it arrives, in parts of {@link VIDEO_PART_BYTES}, so no more than a part and a chunk
 * are in memory at once.
 *
 * @param env the bindings.
 * @param key where it goes.
 * @param head what was already read, in order.
 * @param headLength how many bytes `head` has.
 * @param reader the rest of the request.
 * @param type its type.
 * @param name its name.
 * @returns how many bytes it has.
 * @throws a 413 when it passes the limit (nothing is kept).
 */
async function storeVideo(
  env: Bindings,
  key: string,
  head: Uint8Array[],
  headLength: number,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  type: StoryFileType,
  name: string,
): Promise<number> {
  const upload = await env.VIDEOS.createMultipartUpload(key, {
    httpMetadata: { contentType: type },
    customMetadata: { name: encodeURIComponent(name) },
  });
  try {
    const parts: Awaited<ReturnType<typeof upload.uploadPart>>[] = [];
    let pending = head;
    let pendingLength = headLength;
    let total = headLength;
    /** Sends the parts that have at least `fromLength` bytes ready (at the end, any rest: the last part may be smaller). */
    const sendPending = async (fromLength: number): Promise<void> => {
      while (pendingLength > 0 && pendingLength >= fromLength) {
        const buffered = joined(pending, pendingLength);
        const size = Math.min(VIDEO_PART_BYTES, pendingLength);
        parts.push(await upload.uploadPart(parts.length + 1, buffered.slice(0, size)));
        pending = pendingLength > size ? [buffered.slice(size)] : [];
        pendingLength -= size;
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_STORY_VIDEO_BYTES) await refuseHeavy(type, reader);
      pending.push(value);
      pendingLength += value.length;
      await sendPending(VIDEO_PART_BYTES);
    }
    await sendPending(1);
    await upload.complete(parts);
    return total;
  } catch (storeError) {
    await upload.abort().catch(() => undefined);
    throw storeError;
  }
}

/**
 * Keeps a file in a story's folder.
 *
 * @param env the bindings.
 * @param storyId the story's id.
 * @param sentName the name that came with it.
 * @param body the request's body, read as it arrives.
 * @param declaredLength the `content-length` the request declared (0 when it has none).
 * @returns what the screen lists for it.
 * @throws a 400 for an empty file or a type that cannot be used, and a 413 over the size limit.
 */
export async function storeStoryFile(
  env: Bindings,
  storyId: string,
  sentName: string,
  body: ReadableStream<Uint8Array> | null,
  declaredLength: number,
): Promise<StoryMedia> {
  if (!body) fail(400, "El archivo está vacío");
  const reader = body.getReader();
  try {
    if (declaredLength > MAX_STORY_VIDEO_BYTES) {
      await discardRest(reader);
      refuseHeavyStoryFile(declaredLength);
    }
    const first = await readAtLeast(reader, SNIFF_BYTES);
    if (!first.length) fail(400, "El archivo está vacío");
    const type = sniffStoryFileType(joined(first.chunks, first.length).slice(0, SNIFF_BYTES));
    if (!type) fail(400, REFUSED_TYPE);
    const name = cleanStoryFileName(sentName, type);
    if (isVideoType(type)) {
      const id = newVideoId();
      const bytes = await storeVideo(env, videoKey(storyId, id), first.chunks, first.length, reader, type, name);
      return { id, name, type, bytes };
    }
    if (declaredLength > MAX_STORY_IMAGE_BYTES) await refuseHeavy(type, reader);
    const chunks = first.chunks;
    let length = first.length;
    while (!first.ended) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
      if (length > MAX_STORY_IMAGE_BYTES) await refuseHeavy(type, reader);
    }
    const bytes = joined(chunks, length);
    const id = await fileIdOf(bytes);
    await env.VIDEOS.put(imageKey(storyId, id), bytes, {
      httpMetadata: { contentType: type },
      customMetadata: { name: encodeURIComponent(name) },
    });
    return { id, name, type, bytes: length };
  } catch (readError) {
    await reader.cancel().catch(() => undefined);
    throw readError;
  }
}

/** Where a file of a story is kept: the image or the video key of its id, whichever is there. */
async function findStoredFile(env: Bindings, storyId: string, fileId: string) {
  const image = await env.VIDEOS.head(imageKey(storyId, fileId));
  if (image) return { key: imageKey(storyId, fileId), stored: image };
  const video = await env.VIDEOS.head(videoKey(storyId, fileId));
  return video ? { key: videoKey(storyId, fileId), stored: video } : null;
}

/**
 * What the story's folders hold for each of these ids (the file's name, type and size as it was uploaded).
 *
 * @param env the bindings.
 * @param storyId the story's id.
 * @param fileIds the ids a body names.
 * @returns the files that are uploaded, by id (an id that is not uploaded is not in it).
 */
export async function uploadedStoryFiles(
  env: Bindings,
  storyId: string,
  fileIds: readonly string[],
): Promise<Map<string, StoryMedia>> {
  const found = new Map<string, StoryMedia>();
  for (const id of new Set(fileIds)) {
    const file = await findStoredFile(env, storyId, id);
    if (!file) continue;
    const uploadedName = file.stored.customMetadata?.name;
    found.set(id, {
      id,
      name: uploadedName ? decodeURIComponent(uploadedName) : "",
      type: file.stored.httpMetadata?.contentType ?? "",
      bytes: file.stored.size,
    });
  }
  return found;
}

/**
 * A stored file with its details, to be served.
 *
 * @param env the bindings.
 * @param storyId the story's id.
 * @param fileId the file's id.
 * @returns its name, type and size and how to read all of it or a part, or null when it is not there.
 */
export async function openStoryFile(env: Bindings, storyId: string, fileId: string) {
  const file = await findStoredFile(env, storyId, fileId);
  if (!file) return null;
  const type = file.stored.httpMetadata?.contentType ?? "application/octet-stream";
  const uploadedName = file.stored.customMetadata?.name;
  return {
    name: uploadedName ? decodeURIComponent(uploadedName) : cleanStoryFileName(""),
    type,
    size: file.stored.size,
    read: (range?: { offset: number; length: number }) => env.VIDEOS.get(file.key, range ? { range } : {}),
  };
}

/**
 * Removes every file of a story (its trash was emptied). The listing comes in pages, so it follows the cursor until it
 * is not truncated.
 *
 * @param env the bindings.
 * @param storyId the story's id.
 */
export async function deleteStoryFiles(env: Bindings, storyId: string): Promise<void> {
  for (const folder of [`${STORY_FILES_PREFIX}${storyId}/`, `${STORY_VIDEOS_PREFIX}${storyId}/`]) {
    let cursor: string | undefined;
    do {
      const page = await env.VIDEOS.list({ prefix: folder, ...(cursor ? { cursor } : {}) });
      for (const object of page.objects) await env.VIDEOS.delete(object.key);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
}
