/**
 * Variantes de video in Reloop's API (`server/routes/scale.ts`): the projects (`GET /api/scale`), each board (`GET
 * /api/scale/<id>`: the sheets of pieces, the videos and, for a new project, its request for Claude), its
 * «Generar con Claude» queue (`GET /api/scale/<id>/render`), whether the automatic render is on (`GET
 * /api/scale-helper`) and the styles («Editado · …», `GET /api/styles`). Instants are UTC ISO strings.
 */
import { queryOptions } from "@tanstack/react-query";
import type { RenderSent } from "../../../server/routes/scale.ts";
import type { ApiClient } from "../api-client.ts";

/** The kinds of piece of a sheet; `nuevo` is a scene that is not in the raw video (Claude makes it). */
export type PieceType = "hook" | "cuerpo" | "oferta" | "cta" | "ext" | "rmk" | "pausa" | "nuevo";

/** One piece of a sheet: what is said, where it is in the raw video and in each edited version. */
export interface SheetPart {
  id: string;
  tipo: PieceType;
  texto: string;
  /** Seconds in the raw video. */
  t?: [number, number] | null;
  /** Duration in seconds. */
  d?: number;
  nota?: string;
  /** Planned and not recorded yet (`grabada`: recorded, not edited yet). */
  falta?: boolean;
  grabada?: boolean;
  /** Its place in the raw video (two pieces with consecutive `n` join without a new cut). */
  n?: number;
  /** Where it plays in each edited version: `{A: [start, end]}`. */
  play?: Record<string, [number, number]>;
  /** The version it belongs to (a hook or a closing of one version). */
  ver?: string;
  donde?: string;
  /** The closing says «hacé clic» (an ad) or «comentá» / «seguime» (a reel). */
  clic?: boolean;
  organico?: boolean;
  /** The order rules the builder checks. */
  junto?: string;
  req?: string[];
  paso?: number;
  promete?: string;
  aviso?: string;
}

/** One raw video (or a set of edited versions) split into pieces. */
export interface SheetSource {
  id: string;
  nombre?: string;
  perfume?: string;
  archivo: string;
  que?: string;
  dur: number;
  mini?: string;
  partes: SheetPart[];
  /** The version the pieces' times come from. */
  base?: string;
  /** The edited versions in Reloop: with them the sheet has a variant builder. */
  versiones?: Record<string, { vid: string; dur?: number }>;
  /** The Reloop video with every cut in order («Ver el crudo cortado»). */
  cortado?: string;
}

/** A group of videos of a board (a tab). */
export interface BoardGroup {
  id: string;
  nombre: string;
  largo: string;
  como?: string;
  donde?: string;
  color?: string;
}

/** A step of a variant with notes, new scenes or pieces of other content, as the queue stores it. */
export interface RenderStep {
  id?: string;
  nota?: string;
  nuevo?: boolean;
  d?: number;
  texto?: string;
  musica?: boolean;
  sfx?: boolean;
  /** Another board's piece: its board, sheet and what it says. */
  de?: string;
  f?: string;
  deNombre?: string;
  /** Copied as it was from the other board's piece (the server does not check it): read it with isPieceType. */
  tipo?: unknown;
  donde?: string;
  clic?: boolean;
  organico?: boolean;
}

/** A video planned on the board: a recipe of pieces of one sheet. */
export interface BoardVideo {
  code: string;
  nombre?: string;
  fuente: string;
  grupo: string;
  /** Piece ids; `CUERPO` is every body and offer piece, `GANADOR` the hook chosen later with the data. */
  receta: string[];
  pasos?: RenderStep[];
  campana?: string;
  nota?: string;
  combo?: boolean;
  /** The Reloop video it already is. */
  vid?: string;
  /** How it was made: `cortes` or a style. */
  estilo?: string;
}

/** A new project's request for Claude, while it has no sheet yet. */
export interface ProjectRequest {
  estado?: "subiendo" | "esperando" | "aclaude" | "listo";
  crudos?: string[];
  ruta?: string;
  desde?: "guiones" | "escala" | "biblioteca" | "carpeta";
  guion?: { id?: string; titulo?: string; lineas?: string[]; ganchos?: string[] } | null;
}

/** How Claude works a project: only cuts, or edited with a style. */
export type ProjectMode = "cortes" | "estilo";

