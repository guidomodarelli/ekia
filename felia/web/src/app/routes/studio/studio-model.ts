/**
 * The Studio's rules, without the page: what a piece is (as `/api/studio/*` answers it), the request for Claude from each
 * source, which slides and comments a version shows, the downloads' names, the address of the old page
 * (`/studio#/pieza/<id>`) and the request that waits for the piece Claude makes.
 */
import type { DrawShape } from "../video/model/video-meta.ts";

/** The Studio's two tabs, as Felia saves a piece's `tipo`. */
export type StudioMode = "historias" | "carrusel";
/** Where a new piece comes from. */
export type StudioSource = "video" | "tema" | "inspirado";
/** A piece's status (`STUDIO_STATUSES` in `_worker.js`). */
export type PieceStatus = "revisar" | "hacer_de_nuevo" | "aprobado" | "rechazado";

/** One slide: its file in Felia (`/raw/<archivo>`), an image or a short video, and what to add by hand in Instagram. */
export interface StudioSlide {
  n?: number;
  archivo: string | null;
  mime?: "image/jpeg" | "video/mp4" | null;
  a_mano?: string | null;
}

/** A comment on a slide of one version; Claude marks it `resuelto` in the version that fixes it. */
export interface StudioComment {
  id: string;
  version: number;
  placa: number | null;
  name?: string;
  color?: string;
  text?: string;
  draw?: DrawShape[];
  resuelto?: boolean;
  resuelto_en?: number;
}

/** A piece as `GET /api/studio/piece/<id>` answers it (only what the page reads). */
export interface StudioPiece {
  id: string;
  tipo: StudioMode;
  titulo?: string;
  estado: PieceStatus;
  version: number;
  placas: StudioSlide[];
  versiones?: { version: number; placas?: StudioSlide[] }[];
  comentarios?: StudioComment[];
  copy?: string;
  trabajando?: { que?: string } | null;
}

/** A piece as `GET /api/studio/pieces` lists it. */
export interface StudioPieceRow {
  id: string;
  tipo: StudioMode | null;
  titulo: string;
  estado: PieceStatus | null;
  version: number;
  n: number;
  portada: string | null;
  trabajando: boolean;
}

/** A video the piece can come from. */
export interface SourceVideo {
  vid: string;
  title?: string | null | undefined;
}

/** The three sources of each tab: what they are called and what they mean. */
export const SOURCES: Record<StudioMode, readonly { source: StudioSource; title: string; description: string }[]> = {
  historias: [
    {
      source: "video",
      title: "De un video tuyo",
      description: "Salen de lo que decís en un video que ya está en Felia.",
    },
    { source: "tema", title: "De un tema", description: "Contás de qué querés hablar y Claude arma la secuencia." },
    {
      source: "inspirado",
      title: "Inspiradas en otro creador",
      description: "Arrastrás capturas de historias que te gustaron.",
    },
  ],
  carrusel: [
    {
      source: "video",
      title: "De un video tuyo",
      description: "Las ideas de un video o un podcast que ya está en Felia.",
    },
    { source: "tema", title: "Educativo", description: "Un tema que querés enseñar, una idea por placa." },
    {
      source: "inspirado",
      title: "Inspirado en otro creador",
      description: "Arrastrás capturas de un carrusel que te gustó.",
    },
  ],
};

/** Each status's chip: its name and colors (the old page's). */
export const STATUS_CHIPS: Record<PieceStatus, { label: string; background: string; color: string }> = {
  revisar: { label: "Revisar", background: "#FEF3C7", color: "#92400E" },
  hacer_de_nuevo: { label: "Hacer de nuevo", background: "#FFEDD5", color: "#9A3412" },
  aprobado: { label: "Aprobado", background: "#DCFCE7", color: "#166534" },
  rechazado: { label: "Descartado", background: "#FEE2E2", color: "#991B1B" },
};
/** The chip while Claude is working on the piece. */
export const WORKING_CHIP = { label: "Claude trabajando", background: "#FFF7F0", color: "#9A3412" } as const;

/** Each kind's pill: its name and color, the same across Felia. */
export const KIND_PILLS: Record<StudioMode, { label: string; color: string }> = {
  historias: { label: "Historias", color: "#8B5CF6" },
  carrusel: { label: "Carrusel", color: "#6c58e6" },
};

