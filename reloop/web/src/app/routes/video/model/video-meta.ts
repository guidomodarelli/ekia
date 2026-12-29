/**
 * A video's meta as `GET /api/meta/<vid>` answers it (`server/routes/review.ts`), and the rules the page reads from it: what the
 * owner lets the others do, the frames per second and each person's color.
 */

/** A drawing on the frame: coordinates from 0 to 1 of the real video frame. */
export type DrawShape =
  | { tool: "pen"; color: string; pts: [number, number][] }
  | { tool: "rect" | "ellipse" | "arrow"; color: string; x1: number; y1: number; x2: number; y2: number }
  | { tool: "text"; color: string; x1: number; y1: number; x2?: number; y2?: number; text: string };

/** A point anchored on the frame (0 to 1). */
export interface Pin {
  x: number;
  y: number;
}

/** Whether the moment is good or bad (what Claude learns). */
export type Verdict = "good" | "bad";

/** A reply in a comment's thread. */
export interface Reply {
  name: string;
  text: string;
  at?: string;
}

/** A comment: a moment (`t`) or a range (`t` → `out`), with optional pin, drawings and verdict. */
export interface VideoComment {
  id: string;
  name: string;
  t: number;
  out?: number | null;
  text?: string;
  color?: string;
  draw?: DrawShape[];
  pin?: Pin | null;
  verdict?: Verdict | null;
  replies?: Reply[];
  resolved?: boolean;
  edited?: string | null;
  at?: string;
}

/** One transcript stretch: start, end and text. */
export interface TranscriptSegment {
  s: number;
  e: number;
  t: string;
}

/** The transcript and how it is going. */
export interface Transcript {
  status: "working" | "done" | "error";
  text?: string;
  segments?: TranscriptSegment[];
}

/** What the owner lets the others do with the link: see the transcript, comment, download. */
export interface ShareSettings {
  tx: boolean;
  com: boolean;
  dl: boolean;
}

/** The video statuses (`STATUSES` in `server/routes/library.ts`). */
export type VideoStatus = "review" | "redo" | "rejected" | "approved";

/** What the person reads for each status (the saved value is English; the words stay Spanish). */
export const VIDEO_STATUS_LABELS: Readonly<Record<VideoStatus, string>> = {
  review: "Revisar",
  redo: "Hacer de nuevo",
  rejected: "Rechazado",
  approved: "Aprobado",
};

/** `GET /api/meta/<vid>`: only the fields the page reads. */
export interface VideoMeta {
  vid: string;
  title: string;
  type?: string;
  fps?: number;
  w?: number;
  h?: number;
  duration?: number;
  cam?: boolean;
  /** «S», «M» or «L» as the recorder saves it; the server keeps what it gets, so another value is possible. */
  camSize?: string;
  status?: VideoStatus | null;
  skill?: string | null;
  folder?: string | null;
  pinnedAt?: string | null;
  comments?: VideoComment[];
  colors?: Record<string, string>;
  settings?: Partial<ShareSettings>;
  tx?: Transcript | null;
  /** It was uploaded with its pauses: the «Pausas» tab asks for them. */
  hasPauses?: boolean;
  /** It was uploaded with its scenes: the «Escenas» tab asks for them. */
  hasScenes?: boolean;
}

/*
 * The people's colors are data, not the page's look: the server gives each person one and saves it in the video
 * (`colors`, `comment.color`), the drawings and pins are painted with it over the video, and Claude reads it in the
 * feedback. So they are fixed hex values, the same as the server's (`web/src/server/review-input.ts`), and not tokens.
 */
/** The colors a new person gets, in order, after the ones already taken (the same palette as the server's). */
export const PERSON_PALETTE = ["#8B5CF6", "#F97316", "#0EA5E9", "#EC4899", "#EAB308", "#14B8A6", "#EF4444", "#6366F1"];
/** The owner's color. */
export const OWNER_COLOR = "#22C55E";
/** The ink of a drawing or a pin painted over the video for a comment without a color (an SVG attribute: no token). */
export const INK_COLOR = "#121215";
/** On the page (a dot, an initial, a name), a person without a color: the text's token. */
export const NO_PERSON_COLOR = "var(--foreground)";

/**
 * What the others may do with the link; a setting that is not saved is allowed.
 *
 * @param meta the video.
 * @returns the three settings.
 */
export function shareSettings(meta: VideoMeta): ShareSettings {
  const saved = meta.settings ?? {};
  return { tx: saved.tx !== false, com: saved.com !== false, dl: saved.dl !== false };
}

/**
 * The video's frames per second: the saved one or, without it, 25 for an uploaded mp4 and 30 for what Reloop recorded.
 *
 * @param meta the video.
 * @returns the frames per second for the timecodes.
 */
export function framesPerSecond(meta: VideoMeta): number {
  return meta.fps || (meta.type === "video/mp4" && !meta.cam ? 25 : 30);
}

/**
 * How many comments there are and how many are still pending.
 *
 * @param meta the video.
 * @returns the totals.
 */
export function commentCounts(meta: VideoMeta): { total: number; pending: number } {
  const comments = meta.comments ?? [];
  return { total: comments.length, pending: comments.filter((comment) => !comment.resolved).length };
}

/**
 * The color of a person's comments: the one the video already gave them, green for the owner, or the first free one of
 * the palette (what the server will give them when they comment).
 *
 * @param meta the video.
 * @param name the person's name.
 * @param ownerName the owner's name (`window.RELOOP_OWNER`), if known.
 * @returns the color.
 */
export function colorForName(meta: VideoMeta, name: string, ownerName: string | null): string {
  const key = name.trim().toLowerCase();
  const colors = meta.colors ?? {};
  const saved = colors[key];
  if (saved) return saved;
  if (key && ownerName && key === ownerName.toLowerCase()) return OWNER_COLOR;
  const used = new Set(Object.values(colors));
  return PERSON_PALETTE.find((color) => !used.has(color)) ?? PERSON_PALETTE[0] ?? INK_COLOR;
}
