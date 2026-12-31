/**
 * Guiones: the documents (`preproduction/scripts/<id>.json`, `preproduction/styles/<id>.json`, the trash) and the
 * checks of what Claude and the page send. Texts keep only `<em>` (and `<br>` on cards and visual supports); the rest is escaped.
 */
import {
  SCRIPT_STATE,
  type PhraseFeedback,
  type PhraseReviewEdit,
  type ScriptState,
} from "../../comun/script-review.ts";
import type { DraftStamp, RevisionContent } from "../../comun/revisions.ts";
import { contentOf } from "./revisions.ts";
import { carryPhraseReviews, reviewPhrase, scriptState } from "./script-review.ts";
import { moveScriptOption, type ScriptOptionMove } from "./script-options.ts";
import { fail, isPlainObject } from "../http.ts";
import { paragraphs, visibleText, withinLimit } from "./document-text.ts";
import { MAX_EXTRA_CLOSINGS, MAX_HOOK_NUMBER } from "./recording-limits.ts";
import {
  carryRecording,
  recordingBlocks,
  recordingSummary,
  type RecordingProgress,
  type RecordingSummary,
} from "./recording-session.ts";
import type { ReadingBasis } from "../../comun/script-verdicts.ts";
import { reviewTermsOf, type ReviewTerm } from "./recording-review.ts";
import { resourcesOf, type ResourcesEdit, type ShareResources } from "./script-resources.ts";
import { SCRIPT_INTENTS, SCRIPT_REQUEST_TYPES, SCRIPT_SHAPES } from "./script-intent.ts";
import {
  MAX_SHOTS,
  SHOT_TEXT_LIMITS,
  SHOT_VALUES,
  type Shot,
  type ShotChoiceField,
  type ShotTextField,
} from "./shots.ts";
import { countSpokenWords } from "../../comun/spoken-text.ts";
import { countWords, isShortText, shortTextProblem } from "./short-text.ts";

export type { Shot } from "./shots.ts";

export const PRE_SCRIPTS = "preproduction/scripts/";
export const PRE_STYLES = "preproduction/styles/";
export const PRE_TRASH = "preproduction/trash/";
const SCRIPT_ID = /^\d{8}-\d{6}(-\d+)?$/;
const PART_FORMATS = ["cara", "grafcara", "placa", "grafico", "iphone"];
/** Existing scripts may have a target outside the composer's preset range. */
const MIN_TARGET_SECONDS = 5;
const MAX_TARGET_SECONDS = 600;

/**
 * How long the texts of a script or a style may be, as the person reads them (see {@link readableWithin}).
 * `tools/preproduction.py` keeps the same ones (`tests/script-texts-parity.test.ts` compares them).
 */
export const MAX_SCRIPT_TITLE_LENGTH = 80;
export const MAX_IDEA_LENGTH = 4000;
export const MAX_KEYWORD_LENGTH = 30;
export const MAX_WHAT_IS_SENT_LENGTH = 200;
export const MAX_HOOK_ANGLE_LENGTH = 40;
export const MAX_STYLE_NAME_LENGTH = 40;
/** How to say a phrase («como_decirlo»): one short note, read at a glance while recording. */
export const MAX_DELIVERY_NOTE_LENGTH = 160;
/** What Instagram takes in the description of a post. */
export const MAX_POST_DESCRIPTION_LENGTH = 2200;

/** True for a script or style id (`AAAAMMDD-HHMMSS`, with an optional `-n`). */
export const isScriptId = (id: string) => SCRIPT_ID.test(id);

/** A hook: what is said and what the slide shows (and how to record it, when Claude said so). */
export interface Hook {
  placa: string;
  dice: string;
  /** Kept when an alternative becomes the first hook. */
  angulo?: string;
  tomas?: Shot[];
  /** How to say it (tone, volume, face), when Claude said so. */
  como_decirlo?: string;
}

/** A line of the script (and how to record it, when Claude said so). */
export interface ScriptPart {
  texto: string;
  formato: string;
  pantalla: string;
  dato: boolean;
  tomas?: Shot[];
  /** How to say it (tone, volume, face), when Claude said so. */
  como_decirlo?: string;
}

/** An extra hook to record another version. */
export interface ScriptVariant extends Hook {
  angulo: string;
}

/** What the viewer is asked at the end: the type, the keyword to comment and what is sent for it. */
export interface ScriptRequest {
  tipo: string;
  palabra: string;
  que: string;
}

