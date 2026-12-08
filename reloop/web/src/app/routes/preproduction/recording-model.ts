/**
 * «Para grabar» and «Recursos para compartir» of a script, without the page: what a script saved before them has, when a
 * video promises something (and so shows its resources), how the hooks are named, file sizes and the requests copied for
 * Claude's chat.
 */
import type { RecordingPlan, ScriptRequest, ShareResources } from "../../api/queries/scripts.ts";
import { EASY_TO_RECORD, plainTextOf } from "./script-text.ts";

/** A script with nothing in «Para grabar» (what one saved before it has). */
export const EMPTY_PLAN: RecordingPlan = { gancho: null, porque: "", preparar: [], orden: [] };
/** A script that shares nothing. */
export const EMPTY_RESOURCES: ShareResources = { archivos: [], mensaje: "", pregunta: "" };

/** How long a hook is shown in the menu that recommends one. */
const HOOK_LABEL_WORDS = 9;
const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * 1024;

/**
 * The script's «Para grabar» (empty for one saved before it).
 *
 * @param script what Reloop sent.
 */
export const planOf = (script: { para_grabar?: RecordingPlan }): RecordingPlan => script.para_grabar ?? EMPTY_PLAN;

/**
 * The script's resources (empty for one saved before them).
 *
 * @param script what Reloop sent.
 */
export const resourcesOf = (script: { recursos?: ShareResources }): ShareResources =>
  script.recursos ?? EMPTY_RESOURCES;

/** Whether «Para grabar» has nothing the person would read (blank texts count as nothing). */
export const isPlanEmpty = (plan: RecordingPlan): boolean =>
  plan.gancho === null &&
  !plan.porque.trim() &&
  !plan.preparar.some((item) => item.trim()) &&
  !plan.orden.some((item) => item.trim());

/**
 * Whether the page shows «Recursos para compartir»: the video asks to comment a word (it promises something), or it
 * already has something loaded there, so changing the request never hides what was written.
 *
 * @param requestType the script's `pedido.tipo` ("" when none).
 * @param resources what the script shares.
 */
export const promisesResources = (requestType: string, resources: ShareResources): boolean =>
  requestType === "comenta" ||
  resources.archivos.length > 0 ||
  !!resources.mensaje.trim() ||
  !!resources.pregunta.trim();

/** A hook the plan can recommend: the number the page shows it with and how the menu names it. */
export interface HookChoice {
  number: number;
  label: string;
}

/**
 * The hooks as the page numbers them and as they are saved: G1 is the script's own hook, G2 and G3 the extra ones that
 * have text. A hook with no text yet is not offered and takes no number.
 *
 * @param hookTexts the chosen hook first, then the extra ones, as plain text.
 */
export function hookChoices(hookTexts: readonly string[]): HookChoice[] {
  let number = 0;
  return hookTexts.flatMap((text, index) => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    // an extra hook with no text is not saved, so it takes no number; the script's own hook is always G1
    if (index === 0 || words.length) number = index === 0 ? 1 : number + 1;
    if (!words.length) return [];
    const shown = words.slice(0, HOOK_LABEL_WORDS).join(" ");
    return [{ number, label: `G${number} · ${shown}${words.length > HOOK_LABEL_WORDS ? "…" : ""}` }];
  });
}

/**
 * The recommended hook after the extra hooks changed (one was removed or its text was emptied): it stays on the same
 * hook, which may now have another number, or on none if that hook is gone. The plan keeps the hook by its number (G1 is
 * the script's own, G2 and G3 the extra ones in order), so without this a change points it at another hook.
 *
 * @param recommended the plan's hook, or null.
 * @param before the keys of the extra hooks (the rows of the page) in the order the numbers were given: the first is G2.
 * @param after the keys of the extra hooks that have text now, in order.
 * @returns the plan's hook now; the same one when it is not an extra hook the page knew.
 */
export function followHook(
  recommended: RecordingPlan["gancho"],
  before: readonly number[],
  after: readonly number[],
): RecordingPlan["gancho"] {
  if (recommended === null || recommended < 2) return recommended;
  const key = before[recommended - 2];
  if (key === undefined) return recommended;
  const position = after.indexOf(key);
  return position < 0 ? null : ((position + 2) as RecordingPlan["gancho"]);
}

/**
 * A file's size as a person reads it: «340 KB», «1,2 MB».
 *
 * @param bytes the size.
 */
export function formatFileSize(bytes: number): string {
  if (bytes >= MEGABYTE) return `${(bytes / MEGABYTE).toFixed(bytes >= 10 * MEGABYTE ? 0 : 1).replace(".", ",")} MB`;
  return `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / KILOBYTE))} KB`;
}

/**
 * The request «Completar con Claude» copies for «Para grabar»: it says what to write and how to save it.
 *
 * @param scriptId the script.
 * @param titleHtml its title.
 */
export const planRequest = (scriptId: string, titleHtml: string | undefined): string =>
  `Completá el «Para grabar» de mi guion "${plainTextOf(titleHtml)}" (id ${scriptId}): qué gancho recomendás y por qué, ` +
  "qué tengo que preparar antes (ropa, objetos, hojas impresas, luz) y en qué orden grabar para cambiarme y mover la cámara lo menos posible. " +
  `${EASY_TO_RECORD} Si una toma pide más que eso, proponeme en el chat una versión más simple de esa toma y esperá mi respuesta. ` +
  `Escribí un para-grabar.json con {"para_grabar": {"gancho": 1, "porque": "…", "preparar": ["…"], "orden": ["…"]}} ` +
  '("gancho" es el número con que la página muestra los ganchos: 1, 2 o 3; hasta 12 cosas por lista) y guardalo con ' +
  `\`preproduction.py recording ${scriptId} para-grabar.json\`: solo cambia eso, no toca las líneas. Si dudás, mirá \`preproduction.py --help\`.`;

/**
 * The request «Que lo haga Claude» copies for the resources: the file to make, the message and the question.
 *
 * @param scriptId the script.
 * @param titleHtml its title.
 * @param request the script's `pedido`: the word and what is sent for it.
 */
export function resourceRequest(
  scriptId: string,
  titleHtml: string | undefined,
  request: Pick<ScriptRequest, "palabra" | "que">,
): string {
  const promise =
    request.palabra || request.que
      ? `el video promete mandar ${request.que ? `«${request.que}»` : "algo"} a quien comente ${request.palabra ? `«${request.palabra}»` : "la palabra"}`
      : "lo que promete el video";
  return (
    `Armá los recursos de mi guion "${plainTextOf(titleHtml)}" (id ${scriptId}): ${promise}. ` +
    "Hacé el archivo (un PDF o imágenes), escribí el mensaje para mandarlo y la pregunta que sigue cuando contestan. " +
    `Escribí un recursos.json con {"recursos": {"archivos": ["ruta/del/archivo.pdf"], "mensaje": "…", "pregunta": "…"}} ` +
    "(hasta 6 archivos, imagen o PDF de hasta 10 MB; las rutas son relativas al json) y guardalo con " +
    `\`preproduction.py recording ${scriptId} recursos.json\`: sube los archivos y no toca las líneas. Si dudás, mirá \`preproduction.py --help\`.`
  );
}
