/**
 * What the «Claude atento» card says, the same in Contenido a escala and in the review (`/v/<id>`).
 *
 * The truth comes from `GET /api/atento` (`_worker.js`, `watchRoute`): whether `tools/watcher.py` asked recently
 * (`escuchando`), whether Claude is working (`trabajando`), whether felia.py has just launched it (`arrancando`) and what
 * the watcher found out about Claude Code on the computer (`claude`).
 */

/**
 * Where one video stands with «Claude atento» (`GET /api/atento` → `videos[vid]`, kept by `_worker.js`):
 * `pedido` (you pressed Hacer de nuevo, Claude has not taken it yet) · `trabajando` (Claude took it) ·
 * `listo` (Claude finished) · `no_pudo` (Claude failed or was cut off).
 */
export type VideoAttentiveState = "pedido" | "trabajando" | "listo" | "no_pudo";

/**
 * `GET /api/atento` → `videos[vid]`. The instants are UTC ISO strings; `nueva` is the id of the version Claude uploaded;
 * `titulo`, the video's title when it was asked for.
 */
export interface VideoAttentiveEntry {
  estado: VideoAttentiveState;
  titulo?: string | null;
  pedido?: string | null;
  tomado?: string | null;
  fin?: string | null;
  motivo?: string | null;
  nueva?: string | null;
}