/** A script (`preproduction/scripts/<id>.json`). Instants in seconds since 1970. */
export interface Script {
  id: string;
  recording?: RecordingProgress;
  /** Locations of words the kit flagged for this audience, without the dictionary or profile. */
  reviewTerms?: ReviewTerm[];
  /**
   * Who the kit wrote it for and with which sources, as hashes: neither of them is in the script. `openings` says which
   * opening each source is of, because the person can change their order.
   */
  readingBasis?: ReadingBasis & { openings: string[] };
  titulo: string;
  ganchos: [Hook];
  partes: ScriptPart[];
  falta: string;
  cierre: string;
  cierres_extra: string[];
  /** How to record the selected closing. */
  cierre_tomas?: Shot[];
  /** Las tomas de cada alternativa siguen el orden de cierres_extra. */
  cierres_extra_tomas?: Shot[][];
  /** How to say the closing (whichever of the options is chosen). */
  cierre_como_decirlo?: string;
  variantes: ScriptVariant[];
  idea: string;
  /** The idea of the Ideas page it came from («Crear guion»), or "" (the field stays in Spanish, as every Guiones one). */
  idea_id: string;
  /** Versión comprobada de la idea que dio origen al guion. */
  idea_revision?: number;
  /** The episode of a series (Series page, «Crear guion») it came from, or "": the episode shows its script from it. */
  episodio_id: string;
  /** What the video does to whoever watches it (`SCRIPT_INTENTS`). */
  intencion: string;
  /** How it is built (`SCRIPT_SHAPES`; the page calls it «Formato»), or "". */
  forma: string;
  segundos: number;
  /** What the viewer is asked at the end (`SCRIPT_REQUEST_TYPES`, with the keyword and what is sent for «comenta»). */
  pedido: ScriptRequest;
  /** Files, message and follow-up question for the keyword in `pedido.palabra`. */
  recursos: ShareResources;
  /** Plain text of the post with its paragraph breaks. */
  descripcion: string;
  estilo: { id: string; nombre: string; segundos: number | null; cambio: number | null };
  ritmo: number | null;
  estado: ScriptState;
  phraseReviews?: Record<string, PhraseFeedback>;
  creado: number;
  editado: number;
  borrado?: number;
  /** Who left the text as it is, for its history. */
  draft?: DraftStamp;
}

/** A style copied from a video (`preproduction/styles/<id>.json`). */
export interface Style {
  id: string;
  nombre: string;
  resumen: string;
  estructura: { parte: string; de: number; a: number; que_hace: string }[];
  ritmo: string;
  forma: string;
  pedido: string;
  gancho: string;
  cierre: string;
  segundos: number | null;
  planos: number | null;
  cambio: number | null;
  archivo: string;
  transcripcion: string;
  creado: number;
}

/** What the page changes on a script (`POST /api/preproduction/scripts/<id>`). */
export interface ScriptEdit {
  gancho?: string;
  partes?: string[];
  variantes?: (Partial<ScriptVariant> | string)[];
  cierre?: string;
  cierres_extra?: string[];
  /** Replace words at a saved alternate position, keeping that position's camera directions. */
  replaceExtraClosing?: { index: number; text: string };
  estado?: ScriptState;
  phraseReview?: PhraseReviewEdit;
  moveOption?: ScriptOptionMove;
  titulo?: string;
  intencion?: string;
  forma?: string;
  pedido?: Partial<ScriptRequest>;
  recursos?: ResourcesEdit;
  descripcion?: string;
  /** The kit sends it with an opening it adds. */
  readingBasis?: ReadingBasis;
  /** The `editado` the page had: if the script changed after it, the answer is a 409 with the current one. */
  editado_base?: number | undefined;
}

const MAX_READ_OPENINGS = 50;
const BASIS = /^[0-9a-f]{16,64}$/;
const isHash = (value: unknown): value is string => typeof value === "string" && BASIS.test(value);
/** The basis of a reading as it was sent, or undefined when it is not one. */
export function readingBasisOf(sent: unknown): ReadingBasis | undefined {
  const { audience, references } = isPlainObject(sent) ? sent : {};
  return isHash(audience) &&
    Array.isArray(references) &&
    references.length <= MAX_READ_OPENINGS &&
    references.every(isHash)
    ? { audience, references }
    : undefined;
}

/** The openings as they are heard, the chosen one first. */
export const openingsOf = ({ ganchos, variantes }: Pick<Script, "ganchos" | "variantes">): string[] =>
  [ganchos[0], ...(variantes ?? [])].map(({ dice }) => dice);

/** The speaking pace (`preproduction/pace.json`): words per second, where it was measured and when. */
export interface PaceRecord {
  valor: number;
  fuente: string;
  fecha: string;
}

