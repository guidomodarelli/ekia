/**
 * The rules of Contenido a escala, without the page: which pieces each video has, how a variant of the builder is
 * checked, which render requests are still on their way, which Reloop video is each board video, what «Renderizar
 * todos» would send, and the texts Claude reads. Everything here is pure (the page passes the data in).
 */
import type { StatusTone } from "../../../ui/status.tsx";
import type { Folder, LibraryVideo } from "../../api/queries/library.ts";
import type {
  Board,
  BoardVideo,
  PieceType,
  ProjectSummary,
  RenderJob,
  RenderStep,
  SheetPart,
  SheetSource,
  VideoStyle,
} from "../../api/queries/scale.ts";

// ---------------------------------------------------------------- small formats

/** Seconds as `m:ss`. */
export const mmss = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/** One decimal with a comma, as the page writes seconds: `3,5`. */
export const decimalComma = (value: number | undefined): string =>
  (Math.round((Number(value) || 0) * 10) / 10).toFixed(1).replace(".", ",");

/** A text cut to `limit` characters with «…». */
export const shortText = (text: unknown, limit = 34): string => {
  const whole = String(text ?? "");
  return whole.length > limit ? `${whole.slice(0, limit - 1).trimEnd()}…` : whole;
};

/**
 * A sorted copy (the list given is not touched).
 *
 * @param list what to sort.
 * @param compare the order (by default, as text).
 * @returns the copy.
 */
export function sortedCopy<T>(list: readonly T[], compare?: (first: T, second: T) => number): T[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted needs the ES2023 lib (tsconfig: ES2022)
  return [...list].sort(compare);
}

