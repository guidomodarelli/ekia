/**
 * The files of a script's resources (`recursos.archivos`): what the video promises to send, to see and download from the
 * computer or the phone. They live in the bucket, under `preproduction/files/<script id>/<file id>`, never as a path of
 * the computer; the script only lists them (id, name, type, size).
 *
 * - The id is the first 32 hex characters of the SHA-256 of the content, so uploading the same file again (Claude saving
 *   the same script twice) finds the same object instead of a copy.
 * - The type is found in the file's own first bytes ({@link sniffFileType}), never taken from what the sender says; only
 *   images and PDF go (`RESOURCE_FILE_TYPES`): nothing a browser could run at Reloop's origin (no HTML, no SVG).
 * - A file is uploaded before the script lists it, and a removal only takes it off the list. Nothing deletes a file
 *   while its script exists (a cleanup of unlisted files could take one that another writer is uploading and listing
 *   again): they go when the trash is emptied ({@link deleteScriptFiles}). A script in the trash keeps its files, so
 *   bringing it back finds them.
 */
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import type { Script } from "./preproduction.ts";
import { MAX_RESOURCE_FILE_BYTES, MAX_RESOURCE_FILE_NAME_LENGTH, RESOURCE_FILE_TYPES } from "./recording-limits.ts";
import type { ResourceFile } from "./script-resources.ts";

export const SCRIPT_FILES_PREFIX = "preproduction/files/";
const FILE_ID = /^[a-f0-9]{32}$/;
const MEGABYTE = 1024 * 1024;

/** True for the id of a file. */
export const isFileId = (id: string) => FILE_ID.test(id);
/** The folder of a script's files. */
export const filesFolder = (scriptId: string) => `${SCRIPT_FILES_PREFIX}${scriptId}/`;
/** The key of one file. */
export const fileKey = (scriptId: string, fileId: string) => `${filesFolder(scriptId)}${fileId}`;

export const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  signature.every((value, index) => bytes[offset + index] === value);
export const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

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
 * cut at `maxLength` keeping its extension.
 *
 * @param sent what came ("" for none).
 * @param maxLength where it is cut.
 * @param extensions the extensions the file's type may have: when the name does not end in one, the first one is added.
 *   Without them the name is only cleaned.
 * @returns the name («archivo.<ext>» when nothing is left of what came).
 */
export function cleanNameWithExtensions(sent: string, maxLength: number, extensions?: readonly string[]): string {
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
  if (!extensions) return base.slice(0, maxLength);
  const current = /\.([A-Za-z0-9]+)$/.exec(base)?.[1]?.toLowerCase();
  const extension = current && extensions.includes(current) ? `.${current}` : "";
  const stem = extension ? base.slice(0, -extension.length) : base;
  const wanted = extension || `.${extensions[0]}`;
  const named = `${stem.slice(0, maxLength - wanted.length).trim()}${wanted}`;
  return named === wanted ? `archivo${wanted}` : named;
}

/**
 * The name of a resource file: see {@link cleanNameWithExtensions}.
 *
 * @param sent what came ("" for none).
 * @param type the file's type: when the name does not end in one of its extensions, the first one is added.
 */
export const cleanFileName = (sent: string, type?: keyof typeof RESOURCE_FILE_TYPES): string =>
  cleanNameWithExtensions(sent, MAX_RESOURCE_FILE_NAME_LENGTH, type && RESOURCE_FILE_TYPES[type]);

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
 * @throws a 400 for an empty file or a type that cannot be shared, and a 413 over the size limit.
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
 * Removes every file of a script (its trash was emptied). The listing comes in pages, so it follows the cursor until it
 * is not truncated.
 *
 * @param env the bindings.
 * @param scriptId the script's id.
 */
export async function deleteScriptFiles(env: Bindings, scriptId: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: filesFolder(scriptId), ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) await env.VIDEOS.delete(object.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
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