/** A row of the scripts list. */
export interface ScriptSummary {
  id: string;
  recording?: RecordingSummary;
  titulo: string;
  estilo: string;
  intencion: string;
  /** The format's value (`SCRIPT_SHAPES`), or "". */
  forma: string;
  /** The request's type (`SCRIPT_REQUEST_TYPES`), or "". */
  pedido: string;
  segundos: number;
  estado: Script["estado"];
  creado: number;
  palabras: number;
  ganchos: number;
  /** The idea it came from, or "". */
  idea_id: string;
  /** Versión comprobada de la idea que dio origen al guion. */
  idea_revision?: number;
  /** The episode of a series it came from, or "". */
  episodio_id: string;
}

/**
 * Cleans a text: one space, only `<em>` (and `<br>` with `lineBreaks`), the rest escaped. What is already escaped stays
 * as it is: the page and `preproduction.py hook` send back the texts they were given.
 */
export function preClean(text: unknown, lineBreaks = false): string {
  let cleaned = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  cleaned = cleaned.replace(/<\s*(\/?)\s*(?:em|i|b|strong)\s*>/gi, "\uE000$1em\uE001");
  if (lineBreaks) cleaned = cleaned.replace(/\s*<\s*br\s*\/?\s*>\s*/gi, "\uE000br\uE001");
  cleaned = cleaned
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>/gi, "")
    .replace(/&(?!(?:amp|lt|gt);)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return cleaned
    .replace(/\uE000\/em\uE001/g, "</em>")
    .replace(/\uE000em\uE001/g, "<em>")
    .replace(/\uE000br\uE001/g, "<br>")
    .trim();
}

/**
 * {@link preClean} of a text with a limit, counted on what the person reads: the marks and the escapes do not count.
 *
 * @throws a 400 that says which text it is, how long it is and how much goes.
 */
function readableWithin(text: unknown, max: number, field: string): string {
  withinLimit(visibleText(text), max, field);
  return preClean(text);
}

/** For what a machine writes (ids, file names, transcripts): cut at `max`. */
const cut = (text: unknown, max: number) => String(text ?? "").slice(0, max);
const nowSeconds = () => Date.now() / 1000;
/** A save moves `editado` forward at least this much (seconds), so two in the same millisecond still tell which one is older. */
const MIN_EDITED_STEP = 0.01;
export const nextEdited = (previous: number | undefined) => Math.max(nowSeconds(), (previous ?? 0) + MIN_EDITED_STEP);

/**
 * A field that takes one value of a list: absent keeps `previous`, `null` and "" leave it empty, anything else must be
 * one of the list's values.
 *
 * @param sent what came.
 * @param field its name, for the error («intencion», «pedido.tipo»).
 * @param allowed the list (value → label).
 * @param previous what the script had.
 * @throws an Error that says the field and which values go (the route answers 400 with it).
 */
function choiceOf(sent: unknown, field: string, allowed: Record<string, string>, previous: string): string {
  if (sent === undefined) return previous;
  if (sent === null || sent === "") return "";
  if (typeof sent !== "string" || !Object.hasOwn(allowed, sent))
    throw new Error(
      `«${field}» dice «${String(sent).slice(0, 40)}», que no es un valor válido; usá uno de estos: ${Object.keys(allowed).join(", ")}`,
    );
  return sent;
}

/**
 * The request at the end of a script: absent keeps the script's, an object replaces it whole.
 *
 * @throws an Error when it is not an object or its type is off the list, or a text is too long (the route answers 400 with it).
 */
export function requestOf(sent: unknown, previous: ScriptRequest | undefined): ScriptRequest {
  if (sent === undefined) return previous ?? { tipo: "", palabra: "", que: "" };
  if (!isPlainObject(sent)) throw new Error("«pedido» tiene que ser un objeto con tipo, palabra y que");
  return {
    tipo: choiceOf(sent.tipo, "pedido.tipo", SCRIPT_REQUEST_TYPES, ""),
    palabra: withinLimit(String(sent.palabra ?? ""), MAX_KEYWORD_LENGTH, "La palabra clave"),
    que: withinLimit(String(sent.que ?? ""), MAX_WHAT_IS_SENT_LENGTH, "Lo que reciben"),
  };
}

/** «el cierre» → «del cierre», «la línea 2» → «de la línea 2», to follow «las tomas» in an error message. */
const ofPlace = (where: string) => (where.startsWith("el ") ? `del ${where.slice(3)}` : `de ${where}`);

