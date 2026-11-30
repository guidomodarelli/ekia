/**
 * What the floating «Claude atento» button says for a `GET /api/watch` response: the general state (the light's color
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
  /** When it finished (ISO), or null while it is asked for or in course. */
  finishedAt: string | null;
}

/** Something that just finished, for the light's mark: until the person opens the panel. */
export interface DockFinished {
  state: "done" | "failed";
  /** The same while it is the same result: when it changes, the mark shows again. */
  key: string;
}

/** Everything the button shows. */
export interface DockDescription {
  /** False until Reloop answered (or without a session): the button is not shown. */
  visible: boolean;
  enabled: boolean;
  estado: AttentiveState;
  /** The general state's word (in the panel and the light's name): Apagado, Atento, Trabajando…, Falta un paso. */
  indicador: string;
  /** The longer explanation of the general state (and what to do). */
  detalle: string;
  /** What Claude has now or finished last (the light's name and the first of the list), or null. */
  destacado: DockItem | null;
  /** Open: what Claude has now first, then what it finished recently. */
  videos: DockItem[];
  /** Something is asked for or in course: the light beats and the button asks Reloop more often. */
  busy: boolean;
  /** The featured item when it already finished (done, failed): the light carries a mark. */
  finished: DockFinished | null;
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
  busy: false,
  finished: null,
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
    finishedAt: entry.finishedAt || null,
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
      finishedAt: null,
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
      finishedAt: String(progress.finishedAt),
    };
  return {
    vid: null,
    estado: "done",
    titulo: DOCK_TEXTS.trabajoListo(que),
    detalle: lastStep || VIDEO_ATTENTIVE_TEXTS.done.detalle,
    pasos: steps,
    enlace: link,
    enlaceTexto: link ? DOCK_TEXTS.verVideo : null,
    finishedAt: String(progress.finishedAt),
  };
}

/** The light's mark for the featured item, when it already finished. */
function finishedOf(item: DockItem | null): DockFinished | null {
  if (!item || (item.estado !== "done" && item.estado !== "failed")) return null;
  return { state: item.estado, key: `${item.vid ?? "job"}:${item.estado}:${item.finishedAt ?? ""}` };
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
    busy,
    finished: finishedOf(featured),
    anuncio: featured ? `${featured.titulo}. ${featured.detalle}` : `${DOCK_TEXTS.nombre}: ${general.indicador}`,
  };
}
