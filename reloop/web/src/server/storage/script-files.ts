/**
 * The files of a script's resources (`recursos.archivos`): what the video promises to send, to see and download from the
 * computer or the phone. They live in the bucket, under `preproduction/files/<script id>/<file id>`, never as a path of
 * the computer; the script only lists them (id, name, type, size).
 *
 * - The id is the first 32 hex characters of the SHA-256 of the content, so uploading the same file again (Claude saving
 *   the same script twice) finds the same object instead of a copy.
 * - The type is found in the file's own first bytes ({@link sniffFileType}), never taken from what the sender says; only
 *   images and PDF go (`RESOURCE_FILE_TYPES`): nothing a browser could run at Reloop's origin (no HTML, no SVG).
 * - A file is uploaded before the script lists it, so an upload that is never listed (or that a removal left behind)
 *   stays in the bucket as an orphan. {@link sweepScriptFiles} removes it only after {@link ORPHAN_WAIT_SECONDS}, so a
 *   save that is still on its way never finds its file gone; the trash emptying removes the whole folder
 *   ({@link deleteScriptFiles}). A script in the trash keeps its files, so bringing it back finds them.
 */
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import type { Script } from "./preproduction.ts";
import {
  MAX_RESOURCE_FILES,
  MAX_RESOURCE_FILE_BYTES,
  MAX_RESOURCE_FILE_NAME_LENGTH,
  RESOURCE_FILE_TYPES,
} from "./recording-limits.ts";
import type { ResourceFile } from "./script-resources.ts";

export const SCRIPT_FILES_PREFIX = "preproduction/files/";
/** A script keeps up to this many uploaded files, listed or not: a replacement goes up before the old ones leave. */
export const MAX_STORED_FILES = MAX_RESOURCE_FILES * 2;
/** An unlisted file waits this long before it is removed. */
export const ORPHAN_WAIT_SECONDS = 3600;
const FILE_ID = /^[a-f0-9]{32}$/;
const MEGABYTE = 1024 * 1024;

/** True for the id of a file. */
export const isFileId = (id: string) => FILE_ID.test(id);
/** The folder of a script's files. */
export const filesFolder = (scriptId: string) => `${SCRIPT_FILES_PREFIX}${scriptId}/`;
/** The key of one file. */
export const fileKey = (scriptId: string, fileId: string) => `${filesFolder(scriptId)}${fileId}`;

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);
const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

/**
 * The type of a file by its first bytes.
 *
 * @param bytes the file.
 * @returns one of `RESOURCE_FILE_TYPES`, or null for anything else.
 */
export function sniffFileType(bytes: Uint8Array): keyof typeof RESOURCE_FILE_TYPES | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))) return "image/gif";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  return null;
}

/** The id of a file: the first 32 hex characters of the SHA-256 of its content. */
export async function fileIdOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

/**
 * A name a person reads and a download is called by: one line, no path, none of the characters a file name cannot have,
 * cut at {@link MAX_RESOURCE_FILE_NAME_LENGTH} keeping its extension.
 *
 * @param sent what came ("" for none).
 * @param type the file's type: when the name does not end in one of its extensions, the first one is added.
 * @returns the name («archivo.<ext>» when nothing is left of what came).
 */
