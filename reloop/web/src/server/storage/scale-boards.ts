/**
 * Variantes de video: one board per project in `scale/boards/<id>.json` (Claude uploads it with `scale.py`).
 *
 * 21-11 · Projects from the page add: grupo (tiendas | tus | clientes), oculto, creado, modo (cortes | estilo), estilo
 * (the skill) and pedido = what Claude has to build: {estado: subiendo → esperando → aclaude → listo, crudos: [vid],
 * ruta, guion, desde, creado}. While there are no sheets (fuentes) the page shows the request.
 */
import { JOB_NAME_LENGTH } from "../../comun/scale-labels.ts";
import type { Bindings } from "../env.ts";
import { isPlainObject } from "../http.ts";
import { oneLine, withinLimit } from "./document-text.ts";
import { isVideoId } from "./video-meta.ts";

/** A piece of a sheet: a take of a hook, a body line, an offer or a closing. */
export interface SheetPart {
  id: string;
  texto?: string;
  d?: number;
  t?: [number, number];
  tipo?: unknown;
  falta?: boolean;
  grabada?: boolean;
  donde?: string;
  clic?: boolean;
  organico?: boolean;
  [field: string]: unknown;
}

/** A sheet of a board (one raw video): its pieces and, with «armador», the versions to assemble. */
export interface SheetSource {
  id: string;
  perfume?: string;
  versiones?: unknown;
  partes: SheetPart[];
  [field: string]: unknown;
}

/** Where a project can be made from. */
export const PROJECT_ORIGINS = ["guiones", "escala", "biblioteca", "carpeta"] as const;
export type ProjectOrigin = (typeof PROJECT_ORIGINS)[number];
/** True for a place a project can be made from. */
export const isProjectOrigin = (origin: unknown): origin is ProjectOrigin =>
  PROJECT_ORIGINS.some((each) => each === origin);

/** What Claude has to build for a project made from the page. */
export interface ProjectRequest {
  estado: "subiendo" | "esperando" | "aclaude" | "listo";
  creado: string;
  crudos?: string[];
  ruta?: string;
  guion?: ScaleScript | null;
  /** Where the project was made from. */
  desde?: ProjectOrigin;
  pedido?: string;
}

/** The script that comes from Guiones: title, the lines (main hook first) and the extra hooks. */
export interface ScaleScript {
  id: string;
  titulo: string;
  lineas: string[];
  ganchos: string[];
}

/** A board. What Claude adds that the server does not read is kept as it came. */
export interface Board {
  id: string;
  nombre: string;
  campana?: string;
  fuentes?: SheetSource[];
  videos?: { code?: string; [field: string]: unknown }[];
  grupo?: string | null;
  oculto?: boolean;
  carpeta?: string | null;
  crudosCarpeta?: string;
  creado?: string;
  modo?: "cortes" | "estilo" | null;
  estilo?: string | null;
  pedido?: ProjectRequest;
  [field: string]: unknown;
}

/** The groups the page shows the projects in. */
export const SCALE_GROUPS = ["tiendas", "tus", "clientes"];
/** True for a board id. */
export const isBoardId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{2,40}$/.test(id);

/** A project's slug for its id: without accents, lowercase, dashes, up to 28 characters. */
export const projectSlug = (title: unknown) =>
  String(title || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28)
    .replace(/-+$/, "") || "proyecto";

/** A text without tags, on one line. */
const plainText = (value: unknown): string => oneLine(String(value ?? "").replace(/<[^>]+>/g, ""));

/** The script coming from Guiones, cleaned, or null when it has nothing. A 400 for a text over its limit. */
export function cleanScaleScript(script: unknown): ScaleScript | null {
  if (!isPlainObject(script)) return null;
  const texts = (list: unknown, name: string) =>
    (Array.isArray(list) ? list : []).map((text, index) =>
      withinLimit(plainText(text), 400, `${name} ${index + 1} del guion`),
    );
  const lines = texts(script.lineas, "La línea").filter(Boolean).slice(0, 60);
  const hooks = texts(script.ganchos, "El gancho").filter(Boolean).slice(0, 6);
  return lines.length || hooks.length
    ? {
        id: plainText(script.id).slice(0, 60),
        titulo: withinLimit(plainText(script.titulo), 120, "El título del guion"),
        lineas: lines,
        ganchos: hooks,
      }
    : null;
}

/** Only the raw videos that exist in Reloop (up to 12). */
export async function existingRawVideos(env: Bindings, candidates: unknown): Promise<string[]> {
  const vids = [...new Set((Array.isArray(candidates) ? candidates : []).filter(isVideoId))].slice(0, 12);
  return (await Promise.all(vids.map(async (vid) => ((await env.VIDEOS.head(`v/${vid}`)) ? vid : null)))).filter(
    (vid): vid is string => !!vid,
  );
}

/** The name given to a combination. A 400 when it is over its limit. */
export const combinationName = (name: unknown): string =>
  withinLimit(oneLine(String(name ?? "")), JOB_NAME_LENGTH, "El nombre de la variante");

/** The Claude chat doing a job («Ir al chat»): a `claude://` or claude.ai link and its name. A 400 for one over its limit. */
export function cleanChatLink(chat: unknown): { link?: string; nombre?: string } | null {
  if (!isPlainObject(chat)) return null;
  const link = withinLimit(String(chat.link || "").trim(), 300, "El link del chat");
  const name = withinLimit(oneLine(String(chat.nombre || "")), 80, "El nombre del chat");
  if (/^(claude:\/\/|https:\/\/claude\.ai\/)[\w\-./:?=&%#]+$/.test(link))
    return { link, ...(name ? { nombre: name } : {}) };
  return name ? { nombre: name } : null;
}