/** The slides' shape: a carousel is 4:5, stories are 9:16. */
export const aspectRatioOf = (mode: StudioMode | null): string => (mode === "historias" ? "9/16" : "4/5");

/** A topic needs at least this many words. */
const MIN_TOPIC_WORDS = 3;

/**
 * How many words a text has.
 *
 * @param text any text.
 * @returns the count.
 */
export const wordCount = (text: string): number => (text.trim().match(/\S+/g) ?? []).length;

/** What the person filled in to ask for a piece. */
export interface RequestInput {
  mode: StudioMode;
  source: StudioSource;
  idea: string;
  video: SourceVideo | null;
  captureIds: readonly string[];
  author: string;
}

/** The request for Claude, or what is missing (and whether the idea's field should take the focus). */
export type RequestResult = { ok: true; text: string } | { ok: false; problem: string; focusIdea: boolean };

/**
 * The request the person pastes in Claude's chat, the same words as the old page.
 *
 * @param input the tab, the source and what was filled in.
 * @returns the request or what is missing.
 */
export function buildRequest(input: RequestInput): RequestResult {
  const idea = input.idea.trim().replace(/\s+/g, " ");
  const isCarousel = input.mode === "carrusel";
  const pieceDescription = isCarousel ? "un carrusel" : "una secuencia de historias";
  if (input.source === "video") {
    if (!input.video) return { ok: false, problem: "Elegí el video del que sale.", focusIdea: false };
    const name = input.video.title || input.video.vid;
    return {
      ok: true,
      text:
        `Armame ${pieceDescription} en el Estudio de Felia con mi video "${name}" (Felia ${input.video.vid}).` +
        (idea ? ` Lo que quiero: ${idea}` : ""),
    };
  }
  if (input.source === "tema") {
    if (wordCount(idea) < MIN_TOPIC_WORDS)
      return { ok: false, problem: "Contá un poco más: con una o dos frases alcanza.", focusIdea: true };
    return {
      ok: true,
      text: isCarousel
        ? `Armame un carrusel educativo en el Estudio de Felia sobre esto: ${idea}`
        : `Armame una secuencia de historias en el Estudio de Felia sobre esto: ${idea}`,
    };
  }
  if (!input.captureIds.length)
    return { ok: false, problem: "Arrastrá al menos una captura de lo que te gustó.", focusIdea: false };
  const author = input.author.trim();
  return {
    ok: true,
    text:
      `Armame ${pieceDescription} en el Estudio de Felia inspirado en otro creador${author ? ` (${author})` : ""}. ` +
      `Mirá las capturas que subí a Felia (${input.captureIds.join(", ")}): tomá la estructura y el ritmo, no sus textos.` +
      (idea ? ` Mi tema: ${idea}` : ""),
  };
}

/**
 * The request to redo a piece with the comments («Hacer de nuevo», «Copiar el pedido»).
 *
 * @param piece the piece.
 * @returns the request.
 */
export const redoRequest = (piece: Pick<StudioPiece, "id" | "titulo">): string =>
  `Hacé de nuevo la pieza ${piece.id} del Estudio ("${piece.titulo || "sin título"}") con mis comentarios.`;

/**
 * The slides of the version being viewed: an older one while it is still kept, otherwise the last one.
 *
 * @param piece the piece.
 * @param viewedVersion the older version being viewed, or `null` for the last one.
 * @returns the slides.
 */
export function slidesOf(piece: StudioPiece, viewedVersion: number | null): StudioSlide[] {
  if (viewedVersion !== null && viewedVersion !== piece.version) {
    const older = (piece.versiones ?? []).find((version) => version.version === viewedVersion);
    if (older) return older.placas ?? [];
  }
  return piece.placas ?? [];
}

/**
 * The versions the piece keeps, newest first.
 *
 * @param piece the piece.
 * @returns the version numbers.
 */
export function versionNumbers(piece: StudioPiece): number[] {
  const numbers = [...new Set((piece.versiones ?? []).map((version) => version.version))];
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts its own copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
  return numbers.sort((first, second) => second - first);
}

/**
 * A slide's comments in the last version: the ones written on it and the ones Claude fixed in it, pending first.
 *
 * @param piece the piece.
 * @param slideNumber the slide (from 1).
 * @returns the comments.
 */
