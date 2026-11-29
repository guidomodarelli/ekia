/**
 * What the «Claude atento» card says, the same in Contenido a escala and in the review (`/v/<id>`).
 *
 * The truth comes from `GET /api/atento` (`_worker.js`, `watchRoute`): whether `tools/watcher.py` asked recently
 * (`escuchando`), whether Claude is working (`trabajando`), whether felia.py has just launched it (`arrancando`) and what
 * the watcher found out about Claude Code on the computer (`claude`).
 */

/** `GET /api/atento` (only the fields the card reads). */
export interface AttentiveResponse {
  prendido?: boolean;
  escuchando?: boolean;
  trabajando?: boolean;
  arrancando?: boolean;
  claude?: "listo" | "falta_autorizar" | "no_instalado" | null;
}

/**
 * The card's state: `off` (switch off) · `vivo` (green, listening) · `trab` (Claude is working) · `arranca` (felia.py
 * just launched it) · `sin` (on, but nothing is listening on this computer) · `falta` (listening, but Claude cannot work).
 */
export type AttentiveState = "off" | "vivo" | "trab" | "arranca" | "sin" | "falta";

/** What the card shows: its state, the short line next to the light and the longer explanation (and what to do). */
export interface AttentiveDescription {
  estado: AttentiveState;
  indicador: string;
  detalle: string;
}

/** The texts, in one place: the person reads the same thing on both pages. */
export const ATTENTIVE_TEXTS = {
  off: { indicador: "Apagado", detalle: "Render manual: se lo pedís vos a Claude en un chat." },
  vivo: {
    indicador: "Atento",
    detalle:
      "Cuando apretás Hacer de nuevo, Aprobado, Renderizar con Claude o armás un proyecto, Claude empieza a trabajar solo en tu compu.",
  },
  trab: {
    indicador: "Trabajando en lo que pediste",
    detalle: "Claude está haciendo lo que pediste. Cuando termine, vuelve a quedar atento solo.",
  },
  arranca: {
    indicador: "Arrancando",
    detalle: "Claude atento está arrancando en esta compu: en unos segundos se pone verde.",
  },
  sin: {
    indicador: "No está corriendo",
    detalle: "Felia está prendida pero Claude atento no está corriendo en esta compu: cerrá y abrí Felia.",
  },
  falta_autorizar: {
    indicador: "Falta un paso",
    detalle:
      "Falta autorizar a Claude: pedile a Claude en un chat «Autorizá Claude atento». Se abre una página de Claude y tocás «Autorizar» (una sola vez).",
  },
  no_instalado: {
    indicador: "Falta Claude Code",
    detalle: "No encuentro Claude Code en esta compu: instalá la app de Claude (claude.ai/download) y abrila una vez.",
  },
} as const;

/** The toast after turning the switch on: «se pone verde» only when something is really listening or starting. */
export function attentiveTurnedOnMessage(response: AttentiveResponse): string {
  const { estado, detalle } = describeAttentive(response);
  if (estado === "vivo" || estado === "trab") return "Claude atento: prendido";
  if (estado === "arranca") return "Prendido. En unos segundos se pone verde";
  return detalle;
}

/**
 * The card's state and texts for a `GET /api/atento` response.
 *
 * @param response what Felia answered (or `null` while it has not answered yet: off).
 */
export function describeAttentive(response: AttentiveResponse | null | undefined): AttentiveDescription {
  if (!response || !response.prendido) return { estado: "off", ...ATTENTIVE_TEXTS.off };
  if (response.trabajando) return { estado: "trab", ...ATTENTIVE_TEXTS.trab };
  if (response.escuchando) {
    const claude = response.claude;
    if (claude === "falta_autorizar" || claude === "no_instalado")
      return { estado: "falta", ...ATTENTIVE_TEXTS[claude] };
    return { estado: "vivo", ...ATTENTIVE_TEXTS.vivo };
  }
  if (response.arrancando) return { estado: "arranca", ...ATTENTIVE_TEXTS.arranca };
  return { estado: "sin", ...ATTENTIVE_TEXTS.sin };
}