/** `n` and the noun in singular or plural. */
export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** A request's instant as the library writes it: «vie 13/11 11:00» (local time). */
export function shortWhen(iso: string | undefined): string {
  const date = new Date(iso ?? "");
  if (Number.isNaN(date.getTime())) return "";
  const weekday = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][date.getDay()] ?? "";
  return `${weekday} ${date.getDate()}/${date.getMonth() + 1} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

// ---------------------------------------------------------------- pieces and labels

/** The name of each kind of piece, in the legend's order. */
export const PIECE_TYPE_NAMES: Record<PieceType, string> = {
  hook: "Hook",
  cuerpo: "Cuerpo",
  oferta: "Oferta (cuerpo)",
  cta: "CTA",
  ext: "Cierre extensión",
  rmk: "Cierre: ya lo vieron",
  pausa: "Acción",
  nuevo: "Escena nueva",
};

/** Whether a value is a kind of piece the page knows. */
export const isPieceType = (value: unknown): value is PieceType =>
  typeof value === "string" && value in PIECE_TYPE_NAMES;

/** A piece as the page draws it: a sheet's piece, or a new scene, or another board's piece, maybe with a note. */
export interface Piece extends SheetPart {
  /** The hook chosen later with the data (`GANADOR`). */
  winner?: boolean;
  /** A scene that is not in the raw video. */
  isNew?: boolean;
  musica?: boolean;
  sfx?: boolean;
  /** Another board's piece: the board, its name and (when that board is loaded) its sheet. */
  imported?: { boardId: string; boardName: string; source: SheetSource | null };
  /** The other board is still loading. */
  loading?: boolean;
  /** The person's note for Claude on this piece. */
  myNote?: string;
}

/** The winning hook of a recipe, before it is chosen. */
const WINNER_PIECE: Piece = {
  id: "H?",
  tipo: "hook",
  winner: true,
  t: [0, 4],
  texto: "El hook que mejor funcione en los videos anteriores (se elige con los datos).",
};

/** «hacé clic acá abajo» = an ad; «comentá» or «seguime» = a reel. */
export const CLICK_PATTERN = /hac[eé]\s+clic/i;
export const ORGANIC_PATTERN = /coment[aá]|s[ií]gueme|segu[ií]me/i;

/** What the closing of a video says it is. */
export type CloseLabel = "anuncio" | "reel" | "sin";

/** Each label's name and why. */
export const CLOSE_LABELS: Record<CloseLabel, { name: string; title: string }> = {
  anuncio: { name: "Anuncio", title: "El cierre dice: hacé clic acá abajo" },
  reel: { name: "Reel", title: "El cierre dice: comentá o seguime" },
  sin: { name: "Sin cierre", title: "No tiene un cierre que diga hacé clic, comentá o seguime" },
};

/**
 * The label a video's closing gives it: what the CTA or a new scene says.
 *
 * @param pieces the video's pieces.
 * @returns the label.
 */
export function closeLabelOf(pieces: readonly (Piece | null | undefined)[]): CloseLabel {
  const closing = pieces.filter((piece): piece is Piece => !!piece && (piece.tipo === "cta" || !!piece.isNew));
  const text = closing.map((piece) => piece.texto || "").join(" ");
  if (closing.some((piece) => piece.clic) || CLICK_PATTERN.test(text)) return "anuncio";
  if (closing.some((piece) => piece.organico) || ORGANIC_PATTERN.test(text)) return "reel";
  return "sin";
}

/** The campaigns that are only a label (on boards with a builder the label comes from the closing). */
const CAMPAIGN_LABELS = ["Anuncio", "Orgánico", "Trial Reel"];

/** The badge of a board video: its campaign (ABO, CBO…) or, for plain labels, what its closing says. */
export function videoBadge(video: BoardVideo, pieces: readonly Piece[]): { campaign: string } | { label: CloseLabel } {
  if (!video.campana || CAMPAIGN_LABELS.includes(video.campana)) return { label: closeLabelOf(pieces) };
  return { campaign: video.campana };
}

// ---------------------------------------------------------------- the builder's items

/** One line of the builder: a piece of this sheet, another board's piece or a new scene, maybe with a note. */
export interface DraftItem {
  id?: string;
  /** Another board's piece: its board and sheet. */
  de?: string;
  f?: string;
  nuevo?: boolean;
  d?: number;
  texto?: string;
  musica?: boolean;
  sfx?: boolean;
  nota?: string;
}

/** The longest note or new scene request the server keeps. */
export const NOTE_LIMIT = 400;
/** The longest a new scene lasts. */
export const NEW_SCENE_MAX_SECONDS = 10;

/** Whether the item is another board's piece. */
export const isImported = (item: DraftItem | null | undefined, boardId: string): boolean =>
  !!(item && item.de && item.de !== boardId);

/** Whether the item is a piece of this board. */
export const isOwn = (item: DraftItem | null | undefined, boardId: string): boolean =>
  !!item && !item.nuevo && !isImported(item, boardId);

/** The item as the request's piece list writes it: `H1`, `otro-tablero/CTA1` or `NUEVA`. */
export const itemKey = (item: DraftItem, boardId: string): string =>
  item.nuevo ? "NUEVA" : isImported(item, boardId) ? `${item.de}/${item.id}` : (item.id ?? "");

/** What the automatic render cannot do (notes, new scenes, other content): Claude builds it. */
export const needsManualWork = (items: readonly DraftItem[], boardId: string): boolean =>
  items.some((item) => item.nuevo || item.nota || isImported(item, boardId));

/**
 * A draft line read from storage, made safe (old drafts were a list of ids).
 *
 * @param raw what was stored.
 * @param boardId the board of the draft.
 * @returns the item, or `null` when it is not one.
 */
export function normalizeItem(raw: unknown, boardId: string): DraftItem | null {
  if (typeof raw === "string") return raw ? { id: raw } : null;
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const note = value["nota"] ? { nota: String(value["nota"]).slice(0, NOTE_LIMIT) } : {};
  if (value["nuevo"]) {
    const seconds = Math.round((Number(value["d"]) || 0) * 10) / 10;
    return {
      nuevo: true,
      d: Math.max(0, Math.min(NEW_SCENE_MAX_SECONDS, seconds)),
      texto: String(value["texto"] ?? "").slice(0, NOTE_LIMIT),
      musica: !!value["musica"],
      sfx: !!value["sfx"],
      ...note,
    };
  }
  if (!value["id"]) return null;
  const from = value["de"] && value["de"] !== boardId ? { de: String(value["de"]), f: String(value["f"] ?? "") } : {};
  return { id: String(value["id"]), ...from, ...note };
}

// ---------------------------------------------------------------- what the page knows

/** A Reloop video matched to a board video, with how many versions of it there are. */
export interface ReloopVideo extends LibraryVideo {
  code?: string | null;
  iter?: number | null;
  skill?: string | null;
  versiones: number;
}

/** Everything the rules read about the open board. */
export interface ScaleData {
  board: Board;
  /** Other boards already loaded (pieces imported from them, the importer). */
  otherBoards: Record<string, Board>;
  /** The Reloop video of each board video's code (and `job_<id>` for the variants Claude left). */
  reloop: Record<string, ReloopVideo>;
  /** The render queue, as the kit sees it ({@link kitJob}). */
  jobs: RenderJob[];
}

/** A sheet of the open board by id. */
export const sourceById = (board: Board, id: string | undefined): SheetSource | undefined =>
  board.fuentes.find((source) => source.id === id);

const partOf = (source: SheetSource | undefined, id: string | undefined): SheetPart | undefined =>
  source?.partes.find((part) => part.id === id);

/** The sheet an imported item comes from, when its board is loaded. */
function otherSource(data: ScaleData, item: DraftItem): SheetSource | null {
  const other = item.de ? data.otherBoards[item.de] : undefined;
  if (!other) return null;
  return other.fuentes.find((source) => source.id === item.f) ?? other.fuentes[0] ?? null;
}

/**
 * The piece of a builder line: its text, kind, duration and where it comes from.
 *
 * @param data the board and what is loaded.
 * @param source the builder's sheet.
 * @param item the line.
 * @returns the piece, or `null` when this sheet no longer has it.
 */
export function pieceOfItem(data: ScaleData, source: SheetSource, item: DraftItem | undefined): Piece | null {
  if (!item) return null;
  const myNote = item.nota ? { myNote: item.nota } : {};
  if (item.nuevo)
    return {
      id: "Escena nueva",
      tipo: "nuevo",
      isNew: true,
      texto: item.texto ?? "",
      d: item.d ?? 0,
      musica: !!item.musica,
      sfx: !!item.sfx,
      ...myNote,
    };
  if (isImported(item, data.board.id)) {
    const other = data.otherBoards[item.de ?? ""];
    const fromSource = otherSource(data, item);
    const part = fromSource?.partes.find((candidate) => candidate.id === item.id);
    const imported = { boardId: item.de ?? "", boardName: other ? other.nombre : (item.de ?? ""), source: fromSource };
    if (!part)
      return {
        id: item.id ?? "",
        tipo: "cta",
        texto: other ? `Ya no está en "${other.nombre}"` : "Cargando…",
        d: 0,
        falta: !!other,
        imported,
        ...(other ? {} : { loading: true }),
        ...myNote,
      };
    return { ...part, imported, ...myNote };
  }
  const part = partOf(source, item.id);
  return part ? { ...part, ...myNote } : null;
}

/**
 * The piece of a queued request's step (the server stores the text of what was imported).
 *
 * @param boardId the open board.
 * @param source the request's sheet.
 * @param step the step.
 * @returns the piece, or `null` when the sheet no longer has it.
 */
export function pieceOfStep(
  boardId: string,
  source: SheetSource | undefined,
  step: RenderStep | undefined,
): Piece | null {
  if (!step) return null;
  const myNote = step.nota ? { myNote: step.nota } : {};
  if (step.nuevo)
    return {
      id: "Escena nueva",
      tipo: "nuevo",
      isNew: true,
      texto: step.texto ?? "",
      d: step.d ?? 0,
      musica: !!step.musica,
      sfx: !!step.sfx,
      ...myNote,
    };
  if (step.de && step.de !== boardId)
    return {
      id: step.id ?? "",
      tipo: isPieceType(step.tipo) ? step.tipo : "cta",
      texto: step.texto ?? "",
      d: Number(step.d) || 0,
      ...(step.donde ? { donde: step.donde } : {}),
      ...(step.clic ? { clic: true } : {}),
      ...(step.organico ? { organico: true } : {}),
      imported: { boardId: step.de, boardName: step.deNombre || step.de, source: null },
      ...myNote,
    };
  const part = partOf(source, step.id);
  return part ? { ...part, ...myNote } : null;
}

/** A video of the list: a board video, or a variant sent to render (`job`). */
export interface ListedVideo extends BoardVideo {
  job?: RenderJob;
}

/**
 * The pieces of a video, in order: its stored steps, or its recipe (`CUERPO` and `GANADOR` expanded).
 *
 * @param board the open board.
 * @param video the video.
 * @returns the pieces.
 */
export function piecesOf(board: Board, video: BoardVideo): Piece[] {
  const source = sourceById(board, video.fuente);
  if (video.pasos)
    return video.pasos.map((step) => pieceOfStep(board.id, source, step)).filter((piece): piece is Piece => !!piece);
  const out: Piece[] = [];
  for (const entry of video.receta) {
    if (entry === "CUERPO")
      out.push(...(source?.partes ?? []).filter((part) => part.tipo === "cuerpo" || part.tipo === "oferta"));
    else if (entry === "GANADOR") out.push(WINNER_PIECE);
    else {
      const part = partOf(source, entry);
      if (part) out.push(part);
    }
  }
  return out;
}

/** The ids of a video's pieces (the combination it is). */
export const pieceIdsOf = (board: Board, video: BoardVideo): string[] =>
  piecesOf(board, video).map((piece) => piece.id);

/** How long a piece lasts in the raw video. */
export const pieceLength = (piece: Piece): number => (piece.t ? piece.t[1] - piece.t[0] : 0);

/**
 * About how long a video lasts: the pieces' durations, or the raw video's times a little tighter.
 *
 * @param video the video.
 * @param pieces its pieces.
 * @returns seconds.
 */
export function videoDuration(video: BoardVideo, pieces: readonly Piece[]): number {
  if (video.grupo === "pausa") return 8;
  if (pieces.every((piece) => piece.d != null))
    return Math.round(pieces.reduce((sum, piece) => sum + (piece.d ?? 0), 0));
  return Math.round(pieces.reduce((sum, piece) => sum + pieceLength(piece), 0) * 0.93 + 2.4);
}

/** One block of a video's color strip. */
export interface StripBlock {
  kind: "nuevo" | "importada" | "pieza";
  /** The piece kind that colors it. */
  type: PieceType;
  label: string;
  /** Its width (the seconds it lasts, at least 1.2). */
  flex: number;
  /** `falta`: a piece not recorded or not edited; `ganador`: the hook still to choose. */
  mark: "falta" | "ganador" | null;
  /** «Falta · » or «Sin editar · » before the label. */
  prefix: string;
  pieces: Piece[];
}

const BLOCK_LABELS: Partial<Record<PieceType, string>> = {
  cuerpo: "Cuerpo",
  oferta: "Oferta",
  rmk: "Ya lo vio",
  pausa: "Acción",
};

/**
 * The color strip of a video: separate hooks, the body together (body and offer), the closings together; new scenes
 * and other boards' pieces on their own.
 *
 * @param pieces the video's pieces.
 * @returns the blocks.
 */
export function stripBlocks(pieces: readonly Piece[]): StripBlock[] {
  const groups: { type: PieceType; pieces: Piece[] }[] = [];
  for (const piece of pieces) {
    const last = groups[groups.length - 1];
    const lastFirst = last?.pieces[0];
    const standalone = !!(piece.isNew || piece.imported || (lastFirst && (lastFirst.isNew || lastFirst.imported)));
    const lastPiece = last?.pieces[last.pieces.length - 1];
    if (!standalone && last && (piece.tipo === "cuerpo" || piece.tipo === "oferta") && last.type === piece.tipo) {
      last.pieces.push(piece);
      continue;
    }
    if (!standalone && last && lastPiece && /^CTA\d/.test(piece.id) && /^CTA\d/.test(lastPiece.id)) {
      last.pieces.push(piece);
      continue;
    }
    groups.push({ type: piece.tipo, pieces: [piece] });
  }
  return groups.map((group): StripBlock => {
    const first = group.pieces[0] as Piece;
    const flex = group.pieces.reduce(
      (sum, piece) => sum + Math.max(piece.isNew || piece.imported ? Number(piece.d) || 0 : pieceLength(piece), 1.2),
      0,
    );
    if (first.isNew)
      return {
        kind: "nuevo",
        type: "nuevo",
        label: "Escena nueva",
        flex,
        mark: null,
        prefix: "",
        pieces: group.pieces,
      };
    if (first.imported) {
      const label = first.tipo === "cuerpo" ? "Cuerpo" : first.tipo === "oferta" ? "Oferta" : first.id;
      return {
        kind: "importada",
        type: first.tipo,
        label: `↗ ${label}`,
        flex,
        mark: null,
        prefix: "",
        pieces: group.pieces,
      };
    }
    const label =
      BLOCK_LABELS[group.type] ??
      (group.type === "ext"
        ? first.id === "EXT2"
          ? "Ext 2"
          : "Ext"
        : first.winner
          ? "Hook ganador"
          : group.pieces.length > 1
            ? "CTA"
            : first.id);
    const mark = first.winner ? "ganador" : group.pieces.some((piece) => piece.falta) ? "falta" : null;
    const prefix =
      mark === "falta"
        ? group.pieces.every((piece) => !piece.falta || piece.grabada)
          ? "Sin editar · "
          : "Falta · "
        : "";
    return { kind: "pieza", type: group.type, label, flex, mark, prefix, pieces: group.pieces };
  });
}

// ---------------------------------------------------------------- checking a variant

/** The steps' names, in order. */
const STEP_NAMES = ["", "Primero", "Segundo", "Tercero", "Cuarto"];

/** One line of the builder's check. `link`: a Reloop video to see. */
export interface Check {
  kind: "ok" | "ojo" | "info" | "dup" | "claude";
  text: string;
  link?: string;
}

/** The seconds of a variant. */
export const draftDuration = (data: ScaleData, source: SheetSource, items: readonly DraftItem[]): number =>
  items.reduce((sum, item) => sum + (pieceOfItem(data, source, item)?.d ?? 0), 0);

/**
 * Why a variant cannot be rendered yet.
 *
 * @returns the reason, or `""` when it can.
 */
export function whyNotRenderable(data: ScaleData, source: SheetSource, items: readonly DraftItem[]): string {
  const pieces = items.map((item) => pieceOfItem(data, source, item));
  const missing = pieces.find((piece) => piece && piece.falta && !piece.imported);
  if (missing)
    return `${missing.id} ${missing.grabada ? "todavía no está editada" : "todavía no está grabada"}: sacala para poder renderizar`;
  const gone = pieces.find((piece) => piece && piece.imported && piece.falta);
  if (gone) return `${gone.id} ya no está en "${gone.imported?.boardName}": sacala para poder renderizar`;
  if (pieces.some((piece) => piece?.loading)) return "Cargando las piezas de otros contenidos…";
  if (items.some((item) => item.nuevo && !String(item.texto ?? "").trim()))
    return "Escribí qué querés en la escena nueva (en la vista previa)";
  return "";
}

/** Where a piece comes from, to know whether two of them were together in the original. */
const originOf = (piece: Piece): string =>
  piece.imported ? `${piece.imported.boardId}/${piece.imported.source?.id ?? ""}` : "";

/**
 * The joins that were not in the original video: there you listen whether it sounds natural.
 *
 * @returns the index of the first piece of each new cut.
 */
export function cutsOf(data: ScaleData, source: SheetSource, items: readonly DraftItem[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < items.length; i++) {
    const before = pieceOfItem(data, source, items[i]);
    const after = pieceOfItem(data, source, items[i + 1]);
    if (!before || !after || before.falta || after.falta || before.isNew || after.isNew) continue;
    if (originOf(before) !== originOf(after) || after.n !== (before.n ?? Number.NaN) + 1) out.push(i);
  }
  return out;
}

/** A combination that already exists on the board: in Reloop, or on its way. */
export interface DoneMatch {
  name: string;
  /** Same pieces in the same order (otherwise, the same pieces in another order). */
  same: boolean;
  vid: string | null;
  state: ReviewState | null;
  /** Still in Claude's queue. */
  active: boolean;
}

/**
 * Whether a combination of pieces was already made on this sheet: board videos in Reloop and variants sent.
 *
 * @param data the board and what is loaded.
 * @param sourceId the sheet.
 * @param ids the pieces, in order.
 * @returns the matches, the identical ones first.
 */
export function alreadyDone(data: ScaleData, sourceId: string, ids: readonly string[]): DoneMatch[] {
  if (!ids.length) return [];
  const signature = ids.join(","),
    pieceSet = sortedCopy(ids).join(",");
  const out: DoneMatch[] = [];
  const consider = (name: string, pieceIds: string[], video: ReloopVideo | undefined, job: RenderJob | null) => {
    if (!pieceIds.length) return;
    const same = pieceIds.join(",") === signature;
    if (!same && sortedCopy(pieceIds).join(",") !== pieceSet) return;
    const active = jobActive(job);
    if (!video && !active) return; // never made: on the board it is only an idea
    out.push({ name, same, vid: video ? video.vid : null, state: video ? reviewStateOf(video) : null, active });
  };
  for (const video of data.board.videos)
    if (video.fuente === sourceId)
      consider(
        video.nombre || video.code,
        pieceIdsOf(data.board, video),
        data.reloop[video.code],
        jobOfVideo(data.jobs, video.code),
      );
  for (const video of listedJobs(data))
    if (video.fuente === sourceId)
      consider(video.nombre ?? video.code, video.receta, data.reloop[video.code], video.job ?? null);
  const rank = (match: DoneMatch) => (match.same ? 0 : 10) + (match.vid ? 1 : 2);
  return sortedCopy(out, (first, second) => rank(first) - rank(second));
}

/** How an existing combination is, in words. */
export function doneText(match: DoneMatch): string {
  if (match.active) return "ya está en la cola de Claude";
  return match.state === "ok"
    ? "ya aprobado en Reloop"
    : match.state === "redo"
      ? "en Reloop, para rehacer"
      : "en Reloop, para revisar";
}

/** «a, b y c». */
const listInWords = (parts: string[]): string =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : (parts[0] ?? "");

/**
 * The builder's check of a variant: hooks first, a closing at the end, steps in order, what is repeated, what Claude
 * has to make, and whether the same combination already exists.
 *
 * @param data the board and what is loaded.
 * @param source the builder's sheet.
 * @param items the variant.
 * @returns the lines, in the order the page shows them.
 */
export function verify(data: ScaleData, source: SheetSource, items: readonly DraftItem[]): Check[] {
  const boardId = data.board.id;
  const all = items.map((item) => pieceOfItem(data, source, item));
  const out: Check[] = [];
  if (!all.length || all.some((piece) => !piece)) return out;
  const pieces = all as Piece[];
  const ownPieces = pieces.filter((piece) => !piece.isNew); // new scenes do not count for hooks and steps
  const warn = (text: string) => out.push({ kind: "ojo", text });
  const info = (text: string) => out.push({ kind: "info", text });
  const quoted = (piece: Piece) => `${piece.id} ("${shortText(piece.texto, 40)}")`;
  if (ownPieces.length && ownPieces[0]?.tipo !== "hook") warn("Arranca sin gancho: poné H1, H2 o H3 al principio.");
  let inHooks = true;
  for (const piece of ownPieces) {
    if (piece.tipo !== "hook") inHooks = false;
    else if (!inHooks) warn(`${piece.id} es un gancho y quedó en el medio: los ganchos van al principio.`);
  }
  const seen = new Set<string>();
  for (const item of items) {
    if (item.nuevo) continue;
    const key = itemKey(item, boardId);
    if (seen.has(key)) warn(`${item.id} está dos veces.`);
    seen.add(key);
  }
  items.forEach((item, index) => {
    if (!isOwn(item, boardId)) return; // «va pegada a» and «necesita que antes vaya»: only between this sheet's pieces
    const piece = pieces[index] as Piece;
    const before = items[index - 1];
    const previousIds = items
      .slice(0, index)
      .filter((previous) => isOwn(previous, boardId))
      .map((previous) => previous.id);
    if (piece.junto && !(before && isOwn(before, boardId) && before.id === piece.junto))
      warn(`${quoted(piece)} va pegada a ${piece.junto}: ponela justo después.`);
    else if (piece.req && !piece.req.some((required) => previousIds.includes(required)))
      warn(`${quoted(piece)} necesita que antes vaya ${piece.req.join(" o ")}.`);
  });
  const steps = ownPieces.filter((piece) => piece.paso && !piece.imported).map((piece) => piece.paso as number);
  if (steps.some((step, index) => step !== index + 1))
    warn(
      `Los pasos no cierran (${steps.map((step) => STEP_NAMES[step] ?? String(step)).join(", ")}): tienen que ir ` +
        "Primero, Segundo, Tercero… Si usás un paso suelto, sacá la línea que lo numera.",
    );
  for (const piece of ownPieces)
    if (piece.promete === "pasos" && steps.length < 2)
      warn(
        `${piece.id} promete "paso a paso" y esta variante no tiene los pasos: usá otro gancho o sumá Primero, Segundo…`,
      );
  const last = pieces[pieces.length - 1] as Piece;
  const saysClosing = (piece: Piece) =>
    CLICK_PATTERN.test(piece.texto || "") || ORGANIC_PATTERN.test(piece.texto || "");
  if (!(last.tipo === "cta" || (last.isNew && saysClosing(last)))) warn("Termina sin cierre: sumá un CTA al final.");
  const newScenes = pieces.filter((piece) => piece.isNew);
  const organic =
    ownPieces.some((piece) => piece.organico) || newScenes.some((piece) => ORGANIC_PATTERN.test(piece.texto || ""));
  const click =
    ownPieces.some((piece) => piece.clic) || newScenes.some((piece) => CLICK_PATTERN.test(piece.texto || ""));
  if (organic && click)
    warn('Mezcla "comentá" con "hacé clic": elegí uno. Comentá es para orgánico; clic, para anuncios.');
  const boardsNamed = new Set<string>();
  for (const piece of ownPieces) {
    if (piece.aviso) info(`${piece.id} ${piece.aviso}`);
    if (piece.falta && !piece.imported)
      info(
        `${piece.id} ${piece.grabada ? "ya está grabada pero todavía no está editada" : "todavía no está grabada"}: ` +
          "en la vista previa aparece como un cartel.",
      );
    if (piece.imported && !piece.loading && !boardsNamed.has(piece.imported.boardId)) {
      boardsNamed.add(piece.imported.boardId);
      info(
        `${piece.id} viene de "${piece.imported.boardName}" (otra grabación: quizás otra ropa o otra luz). Fijate cómo ` +
          "queda la unión." +
          (piece.imported.source && !piece.imported.source.versiones
            ? " No tiene versión editada: en la vista previa es un cartel y Claude la corta del crudo."
            : ""),
      );
    }
  }
  for (const piece of newScenes)
    if (!String(piece.texto || "").trim())
      warn("Hay una escena nueva sin pedido: escribí qué querés que pase (en la vista previa).");
  const cuts = cutsOf(data, source, items).length;
  if (!out.some((check) => check.kind === "ojo"))
    out.unshift({
      kind: "ok",
      text:
        "Se entiende de punta a punta." +
        (cuts
          ? ` Tiene ${cuts} corte${cuts > 1 ? "s" : ""} nuevo${cuts > 1 ? "s" : ""}: escuchalo${cuts > 1 ? "s" : ""} en la vista previa.`
          : ""),
    });
  const noteCount = items.filter((item) => item.nota).length;
  const importedCount = items.filter((item) => isImported(item, boardId)).length;
  if (noteCount || newScenes.length || importedCount) {
    const what = [
      noteCount ? `${noteCount} nota${noteCount > 1 ? "s" : ""}` : "",
      newScenes.length
        ? `${newScenes.length} escena${newScenes.length > 1 ? "s" : ""} nueva${newScenes.length > 1 ? "s" : ""}`
        : "",
      importedCount ? `${importedCount} parte${importedCount > 1 ? "s" : ""} de otro contenido` : "",
    ].filter(Boolean);
    out.push({
      kind: "claude",
      text: `Tiene ${listInWords(what)}: esta variante la arma Claude, no el render automático.`,
    });
  }
  // what was already made with this same combination, at the very top (variants with notes or new scenes are unique)
  if (!newScenes.length && !noteCount)
    out.unshift(
      ...alreadyDone(
        data,
        source.id,
        items.map((item) => itemKey(item, boardId)),
      )
        .slice(0, 3)
        .map((match): Check => {
          const link = match.vid ? { link: match.vid } : {};
          return match.same
            ? {
                kind: "dup",
                text: `Esta combinación ya se hizo: "${shortText(match.name, 60)}", ${doneText(match)}. Si la renderizás de nuevo sale un video igual.`,
                ...link,
              }
            : {
                kind: "info",
                text: `Tiene las mismas piezas que "${shortText(match.name, 60)}" (${doneText(match)}), pero en otro orden.`,
                ...link,
              };
        }),
    );
  return out;
}

/**
 * What Claude reads for a variant: each piece with what it says, where it comes from, and the notes and new scenes
 * (the same format the server builds).
 *
 * @returns the text for «Copiar para Claude».
 */
export function recipeText(data: ScaleData, source: SheetSource, items: readonly DraftItem[]): string {
  const boardId = data.board.id;
  const pieces = items.map((item) => pieceOfItem(data, source, item));
  const label = CLOSE_LABELS[closeLabelOf(pieces)].name;
  const head =
    `Variante armada en Contenido a escala (${data.board.nombre} · ${source.perfume ?? source.nombre ?? source.id}): ` +
    `${items.map((item) => itemKey(item, boardId)).join(" + ")} (≈ ${Math.round(draftDuration(data, source, items))} s). ` +
    `Etiqueta: ${label}.\n` +
    (needsManualWork(items, boardId) ? "Hacela a mano: tiene notas, escenas nuevas o partes de otro contenido.\n" : "");
  const lines = items.map((item, index) => {
    const piece = pieces[index];
    const note = item.nota ? `\n   Nota: ${item.nota}` : "";
    if (item.nuevo)
      return `ESCENA NUEVA (${decimalComma(item.d)} s · música: ${item.musica ? "sí" : "no"} · efectos de sonido: ${item.sfx ? "sí" : "no"}): ${item.texto || "(sin pedido)"}${note}`;
    if (!piece) return `${item.id}: (ya no está)${note}`;
    const from = piece.imported ? ` (de "${piece.imported.boardName}"${piece.donde ? `, ${piece.donde}` : ""})` : "";
    return `${piece.id}${from}: ${piece.texto}${note}`;
  });
  return head + lines.join("\n");
}

// ---------------------------------------------------------------- the render queue

/** A Reloop video's review state, as the board counts it. */
export type ReviewState = "sin" | "rev" | "redo" | "ok";

/**
 * Each state's name and its tone, the one of the shared review status (`StatusDot`, `StatusBadge`): not made → `none`,
 * to review → `review`, to redo → `redo`, approved → `approved`.
 */
export const REVIEW_STATES: Record<ReviewState, { label: string; tone: StatusTone }> = {
  sin: { label: "Sin hacer", tone: "none" },
  rev: { label: "Para revisar", tone: "review" },
  redo: { label: "Para rehacer", tone: "redo" },
  ok: { label: "Aprobado", tone: "approved" },
};

/** The board state of a Reloop video: not made, to review, to redo (Hacer de nuevo or Rechazado) or approved. */
export function reviewStateOf(video: Pick<LibraryVideo, "status"> | null | undefined): ReviewState {
  if (!video) return "sin";
  if (video.status === "approved") return "ok";
  if (video.status === "redo" || video.status === "rejected") return "redo";
  return "rev";
}

/** A request is stuck after this long rendering without news. */
const STUCK_MS = 15 * 60e3;

/** A request as the kit sees it, plus whether it waits for Claude only because the automatic render is off. */
export type KitJob = RenderJob & { withoutHelper?: boolean };

/**
 * A request as the kit shows it: a plain request with the automatic render off (or stuck) waits for Claude too.
 *
 * @param job the queue's row.
 * @param helperAlive whether `scale.py helper` reported in the last seconds.
 * @param nowMs now.
 * @returns the request, maybe as «Espera a Claude».
 */
export function kitJob(job: RenderJob, helperAlive: boolean, nowMs: number): KitJob {
  const stuck = job.estado === "renderizando" && nowMs - Date.parse(job.tomado ?? "") > STUCK_MS;
  const waitsForClaude =
    (job.estado === "pendiente" && !helperAlive) ||
    (job.estado === "renderizando" && job.motor !== "Claude" && (!helperAlive || stuck));
  return waitsForClaude ? { ...job, estado: "aclaude", withoutHelper: true } : job;
}

/** A request still on its way: not in Reloop and not failed. */
export const jobActive = (job: RenderJob | null | undefined): boolean => !!job && !job.vid && job.estado !== "error";

/** The newest request of a board video («Renderizar todos»). */
export function jobOfVideo(jobs: readonly RenderJob[], code: string): RenderJob | null {
  return (
    sortedCopy(
      jobs.filter((job) => job.codigo === code),
      newestFirst,
    )[0] ?? null
  );
}

/** Requests from the newest to the oldest. */
const newestFirst = (first: RenderJob, second: RenderJob): number => (first.creado < second.creado ? 1 : -1);

/** The tab the variants sent to render go to: the «completos» one, or the first. */
export function jobGroupOf(board: Board): string {
  return (board.grupos.find((group) => /complet/i.test(`${group.id} ${group.nombre}`)) ?? board.grupos[0])?.id ?? "";
}

/** Where the Reloop video Claude left for a request is kept in {@link ScaleData.reloop}. */
export const jobKey = (board: Board, job: RenderJob): string =>
  job.codigo && board.videos.some((video) => video.code === job.codigo) ? job.codigo : `job_${job.id}`;

/**
 * The variants sent to render, as videos of the list (newest first). The ones that are already a board video are not
 * shown twice.
 *
 * @param data the board and its queue.
 * @returns the videos.
 */
export function listedJobs(data: ScaleData): ListedVideo[] {
  const { board } = data;
  if (!board.armador) return [];
  const group = jobGroupOf(board);
  const shown = data.jobs.filter(
    (job) =>
      sourceById(board, job.fuente) &&
      !board.videos.some((video) => video.vid && video.vid === job.vid) &&
      !(job.codigo && board.videos.some((video) => video.code === job.codigo)),
  );
  return sortedCopy(shown, newestFirst).map((job): ListedVideo => ({
    job,
    code: `job_${job.id}`,
    nombre: job.nombre,
    grupo: group,
    fuente: job.fuente,
    receta: job.piezas,
    ...(Array.isArray(job.pasos) ? { pasos: job.pasos } : {}),
    campana: "",
  }));
}

/** A video of the list by code: a board video or a variant sent. */
export const videoByCode = (data: ScaleData, code: string): ListedVideo | undefined =>
  data.board.videos.find((video) => video.code === code) ?? listedJobs(data).find((video) => video.code === code);

/** How many requests are on their way (the «Renderizando» tab). */
export const renderingCount = (data: ScaleData): number =>
  data.board.armador ? data.jobs.filter((job) => jobActive(job) && sourceById(data.board, job.fuente)).length : 0;

/** Whether the queue should be asked again: something waits, or a finished video is not matched yet. */
export const queueStillMoving = (
  board: Board | undefined,
  jobs: readonly RenderJob[],
  reloop: Record<string, ReloopVideo>,
) => jobs.some((job) => jobActive(job) || (!!job.vid && board && !reloop[jobKey(board, job)]));

// ---------------------------------------------------------------- matching Reloop's videos

/** A video's code in its title: `tienda_producto_v1`. */
const TITLE_CODE_PATTERN = /[a-z]+_[a-z0-9]+_[a-z0-9]+/g;

/**
 * The Reloop video of each board video: the videos of the project's folder (and its subfolders) matched by their code
 * (the one stored on upload, or the one in the title); the newest wins and the others count as versions. A board
 * video or a request with its own `vid` points at that one.
 *
 * @param board the open board.
 * @param videos Reloop's videos.
 * @param folders Reloop's folders.
 * @param jobs the board's queue.
 * @returns the Reloop video by code (`job_<id>` for the variants).
 */
export function matchReloopVideos(
  board: Board,
  videos: readonly ReloopVideoRow[],
  folders: readonly Folder[],
  jobs: readonly RenderJob[],
): Record<string, ReloopVideo> {
  const codes = new Set(board.videos.map((video) => video.code));
  const zone = new Set<string | null | undefined>([board.carpeta]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders)
      if (folder.parent && zone.has(folder.parent) && !zone.has(folder.id)) {
        zone.add(folder.id);
        grew = true;
      }
  }
  const out: Record<string, ReloopVideo> = {};
  for (const video of videos) {
    if (!zone.has(video.folder)) continue;
    const found = video.code
      ? [video.code]
      : (String(video.title ?? "")
          .toLowerCase()
          .match(TITLE_CODE_PATTERN) ?? []);
    for (const code of found) {
      if (!codes.has(code)) continue;
      const current = out[code];
      const versions = (current?.versiones ?? 0) + 1;
      out[code] =
        !current || String(video.created) > String(current.created)
          ? { ...video, versiones: versions }
          : { ...current, versiones: versions };
    }
  }
  for (const boardVideo of board.videos)
    if (boardVideo.vid) {
      const video = videos.find((candidate) => candidate.vid === boardVideo.vid);
      if (video) out[boardVideo.code] = { ...video, versiones: 1 };
    }
  for (const job of jobs)
    if (job.vid) {
      const video = videos.find((candidate) => candidate.vid === job.vid);
      if (video) out[jobKey(board, job)] = { ...video, versiones: 1 };
    }
  return out;
}

/** A row of `GET /api/videos` with the fields Contenido a escala reads. */
export type ReloopVideoRow = LibraryVideo & { code?: string | null; iter?: number | null; skill?: string | null };

// ---------------------------------------------------------------- the list, the tabs and «Renderizar todos»

/** The tab filter: everything, a group, or what is rendering. */
export type BoardFilter = string;

/** The board videos of a sheet the filter shows. */
export function visibleVideos(data: ScaleData, source: SheetSource, filter: BoardFilter): BoardVideo[] {
  const ofSource = data.board.videos.filter((video) => video.fuente === source.id);
  if (filter === "renderizando")
    return ofSource.filter((video) => jobActive(jobOfVideo(data.jobs, video.code)) && !video.vid);
  return ofSource.filter((video) => filter === "todo" || video.grupo === filter);
}

/** The variants sent of a sheet the filter shows. */
export function visibleJobs(data: ScaleData, source: SheetSource, filter: BoardFilter): ListedVideo[] {
  return listedJobs(data).filter(
    (video) =>
      video.fuente === source.id &&
      (filter === "todo" || (filter === "renderizando" ? jobActive(video.job) : video.grupo === filter)),
  );
}

/** What «Renderizar todos / los completos» would send, and what stays out and why. */
export interface RenderAllPlan {
  ready: BoardVideo[];
  done: BoardVideo[];
  incomplete: { video: BoardVideo; reason: string }[];
  repeated: { video: BoardVideo; match: DoneMatch }[];
  label: "Renderizar todos" | "Renderizar los completos";
}

/**
 * The videos of the list that can be made and were not made yet.
 *
 * @returns the plan.
 */
export function renderAllPlan(data: ScaleData, source: SheetSource, filter: BoardFilter): RenderAllPlan {
  const plan: RenderAllPlan = { ready: [], done: [], incomplete: [], repeated: [], label: "Renderizar todos" };
  for (const video of visibleVideos(data, source, filter)) {
    const job = jobOfVideo(data.jobs, video.code);
    if (data.reloop[video.code] || video.vid || (job && job.estado !== "error")) {
      plan.done.push(video);
      continue;
    }
    const pieces = piecesOf(data.board, video);
    const missing = pieces.filter((piece) => piece.falta || piece.winner);
    if (!pieces.length || missing.length) {
      const reason = missing.length
        ? missing
            .map((piece) => `${piece.id} ${piece.winner ? "sin definir" : piece.grabada ? "sin editar" : "sin grabar"}`)
            .join(", ")
        : "sin piezas";
      plan.incomplete.push({ video, reason });
      continue;
    }
    const match = alreadyDone(
      data,
      source.id,
      pieces.map((piece) => piece.id),
    ).find((candidate) => candidate.same);
    if (match) {
      plan.repeated.push({ video, match });
      continue;
    }
    plan.ready.push(video);
  }
  if (plan.done.length || plan.incomplete.length || plan.repeated.length) plan.label = "Renderizar los completos";
  return plan;
}

/** Render minutes of a video: the last variant (31 s) took about 4 to 5 minutes. */
export const renderMinutes = (seconds: number): number => 2.5 + seconds / 15;

/** Minutes as the page writes them: «3 min», «25 min», «1 h 5 min». */
export function formatMinutes(minutes: number): string {
  const rounded = minutes < 10 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
  if (rounded < 60) return `${rounded} min`;
  return `${Math.floor(rounded / 60)} h${rounded % 60 ? ` ${rounded % 60} min` : ""}`;
}

/** The subheading a video goes under in its sheet. */
export function subgroupOf(board: Board, video: BoardVideo): string {
  if (video.grupo === "frio") return `Frío · ${video.campana ?? ""}`;
  const group = board.grupos.find((candidate) => candidate.id === video.grupo);
  return (group?.largo ?? group?.nombre ?? "").replace(/^Anuncios (\S)/, (_whole, first: string) =>
    first.toUpperCase(),
  );
}

// ---------------------------------------------------------------- how each video was made

/** «Crudo cortado» or «Editado · <style>». */
export type Editing = { modo: "cortes" } | { modo: "estilo"; estilo: string | null };

/**
 * How a video was made: its request says it; otherwise the video's skill in Reloop, or the project's mode.
 *
 * @returns the editing, or `null` when nothing says.
 */
export function editingOf(data: ScaleData, video: ListedVideo, styles: readonly VideoStyle[]): Editing | null {
  if (video.job && "estilo" in video.job)
    return video.job.estilo ? { modo: "estilo", estilo: video.job.estilo } : { modo: "cortes" };
  if (video.estilo) return video.estilo === "cortes" ? { modo: "cortes" } : { modo: "estilo", estilo: video.estilo };
  const reloop = data.reloop[video.code];
  if (reloop?.skill && styles.some((style) => style.v === reloop.skill))
    return { modo: "estilo", estilo: reloop.skill };
  if (reloop && data.board.modo === "cortes") return { modo: "cortes" };
  return null;
}

/** A style's short name. */
export const styleName = (id: string | null | undefined, styles: readonly VideoStyle[]): string =>
  styles.find((style) => style.v === id)?.n ?? id ?? "";

/** The editing label's text and title. */
export function editingLabel(editing: Editing, styles: readonly VideoStyle[]): { text: string; title: string } {
  if (editing.modo === "cortes")
    return {
      text: "Crudo cortado",
      title: "Solo cortes: cada pieza tal cual se grabó, sin zoom, sin subtítulos ni retoques",
    };
  if (!editing.estilo) return { text: "Editado", title: "Editado por Claude" };
  return {
    text: `Editado · ${styleName(editing.estilo, styles)}`,
    title: `Editado por Claude con la skill ${editing.estilo}`,
  };
}

/** How the videos of a sheet are made, with how many of each (under the sheet). */
export function stackEditing(
  data: ScaleData,
  source: SheetSource,
  styles: readonly VideoStyle[],
): { editing: Editing; count: number }[] {
  const counts = new Map<string, { editing: Editing; count: number }>();
  const videos: ListedVideo[] = [
    ...data.board.videos.filter((video) => video.fuente === source.id),
    ...listedJobs(data).filter((video) => video.fuente === source.id),
  ];
  for (const video of videos) {
    const editing = editingOf(data, video, styles);
    if (!editing) continue;
    const key = editing.modo === "cortes" ? "cortes" : `e:${editing.estilo}`;
    const entry = counts.get(key) ?? { editing, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  const list = sortedCopy([...counts.values()], (first, second) => second.count - first.count);
  if ((data.board.modo === "cortes" || source.cortado) && !counts.has("cortes"))
    list.unshift({ editing: { modo: "cortes" }, count: 0 }); // the sheet is the cut raw video
  return list;
}

/** The builder lines of a video: its steps, or its recipe's pieces. */
export function itemsOfVideo(data: ScaleData, video: ListedVideo): DraftItem[] {
  if (video.pasos)
    return video.pasos.map((step) => normalizeItem(step, data.board.id)).filter((item): item is DraftItem => !!item);
  if (video.job && video.receta.length) return video.receta.map((id) => ({ id }));
  return piecesOf(data.board, video).map((piece) => ({ id: piece.id }));
}

/** One video of an «Otro estilo» batch. */
export interface StyleBatchEntry {
  piezas: string[];
  nombre: string;
}

/**
 * The videos «Otro estilo» asks for a sheet: each distinct combination already there, or (with no videos yet) one per
 * hook: the hook, the body and offer, and the first closing.
 *
 * @returns the batch and whether it was built from the hooks.
 */
export function otherStyleBatch(
  data: ScaleData,
  source: SheetSource,
): { batch: StyleBatchEntry[]; fromHooks: boolean } {
  const videos: ListedVideo[] = [
    ...data.board.videos.filter((video) => video.fuente === source.id),
    ...listedJobs(data).filter((video) => video.fuente === source.id && !video.pasos),
  ].filter((video) => !piecesOf(data.board, video).some((piece) => piece.winner || piece.falta));
  const seen = new Set<string>();
  const batch: StyleBatchEntry[] = [];
  for (const video of videos) {
    const ids = pieceIdsOf(data.board, video);
    const key = ids.join(",");
    if (!ids.length || seen.has(key)) continue;
    seen.add(key);
    batch.push({ piezas: ids, nombre: video.nombre || data.reloop[video.code]?.title || video.code });
  }
  if (batch.length) return { batch, fromHooks: false };
  const ready = source.partes.filter((part) => !part.falta);
  const middle = ready.filter((part) => part.tipo === "cuerpo" || part.tipo === "oferta").map((part) => part.id);
  const closing = ready.find((part) => part.tipo === "cta");
  for (const hook of ready.filter((part) => part.tipo === "hook"))
    batch.push({
      piezas: [hook.id, ...middle, ...(closing ? [closing.id] : [])],
      nombre: `Gancho ${hook.id.replace(/^H/, "")}`,
    });
  return { batch, fromHooks: true };
}

// ---------------------------------------------------------------- texts for Claude

/** What «Claude atento» is doing, as the page reads it. */
export interface AttentiveNow {
  on: boolean;
  listening: boolean;
  working: boolean;
  progress: { task?: string; steps?: string[]; finishedAt?: number | null } | null;
}

/** What a request waiting for Claude needs, when nobody is taking it on the computer. */
export function textForClaudeChat(job: KitJob): string {
  if (job.withoutHelper)
    return 'El render automático que hace los videos solo está apagado. Tocá "Copiar para Claude" y pegalo en un chat de Claude: lo hace y, si querés, deja el render automático prendido. Cuando esté, esta tarjeta dice "Revisar".';
  return `Esta la arma Claude${job.aMano?.length ? ` (tiene ${job.aMano.join(", ")})` : ""}: tocá "Copiar para Claude" y pegalo en un chat de Claude. Cuando esté, esta tarjeta dice "Revisar".`;
}

/** What a request waiting for Claude says, with Claude atento listening or not. */
export function textForClaude(job: KitJob, attentive: AttentiveNow): string {
  const progress = attentive.progress;
  if (attentive.working && progress && !progress.finishedAt && progress.task && progress.task === job.nombre)
    return `Claude lo está armando en tu compu: ${(progress.steps ?? []).slice(-1)[0] || "arrancando"}. Cuando esté, esta tarjeta dice "Revisar".`;
  if (attentive.on && (attentive.listening || attentive.working))
    return 'Claude atento lo toma solo y lo arma en tu compu. Cuando esté, esta tarjeta dice "Revisar".';
  return textForClaudeChat(job);
}

/** «Copiar para Claude» of a queued request. */
export const copyTextForJob = (boardId: string, job: KitJob): string =>
  `Hacé este pedido de Contenido a escala (tablero "${boardId}", pedido ${job.id})` +
  `${job.withoutHelper ? ". El render automático que lo hace solo está apagado" : ""}.\n` +
  (job.texto || job.piezas.join(" + "));

/** What a request's detail says about how it is going. */
export function jobMessage(job: KitJob, attentive: AttentiveNow): string {
  if (job.estado === "error") return `No salió: ${job.error || "no se pudo renderizar"}.`;
  if (job.estado === "aclaude") return textForClaude(job, attentive);
  if (!job.vid)
    return job.estado === "pendiente"
      ? "En cola. Claude lo arma en cuanto pueda y lo deja en Reloop: cuando esté, esta tarjeta dice «Revisar»."
      : "Claude lo está renderizando. Cuando termine, esta tarjeta dice «Revisar».";
  return "";
}

/**
 * The request of a new project for Claude («Copiar para Claude» while it has no sheet).
 *
 * @param board the project.
 * @param folderName its library folder's name.
 * @param styles the styles.
 * @param origin Reloop's address, for the raw videos' links.
 * @returns the text.
 */
export function projectRequestText(
  board: Board,
  folderName: string,
  styles: readonly VideoStyle[],
  origin: string,
): string {
  const request = board.pedido ?? {};
  const script = request.guion;
  return [
    `Armá el proyecto de Contenido a escala "${board.nombre}" (tablero ${board.id}).`,
    request.crudos?.length ? `Crudos en Reloop: ${request.crudos.map((vid) => `${origin}/v/${vid}`).join(" · ")}` : "",
    request.ruta ? `Crudos en la compu: ${request.ruta}` : "",
    request.desde === "carpeta" ? `Los crudos son los videos de la carpeta "${folderName}" de la biblioteca.` : "",
    board.modo === "cortes"
      ? "Cómo: CRUDO CORTADO. Quedate con la mejor toma de cada parte del guion (cada gancho, cada cuerpo, cada oferta y cada cierre) y dejalas en el orden del guion. Solo cortes: sin zoom, subtítulos, música ni retoques. NO armes videos por gancho: las variantes las arma la persona en el armador."
      : board.modo === "estilo"
        ? `Cómo: editado con la skill ${board.estilo} ("${styleName(board.estilo, styles)}").`
        : "Todavía no eligió cómo: preguntale si va crudo cortado o editado con un estilo.",
    script
      ? `Guion "${script.titulo ?? ""}":\n${(script.lineas ?? []).join("\n")}${script.ganchos?.length ? `\nGanchos extra:\n${script.ganchos.join("\n")}` : ""}`
      : "",
    board.modo === "cortes"
      ? 'Armá la ficha con esas piezas (H1, H2…, C1…, CTA1…), subí a Reloop un solo video con todos los cortes en orden (va en la ficha como "cortado") y subí el tablero. Aparece solo en Contenido a escala.'
      : "Separá cada crudo en piezas (ganchos, cuerpo y cierre), subí la ficha al tablero y hacé un video por gancho con ese estilo. Los videos aparecen solos en Contenido a escala.",
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- the projects zone

/** The groups of the projects zone (a project is dragged from one to another). */
export const PROJECT_GROUPS = [
  { id: "tus", name: "Tus videos" },
  { id: "clientes", name: "Clientes" },
] as const;

/** A group of the projects zone. */
export type ProjectGroupId = (typeof PROJECT_GROUPS)[number]["id"];

/** The group a project shows in (an unknown one goes to «Tus videos»). */
export const projectGroupOf = (project: Pick<ProjectSummary, "grupo">): ProjectGroupId =>
  PROJECT_GROUPS.find((group) => group.id === project.grupo)?.id ?? "tus";

/** A project with no sheet that still waits for Claude. */
export const isWaitingForClaude = (project: ProjectSummary): boolean =>
  !project.fuentes && !!project.pedido && project.pedido !== "listo";

/**
 * Which project opens: the one in the address, the one opened last, or the first visible one.
 *
 * @returns its id, or `null` without projects.
 */
export function chooseProject(
  projects: readonly ProjectSummary[],
  fromAddress: string | undefined,
  last: string,
): string | null {
  if (fromAddress && projects.some((project) => project.id === fromAddress)) return fromAddress;
  if (projects.some((project) => project.id === last)) return last;
  return (projects.find((project) => !project.oculto) ?? projects[0])?.id ?? null;
}

// ---------------------------------------------------------------- the preview

/** One stretch the preview plays: a span of a Reloop video, or a slate for what cannot be seen. */
export interface PreviewClip {
  /** `nuevo`: a new scene; `falta`: not recorded or not edited; `sinvista`: no edited version. */
  slate?: "nuevo" | "falta" | "sinvista";
  vid?: string;
  /** Seconds in the video (for a slate, 0 and its duration). */
  start: number;
  end: number;
  /** The builder lines it covers, with their span. */
  parts: { index: number; start: number; end: number }[];
  piece?: Piece;
}

/** The edited version the variant plays from: the one of its first piece that belongs to one, or the base. */
export function versionOf(data: ScaleData, source: SheetSource, items: readonly DraftItem[]): string {
  const withVersion = items
    .filter((item) => isOwn(item, data.board.id))
    .map((item) => partOf(source, item.id))
    .find((part) => part?.ver);
  return withVersion?.ver ?? source.base ?? "A";
}

/** Where a piece of another board plays, when that board has edited versions. */
export function importedSpan(source: SheetSource, part: SheetPart): { vid: string; start: number; end: number } | null {
  if (!source.versiones || !part.play || !Object.keys(part.play).length) return null;
  const version =
    part.ver && part.play[part.ver]
      ? part.ver
      : source.base && part.play[source.base]
        ? source.base
        : (Object.keys(part.play)[0] as string);
  const span = part.play[version];
  const edited = source.versiones[version];
  return span && edited?.vid ? { vid: edited.vid, start: span[0], end: span[1] } : null;
}

/**
 * The preview's stretches for some builder lines: consecutive pieces of the same video play without a cut.
 *
 * @param firstIndex the builder index of `items[0]`.
 * @returns the clips.
 */
export function clipsOf(
  data: ScaleData,
  source: SheetSource,
  items: readonly DraftItem[],
  version: string,
  firstIndex = 0,
): PreviewClip[] {
  const out: PreviewClip[] = [];
  items.forEach((item, offset) => {
    const piece = pieceOfItem(data, source, item);
    const index = firstIndex + offset;
    if (!piece) return;
    const slate = (kind: NonNullable<PreviewClip["slate"]>, seconds: number) =>
      out.push({ slate: kind, start: 0, end: seconds, parts: [{ index, start: 0, end: seconds }], piece });
    if (piece.isNew) {
      if ((Number(piece.d) || 0) >= 0.05) slate("nuevo", Number(piece.d));
      return;
    }
    if (piece.falta || piece.loading) return slate("falta", piece.d || 3);
    let span: { vid: string; start: number; end: number } | null = null;
    if (piece.imported) span = piece.imported.source ? importedSpan(piece.imported.source, piece) : null;
    else if (source.versiones && piece.play) {
      const chosen = piece.play[version] ? version : Object.keys(piece.play)[0];
      const edited = chosen ? source.versiones[chosen] : undefined;
      const range = chosen ? piece.play[chosen] : undefined;
      if (edited && range) span = { vid: edited.vid, start: range[0], end: range[1] };
    }
    if (!span) return slate("sinvista", piece.d || 3);
    const last = out[out.length - 1];
    if (last && !last.slate && last.vid === span.vid && Math.abs(last.end - span.start) < 0.06) {
      last.end = span.end;
      last.parts.push({ index, start: span.start, end: span.end });
    } else
      out.push({
        vid: span.vid,
        start: span.start,
        end: span.end,
        parts: [{ index, start: span.start, end: span.end }],
      });
  });
  return out;
}
