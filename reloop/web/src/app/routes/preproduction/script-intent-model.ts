/**
 * What a script is for, how it is built and what it asks at the end, as the page shows and asks for it: the labels, the
 * suggestions of each intention (first in the menus, never the only ones), the hints that tell similar formats apart
 * and what the last line is called by what the script asks the viewer. The lists themselves are the server's
 * (`server/storage/script-intent.ts`), shared with `tools/preproduction.py` by a test.
 */
import {
  SCRIPT_INTENTS,
  SCRIPT_REQUEST_TYPES,
  SCRIPT_SHAPES,
  SUGGESTED_BY_INTENT,
  type ScriptIntent,
  type ScriptRequestType,
  type ScriptShape,
} from "../../../server/storage/script-intent.ts";
import type { ChoiceMenuGroup } from "../../../ui/choice-menu.tsx";

export { SCRIPT_INTENTS, SCRIPT_REQUEST_TYPES, SCRIPT_SHAPES };
export type { ScriptIntent, ScriptRequestType, ScriptShape };

/** The «no answer» option of the intention and the format menus. */
export const LET_CLAUDE_PROPOSE = "Que Claude proponga";

/** Whether a value is one of a list (what the browser kept or the server sent may be anything). */
const isOneOf = <Value extends string>(list: Record<Value, string>, value: unknown): value is Value =>
  typeof value === "string" && Object.hasOwn(list, value);
export const isIntent = (value: unknown): value is ScriptIntent => isOneOf(SCRIPT_INTENTS, value);
export const isShape = (value: unknown): value is ScriptShape => isOneOf(SCRIPT_SHAPES, value);
export const isRequestType = (value: unknown): value is ScriptRequestType => isOneOf(SCRIPT_REQUEST_TYPES, value);

/** The intention as the person reads it ("" when it is none). */
export const intentLabel = (value: string | undefined): string => (isIntent(value) ? SCRIPT_INTENTS[value] : "");
/** The format as the person reads it ("" when it is none). */
export const shapeLabel = (value: string | undefined): string => (isShape(value) ? SCRIPT_SHAPES[value] : "");
/** The request as the person reads it ("" when it is none). */
export const requestLabel = (value: string | undefined): string =>
  isRequestType(value) ? SCRIPT_REQUEST_TYPES[value] : "";

/** What tells similar formats apart, in a few words. */
const SHAPE_HINTS: Partial<Record<ScriptShape, string>> = {
  error: "Un error que comete mucha gente.",
  error_propio: "Un error tuyo: qué te costó y qué cambió.",
  lista: "Cosas útiles que no dependen de tu experiencia.",
  aprendizajes: "Lecciones tuyas, cada una con de dónde salió.",
  comparacion: "Compara dos opciones.",
  expectativa_realidad: "Lo que se cree contra lo que pasa.",
  antes_despues: "Compara dos momentos.",
  caso: "Un resultado real con su prueba.",
  historia: "Un relato con conflicto y giro.",
  pasos: "Qué hacer, en orden.",
  texto_corto: "Una o dos frases en pantalla. El desarrollo va en la descripción.",
  tip: "Un solo consejo que se aplica ya, sin pasos.",
};

const toGroups = <Value extends string>(
  all: Record<Value, string>,
  suggested: readonly Value[],
  suggestedHeading: string,
  otherHeading: string,
  hints: Partial<Record<Value, string>> = {},
): ChoiceMenuGroup<Value>[] => {
  const option = (value: Value) => ({ value, label: all[value], ...(hints[value] ? { hint: hints[value] } : {}) });
  const others = (Object.keys(all) as Value[]).filter((value) => !suggested.includes(value));
  return [
    ...(suggested.length ? [{ heading: suggestedHeading, options: suggested.map(option) }] : []),
    { heading: otherHeading, options: others.map(option) },
  ];
};

/** The intentions, in the menu. */
export const intentGroups: ChoiceMenuGroup<ScriptIntent>[] = [
  {
    heading: "Qué le hace el video a quien lo mira",
    options: (Object.keys(SCRIPT_INTENTS) as ScriptIntent[]).map((value) => ({ value, label: SCRIPT_INTENTS[value] })),
  },
];

/**
 * The formats, the ones the intention suggests first and then all the others (any format goes with any intention).
 *
 * @param intent the chosen intention ("" when Claude proposes it).
 * @returns the menu's groups.
 */
export const shapeGroups = (intent: ScriptIntent | ""): ChoiceMenuGroup<ScriptShape>[] =>
  toGroups(
    SCRIPT_SHAPES,
    isIntent(intent) ? SUGGESTED_BY_INTENT[intent].shapes : [],
    `Sugeridos para ${intentLabel(intent).toLowerCase()}`,
    isIntent(intent) ? "Los demás formatos" : "Todos los formatos",
    SHAPE_HINTS,
  );

/**
 * The requests, the ones the intention suggests first and then all the others.
 *
 * @param intent the script's intention ("" when it has none).
 * @returns the menu's groups.
 */
export const requestGroups = (intent: ScriptIntent | ""): ChoiceMenuGroup<ScriptRequestType>[] =>
  toGroups(
    SCRIPT_REQUEST_TYPES,
    isIntent(intent) ? SUGGESTED_BY_INTENT[intent].requests : [],
    `Sugeridos para ${intentLabel(intent).toLowerCase()}`,
    isIntent(intent) ? "Los demás pedidos" : "Todos los pedidos",
  );

/** What the last line of the script is called and says by what the script asks at the end. */
export interface ClosingTexts {
  /** «Pregunta final»: its label on the page. */
  name: string;
  /** «la pregunta final»: inside a sentence. */
  phrase: string;
  /** What the empty line says. */
  placeholder: string;
}

/**
 * The last line's names. Only a question is a «pregunta final»; with no request it is an optional closing phrase; any
 * other request asks for it in a «cierre». A script without a request (one saved before them) keeps «pregunta final».
 *
 * @param requestType the script's `pedido.tipo` ("" when it has none).
 * @returns the texts.
 */
export function closingTexts(requestType: string | undefined): ClosingTexts {
  if (requestType === "ninguno")
    return {
      name: "Frase final",
      phrase: "la frase final",
      placeholder: "Una frase para cerrar, si querés (se puede dejar vacía)…",
    };
  if (isRequestType(requestType) && requestType !== "pregunta")
    return {
      name: "Cierre",
      phrase: "el cierre",
      placeholder: `Lo último que decís, para pedir: ${SCRIPT_REQUEST_TYPES[requestType].toLowerCase()}…`,
    };
  return {
    name: "Pregunta final",
    phrase: "la pregunta final",
    placeholder: "Una pregunta abierta sobre el tema, para que te comenten…",
  };
}

/** The request types that carry a keyword (and what is sent for it): «Que comente…» and «Que escriba por privado». */
export const REQUESTS_WITH_KEYWORD: readonly ScriptRequestType[] = ["comenta", "mensaje"];