/** «la línea 2, toma 1» → «La línea 2, toma 1», to start an error message. */
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * One shot, checked: list fields take one of their values, location and action have a limit, `null` and ""
 * count as missing, and a field that is not a shot's is dropped (as any other unknown field Claude sends).
 *
 * @param sent what came.
 * @param where where it is, for the error («la línea 2, toma 1»).
 * @throws an Error that says where, which field and which values go (the route answers 400 with it).
 */
function cleanShot(sent: unknown, where: string): Shot {
  if (!isPlainObject(sent))
    throw new Error(`${capitalized(where)}: cada toma es un objeto con plano, angulo, movimiento…`);
  const shot: Record<string, string> = {};
  for (const [field, value] of Object.entries(sent)) {
    if (value === null || value === undefined || value === "") continue;
    if (Object.hasOwn(SHOT_VALUES, field)) {
      const allowed: readonly string[] = SHOT_VALUES[field as ShotChoiceField];
      if (typeof value !== "string" || !allowed.includes(value))
        throw new Error(
          `${capitalized(where)}: «${field}» dice «${String(value).slice(0, 40)}», que no es un valor válido; usá uno de estos: ${allowed.join(", ")}`,
        );
      shot[field] = value;
    } else if (Object.hasOwn(SHOT_TEXT_LIMITS, field)) {
      if (typeof value !== "string") throw new Error(`${capitalized(where)}: «${field}» tiene que ser un texto`);
      const textField = field as ShotTextField;
      const cleaned =
        textField === "dice"
          ? preClean(value)
          : readableWithin(
              value,
              SHOT_TEXT_LIMITS[textField],
              `${capitalized(where)}: ${textField === "lugar" ? "el lugar" : "la acción"}`,
            );
      if (cleaned) shot[field] = cleaned;
    }
  }
  return shot as Shot;
}

/**
 * The shots of one line (how to record it), checked one by one.
 *
 * @param sent the `tomas` that came (missing: none).
 * @param where the line, for the errors («la línea 2», «el gancho», «el cierre»).
 * @returns the shots (an empty list when none came).
 * @throws an Error when they are not a list, there are more than {@link MAX_SHOTS} or one is wrong.
 */
function cleanShots(sent: unknown, where: string): Shot[] {
  if (sent === undefined || sent === null) return [];
  if (!Array.isArray(sent)) throw new Error(`Las tomas ${ofPlace(where)} tienen que ser una lista`);
  if (sent.length > MAX_SHOTS)
    throw new Error(
      `${capitalized(where)} tiene ${sent.length} tomas y van hasta ${MAX_SHOTS}. Agrupá los planos sin dividir el texto.`,
    );
  return sent.map((shot, index) => cleanShot(shot, `${where}, toma ${index + 1}`));
}

/**
 * How to say one phrase, checked.
 *
 * @param sent the note that came (missing, `null` or "": none).
 * @param where the phrase, for the errors («la línea 2», «el gancho», «el cierre»).
 * @throws an Error when it is not a text or is too long (the route answers 400 with it).
 */
function cleanDeliveryNote(sent: unknown, where: string): string {
  if (sent === undefined || sent === null) return "";
  if (typeof sent !== "string") throw new Error(`${capitalized(where)}: «como_decirlo» tiene que ser un texto`);
  return readableWithin(sent, MAX_DELIVERY_NOTE_LENGTH, `${capitalized(where)}: cómo decirlo`);
}

/** `entry` with how to record it (its shots) and how to say it, when it has them: a line without them is saved as before. */
function withDirection<Entry extends object>(
  entry: Entry,
  sent: Record<string, unknown>,
  where: string,
): Entry & { tomas?: Shot[]; como_decirlo?: string } {
  const shots = cleanShots(sent.tomas, where);
  const note = cleanDeliveryNote(sent.como_decirlo, where);
  return { ...entry, ...(shots.length ? { tomas: shots } : {}), ...(note ? { como_decirlo: note } : {}) };
}

function cleanVariant(variant: unknown, index: number): ScriptVariant | null {
  const value = typeof variant === "string" ? { dice: variant } : variant;
  if (!isPlainObject(value) || !preClean(value.dice)) return null;
  return withDirection(
    {
      dice: preClean(value.dice),
      placa: preClean(value.placa, true),
      angulo: readableWithin(value.angulo, MAX_HOOK_ANGLE_LENGTH, `El gancho extra ${index + 2}: el ángulo`),
    },
    value,
    `el gancho extra ${index + 2}`,
  );
}

/**
 * Checks a list of filled options without silently dropping any of the author's text.
 *
 * @param field - Script field the author can correct.
 * @param options - Cleaned options in their original order.
 * @param limit - Number of choices this field can hold.
 * @returns All valid options.
 * @throws When the request contains more choices than the editor supports.
 */