/** `GET /api/atento` (only the fields the pages read). */
export interface AttentiveResponse {
  prendido?: boolean;
  escuchando?: boolean;
  trabajando?: boolean;
  arrancando?: boolean;
  claude?: "listo" | "falta_autorizar" | "no_instalado" | null;
  /** What Claude is doing now (or did last): its steps and the videos of that job. */
  progreso?: {
    que?: string;
    pasos?: string[];
    videos?: string[];
    fin?: number | null;
    ok?: boolean | null;
    motivo?: string | null;
    video?: string | null;
  } | null;
  /** Each video's state with Claude atento, by video id. */
  videos?: Record<string, VideoAttentiveEntry>;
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

/**
 * What the review (`/v/<id>`) and the library say about one video with Claude atento: the main button, the line under
 * it and the chip on each video. `chip` is the short one (library), `titulo` and `detalle` the review's.
 */
export const VIDEO_ATTENTIVE_TEXTS = {
  boton: "Hacer de nuevo con Claude atento",
  botonOcupado: "Claude ya está con este video",
  comentarNoAlcanza: "Comentar solo no le avisa a Claude: cuando termines, apretá «Hacer de nuevo con Claude atento».",
  pedidoSinEscucha: "Claude atento no está corriendo en esta compu: lo toma apenas vuelva.",
  noRecibio: "Claude atento no recibió el pedido: probá de nuevo.",
  /** Why the status control is disabled while Claude has the video (the server answers the same with a 409). */
  estadoBloqueado: "Claude está corrigiendo este video: cuando termine, podés cambiarle el estado.",
  /** «Mostrar en Finder» (review and Contenido a escala): the folder is opened by Claude atento, from the floating button. */
  carpetaPrendelo: "Prendé «Claude atento» (el botón de abajo a la izquierda): es el que abre la carpeta en tu compu.",
  carpetaNoResponde:
    "Claude atento no responde en tu compu. Fijate que esté prendida y que el botón de abajo a la izquierda diga «Atento».",
  pedido: {
    chip: "Pedido a Claude",
    titulo: "Recibido: Claude va a corregir este video",
    detalle: "Lo toma en unos segundos. Podés cerrar la página.",
  },
  trabajando: {
    chip: "Claude trabajando",
    titulo: "Claude está corrigiendo este video",
    detalle: "Cuando termine, la versión nueva aparece acá y en la biblioteca.",
  },
  listo: {
    chip: "Listo de Claude",
    titulo: "Listo: Claude subió la versión nueva",
    sinVersion: "Listo: Claude terminó, sin versión nueva",
    detalle: "Quedó en Revisar para que la mires.",
    verVersion: "Ver la versión nueva",
  },
  no_pudo: {
    chip: "Claude no pudo",
    titulo: "Claude no pudo corregir este video",
    detalle: "Probá de nuevo o pedíselo a Claude en un chat.",
  },
} as const;

/** One video's state with Claude atento, ready to show. `nueva` is the link to the new version; `ocupado`: Claude has it. */
export interface VideoAttentiveDescription {
  estado: VideoAttentiveState;
  chip: string;
  titulo: string;
  detalle: string;
  nueva: string | null;
  ocupado: boolean;
}

/**
 * Whether the review offers «Hacer de nuevo con Claude atento» instead of «Copiar para Claude»: the switch is on,
 * something is listening on the computer (or already working, it takes it next) and Claude can work.
 */
export function canAskAttentive(response: AttentiveResponse | null | undefined): boolean {
  const { estado } = describeAttentive(response);
  return estado === "vivo" || estado === "trab";
}

/**
 * One video's state with Claude atento, or `null` if nothing was asked for it (or the server sent a state it does
 * not know).
 *
 * @param response what `GET /api/atento` answered.
 * @param vid the video id.
 */
export function describeVideoAttentive(
  response: AttentiveResponse | null | undefined,
  vid: string,
): VideoAttentiveDescription | null {
  const entry = response?.videos?.[vid];
  if (!entry) return null;
  const busy = { ocupado: true, nueva: null };
  switch (entry.estado) {
    case "pedido": {
      const texts = VIDEO_ATTENTIVE_TEXTS.pedido;
      const notListening = describeAttentive(response).estado === "sin";
      return {
        estado: "pedido",
        ...busy,
        ...texts,
        detalle: notListening ? VIDEO_ATTENTIVE_TEXTS.pedidoSinEscucha : texts.detalle,
      };
    }
    case "trabajando": {
      const texts = VIDEO_ATTENTIVE_TEXTS.trabajando,
        progress = response?.progreso;
      const steps = progress && !progress.fin && progress.videos?.includes(vid) ? progress.pasos || [] : [];
      return { estado: "trabajando", ...busy, ...texts, detalle: steps[steps.length - 1] || texts.detalle };
    }
    case "listo": {
      const { chip, titulo, sinVersion, detalle } = VIDEO_ATTENTIVE_TEXTS.listo;
      const newVersion = entry.nueva ? `/v/${entry.nueva}` : null;
      return {
        estado: "listo",
        ocupado: false,
        chip,
        titulo: newVersion ? titulo : sinVersion,
        detalle,
        nueva: newVersion,
      };
    }
    case "no_pudo": {
      const texts = VIDEO_ATTENTIVE_TEXTS.no_pudo;
      return { estado: "no_pudo", ocupado: false, nueva: null, ...texts, detalle: entry.motivo || texts.detalle };
    }
    default:
      return null;
  }
}

/** Whether Claude has this entry: asked for (`pedido`) or working on it (`trabajando`). Its status cannot change then. */
export function isClaudeBusy(entry: VideoAttentiveEntry | null | undefined): boolean {
  return !!entry && (entry.estado === "pedido" || entry.estado === "trabajando");
}

/**
 * The videos among `vids` that Claude has now (their status is locked until it finishes: `_worker.js` answers 409).
 *
 * @param response what `GET /api/atento` answered (or `null` while it has not answered: none).
 * @param vids the videos to check, in their order.
 */
export function busyVideoIds(response: AttentiveResponse | null | undefined, vids: readonly string[]): string[] {
  return vids.filter((vid) => isClaudeBusy(response?.videos?.[vid]));
}

/**
 * Why the status cannot change now, for the disabled control: one video (the review, the phone) or a selection
 * (the library's bulk action).
 *
 * @param busyCount how many of the chosen videos Claude has.
 * @param selectedCount how many videos were chosen.
 */
export function statusLockedText(busyCount: number, selectedCount: number): string {
  if (selectedCount <= 1) return VIDEO_ATTENTIVE_TEXTS.estadoBloqueado;
  const who =
    busyCount >= selectedCount
      ? `estos ${selectedCount} videos`
      : `${busyCount} de los ${selectedCount} videos elegidos`;
  return `Claude está corrigiendo ${who}: cuando termine, podés cambiarles el estado.`;
}

/**
 * What the floating «Claude atento» button says on every page (`web/src/attentive-dock/`). The per-video titles name
 * the video (`t`: its title, «este video» on its own page or «un video» when the title is missing).
 */
export const DOCK_TEXTS = {
  nombre: "Claude atento",
  esteVideo: "este video",
  unVideo: "un video",
  prender: "Prender Claude atento",
  apagar: "Apagar Claude atento",
  cerrar: "Cerrar",
  sinNada: "Cuando le pidas algo, acá ves qué está haciendo.",
  verVideo: "Ver el video",
  pasos: "Qué hizo",
  guardando: "Guardando…",
  noSeGuardo: "No se pudo guardar el switch de Claude atento: probá de nuevo.",
  pedido: (t: string) => `Recibido: Claude va a corregir ${t}`,
  trabajando: (t: string) => `Claude está corrigiendo ${t}`,
  listo: (t: string) => `Listo: Claude corrigió ${t}`,
  listoSinVersion: (t: string) => `Listo: Claude terminó con ${t}, sin versión nueva`,
  no_pudo: (t: string) => `Claude no pudo corregir ${t}`,
  /** A job that is not one video (Renderizar, Proyecto nuevo): what `progreso.que` says. */
  trabajandoEn: (que: string) => `Claude está con «${que}»`,
  trabajoListo: (que: string) => `Listo: «${que}»`,
  trabajoNoPudo: (que: string) => `Claude no pudo terminar «${que}»`,
  trabajoSinNombre: "lo que pediste",
  /** The phone's minimal version: the light and one or two words. */
  corto: { pedido: "Pedido", trabajando: "Corrigiendo", listo: "Listo", no_pudo: "No pudo" },
} as const;
