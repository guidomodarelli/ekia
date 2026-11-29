/**
 * Guiones: the documents (`preproduction/scripts/<id>.json`, `preproduction/styles/<id>.json`, the trash) and the
 * checks of what Claude and the page send. Texts keep only `<em>` (and `<br>` on the slides); the rest is escaped.
 */
import { isPlainObject } from "../http.ts";

export const PRE_SCRIPTS = "preproduction/scripts/";
export const PRE_STYLES = "preproduction/styles/";
export const PRE_TRASH = "preproduction/trash/";
const SCRIPT_ID = /^\d{8}-\d{6}(-\d+)?$/;
const PART_FORMATS = ["cara", "grafcara", "placa", "grafico", "iphone"];
const SCRIPT_FORMATS: Record<string, string> = {
  pasos: "Lista de pasos",
  caso: "Caso real",
  error: "Error común",
  mito: "Mito o verdad",
  comentario: "Respondo un comentario",
  historia: "Historia",
};

/** True for a script or style id (`AAAAMMDD-HHMMSS`, with an optional `-n`). */
export const isScriptId = (id: string) => SCRIPT_ID.test(id);

/** A hook: what is said and what the slide shows. */
export interface Hook {
  placa: string;
  dice: string;
  porque: string;
  sugerido: boolean;
}

/** A line of the script. */
export interface ScriptPart {
  texto: string;
  formato: string;
  pantalla: string;
  dato: boolean;
}

/** An extra hook to record another version. */
export interface ScriptVariant {
  dice: string;
  placa: string;
  angulo: string;
}

/** A script (`preproduction/scripts/<id>.json`). Instants in seconds since 1970. */
export interface Script {
  id: string;
  titulo: string;
  ganchos: Hook[];
  elegido: number;
  partes: ScriptPart[];
  falta: string;
  cierre: string;
  cierres_extra: string[];
  variantes: ScriptVariant[];
  idea: string;
  forma: string;
  segundos: number;
  pedido: { tipo: string; palabra: string; que: string };
  estilo: { id: string; nombre: string; segundos: number | null; cambio: number | null };
  ritmo: number | null;
  estado: "por grabar" | "grabado";
  creado: number;
  editado: number;
  borrado?: number;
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
  elegido?: number;
  gancho?: string;
  partes?: string[];
  variantes?: (Partial<ScriptVariant> | string)[];
  cierre?: string;
  cierres_extra?: string[];
  estado?: "por grabar" | "grabado";
  titulo?: string;
  /** The `editado` the page had: if the script changed after it, the answer is a 409 with the current one. */
  editado_base?: number | undefined;
}

/** The speaking pace (`preproduction/pace.json`): words per second, where it was measured and when. */
export interface PaceRecord {
  valor: number;
  fuente: string;
  fecha: string;
}

/** A row of the scripts list. */
export interface ScriptSummary {
  id: string;
  titulo: string;
  estilo: string;
  forma: string;
  segundos: number;
  estado: Script["estado"];
  creado: number;
  palabras: number;
  ganchos: number;
}