function checkedOptions<Option>(field: string, options: Option[], limit: number): Option[] {
  if (options.length > limit)
    throw new Error(`«${field}» tiene ${options.length} opciones. Elegí hasta ${limit} y volvé a guardar.`);
  return options;
}

function extraClosings(closings: unknown, shots?: unknown) {
  const entries = (Array.isArray(closings) ? closings : [])
    .map((closing, index) => ({ text: preClean(closing), index }))
    .filter((entry) => entry.text);
  checkedOptions("cierres_extra", entries, MAX_EXTRA_CLOSINGS);
  const takes = entries.map(({ index }) =>
    cleanShots(Array.isArray(shots) ? shots[index] : undefined, `el cierre ${index + 2}`),
  );
  return {
    cierres_extra: entries.map((entry) => entry.text),
    ...(takes.some((take) => take.length) ? { cierres_extra_tomas: takes } : {}),
  };
}

const extraHooks = (variants: unknown) =>
  checkedOptions(
    "variantes",
    (Array.isArray(variants) ? variants : []).map(cleanVariant).filter((variant) => variant !== null),
    MAX_HOOK_NUMBER - 1,
  );

const objects = (list: unknown) => (Array.isArray(list) ? list : []).filter(isPlainObject);

/** The post's description: absent keeps the script's. @throws a 400 when it is not text or is too long. */
const descriptionOf = (sent: unknown, previous: string | undefined): string =>
  sent === undefined
    ? (previous ?? "")
    : withinLimit(paragraphs(sent, "descripcion"), MAX_POST_DESCRIPTION_LENGTH, "La descripción");

/** Refuses a short text reel that does not fit on screen. @throws a 400 that says what does not fit. */
function checkShortText(script: Script): Script {
  if (!isShortText(script.forma)) return script;
  const hooks = openingsOf(script);
  const problem = shortTextProblem(hooks, [...script.partes.map((part) => part.texto), script.cierre]);
  return problem ? fail(400, problem) : script;
}

/** A new script has no target unless requested. Zero clears a target, omission preserves it. */
function targetSeconds(value: unknown, previous = 0): number {
  if (value == null || value === "") return previous;
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return previous;
  return seconds === 0 ? 0 : Math.max(MIN_TARGET_SECONDS, Math.min(MAX_TARGET_SECONDS, Math.round(seconds)));
}

/**
 * What Claude sends, checked: only the known fields and the cleaned texts.
 *
 * @throws When the script has no hooks, no lines or too many options (the route answers 400).
 */
