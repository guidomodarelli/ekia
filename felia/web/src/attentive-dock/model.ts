/**
 * What the floating «Claude atento» button says for a `GET /api/atento` response: the general state (the light's color
 * and its word), the one thing worth naming closed (what Claude is doing now or has just finished, in the light's
 * accessible name), whether the light beats (Claude busy) or carries a mark (something just finished) and, open, every
 * video it has or finished recently. Pure: the view (`view.ts`) only paints this.
 */
import {
  type AttentiveResponse,
  type AttentiveState,
  type VideoAttentiveEntry,
  type VideoAttentiveState,
  DOCK_TEXTS,
  VIDEO_ATTENTIVE_TEXTS,
  describeAttentive,
  describeVideoAttentive,
  isClaudeBusy,
} from "../comun/attentive-status";

/** How long a finished video (listo, no pudo) stays in the button: the same 2 h the server keeps a finished job. */
export const DOCK_RECENT_MS = 2 * 3600e3;

/** One video (or a job that is not one video, with `vid` null) as the button shows it. */
export interface DockItem {
  vid: string | null;
  estado: VideoAttentiveState;
  titulo: string;
  detalle: string;
  /** Claude's steps for this job (only while it is the job in course or the last one). */
  pasos: string[];
  /** Where to go: the new version, or the video itself (null on its own page). */
  enlace: string | null;
  enlaceTexto: string | null;
  /** When it finished (ISO), or null while it is asked for or in course. */
  fin: string | null;
}

/** Something that just finished, for the light's mark: until the person opens the panel. */
export interface DockFinished {
  estado: "listo" | "no_pudo";
  /** The same while it is the same result: when it changes, the mark shows again. */
  clave: string;
}

/** Everything the button shows. */
export interface DockDescription {
  /** False until Felia answered (or without a session): the button is not shown. */
  visible: boolean;
  prendido: boolean;
  estado: AttentiveState;
  /** The general state's word (in the panel and the light's name): Apagado, Atento, Trabajando…, Falta un paso. */
  indicador: string;
  /** The longer explanation of the general state (and what to do). */
  detalle: string;
  /** What Claude has now or finished last (the light's name and the first of the list), or null. */
  destacado: DockItem | null;
  /** Open: what Claude has now first, then what it finished recently. */
  videos: DockItem[];
  /** Something is asked for or in course: the light beats and the button asks Felia more often. */
  ocupado: boolean;
  /** The featured item when it already finished (listo, no pudo): the light carries a mark. */
  terminado: DockFinished | null;
  /** What the live region reads when it changes. */
  anuncio: string;
}

/** Where the button is: the video of this page (`/v/<id>`), to say «este video» there. */
export interface DockContext {
  nowMs: number;
  currentVid?: string | null;
}

const NOT_VISIBLE: DockDescription = {
  visible: false,
  prendido: false,
  estado: "off",
  indicador: "",
  detalle: "",
  destacado: null,
  videos: [],
  ocupado: false,
  terminado: null,
  anuncio: "",
};

/** The order inside each group: the most recent first. */
const lastTouched = (entry: VideoAttentiveEntry): string => String(entry.fin || entry.tomado || entry.pedido || "");
const STATE_RANK: Record<VideoAttentiveState, number> = { trabajando: 0, pedido: 1, listo: 2, no_pudo: 2 };

function videoItem(
  response: AttentiveResponse,
  vid: string,
  entry: VideoAttentiveEntry,
  context: DockContext,
): DockItem | null {
  const video = describeVideoAttentive(response, vid);
  if (!video) return null;
  const isHere = context.currentVid === vid,
    name = isHere ? DOCK_TEXTS.esteVideo : entry.titulo || DOCK_TEXTS.unVideo;
  const progress = response.progreso;
  const steps = progress?.videos?.includes(vid) ? [...(progress.pasos || [])] : [];
  const titles: Record<VideoAttentiveState, string> = {
    pedido: DOCK_TEXTS.pedido(name),
    trabajando: DOCK_TEXTS.trabajando(name),
    listo: video.nueva ? DOCK_TEXTS.listo(name) : DOCK_TEXTS.listoSinVersion(name),
    no_pudo: DOCK_TEXTS.no_pudo(name),
  };
  const ownLink = isHere ? null : `/v/${vid}`;
  return {
    vid,
    estado: video.estado,
    titulo: titles[video.estado],
    detalle: video.detalle,
    pasos: steps,
    enlace: video.nueva || ownLink,
    enlaceTexto: video.nueva ? VIDEO_ATTENTIVE_TEXTS.listo.verVersion : ownLink ? DOCK_TEXTS.verVideo : null,
    fin: entry.fin || null,
  };
}