/** Cleans a text: one space, only `<em>` (and `<br>` with `lineBreaks`), the rest escaped. */
export function preClean(text: unknown, lineBreaks = false): string {
  let cleaned = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  cleaned = cleaned.replace(/<\s*(\/?)\s*(?:em|i|b|strong)\s*>/gi, "\uE000$1em\uE001");
  if (lineBreaks) cleaned = cleaned.replace(/\s*<\s*br\s*\/?\s*>\s*/gi, "\uE000br\uE001");
  cleaned = cleaned
    .replace(/<[^>]*>/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return cleaned
    .replace(/\uE000\/em\uE001/g, "</em>")
    .replace(/\uE000em\uE001/g, "<em>")
    .replace(/\uE000br\uE001/g, "<br>")
    .trim();
}

const wordCount = (html: unknown) =>
  String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const cut = (text: unknown, max: number) => String(text ?? "").slice(0, max);
const nowSeconds = () => Date.now() / 1000;

function cleanVariant(variant: unknown): ScriptVariant | null {
  const value = typeof variant === "string" ? { dice: variant } : variant;
  if (!isPlainObject(value) || !preClean(value.dice)) return null;
  return {
    dice: preClean(value.dice),
    placa: preClean(value.placa, true),
    angulo: preClean(value.angulo).slice(0, 40),
  };
}

/** The other final questions to choose from (28/11/2026): the chosen one goes in «cierre» and up to 2 more here. */
const extraClosings = (closings: unknown) =>
  (Array.isArray(closings) ? closings : [])
    .slice(0, 2)
    .map((closing) => preClean(closing))
    .filter(Boolean);

const objects = (list: unknown) => (Array.isArray(list) ? list : []).filter(isPlainObject);

/**
 * What Claude sends, checked: only the known fields and the cleaned texts.
 *
 * @throws an Error when the script has no hooks or no lines (the route answers 400 with it).
 */
export function newScript(body: unknown, id: string, existing: Script | null): Script {
  const sent = isPlainObject(body) ? body : {};
  const hooks: Hook[] = objects(sent.ganchos)
    .slice(0, 3)
    .filter((hook) => preClean(hook.dice))
    .map((hook) => ({
      placa:
        preClean(hook.placa, true) ||
        preClean(hook.dice)
          .replace(/<[^>]+>/g, "")
          .slice(0, 40),
      dice: preClean(hook.dice),
      porque: preClean(hook.porque),
      sugerido: !!hook.sugerido,
    }));
  const parts: ScriptPart[] = objects(sent.partes)
    .slice(0, 80)
    .filter((part) => preClean(part.texto))
    .map((part) => ({
      texto: preClean(part.texto),
      formato: PART_FORMATS.includes(String(part.formato)) ? String(part.formato) : "cara",
      pantalla: preClean(part.pantalla),
      dato: !!part.dato,
    }));
  if (!hooks.length || !parts.length) throw new Error("Al guion le faltan los ganchos o las partes");
  const suggestedIndex = Math.max(
    0,
    hooks.findIndex((hook) => hook.sugerido),
  );
  hooks.forEach((hook, index) => {
    hook.sugerido = index === suggestedIndex;
  });
  const chosen = sent.elegido;
  const chosenHookIndex =
    Number.isInteger(chosen) && (chosen as number) >= 0 && (chosen as number) < hooks.length
      ? (chosen as number)
      : suggestedIndex;
  const style = isPlainObject(sent.estilo) ? sent.estilo : {};
  const request = isPlainObject(sent.pedido) ? sent.pedido : {};
  return {
    id,
    titulo: preClean(sent.titulo).slice(0, 80) || "Guion nuevo",
    ganchos: hooks,
    elegido: chosenHookIndex,
    partes: parts,
    falta: preClean(sent.falta),
    cierre: preClean(sent.cierre), // the final question for the comments (28/11/2026)
    cierres_extra: extraClosings(sent.cierres_extra),
    variantes: (Array.isArray(sent.variantes) ? sent.variantes : [])
      .slice(0, 2)
      .map(cleanVariant)
      .filter((variant) => variant !== null),
    idea: cut(sent.idea, 4000),
    forma: cut(sent.forma, 20),
    segundos: Math.max(5, Math.min(600, Math.round(Number(sent.segundos) || 60))),
    pedido: { tipo: cut(request.tipo, 20), palabra: cut(request.palabra, 30), que: cut(request.que, 200) },
    estilo: {
      id: cut(style.id, 40),
      nombre: preClean(style.nombre).slice(0, 40) || "Tu estilo",
      segundos: Number(style.segundos) || null,
      cambio: Number(style.cambio) || null,
    },
    ritmo: Number(sent.ritmo) || null,
    estado: sent.estado === "grabado" ? "grabado" : existing?.estado || "por grabar",
    creado: existing?.creado || nowSeconds(),
    editado: nowSeconds(),
  };
}

/** What the page changes: the chosen hook, the texts, the extra hooks and the status. */
export function editScript(script: Script, edit: Record<string, unknown>): Script {
  const chosen = edit.elegido;
  if (Number.isInteger(chosen) && (chosen as number) >= 0 && (chosen as number) < script.ganchos.length)
    script.elegido = chosen as number;
  const chosenHook = script.ganchos[script.elegido];
  if (typeof edit.gancho === "string" && edit.gancho.trim() && chosenHook) chosenHook.dice = preClean(edit.gancho);
  if (Array.isArray(edit.partes)) {
    edit.partes.slice(0, script.partes.length).forEach((text: unknown, index) => {
      const part = script.partes[index];
      if (typeof text === "string" && text.trim() && part) part.texto = preClean(text);
    });
  }
  if (Array.isArray(edit.variantes))
    script.variantes = edit.variantes
      .slice(0, 2)
      .map(cleanVariant)
      .filter((variant) => variant !== null);
  if (typeof edit.cierre === "string") script.cierre = preClean(edit.cierre);
  if (Array.isArray(edit.cierres_extra)) script.cierres_extra = extraClosings(edit.cierres_extra);
  if (edit.estado === "por grabar" || edit.estado === "grabado") script.estado = edit.estado;
  if (typeof edit.titulo === "string" && edit.titulo.trim()) script.titulo = preClean(edit.titulo).slice(0, 80);
  script.editado = nowSeconds();
  return script;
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
    nombre: preClean(sent.nombre).slice(0, 40) || "Estilo nuevo",
    resumen: preClean(sent.resumen),
    estructura: structure,
    ritmo: preClean(sent.ritmo),
    forma: cut(sent.forma, 20),
    pedido: cut(sent.pedido, 20),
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
  const chosenHook = script.ganchos?.[script.elegido || 0];
  return {
    id: script.id,
    titulo: script.titulo,
    estilo: script.estilo?.nombre || "",
    forma: SCRIPT_FORMATS[script.forma] || "",
    segundos: script.segundos,
    estado: script.estado,
    creado: script.creado,
    palabras:
      wordCount(chosenHook?.dice) +
      (script.partes || []).reduce((total, part) => total + wordCount(part.texto), 0) +
      wordCount(script.cierre),
    ganchos: 1 + (script.variantes || []).length,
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