export function newScript(body: unknown, id: string, existing: Script | null, sourceRevision?: number): Script {
  const sent = isPlainObject(body) ? body : {};
  const mainHooks = objects(sent.ganchos).filter((hook) => preClean(hook.dice));
  if (mainHooks.length > 1) throw new Error("Enviá un solo gancho principal y las otras aperturas en «variantes».");
  const main = mainHooks[0];
  const parts: ScriptPart[] = objects(sent.partes)
    .filter((part) => preClean(part.texto))
    .map((part, index) => {
      const pantalla = preClean(part.pantalla, true);
      return withDirection(
        {
          texto: preClean(part.texto),
          formato: PART_FORMATS.includes(String(part.formato)) ? String(part.formato) : "cara",
          pantalla: visibleText(pantalla) ? pantalla : "",
          dato: !!part.dato,
        },
        part,
        `la línea ${index + 1}`,
      );
    });
  const shape = choiceOf(sent.forma, "forma", SCRIPT_SHAPES, existing?.forma ?? "");
  // one phrase on screen is a whole short text reel
  if (!main || (!parts.length && !isShortText(shape))) throw new Error("Al guion le faltan los ganchos o las partes");
  const closingShots = cleanShots(sent.cierre_tomas, "el cierre");
  const closingNote = cleanDeliveryNote(sent.cierre_como_decirlo, "el cierre");
  const hook = withDirection(
    {
      placa: preClean(main.placa, true),
      dice: preClean(main.dice),
      ...(main.angulo ? { angulo: readableWithin(main.angulo, MAX_HOOK_ANGLE_LENGTH, "El ángulo del gancho") } : {}),
    },
    main,
    "el gancho",
  );
  const style = isPlainObject(sent.estilo) ? sent.estilo : {};
  const reviewTerms = reviewTermsOf(sent.reviewTerms);
  const readingBasis = readingBasisOf(sent.readingBasis);
  const ideaId = typeof sent.idea_id === "string" ? cut(sent.idea_id, 40).trim() : existing?.idea_id || "";
  const ideaRevision = existing?.idea_id === ideaId ? existing.idea_revision : sourceRevision;
  const script: Script = {
    id,
    ...(reviewTerms.length ? { reviewTerms } : {}),
    titulo: readableWithin(sent.titulo, MAX_SCRIPT_TITLE_LENGTH, "El título") || "Guion nuevo",
    ganchos: [hook],
    partes: parts,
    falta: preClean(sent.falta),
    cierre: preClean(sent.cierre),
    ...extraClosings(sent.cierres_extra, sent.cierres_extra_tomas),
    ...(closingShots.length ? { cierre_tomas: closingShots } : {}),
    ...(closingNote ? { cierre_como_decirlo: closingNote } : {}),
    variantes: extraHooks(sent.variantes),
    idea: withinLimit(String(sent.idea ?? ""), MAX_IDEA_LENGTH, "La idea"),
    // saved again without it (another round of Claude with --id), it keeps the idea it came from
    idea_id: ideaId,
    ...(ideaId && ideaRevision ? { idea_revision: ideaRevision } : {}),
    // the same for the episode of a series it came from
    episodio_id: typeof sent.episodio_id === "string" ? cut(sent.episodio_id, 40).trim() : existing?.episodio_id || "",
    // saved again without them (another round of Claude with --id), they stay as they were
    intencion: choiceOf(sent.intencion, "intencion", SCRIPT_INTENTS, existing?.intencion ?? ""),
    forma: shape,
    segundos: targetSeconds(sent.segundos, existing?.segundos),
    pedido: requestOf(sent.pedido, existing?.pedido),
    recursos: resourcesOf(sent.recursos, existing?.recursos),
    descripcion: descriptionOf(sent.descripcion, existing?.descripcion),
    estilo: {
      id: cut(style.id, 40),
      nombre: readableWithin(style.nombre, MAX_STYLE_NAME_LENGTH, "El nombre del estilo") || "Tu estilo",
      segundos: Number(style.segundos) || null,
      cambio: Number(style.cambio) || null,
    },
    ritmo: Number(sent.ritmo) || null,
    estado: scriptState(sent.estado, existing?.estado),
    creado: existing?.creado || nowSeconds(),
    editado: nextEdited(existing?.editado),
  };
  if (readingBasis) script.readingBasis = { ...readingBasis, openings: openingsOf(script) };
  return carryPhraseReviews(existing, carryRecording(existing, checkShortText(script)));
}

/** What the page changes: the chosen hook, the texts, the extra hooks and the status. */
export function editScript(previous: Script, edit: Record<string, unknown>): Script {
  if (edit.replaceExtraClosing !== undefined) {
    const replacement = edit.replaceExtraClosing;
    if (
      !Number.isFinite(edit.editado_base) ||
      Object.keys(edit).some((field) => field !== "editado_base" && field !== "replaceExtraClosing") ||
      !isPlainObject(replacement) ||
      typeof replacement.index !== "number" ||
      !Number.isInteger(replacement.index) ||
      replacement.index < 0 ||
      replacement.index >= previous.cierres_extra.length
    )
      return fail(400, "Elegí un cierre alternativo de la versión abierta.");
    if (typeof replacement.text !== "string" || !visibleText(preClean(replacement.text)))
      return fail(400, "Completá el texto del cierre alternativo.");
    const script = structuredClone(previous);
    script.cierres_extra[replacement.index] = preClean(replacement.text);
    return finishScriptEdit(previous, script);
  }
  if (edit.moveOption !== undefined) {
    const script = structuredClone(previous);
    const moved = moveScriptOption(script, edit);
    return finishScriptEdit(previous, script, moved);
  }
  if (edit.phraseReview !== undefined) {
    const reviewed = reviewPhrase(previous, edit);
    reviewed.editado = nextEdited(previous.editado);
    return reviewed;
  }
  if (previous.estado === SCRIPT_STATE.review) {
    if (typeof edit.gancho === "string" && !visibleText(edit.gancho))
      return fail(400, "Completá el gancho antes de guardar la revisión.");
    if (Array.isArray(edit.partes)) {
      const index = edit.partes.findIndex((text) => typeof text === "string" && !visibleText(text));
      if (index >= 0) return fail(400, `Completá la línea ${index + 1} antes de guardar la revisión.`);
    }
  }
  // Keep the words and status before this edit so session marks can follow them.
  const script =
    previous.recording || previous.reviewTerms || previous.phraseReviews ? structuredClone(previous) : previous;
  if (typeof edit.gancho === "string" && edit.gancho.trim()) script.ganchos[0].dice = preClean(edit.gancho);
  if (Array.isArray(edit.partes)) {
    edit.partes.slice(0, script.partes.length).forEach((text: unknown, index) => {
      const part = script.partes[index];
      if (typeof text === "string" && text.trim() && part) part.texto = preClean(text);
    });
  }
  if (Array.isArray(edit.variantes)) script.variantes = extraHooks(edit.variantes);
  const readingBasis = readingBasisOf(edit.readingBasis);
  if (readingBasis) script.readingBasis = { ...readingBasis, openings: openingsOf(script) };
  if (edit.segundos !== undefined) script.segundos = targetSeconds(edit.segundos, script.segundos);
  script.intencion = choiceOf(edit.intencion, "intencion", SCRIPT_INTENTS, script.intencion ?? "");
  script.forma = choiceOf(edit.forma, "forma", SCRIPT_SHAPES, script.forma ?? "");
  script.pedido = requestOf(edit.pedido, script.pedido);
  script.recursos = resourcesOf(edit.recursos, script.recursos);
  script.descripcion = descriptionOf(edit.descripcion, script.descripcion);
  if (typeof edit.cierre === "string") script.cierre = preClean(edit.cierre);
  if (Array.isArray(edit.cierres_extra)) {
    const { cierres_extra } = extraClosings(edit.cierres_extra);
    if (script.cierres_extra_tomas) {
      const remaining = script.cierres_extra.map((text, index) => ({
        text,
        shots: script.cierres_extra_tomas?.[index],
      }));
      const takes = cierres_extra.map((text) => {
        const index = remaining.findIndex((entry) => entry.text === text);
        return index < 0 ? [] : (remaining.splice(index, 1)[0]?.shots ?? []);
      });
      if (takes.some((take) => take.length)) script.cierres_extra_tomas = takes;
      else delete script.cierres_extra_tomas;
    }
    script.cierres_extra = cierres_extra;
  }
  script.estado = scriptState(edit.estado, previous.estado);
  if (typeof edit.titulo === "string" && edit.titulo.trim())
    script.titulo = readableWithin(edit.titulo, MAX_SCRIPT_TITLE_LENGTH, "El título");
  return finishScriptEdit(previous, script);
}