/** `GET /api/scale/<id>`: one board. */
export interface Board {
  id: string;
  nombre: string;
  campana?: string;
  creadora?: string;
  quien?: string;
  resumen?: string;
  carpeta?: string | null;
  crudosCarpeta?: string | null;
  grupo?: string | null;
  oculto?: boolean;
  modo?: ProjectMode | null;
  estilo?: string | null;
  /** The sheets have a variant builder and a «Generar con Claude» queue. */
  armador?: boolean;
  grupos: BoardGroup[];
  fuentes: SheetSource[];
  videos: BoardVideo[];
  pedido?: ProjectRequest | null;
}

/** One row of `GET /api/scale`. `pedido` is only the request's state. */
export interface ProjectSummary {
  id: string;
  nombre: string;
  campana?: string | undefined;
  total?: number;
  grupo?: string | null;
  oculto?: boolean;
  carpeta?: string | null;
  creado?: string | null;
  modo?: ProjectMode | null;
  estilo?: string | null;
  pedido?: ProjectRequest["estado"] | null;
  fuentes?: number;
}

/** The states of a render request in the queue. `aclaude` is «Espera a Claude». */
export type RenderJobState = "pendiente" | "renderizando" | "aclaude" | "revisar" | "error";

/** One request of the «Generar con Claude» queue. */
export interface RenderJob {
  id: string;
  fuente: string;
  piezas: string[];
  /** The board video it makes («Generar todos»). */
  codigo?: string;
  nombre: string;
  texto?: string;
  dur?: number;
  pasos?: RenderStep[];
  /** Why Claude makes it by hand (notes, new scenes, other content, a style). */
  aMano?: string[];
  /** `""` crudo cortado, a skill, or missing (as always). */
  estilo?: string;
  estado: RenderJobState;
  creado: string;
  tomado?: string;
  motor?: string;
  /** The Reloop video it became. */
  vid?: string;
  error?: string;
  /** The Claude chat doing it. */
  chat?: { link?: string; nombre?: string } | null;
}

/** `GET /api/scale/<id>/render`. */
export interface RenderQueue {
  trabajos: RenderJob[];
  queueVersion: string | null;
}

/** `POST /api/scale/<id>/render` with one variant. */
export interface RenderOneAnswer {
  trabajo: RenderJob;
}

/** `POST /api/scale/<id>/render` with a batch. */
export interface RenderBatchAnswer {
  trabajos: RenderJob[];
  creados: number;
  omitidos: { codigo: string | null; nombre: string; motivo: string }[];
  lleno?: string;
}

/** A style for «Editado · …»: the skill (`v`) and its short name. */
export interface VideoStyle {
  v: string;
  n: string;
}

/** `PATCH /api/scale/<id>`: what the project became. */
export interface ProjectUpdateAnswer {
  ok: boolean;
  tablero: Pick<Board, "id" | "nombre" | "grupo" | "oculto" | "modo" | "estilo"> & { pedido: ProjectRequest | null };
}

/** The query keys of Variantes de video. */
export const SCALE_KEYS = {
  projects: ["scale", "projects"],
  board: (id: string) => ["scale", "board", id] as const,
  jobs: (id: string) => ["scale", "jobs", id] as const,
  helper: (board: string | null) => ["scale", "helper", board] as const,
  styles: ["scale", "styles"],
} as const;

/** How often the queue is asked while something is waiting for Claude (like the old page). */
export const JOBS_POLL_MS = 8000;
/** How often a new project waiting for Claude checks whether its sheet arrived. */
export const REQUEST_POLL_MS = 15000;
/** How often the videos' states in Reloop are read again (the review happens in another tab). */
export const VIDEOS_POLL_MS = 60000;

/**
 * The projects.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function projectsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: SCALE_KEYS.projects,
    queryFn: (): Promise<ProjectSummary[]> => api.call(api.rpc.api.scale.$get()),
  });
}

/**
 * A board as Reloop keeps it. The server gives the document as Claude uploaded it (`scale.py`, `PUT /api/scale/<id>`)
 * without checking its sheets and videos (its type only knows the fields the server itself reads), so here it is
 * read as the {@link Board} that `scale.py` writes.
 *
 * @param api the app's client.
 * @param id the board.
 * @returns the board.
 */
