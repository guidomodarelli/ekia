/**
 * What the «Claude atento» card says, the same in Variantes de video and in the review (`/v/<id>`).
 *
 * The truth comes from `GET /api/watch` (`server/routes/watch.ts`): whether `tools/watcher.py` asked recently
 * (`listening`), whether Claude is working (`working`), whether reloop.py has just launched it (`starting`) and what
 * the watcher found out about Claude Code on the computer (`claude`).
 */

/**
 * Where one video stands with «Claude atento» (`GET /api/watch` → `videos[vid]`, kept by `server/storage/watch-state.ts`):
 * `requested` (you pressed Hacer de nuevo, Claude has not taken it yet) · `working` (Claude took it) ·
 * `done` (Claude finished) · `failed` (Claude failed or was cut off).
 */
export type VideoAttentiveState = "requested" | "working" | "done" | "failed";

/**
 * `GET /api/watch` → `videos[vid]`. The instants are UTC ISO strings; `newVersion` is the id of the version Claude
 * uploaded; `title`, the video's title when it was asked for.
 */
export interface VideoAttentiveEntry {
  state: VideoAttentiveState;
  title?: string | null;
  requestedAt?: string | null;
  takenAt?: string | null;
  finishedAt?: string | null;
  reason?: string | null;
  newVersion?: string | null;
}

import { providerOf, type AssistantProvider, type Installation } from "./assistant-provider";

/** `GET /api/watch` (only the fields the pages read). */
export interface AttentiveResponse {
  enabled?: boolean;
  listening?: boolean;
  working?: boolean;
  starting?: boolean;
  provider?: AssistantProvider;
  /** Selección local hasta que el equipo confirme el cambio. El proveedor efectivo sigue en provider. */
  pendingProvider?: AssistantProvider;
  workingProvider?: AssistantProvider;
  canChooseProvider?: boolean;
  claude?: Installation;
  codex?: Installation;
  /** What Claude is doing now (or did last): its steps and the videos of that job. */
  progress?: {
    task?: string;
    steps?: string[];
    videos?: string[];
    finishedAt?: number | null;
    ok?: boolean | null;
    reason?: string | null;
    video?: string | null;
  } | null;
  /** Each video's state with Claude atento, by video id. */
  videos?: Record<string, VideoAttentiveEntry>;
}

/**
 * The card's state: `off` (switch off) · `vivo` (green, listening) · `trab` (Claude is working) · `arranca` (reloop.py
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
  off: { indicador: "Apagado", detalle: "Activá Faro para que se ocupe de los pedidos en tu equipo." },
  vivo: {
    indicador: "Atento",
    detalle: "Cuando pedís un cambio, Faro empieza a trabajar en tu equipo.",
  },
  trab: {
    indicador: "Trabajando en lo que pediste",
    detalle: "Faro está haciendo lo que pediste. Cuando termine, vuelve a quedar atento solo.",
  },
  arranca: {
    indicador: "Arrancando",
    detalle: "Faro está arrancando en esta compu: en unos segundos se pone verde.",
  },
  sin: {
    indicador: "No está corriendo",
    detalle: "Reloop está prendido pero Faro no está corriendo en esta compu: cerrá y abrí Reloop.",
  },
  needs_authorization: {
    indicador: "Falta un paso",
    detalle: "Abrí Claude Code en este equipo e iniciá sesión para que Faro pueda trabajar.",
  },
  not_installed: {
    indicador: "Falta Claude Code",
    detalle: "No encuentro Claude Code en esta compu: instalá la app de Claude (claude.ai/download) y abrila una vez.",
  },
} as const;

/** El indicador ya confirma los cambios normales. Solo un bloqueo requiere un aviso adicional. */
export function attentiveTurnedOnMessage(response: AttentiveResponse): string {
  const { estado, detalle } = describeAttentive(response);
  return estado === "sin" || estado === "falta" ? detalle : "";
}

/**
 * The card's state and texts for a `GET /api/watch` response.
 *
 * @param response what Reloop answered (or `null` while it has not answered yet: off).
 */
