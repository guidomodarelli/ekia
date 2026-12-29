/**
 * The screenshots of a video's statistics, or the CSV file a network exports: Claude reads the numbers from them and the person checks them next to the
 * form. They live under `captures/<video>/<file id>` and go away with their video. The type comes from the first bytes.
 * @module server/storage/outcome-captures
 */
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { fileIdOf, sniffFileType } from "./script-files.ts";
import { listObjects } from "./video-meta.ts";

const MEGABYTE = 1024 * 1024;
const MAX_CAPTURE_BYTES = 20 * MEGABYTE;
const CAPTURE_TYPES = ["image/png", "image/jpeg", "image/webp", "text/csv"];
const captureKey = (vid: string, id: string) => `captures/${vid}/${id}`;
export const isCaptureId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);

/** A table as a network exports it: lines of separated text. Nothing that a browser would run. */
function isTable(bytes: Uint8Array) {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  try {
    const text = new TextDecoder(wide ? "utf-16le" : "utf-8", { fatal: true }).decode(bytes).trim();
    const [header, ...rows] = text.split(/\r?\n/);
    return !text.includes("\0") && !text.startsWith("<") && rows.length > 0 && /[,;\t]/.test(header ?? "");
  } catch {
    return false; // bytes that are not text
  }
}

/** Keep one file. The same file uploaded again answers the same id. */
export async function storeCapture(env: Bindings, vid: string, bytes: Uint8Array) {
  if (!bytes.length) fail(400, "La captura está vacía.");
  if (bytes.length > MAX_CAPTURE_BYTES) fail(413, `La captura puede pesar hasta ${MAX_CAPTURE_BYTES / MEGABYTE} MB.`);
  const type = sniffFileType(bytes) ?? (isTable(bytes) ? "text/csv" : null);
  if (!type || !CAPTURE_TYPES.includes(type))
    fail(400, "Subí una imagen PNG, JPG o WEBP, o el archivo CSV que exporta la red, guardado en UTF-8.");
  const id = await fileIdOf(bytes);
  await env.VIDEOS.put(captureKey(vid, id), bytes, { httpMetadata: { contentType: type } });
  return { id };
}

export async function readCapture(env: Bindings, vid: string, id: string) {
  const capture = isCaptureId(id) ? await env.VIDEOS.get(captureKey(vid, id)) : null;
  if (!capture) fail(404, "Esa captura ya no está guardada. Volvé a subirla.");
  return capture;
}

export async function checkCaptures(env: Bindings, vid: string, ids: string[]) {
  const found = await Promise.all(ids.map((id) => env.VIDEOS.head(captureKey(vid, id))));
  if (found.includes(null)) fail(422, "Falta una captura del pedido. Volvé a subirla.");
}

/** Somebody already looked at the statistics of this video, even if no number was saved. */
export const hasCaptures = async (env: Bindings, vid: string) =>
  (await listObjects(env.VIDEOS, `captures/${vid}/`)).length > 0;

export async function deleteCaptures(env: Bindings, vid: string) {
  const captures = await listObjects(env.VIDEOS, `captures/${vid}/`);
  if (captures.length) await env.VIDEOS.delete(captures.map(({ key }) => key));
}
