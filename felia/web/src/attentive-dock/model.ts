/**
 * What the floating «Claude atento» button says for a `GET /api/watch` response: the general state (the light and its
 * word), the one thing worth showing closed (what Claude is doing now or has just finished) and, open, every video it
 * has or finished recently. Pure: the view (`view.ts`) only paints this.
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

/** How long a finished video (done, failed) stays in the button: the same 2 h the server keeps a finished job. */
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
}

/** Everything the button shows. */
export interface DockDescription {
  /** False until Felia answered (or without a session): the button is not shown. */
  visible: boolean;
  enabled: boolean;
  estado: AttentiveState;
  /** The word next to the light: Apagado, Atento, Trabajando…, Falta un paso. */
  indicador: string;
  /** The longer explanation of the general state (and what to do). */
  detalle: string;
  /** What the closed button shows under the light, or null when there is nothing in course or recent. */
  destacado: DockItem | null;
  /** Open: what Claude has now first, then what it finished recently. */
  videos: DockItem[];
  /** Something is asked for or in course: the button asks Felia more often. */
  ocupado: boolean;
  /** The phone's minimal text. */
  corto: string;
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
  enabled: false,
  estado: "off",
  indicador: "",
  detalle: "",
  destacado: null,
  videos: [],
  ocupado: false,
  corto: "",
  anuncio: "",
};

/** The order inside each group: the most recent first. */
const lastTouched = (entry: VideoAttentiveEntry): string =>
  String(entry.finishedAt || entry.takenAt || entry.requestedAt || "");
const STATE_RANK: Record<VideoAttentiveState, number> = { working: 0, requested: 1, done: 2, failed: 2 };

function videoItem(
  response: AttentiveResponse,
  vid: string,
  entry: VideoAttentiveEntry,
  context: DockContext,
): DockItem | null {
  const video = describeVideoAttentive(response, vid);
  if (!video) return null;
  const isHere = context.currentVid === vid,
    name = isHere ? DOCK_TEXTS.esteVideo : entry.title || DOCK_TEXTS.unVideo;
  const progress = response.progress;
  const steps = progress?.videos?.includes(vid) ? [...(progress.steps || [])] : [];
  const titles: Record<VideoAttentiveState, string> = {
    requested: DOCK_TEXTS.requested(name),
    working: DOCK_TEXTS.working(name),
    done: video.nueva ? DOCK_TEXTS.done(name) : DOCK_TEXTS.listoSinVersion(name),
    failed: DOCK_TEXTS.failed(name),
  };
  const ownLink = isHere ? null : `/v/${vid}`;
  return {
    vid,
    estado: video.state,
    titulo: titles[video.state],
    detalle: video.detalle,
    pasos: steps,
    enlace: video.nueva || ownLink,
    enlaceTexto: video.nueva ? VIDEO_ATTENTIVE_TEXTS.done.verVersion : ownLink ? DOCK_TEXTS.verVideo : null,
  };
}

/** A job that is not about one video (Renderizar, Proyecto nuevo), from `progress`. */
function jobItem(response: AttentiveResponse): DockItem | null {
  const progress = response.progress;
  if (!progress || (progress.videos && progress.videos.length)) return null;
  const que = progress.task || DOCK_TEXTS.trabajoSinNombre,
    steps = [...(progress.steps || [])],
    lastStep = steps[steps.length - 1];
  const link = progress.video ? progress.video : null;
  if (!progress.finishedAt)
    return {
      vid: null,
      estado: "working",
      titulo: DOCK_TEXTS.trabajandoEn(que),
      detalle: lastStep || VIDEO_ATTENTIVE_TEXTS.working.detalle,
      pasos: steps,
      enlace: null,
      enlaceTexto: null,
    };
  if (progress.ok === false)
    return {
      vid: null,
      estado: "failed",
      titulo: DOCK_TEXTS.trabajoNoPudo(que),
      detalle: progress.reason || VIDEO_ATTENTIVE_TEXTS.failed.detalle,
      pasos: steps,
      enlace: null,
      enlaceTexto: null,
    };
  return {
    vid: null,
    estado: "done",
    titulo: DOCK_TEXTS.trabajoListo(que),
    detalle: lastStep || VIDEO_ATTENTIVE_TEXTS.done.detalle,
    pasos: steps,
    enlace: link,
    enlaceTexto: link ? DOCK_TEXTS.verVideo : null,
  };
}

/**
 * What the floating button says.
 *
 * @param response what `GET /api/watch` answered (`null` while it has not answered, or without a session).
 * @param context now and, on a video's page, its id.
 */
export function describeDock(response: AttentiveResponse | null | undefined, context: DockContext): DockDescription {
  if (!response) return NOT_VISIBLE;
  const general = describeAttentive(response);
  const entries = Object.entries(response.videos || {}).filter(
    ([, entry]) => isClaudeBusy(entry) || context.nowMs - Date.parse(entry.finishedAt || "") < DOCK_RECENT_MS,
  );
  entries.sort(
    ([, a], [, b]) => STATE_RANK[a.state] - STATE_RANK[b.state] || lastTouched(b).localeCompare(lastTouched(a)),
  );
  const videos = entries
    .map(([vid, entry]) => videoItem(response, vid, entry, context))
    .filter((item): item is DockItem => item !== null);
  const job = jobItem(response);
  const items = job ? (job.estado === "working" ? [job, ...videos] : [...videos, job]) : videos;
  const featured = items[0] || null;
  const busy =
    items.some((item) => item.estado === "requested" || item.estado === "working") || general.estado === "trab";
  return {
    visible: true,
    enabled: !!response.enabled,
    estado: general.estado,
    indicador: general.indicador,
    detalle: general.detalle,
    destacado: featured,
    videos: items,
    ocupado: busy,
    corto: featured ? DOCK_TEXTS.corto[featured.estado] : general.indicador,
    anuncio: featured ? `${featured.titulo}. ${featured.detalle}` : `${DOCK_TEXTS.nombre}: ${general.indicador}`,
  };
}
