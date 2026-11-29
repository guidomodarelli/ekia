/**
 * Contenido a escala in Felia's API (`_worker.js`): the projects (`GET /api/escala`), each board (`GET
 * /api/escala/<id>`: the sheets of pieces, the videos and, for a new project, its request for Claude), its
 * «Renderizar con Claude» queue (`GET /api/escala/<id>/render`), whether the automatic render is on (`GET
 * /api/ayudante-escala`) and the styles («Editado · …», `GET /api/estilos`). Instants are UTC ISO strings.
 */
import { queryOptions } from "@tanstack/solid-query";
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
  /** The edited versions in Felia: with them the sheet has a variant builder. */
  versiones?: Record<string, { vid: string; dur?: number }>;
  /** The Felia video with every cut in order («Ver el crudo cortado»). */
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
  tipo?: PieceType;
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
  /** The Felia video it already is. */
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

/** `GET /api/escala/<id>`: one board. */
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
  /** The sheets have a variant builder and a «Renderizar con Claude» queue. */
  armador?: boolean;
  grupos: BoardGroup[];
  fuentes: SheetSource[];
  videos: BoardVideo[];
  pedido?: ProjectRequest | null;
}

/** One row of `GET /api/escala`. `pedido` is only the request's state. */
export interface ProjectSummary {
  id: string;
  nombre: string;
  campana?: string;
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

/** One request of the «Renderizar con Claude» queue. */
export interface RenderJob {
  id: string;
  fuente: string;
  piezas: string[];
  /** The board video it makes («Renderizar todos»). */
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
  /** The Felia video it became. */
  vid?: string;
  error?: string;
  /** The Claude chat doing it. */
  chat?: { link?: string; nombre?: string } | null;
}

/** `GET /api/escala/<id>/render`. */
export interface RenderQueue {
  trabajos: RenderJob[];
}

/** `POST /api/escala/<id>/render` with one variant. */
export interface RenderOneAnswer {
  trabajo: RenderJob;
}

/** `POST /api/escala/<id>/render` with a batch. */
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

/** `PATCH /api/escala/<id>`: what the project became. */
export interface ProjectUpdateAnswer {
  ok: boolean;
  tablero: Pick<Board, "id" | "nombre" | "grupo" | "oculto" | "modo" | "estilo"> & { pedido: ProjectRequest | null };
}

/** The query keys of Contenido a escala. */
export const SCALE_KEYS = {
  projects: ["scale", "projects"],
  board: (id: string) => ["scale", "board", id] as const,
  jobs: (id: string) => ["scale", "jobs", id] as const,
  helper: ["scale", "helper"],
  styles: ["scale", "styles"],
} as const;

/** How often the queue is asked while something is waiting for Claude (like the old page). */
export const JOBS_POLL_MS = 8000;
/** How often a new project waiting for Claude checks whether its sheet arrived. */
export const REQUEST_POLL_MS = 15000;
/** How often the videos' states in Felia are read again (the review happens in another tab). */
export const VIDEOS_POLL_MS = 60000;

/**
 * The projects.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function projectsQuery(api: ApiClient) {
  return queryOptions({ queryKey: SCALE_KEYS.projects, queryFn: () => api.get<ProjectSummary[]>("/api/escala") });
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
      const board = await api.get<Board>(`/api/escala/${encodeURIComponent(id)}`);
      return { ...board, grupos: board.grupos ?? [], fuentes: board.fuentes ?? [], videos: board.videos ?? [] };
    },
    refetchInterval: (query) => (query.state.data && !query.state.data.fuentes.length ? REQUEST_POLL_MS : false),
  });
}

/**
 * The «Renderizar con Claude» queue of a board, asked every {@link JOBS_POLL_MS} while `active` says something is
 * still on its way.
 *
 * @param api the app's client.
 * @param id the board.
 * @param active whether a request is waiting or a finished video is not in Felia's list yet.
 * @returns the query options.
 */
export function jobsQuery(api: ApiClient, id: string, active: (jobs: RenderJob[]) => boolean) {
  return queryOptions({
    queryKey: SCALE_KEYS.jobs(id),
    queryFn: async () => (await api.get<RenderQueue>(`/api/escala/${encodeURIComponent(id)}/render`)).trabajos ?? [],
    refetchInterval: (query) => (query.state.data && active(query.state.data) ? JOBS_POLL_MS : false),
  });
}

/**
 * Whether the automatic render (`scale.py helper`) is on: without it, a plain request waits for Claude too.
 *
 * @param api the app's client.
 * @returns the query options.
 */
export function helperQuery(api: ApiClient) {
  return queryOptions({
    queryKey: SCALE_KEYS.helper,
    queryFn: async () => !!(await api.get<{ vivo?: boolean }>("/api/ayudante-escala")).vivo,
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
    queryFn: async () => (await api.get<{ estilos?: VideoStyle[] }>("/api/estilos")).estilos ?? [],
    staleTime: Infinity,
  });
}