export function cleanFileName(sent: string, type?: keyof typeof RESOURCE_FILE_TYPES): string {
  const base =
    sent
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .split(/[\\/]/)
      .pop()!
      .replace(/[:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\.+/, "") || "archivo";
  if (!type) return base.slice(0, MAX_RESOURCE_FILE_NAME_LENGTH);
  const extensions: readonly string[] = RESOURCE_FILE_TYPES[type];
  const current = /\.([A-Za-z0-9]+)$/.exec(base)?.[1]?.toLowerCase();
  const extension = current && extensions.includes(current) ? `.${current}` : "";
  const stem = extension ? base.slice(0, -extension.length) : base;
  const wanted = extension || `.${extensions[0]}`;
  const named = `${stem.slice(0, MAX_RESOURCE_FILE_NAME_LENGTH - wanted.length).trim()}${wanted}`;
  return named === wanted ? `archivo${wanted}` : named;
}

/**
 * Stops a file over the size limit.
 *
 * @param length its size in bytes.
 * @throws a 413 that says the limit.
 */
export function refuseHeavyFile(length: number): void {
  if (length > MAX_RESOURCE_FILE_BYTES)
    fail(
      413,
      `El archivo pesa ${(length / MEGABYTE).toFixed(1).replace(".", ",")} MB y se admiten hasta ${MAX_RESOURCE_FILE_BYTES / MEGABYTE} MB`,
    );
}

/**
 * Keeps a file in a script's folder.
 *
 * @param env the bindings.
 * @param scriptId the script's id.
 * @param sentName the name that came with it.
 * @param bytes the file.
 * @returns what the script lists for it.
 * @throws a 400 for an empty file or a type that cannot be shared, a 413 over the size limit and a 409 when the script
 *   already holds {@link MAX_STORED_FILES} other files.
 */
export async function storeScriptFile(
  env: Bindings,
  scriptId: string,
  sentName: string,
  bytes: Uint8Array,
): Promise<ResourceFile> {
  if (!bytes.length) fail(400, "El archivo está vacío");
  refuseHeavyFile(bytes.length);
  const type = sniffFileType(bytes);
  if (!type) fail(400, "Ese archivo no se puede compartir: tiene que ser una imagen (PNG, JPG, WEBP o GIF) o un PDF");
  const id = await fileIdOf(bytes);
  const key = fileKey(scriptId, id);
  const name = cleanFileName(sentName, type);
  if (!(await env.VIDEOS.head(key))) {
    const stored = await env.VIDEOS.list({ prefix: filesFolder(scriptId), limit: MAX_STORED_FILES });
    if (stored.objects.length >= MAX_STORED_FILES)
      fail(
        409,
        `Este guion ya tiene ${stored.objects.length} archivos subidos y van hasta ${MAX_STORED_FILES}: quitá alguno de sus recursos y probá de nuevo`,
      );
  }
  await env.VIDEOS.put(key, bytes, {
    httpMetadata: { contentType: type },
    customMetadata: { nombre: encodeURIComponent(name) },
  });
  return { id, nombre: name, tipo: type, bytes: bytes.length };
}

/**
 * Checks that every file a script lists is stored, and fills what the script did not say (its name, type and size) from
 * what was uploaded.
 *
 * @param env the bindings.
 * @param script the script that is about to be saved (changed in place).
 * @throws a 400 that names the file that is not uploaded.
 */
export async function settleScriptFiles(env: Bindings, script: Script): Promise<void> {
  for (const file of script.recursos?.archivos ?? []) {
    const stored = await env.VIDEOS.head(fileKey(script.id, file.id));
    if (!stored)
      fail(
        400,
        `El archivo ${file.id} no está subido en este guion: subilo primero (POST /api/preproduction/scripts/${script.id}/files) y listalo después`,
      );
    file.tipo = stored.httpMetadata?.contentType ?? "";
    file.bytes = stored.size;
    if (!file.nombre) {
      const uploadedName = stored.customMetadata?.nombre;
      file.nombre = uploadedName ? decodeURIComponent(uploadedName) : cleanFileName("", file.tipo as never);
    }
  }
}

/**
 * Removes the files of a script that nobody lists and that have waited at least {@link ORPHAN_WAIT_SECONDS}.
 *
 * @param env the bindings.
 * @param script the saved script.
 * @param nowMilliseconds the current instant.
 * @returns how many files it removed.
 */
export async function sweepScriptFiles(env: Bindings, script: Script, nowMilliseconds: number): Promise<number> {
  const listed = new Set((script.recursos?.archivos ?? []).map((file) => file.id));
  const stored = await env.VIDEOS.list({ prefix: filesFolder(script.id) });
  const orphans = stored.objects.filter(
    (object) =>
      !listed.has(object.key.slice(filesFolder(script.id).length)) &&
      nowMilliseconds - object.uploaded.getTime() >= ORPHAN_WAIT_SECONDS * 1000,
  );
  for (const orphan of orphans) await env.VIDEOS.delete(orphan.key);
  return orphans.length;
}

/** Removes every file of a script (its trash was emptied). */
export async function deleteScriptFiles(env: Bindings, scriptId: string): Promise<void> {
  const stored = await env.VIDEOS.list({ prefix: filesFolder(scriptId) });
  for (const object of stored.objects) await env.VIDEOS.delete(object.key);
}

/**
 * The `content-disposition` of a file: to see it in the browser or to download it, with the name as the person gave it
 * (accents and spaces included, in `filename*`) and a plain-ASCII one for the browsers that ignore it.
 *
 * @param name the file's name.
 * @param download whether it is a download.
 */
export function contentDispositionOf(name: string, download: boolean): string {
  const fallback = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9._ -]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (letter) => `%${letter.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${download ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