async function boardOf(api: ApiClient, id: string): Promise<Partial<Board> & Pick<Board, "id" | "nombre">> {
  const stored = await api.call(api.rpc.api.scale[":board"].$get({ param: { board: id } }));
  return stored as unknown as Partial<Board> & Pick<Board, "id" | "nombre">;
}

/**
 * One board, with the lists it may lack filled in. While it waits for Claude (no sheet yet) it is read again every
 * {@link REQUEST_POLL_MS}, so the sheet shows up on its own.
 *
 * @param api the app's client.
 * @param id the board.
 * @returns the query options.
 */
export function boardQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: SCALE_KEYS.board(id),
    queryFn: async (): Promise<Board> => {
      const board = await boardOf(api, id);
      return { ...board, grupos: board.grupos ?? [], fuentes: board.fuentes ?? [], videos: board.videos ?? [] };
    },
    refetchInterval: (query) => (query.state.data && !query.state.data.fuentes.length ? REQUEST_POLL_MS : false),
  });
}

/**
 * The «Generar con Claude» queue of a board, asked every {@link JOBS_POLL_MS} while `active` says something is
 * still on its way.
 *
 * @param api the app's client.
 * @param id the board.
 * @param active whether there is still a request in progress.
 * @returns the query options.
 */
export function jobsQuery(api: ApiClient, id: string, active: (jobs: RenderJob[]) => boolean) {
  return queryOptions({
    queryKey: SCALE_KEYS.jobs(id),
    queryFn: (): Promise<RenderQueue> => api.call(api.rpc.api.scale[":board"].render.$get({ param: { board: id } })),
    refetchInterval: (query) => (query.state.data && active(query.state.data.trabajos) ? JOBS_POLL_MS : false),
  });
}

/**
 * Whether the automatic render (`scale.py helper`) is on: without it, a plain request waits for Claude too.
 *
 * @param api the app's client.
 * @param board when a delivery is missing, check whether another device changed this queue.
 * @returns the query options.
 */
export function helperQuery(api: ApiClient, board: string | null) {
  return queryOptions({
    queryKey: SCALE_KEYS.helper(board),
    queryFn: () => api.call(api.rpc.api["scale-helper"].$get({ query: board ? { board } : {} })),
    refetchInterval: JOBS_POLL_MS,
  });
}

/**
 * The styles for «Editado · …» (the video skills). They change only when a skill is added: read once.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function stylesQuery(api: ApiClient) {
  return queryOptions({
    queryKey: SCALE_KEYS.styles,
    queryFn: async (): Promise<VideoStyle[]> => (await api.call(api.rpc.api.styles.$get())).styles,
    staleTime: Infinity,
  });
}

/**
 * «Generar con Claude» with one variant (`POST /api/scale/<id>/render`): the job queued, or the one already there.
 *
 * @param api the app's client.
 * @param boardId the board.
 * @param sent the variant.
 * @returns the job.
 * @throws when Reloop answers without a job (it always gives one for a single variant).
 */
export async function renderOne(
  api: ApiClient,
  boardId: string,
  sent: Omit<RenderSent, "lote">,
): Promise<RenderOneAnswer> {
  const answer = await api.call(api.rpc.api.scale[":board"].render.$post({ param: { board: boardId }, json: sent }));
  if (!("trabajo" in answer) || !answer.trabajo)
    throw new Error(`scale:renderOne Reloop no devolvió el pedido del tablero ${boardId}`);
  return { trabajo: answer.trabajo };
}

/**
 * «Generar todos» (`POST /api/scale/<id>/render` with a batch): what was queued and what was skipped.
 *
 * @param api the app's client.
 * @param boardId the board.
 * @param sent the batch.
 * @returns the jobs, how many were created and why the rest were skipped.
 * @throws when Reloop answers as for a single variant.
 */
export async function renderBatch(
  api: ApiClient,
  boardId: string,
  sent: RenderSent & { lote: NonNullable<RenderSent["lote"]> },
): Promise<RenderBatchAnswer> {
  const answer = await api.call(api.rpc.api.scale[":board"].render.$post({ param: { board: boardId }, json: sent }));
  if (!("trabajos" in answer))
    throw new Error(`scale:renderBatch Reloop respondió un solo pedido al lote del tablero ${boardId}`);
  return answer;
}