function finishScriptEdit(previous: Script, script: Script, moved?: ReadonlyMap<string, string>): Script {
  checkShortText(script);
  script.editado = nextEdited(script.editado);
  // Positions from the kit are valid only for the original spoken sequence.
  if (previous.reviewTerms && moved) {
    // El kit calcula las alertas para cada apertura. El orden cambia las posiciones, no las palabras.
    script.reviewTerms = previous.reviewTerms.map((term) => {
      const opening = moved.get(`hook-${term.opening}`);
      return {
        ...term,
        blockId: moved.get(term.blockId) ?? term.blockId,
        opening: opening ? Number(opening.slice("hook-".length)) : term.opening,
      };
    });
  } else if (previous.reviewTerms) {
    const before = recordingBlocks(previous);
    const after = recordingBlocks(script);
    if (
      before.length !== after.length ||
      before.some((block, index) => block.id !== after[index]?.id || block.text !== after[index]?.text)
    )
      delete script.reviewTerms;
    else if (previous.cierres_extra.some((text, index) => text !== script.cierres_extra[index]))
      script.reviewTerms = previous.reviewTerms.filter((term) => !term.blockId.startsWith("closing-"));
  }
  return carryPhraseReviews(previous, carryRecording(previous, script, moved), moved);
}

const wordsOf = (document: Script) =>
  JSON.stringify([recordingBlocks(document).map(({ id, text }) => [id, text]), document.cierres_extra]);

const changedWords = (previous: Script, script: Script) => wordsOf(previous) !== wordsOf(script);

/** Valida el estado antes de modificar la idea y en cada reintento sobre el último guion guardado. */
export function checkAssistantSave(previous: Script | null, script: Script): void {
  if (script.estado === SCRIPT_STATE.review) return;
  // Una corrección puede dejar pendientes tomas ya hechas. Eso exige otra revisión.
  if (previous && previous.estado !== SCRIPT_STATE.review && changedWords(previous, script)) {
    script.estado = SCRIPT_STATE.review;
    return;
  }
  if (
    !previous ||
    previous.estado === SCRIPT_STATE.review ||
    (script.estado === SCRIPT_STATE.ready && previous.estado !== SCRIPT_STATE.ready)
  ) {
    return fail(409, "Solo la persona puede pasar el guion a Por grabar. Guardalo en revisión.");
  }
}