/** A job that is not about one video (Renderizar, Proyecto nuevo), from `progreso`. */
function jobItem(response: AttentiveResponse): DockItem | null {
  const progress = response.progreso;
  if (!progress || (progress.videos && progress.videos.length)) return null;
  const que = progress.que || DOCK_TEXTS.trabajoSinNombre,
    steps = [...(progress.pasos || [])],
    lastStep = steps[steps.length - 1];
  const link = progress.video ? progress.video : null;
  if (!progress.fin)
    return {
      vid: null,
      estado: "trabajando",
      titulo: DOCK_TEXTS.trabajandoEn(que),
      detalle: lastStep || VIDEO_ATTENTIVE_TEXTS.trabajando.detalle,
      pasos: steps,
      enlace: null,
      enlaceTexto: null,
      fin: null,
    };
  if (progress.ok === false)
    return {
      vid: null,
      estado: "no_pudo",
      titulo: DOCK_TEXTS.trabajoNoPudo(que),
      detalle: progress.motivo || VIDEO_ATTENTIVE_TEXTS.no_pudo.detalle,
      pasos: steps,
      enlace: null,
      enlaceTexto: null,
      fin: String(progress.fin),
    };
  return {
    vid: null,
    estado: "listo",
    titulo: DOCK_TEXTS.trabajoListo(que),
    detalle: lastStep || VIDEO_ATTENTIVE_TEXTS.listo.detalle,
    pasos: steps,
    enlace: link,
    enlaceTexto: link ? DOCK_TEXTS.verVideo : null,
    fin: String(progress.fin),
  };
}

/** The light's mark for the featured item, when it already finished. */
function finishedOf(item: DockItem | null): DockFinished | null {
  if (!item || (item.estado !== "listo" && item.estado !== "no_pudo")) return null;
  return { estado: item.estado, clave: `${item.vid ?? "trabajo"}:${item.estado}:${item.fin ?? ""}` };
}

/**
 * What the floating button says.
 *
 * @param response what `GET /api/atento` answered (`null` while it has not answered, or without a session).
 * @param context now and, on a video's page, its id.
 */
export function describeDock(response: AttentiveResponse | null | undefined, context: DockContext): DockDescription {
  if (!response) return NOT_VISIBLE;
  const general = describeAttentive(response);
  const entries = Object.entries(response.videos || {}).filter(
    ([, entry]) => isClaudeBusy(entry) || context.nowMs - Date.parse(entry.fin || "") < DOCK_RECENT_MS,
  );
  entries.sort(
    ([, a], [, b]) => STATE_RANK[a.estado] - STATE_RANK[b.estado] || lastTouched(b).localeCompare(lastTouched(a)),
  );
  const videos = entries
    .map(([vid, entry]) => videoItem(response, vid, entry, context))
    .filter((item): item is DockItem => item !== null);
  const job = jobItem(response);
  const items = job ? (job.estado === "trabajando" ? [job, ...videos] : [...videos, job]) : videos;
  const featured = items[0] || null;
  const busy =
    items.some((item) => item.estado === "pedido" || item.estado === "trabajando") || general.estado === "trab";
  return {
    visible: true,
    prendido: !!response.prendido,
    estado: general.estado,
    indicador: general.indicador,
    detalle: general.detalle,
    destacado: featured,
    videos: items,
    ocupado: busy,
    terminado: finishedOf(featured),
    anuncio: featured ? `${featured.titulo}. ${featured.detalle}` : `${DOCK_TEXTS.nombre}: ${general.indicador}`,
  };
}
