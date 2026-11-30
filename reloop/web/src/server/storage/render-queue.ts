/**
 * Contenido a escala · «Renderizar con Claude»: the queue of variants assembled on each board
 * (`scale/render-queues/<board>.json` = `{trabajos: [...]}`), and whether the automatic render (`scale.py helper`) is on.
 *
 * estado: pendiente (just sent) → renderizando (Claude took it) → revisar (already in Reloop: vid) · or error.
 * «aclaude» = Espera a Claude: the variant has notes, new scenes or pieces from other content, or the automatic helper
 * cannot do that board. No automatic helper takes it (they only look at «pendiente»): Claude does it with scale.py.
 */
import type { Bindings } from "../env.ts";

export const SCALE_BOARDS = "scale/boards/";
export const SCALE_QUEUES = "scale/render-queues/";
const SCALE_HELPER_KEY = "scale/helper.json";
/** The helper reports every 15 s that it is on; past this, it is off. */
const SCALE_HELPER_ALIVE_MS = 45e3;

/** One step of a «a mano» variant: a piece of this board, a piece of another content, or a new scene. */
export interface ManualStep {
  id?: string;
  de?: string;
  f?: string;
  deNombre?: string;
  tipo?: unknown;
  texto?: string;
  d?: number;
  donde?: string;
  clic?: boolean;
  organico?: boolean;
  nuevo?: boolean;
  musica?: boolean;
  sfx?: boolean;
  nota?: string;
}

/** The Claude chat doing a job («Ir al chat»). */
export interface ChatLink {
  link?: string;
  nombre?: string;
}

/** A job of the render queue. */
export interface RenderJob {
  id: string;
  fuente: string;
  piezas: string[];
  codigo?: string;
  nombre: string;
  texto: string;
  dur: number;
  pasos?: ManualStep[];
  aMano?: string[];
  estilo?: string;
  estado: "pendiente" | "renderizando" | "aclaude" | "revisar" | "error";
  creado: string;
  por: string;
  tomado?: string;
  motor?: string;
  chat?: ChatLink;
  vid?: string;
  listo?: string;
  error?: string;
}

/** A board's render queue. */
export interface RenderQueue {
  trabajos: RenderJob[];
}

/** Whether the automatic render reported recently that it is on. */
export async function scaleHelperAlive(env: Bindings): Promise<boolean> {
  const stored = await env.VIDEOS.get(SCALE_HELPER_KEY);
  const helper = stored ? await stored.json<{ aliveAt?: number }>().catch(() => null) : null;
  return !!(helper?.aliveAt && Date.now() - helper.aliveAt < SCALE_HELPER_ALIVE_MS);
}

/** The helper says it is on (or that it went off). */
export async function setScaleHelperAlive(env: Bindings, alive: boolean): Promise<void> {
  if (alive)
    await env.VIDEOS.put(SCALE_HELPER_KEY, JSON.stringify({ aliveAt: Date.now() }), {
      httpMetadata: { contentType: "application/json" },
    });
  else await env.VIDEOS.delete(SCALE_HELPER_KEY);
}

/** What «Claude atento» opens Claude for: «aclaude», or a plain «pendiente» while the automatic render is off. */
export const needsClaude = (helperAlive: boolean) => (job: RenderJob) =>
  job.estado === "aclaude" || (job.estado === "pendiente" && !helperAlive);
