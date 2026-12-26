/** Reloop Lite's fixed values: statuses, filters, skills, colors, the keys it saves in the phone and its routes. */
import { SCALE_TITLE } from "../../../comun/scale-labels.ts";
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import type { StatusTone } from "../../../ui/status.tsx";

/** A video's status in Reloop (`""` is «Sin estado»). */
export type VideoStatus = "" | "review" | "redo" | "rejected" | "approved";

/** Each status's label and the tone of its dot (`StatusDot`), the same as in the library. */
export const STATUSES: Record<VideoStatus, { label: string; tone: StatusTone }> = {
  "": { label: "Sin estado", tone: "none" },
  review: { label: "Revisar", tone: "review" },
  redo: { label: "Hacer de nuevo", tone: "redo" },
  rejected: { label: "Rechazado", tone: "rejected" },
  approved: { label: "Aprobado", tone: "approved" },
};

/** The status of a video Reloop sent (an unknown one reads as «Sin estado»). */
export function statusOf(value: string | null | undefined): VideoStatus {
  return value && value in STATUSES ? (value as VideoStatus) : "";
}

/** The review list's filters (`todos` shows every status). */
export const VIDEO_FILTERS = [
  { value: "review", label: "Por revisar" },
  { value: "redo", label: "Hacer de nuevo" },
  { value: "approved", label: "Aprobados" },
  { value: "todos", label: "Todos" },
] as const;
export type VideoFilter = (typeof VIDEO_FILTERS)[number]["value"];

/** The scripts list's filters. */
export const SCRIPT_FILTERS = [
  { value: SCRIPT_STATE.ready, label: "Por grabar" },
  { value: SCRIPT_STATE.review, label: "En revisión" },
  { value: SCRIPT_STATE.recorded, label: "Grabados" },
  { value: "todos", label: "Todos" },
] as const;
export type ScriptFilter = (typeof SCRIPT_FILTERS)[number]["value"];

/** The kit's skills, until `/api/skills` answers with the person's own list. */
export const DEFAULT_SKILLS: readonly { value: string; name: string }[] = [
  { value: "reel", name: "Reel" },
  { value: "intro-podcast", name: "Intro de podcast" },
  { value: "podcast", name: "Edición de podcast" },
  { value: "carrusel-podcast", name: "Video para carrusel" },
  { value: "ugly-ads", name: "Anuncio ugly ads" },
  { value: "ecommerce", name: "Anuncio de e-commerce" },
  { value: "escala", name: SCALE_TITLE },
  { value: "historias", name: "Carrusel o historias" },
  { value: "otro", name: "Otro" },
];

/**
 * The drawing colors, the same as on the computer: red and green. They are data, not the page's look: the color is
 * saved with each comment's drawing (and the computer's review paints it), so they stay as these hex values.
 */
export const DRAW_COLORS = [
  { value: "#EF4444", name: "Rojo" },
  { value: "#22C55E", name: "Verde" },
] as const;

/** What Lite keeps in the phone's localStorage (the same keys as the old page, so nothing is lost). */
export const STORAGE_KEYS = {
  token: "auth_token",
  name: "reviewer_name",
  videoFilter: "lite_video_filter",
  scriptFilter: "lite_script_filter",
  seenScripts: "lite_seen_scripts",
  readerSpeed: "lite_reader_speed",
  drawColor: "draw_color",
} as const;

/** How many videos the list shows before «Ver más». */
export const LIST_PAGE_SIZE = 60;
/** More than this at once does not fit comfortably in the phone's memory when downloading. */
export const MAX_DOWNLOAD_BYTES = 700e6;
/** How often the scripts list asks again while it is on screen (the script Claude just wrote shows up). */
export const SCRIPTS_REFRESH_MS = 15_000;
/** How often the stories list on screen asks again, so the story Claude just saved shows up by itself. */
export const STORIES_REFRESH_MS = 15_000;
/** After this long, coming back to the list asks Reloop again. */
export const LIST_STALE_MS = 60_000;
/** The speaking rate (words per second) until Reloop says the person's. */
export const DEFAULT_SPEAKING_RATE = 2.7;
/** How long the person presses a row before its actions open. */
export const LONG_PRESS_MS = 480;
/** How long a dictation hint stays on screen (the other notices use `notify`'s own durations). */
export const HINT_TOAST_MS = 1800;

/** The phone's home screen: the manifest phone.py rewrites with the code, and its icon. */
export const PHONE_HEAD = {
  manifest: "/lite.webmanifest",
  touchIcon: "/lite-180.png",
  title: "Reloop",
  /**
   * The phone's bar color: ReUI's `--background` (`oklch(1 0 0)`, `ui/theme.css`), written as hex because the
   * `theme-color` meta and the manifest (`public/lite.webmanifest`) do not read CSS variables.
   */
  themeColor: "#ffffff",
  /** The viewport while Lite is open: no zoom on double tap, and the iPhone's safe areas. */
  viewport: "width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover",
} as const;