export function commentsOfSlide(piece: StudioPiece, slideNumber: number): StudioComment[] {
  const comments = (piece.comentarios ?? []).filter(
    (comment) =>
      comment.placa === slideNumber &&
      (comment.version === piece.version || (comment.resuelto && comment.resuelto_en === piece.version)),
  );
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts the filter's own copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
  return comments.sort((first, second) => Number(!!first.resuelto) - Number(!!second.resuelto));
}

/**
 * The comments still for Claude in the last version (what «Hacer de nuevo» sends).
 *
 * @param piece the piece.
 * @returns how many.
 */
export const pendingCommentCount = (piece: StudioPiece): number =>
  (piece.comentarios ?? []).filter((comment) => comment.version === piece.version && !comment.resuelto).length;

/** The downloads' name is at most this long. */
const DOWNLOAD_NAME_LENGTH = 40;

/**
 * The downloads' name: the title without accents or symbols (`cinco-errores-01.jpg`).
 *
 * @param title the piece's title.
 * @returns the name, `pieza` when nothing is left.
 */
export function downloadBaseName(title: string): string {
  const base = (title || "pieza")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, DOWNLOAD_NAME_LENGTH);
  return base || "pieza";
}

/** What the hash of `/studio` opens: the home, or a piece. */
export type StudioView = { view: "home" } | { view: "piece"; id: string };

/** A piece's id (`e` and 10 hex, `EID` in `_worker.js`). */
const PIECE_ID_PATTERN = /^e[a-f0-9]{10}$/;

/**
 * Reads the old page's address: `#/` (or nothing) is the home, `#/pieza/<id>` a piece.
 *
 * @param hash the location's hash, without `#`.
 * @returns the view.
 */
export function parseStudioHash(hash: string): StudioView {
  const match = /^\/pieza\/([^/]+)$/.exec(hash);
  return match?.[1] && PIECE_ID_PATTERN.test(match[1]) ? { view: "piece", id: match[1] } : { view: "home" };
}

/**
 * A piece's hash (`studio.py` and `felia.py` print `/studio#/pieza/<id>`).
 *
 * @param id the piece.
 * @returns the hash, without `#`.
 */
export const pieceHash = (id: string): string => `/pieza/${id}`;

/** The home's hash. */
export const HOME_HASH = "/";

/** A copied request waits this long for its piece; after that it is forgotten. */
export const PENDING_REQUEST_LIFETIME_MS = 3 * 3600 * 1000;

/** The request copied for Claude, waiting for its piece (`studio_pending_request`). */
export interface PendingRequest {
  /** When it was copied (ms). */
  t: number;
  modo: StudioMode;
  /** The request, to copy it again. */
  p: string;
  /** The pieces there were when it was copied; `null` when the list had not arrived yet. */
  conocidos: string[] | null;
}

/** What the list of pieces means for the waiting request. */
export type RequestProgress<Piece> =
  | { kind: "none" }
  | { kind: "waiting" }
  | { kind: "learned"; request: PendingRequest }
  | { kind: "arrived"; piece: Piece };

/**
 * Whether the request is still waiting.
 *
 * @param request the saved request.
 * @param now the time (ms).
 * @returns whether it waits.
 */
export const isRequestWaiting = (request: PendingRequest | null, now: number): request is PendingRequest =>
  !!request && now - request.t <= PENDING_REQUEST_LIFETIME_MS;

/**
 * Compares the list of pieces with the waiting request: the last new piece is Claude's answer.
 *
 * @param request the saved request.
 * @param pieces the pieces Felia lists now, in its order.
 * @param now the time (ms).
 * @returns what to do.
 */
export function newPieceForRequest<Piece extends { id: string }>(
  request: PendingRequest | null,
  pieces: readonly Piece[],
  now: number,
): RequestProgress<Piece> {
  if (!isRequestWaiting(request, now)) return { kind: "none" };
  if (!Array.isArray(request.conocidos))
    return { kind: "learned", request: { ...request, conocidos: pieces.map((piece) => piece.id) } };
  const known = request.conocidos;
  const arrived = pieces.filter((piece) => !known.includes(piece.id)).at(-1);
  return arrived ? { kind: "arrived", piece: arrived } : { kind: "waiting" };
}