export function describeAttentive(response: AttentiveResponse | null | undefined): AttentiveDescription {
  if (!response || !response.enabled) return { estado: "off", ...ATTENTIVE_TEXTS.off };
  if (response.working) return { estado: "trab", ...ATTENTIVE_TEXTS.trab };
  if (response.listening) {
    const provider = providerOf(response);
    const installation = response[provider];
    if (provider === "codex" && installation !== "ready") {
      if (installation === "not_installed")
        return {
          estado: "falta",
          indicador: "Falta Codex",
          detalle: "Instalá Codex CLI en este equipo e iniciá sesión con ChatGPT.",
        };
      if (installation === "needs_authorization")
        return {
          estado: "falta",
          indicador: "Falta iniciar sesión",
          detalle: "Ejecutá codex login en este equipo y elegí iniciar sesión con ChatGPT.",
        };
      return {
        estado: "arranca",
        indicador: "Verificando Codex",
        detalle: "Faro espera que tu equipo confirme la sesión de ChatGPT.",
      };
    }
    if (installation === "needs_authorization" || installation === "not_installed")
      return { estado: "falta", ...ATTENTIVE_TEXTS[installation] };
    return { estado: "vivo", ...ATTENTIVE_TEXTS.vivo };
  }
  if (response.starting) return { estado: "arranca", ...ATTENTIVE_TEXTS.arranca };
  return { estado: "sin", ...ATTENTIVE_TEXTS.sin };
}

/**
 * What the review (`/v/<id>`) and the library say about one video with Claude atento: the main button, the line under
 * it and the chip on each video. `chip` is the short one (library), `titulo` and `detalle` the review's.
 */
export const VIDEO_ATTENTIVE_TEXTS = {
  boton: "Hacer de nuevo con Faro",
  botonOcupado: "Faro ya está con este video",
  comentarNoAlcanza: "Comentar solo no le avisa a Faro: cuando termines, apretá «Hacer de nuevo con Faro».",
  pedidoSinEscucha: "Faro no está corriendo en esta compu: lo toma apenas vuelva.",
  noRecibio: "Faro no recibió el pedido: probá de nuevo.",
  /** Why the status control is disabled while Claude has the video (the server answers the same with a 409). */
  estadoBloqueado: "Faro está corrigiendo este video: cuando termine, podés cambiarle el estado.",
  /** «Mostrar en Finder» (review and Variantes de video): the folder is opened by Claude atento, from the floating button. */
  carpetaPrendelo: "Prendé «Faro» (el switch de abajo a la derecha): es el que abre la carpeta en tu compu.",
  carpetaNoResponde:
    "Faro no responde en tu compu. Fijate que esté prendida y que la luz de abajo a la derecha esté verde.",
  requested: {
    chip: "Pedido a Faro",
    titulo: "Recibido: Faro va a corregir este video",
    detalle: "Lo toma en unos segundos. Podés cerrar la página.",
  },
  working: {
    chip: "Faro trabajando",
    titulo: "Faro está corrigiendo este video",
    detalle: "Cuando termine, la versión nueva aparece acá y en la biblioteca.",
  },
  done: {
    chip: "Listo de Faro",
    titulo: "Listo: Faro subió la versión nueva",
    sinVersion: "Listo: Faro terminó, sin versión nueva",
    detalle: "Quedó en Revisar para que la mires.",
    verVersion: "Ver la versión nueva",
  },
  failed: {
    chip: "Faro no pudo",
    titulo: "Faro no pudo corregir este video",
    detalle: "Probá de nuevo o pedíselo a Claude en un chat.",
  },
} as const;

/** One video's state with Claude atento, ready to show. `nueva` is the link to the new version; `ocupado`: Claude has it. */
export interface VideoAttentiveDescription {
  state: VideoAttentiveState;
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
  const { estado } = describeNextAssistant(response);
  return estado === "vivo" || estado === "trab";
}

/** El trabajo en curso puede ser de otro asistente. Para el próximo importa la sesión del elegido. */
export function describeNextAssistant(response: AttentiveResponse | null | undefined) {
  if (response?.working) {
    const selected = describeAttentive({ ...response, working: false, listening: true });
    if (selected.estado !== "vivo") return selected;
  }
  return describeAttentive(response);
}

