/**
 * «Recursos para compartir» of a script (`recursos`): what the video promises to send. The word the viewers comment is
 * not here: it is `pedido.palabra`, kept once and shown from there. Here go the files to see and download, the message
 * to send with them and the question to ask when they answer. Plain text; each field keeps what the script had when it
 * is absent.
 */
import { fail, isPlainObject } from "../http.ts";
import { MAX_FOLLOW_UP_QUESTION_LENGTH, MAX_SHARE_MESSAGE_LENGTH } from "./recording-limits.ts";
import { paragraphText, textField } from "./recording-plan.ts";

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

/** A script that shares nothing (what one saved before this field has). */
export const EMPTY_RESOURCES: ShareResources = { archivos: [], mensaje: "", pregunta: "" };

/**
 * The resources as they come: absent keeps the script's, an object changes only the fields it brings.
 *
 * @param sent the `recursos` that came.
 * @param previous the script's, or undefined when it has none (a new script, or one saved before this field).
 * @throws a 400 that says the field and what goes.
 */
export function resourcesOf(sent: unknown, previous: ShareResources | undefined): ShareResources {
  const kept = previous ?? EMPTY_RESOURCES;
  if (sent === undefined) return kept;
  if (!isPlainObject(sent)) fail(400, "«recursos» tiene que ser un objeto con archivos, mensaje y pregunta");
  return {
    archivos: kept.archivos,
    mensaje: textField(sent.mensaje, "recursos.mensaje", kept.mensaje, (text) =>
      paragraphText(text, MAX_SHARE_MESSAGE_LENGTH),
    ),
    pregunta: textField(sent.pregunta, "recursos.pregunta", kept.pregunta, (text) =>
      paragraphText(text, MAX_FOLLOW_UP_QUESTION_LENGTH),
    ),
  };
}
