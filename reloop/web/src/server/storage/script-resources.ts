/**
 * «Recursos para compartir» of a script (`recursos`): what the video promises to send. The word the viewers comment is
 * not here: it is `pedido.palabra`, kept once and shown from there. Here go the files to see and download, the message
 * to send with them and the question to ask when they answer. Plain text; each field keeps what the script had when it
 * is absent.
 */
import { fail, isPlainObject } from "../http.ts";
import { paragraphText, shown, withinLimit } from "./document-text.ts";
import { MAX_FOLLOW_UP_QUESTION_LENGTH, MAX_RESOURCE_FILES, MAX_SHARE_MESSAGE_LENGTH } from "./recording-limits.ts";
import { cleanFileName, isFileId } from "./script-files.ts";

/** Omission preserves the field during a partial update. Null clears it. */
function textField(sent: unknown, field: string, previous: string, clean: (text: string) => string): string {
  if (sent === undefined) return previous;
  if (sent === null) return "";
  if (typeof sent !== "string") fail(400, `«${field}» tiene que ser un texto`);
  return clean(sent);
}

/** What the script shares (`recursos`). */
export interface ShareResources {
  /** The files to send, kept in the bucket (see `script-files.ts`). */
  archivos: ResourceFile[];
  /** The message to send together with the files. */
  mensaje: string;
  /** What to ask when they answer. */
  pregunta: string;
}

/** A file of the resources: where it lives is `preproduction/files/<script id>/<id>`, not a path of the computer. */
export interface ResourceFile {
  /** The first 32 hex characters of the SHA-256 of its content: the same file is never kept twice in a script. */
  id: string;
  /** What the person sees and the download is called. */
  nombre: string;
  /** The type found in its first bytes (one of `RESOURCE_FILE_TYPES`). */
  tipo: string;
  bytes: number;
}

/** What a save sends of the resources (each field optional: what is absent stays as it was). The files are the ids of uploaded ones. */
export interface ResourcesEdit {
  archivos?: { id: string; nombre?: string }[] | null;
  mensaje?: string | null;
  pregunta?: string | null;
}

/** A script that shares nothing. */
export const EMPTY_RESOURCES: ShareResources = { archivos: [], mensaje: "", pregunta: "" };

/**
 * The files the script lists: absent keeps `previous`, `null` empties it, a list replaces it. Each one names a file
 * already uploaded (`id`, and optionally the `nombre` to show); its type and size are filled from what was uploaded
 * (`settleScriptFiles`). The same file twice counts once.
 *
 * @throws a 400 for what is not a list of files, an id that is not one or more files than a script can list.
 */
function filesOf(sent: unknown, previous: ResourceFile[]): ResourceFile[] {
  if (sent === undefined) return previous;
  if (sent === null) return [];
  if (!Array.isArray(sent)) fail(400, "«recursos.archivos» tiene que ser una lista de archivos");
  const files = new Map<string, ResourceFile>();
  for (const entry of sent) {
    const sentId = isPlainObject(entry) ? entry.id : entry;
    if (typeof sentId !== "string" || !isFileId(sentId))
      fail(
        400,
        `«recursos.archivos» dice «${shown(sentId)}», que no es un id de archivo: usá el id que devuelve la subida (32 letras y números)`,
      );
    const kept = previous.find((file) => file.id === sentId);
    const sentName =
      isPlainObject(entry) && typeof entry.nombre === "string" && entry.nombre.trim()
        ? cleanFileName(entry.nombre)
        : "";
    files.set(sentId, {
      id: sentId,
      nombre: sentName || kept?.nombre || "",
      tipo: kept?.tipo ?? "",
      bytes: kept?.bytes ?? 0,
    });
  }
  if (files.size > MAX_RESOURCE_FILES)
    fail(
      400,
      `«recursos.archivos» tiene ${files.size} archivos y van hasta ${MAX_RESOURCE_FILES}: dejá los que se mandan`,
    );
  return [...files.values()];
}

/**
 * The resources as they come: absent keeps the script's, an object changes only the fields it brings.
 *
 * @param sent the `recursos` that came.
 * @param previous the script's, or undefined when it has none.
 * @throws a 400 that says the field and what goes.
 */
export function resourcesOf(sent: unknown, previous: ShareResources | undefined): ShareResources {
  const kept = previous ?? EMPTY_RESOURCES;
  if (sent === undefined) return kept;
  if (sent === null) return EMPTY_RESOURCES;
  if (!isPlainObject(sent)) fail(400, "«recursos» tiene que ser un objeto con archivos, mensaje y pregunta");
  return {
    archivos: filesOf(sent.archivos, kept.archivos),
    mensaje: textField(sent.mensaje, "recursos.mensaje", kept.mensaje, (text) =>
      withinLimit(paragraphText(text), MAX_SHARE_MESSAGE_LENGTH, "El mensaje para mandar con los archivos"),
    ),
    pregunta: textField(sent.pregunta, "recursos.pregunta", kept.pregunta, (text) =>
      withinLimit(paragraphText(text), MAX_FOLLOW_UP_QUESTION_LENGTH, "La pregunta que sigue"),
    ),
  };
}