/**
 * One video's state with Claude atento, or `null` if nothing was asked for it (or the server sent a state it does
 * not know).
 *
 * @param response what `GET /api/watch` answered.
 * @param vid the video id.
 */
export function describeVideoAttentive(
  response: AttentiveResponse | null | undefined,
  vid: string,
): VideoAttentiveDescription | null {
  const entry = response?.videos?.[vid];
  if (!entry) return null;
  const busy = { ocupado: true, nueva: null };
  switch (entry.state) {
    case "requested": {
      const texts = VIDEO_ATTENTIVE_TEXTS.requested;
      const assistant = describeNextAssistant(response);
      return {
        state: "requested",
        ...busy,
        ...texts,
        detalle:
          assistant.estado === "sin"
            ? VIDEO_ATTENTIVE_TEXTS.pedidoSinEscucha
            : assistant.estado === "falta" || assistant.estado === "arranca"
              ? assistant.detalle
              : texts.detalle,
      };
    }
    case "working": {
      const texts = VIDEO_ATTENTIVE_TEXTS.working,
        progress = response?.progress;
      const steps = progress && !progress.finishedAt && progress.videos?.includes(vid) ? progress.steps || [] : [];
      return { state: "working", ...busy, ...texts, detalle: steps[steps.length - 1] || texts.detalle };
    }
    case "done": {
      const { chip, titulo, sinVersion, detalle } = VIDEO_ATTENTIVE_TEXTS.done;
      const newVersion = entry.newVersion ? `/v/${entry.newVersion}` : null;
      return {
        state: "done",
        ocupado: false,
        chip,
        titulo: newVersion ? titulo : sinVersion,
        detalle,
        nueva: newVersion,
      };
    }
    case "failed": {
      const texts = VIDEO_ATTENTIVE_TEXTS.failed;
      return { state: "failed", ocupado: false, nueva: null, ...texts, detalle: entry.reason || texts.detalle };
    }
    default:
      return null;
  }
}

/** Whether Claude has this entry: asked for (`requested`) or working on it (`working`). Its status cannot change then. */
export function isClaudeBusy(entry: VideoAttentiveEntry | null | undefined): boolean {
  return !!entry && (entry.state === "requested" || entry.state === "working");
}

/**
 * The videos among `vids` that Claude has now (their status is locked until it finishes: the server answers 409).
 *
 * @param response what `GET /api/watch` answered (or `null` while it has not answered: none).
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
  return `Faro está corrigiendo ${who}: cuando termine, podés cambiarles el estado.`;
}

/**
 * What the floating «Claude atento» button says on every page (`web/src/attentive-dock/`). The per-video titles name
 * the video (`t`: its title, «este video» on its own page or «un video» when the title is missing).
 */
export const DOCK_TEXTS = {
  nombre: "Faro",
  esteVideo: "este video",
  unVideo: "un video",
  prender: "Prender Faro",
  apagar: "Apagar Faro",
  cerrar: "Cerrar",
  sinNada: "Cuando le pidas algo, acá ves qué está haciendo.",
  verVideo: "Ver el video",
  pasos: "Qué hizo",
  noSeGuardo: "No se pudo guardar el switch de Faro: probá de nuevo.",
  requested: (t: string) => `Recibido: Faro va a corregir ${t}`,
  working: (t: string) => `Faro está corrigiendo ${t}`,
  done: (t: string) => `Listo: Faro corrigió ${t}`,
  listoSinVersion: (t: string) => `Listo: Faro terminó con ${t}, sin versión nueva`,
  failed: (t: string) => `Faro no pudo corregir ${t}`,
  /** A job that is not one video (Generar, Proyecto nuevo): what `progress.task` says. */
  trabajandoEn: (que: string) => `Faro está con «${que}»`,
  trabajoListo: (que: string) => `Listo: «${que}»`,
  trabajoNoPudo: (que: string) => `Faro no pudo terminar «${que}»`,
  trabajoSinNombre: "lo que pediste",
} as const;