/**
 * The script with the text of an older revision or of a proposal. Its recording and the review of each phrase follow the
 * words that stayed. Nobody approved the new ones, so a script that was ready or recorded goes back to review.
 *
 * @throws a 400 for a text that could not be saved by hand either.
 */
export function replaceScriptContent(previous: Script, content: RevisionContent): Script {
  const around = structuredClone(previous) as unknown as Record<string, unknown>;
  for (const field of Object.keys(contentOf("scripts", previous))) delete around[field];
  const script = { ...around, ...structuredClone(content) } as unknown as Script;
  if (script.ganchos.length !== 1 || !visibleText(script.ganchos[0].dice))
    return fail(400, "El guion necesita un gancho. Elegí cuál queda.");
  if (!script.partes.length && !isShortText(script.forma)) return fail(400, "El guion necesita al menos una línea.");
  if (script.variantes.length > MAX_HOOK_NUMBER - 1 || script.cierres_extra.length > MAX_EXTRA_CLOSINGS)
    return fail(
      400,
      `Quedan demasiadas opciones. Dejá hasta ${MAX_HOOK_NUMBER} ganchos y ${MAX_EXTRA_CLOSINGS + 1} cierres.`,
    );
  if (changedWords(previous, script)) script.estado = SCRIPT_STATE.review;
  return finishScriptEdit(previous, script);
}

/** A style copied from a video, checked. */
export function newStyle(body: unknown, id: string, existing: Style | null): Style {
  const sent = isPlainObject(body) ? body : {};
  const structure = objects(sent.estructura)
    .slice(0, 20)
    .filter((part) => preClean(part.que_hace))
    .map((part) => ({
      parte: preClean(part.parte) || "Parte",
      de: Number(part.de) || 0,
      a: Number(part.a) || 0,
      que_hace: preClean(part.que_hace),
    }));
  return {
    id,
    nombre: readableWithin(sent.nombre, MAX_STYLE_NAME_LENGTH, "El nombre del estilo") || "Estilo nuevo",
    resumen: preClean(sent.resumen),
    estructura: structure,
    ritmo: preClean(sent.ritmo),
    forma: choiceOf(sent.forma, "forma", SCRIPT_SHAPES, ""),
    pedido: choiceOf(sent.pedido, "pedido", SCRIPT_REQUEST_TYPES, ""),
    gancho: preClean(sent.gancho),
    cierre: preClean(sent.cierre),
    segundos: Math.round(Number(sent.segundos) || 0) || null,
    planos: Math.round(Number(sent.planos) || 0) || null,
    cambio: Number((Number(sent.cambio) || 0).toFixed(1)) || null,
    archivo: cut(sent.archivo, 160),
    transcripcion: cut(sent.transcripcion, 8000),
    creado: existing?.creado || nowSeconds(),
  };
}

/** A row of the scripts list: the chosen hook, the lines and the closing count as words. */
export function scriptSummary(script: Script): ScriptSummary {
  const [chosenHook] = script.ganchos;
  const count = isShortText(script.forma) ? countWords : countSpokenWords;
  const recording = recordingSummary(script);
  return {
    id: script.id,
    ...(recording ? { recording } : {}),
    titulo: script.titulo,
    estilo: script.estilo?.nombre || "",
    intencion: script.intencion || "",
    forma: script.forma || "",
    pedido: script.pedido?.tipo || "",
    segundos: script.segundos,
    estado: script.estado,
    creado: script.creado,
    palabras:
      count(chosenHook.dice) +
      (script.partes || []).reduce((total, part) => total + count(part.texto), 0) +
      count(script.cierre),
    ganchos: 1 + (script.variantes || []).length,
    idea_id: script.idea_id || "",
    ...(script.idea_revision ? { idea_revision: script.idea_revision } : {}),
    episodio_id: script.episodio_id || "",
  };
}

/** A row of the styles list. */
export const styleSummary = (style: Style) => ({
  id: style.id,
  nombre: style.nombre,
  segundos: style.segundos,
  cambio: style.cambio,
  planos: style.planos,
  resumen: style.resumen,
  gancho: style.gancho,
  cierre: style.cierre,
});

/**
 * The pace the page or `preproduction.py` measured.
 *
 * @throws an Error outside 1.2–5 words per second (the route answers 400 with it).
 */
export function cleanPace(body: unknown): PaceRecord {
  const sent = isPlainObject(body) ? body : {};
  const value = Number(sent.valor);
  if (!(value >= 1.2 && value <= 5))
    throw new Error("Ese ritmo no parece de una persona hablando (de 1,2 a 5 palabras por segundo)");
  return { valor: Number(value.toFixed(2)), fuente: cut(sent.fuente, 160), fecha: new Date().toISOString() };
}
