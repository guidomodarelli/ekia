/**
 * What Felia Lite reads from the API, one `queryOptions` per resource, and the shapes Felia answers with (only the
 * fields Lite uses). They are Lite's own for now: the library and the video page may read the same routes; unify them
 * in `api/queries/` once those pages are migrated.
 */
import { queryOptions } from "@tanstack/solid-query";
import type { ApiClient } from "../../api/api-client.ts";
import type { AttentiveResponse } from "../../../comun/attentive-status.ts";
import { ATTENTIVE_POLL_MS } from "../../../attentive-dock/store.ts";
import { busyVideoIds } from "../../../comun/attentive-status.ts";
import { DEFAULT_SKILLS, LIST_STALE_MS } from "./lite-constants.ts";

/** A row of `GET /api/videos`. */
export interface LiteVideo {
  vid: string;
  title?: string | null;
  status?: string | null;
  created?: string | null;
  duration?: number | null;
  comments?: number;
  size?: number;
  pinnedAt?: string | null;
}

/** A drawn shape, in coordinates from 0 to 1 over the video frame (the same as on the computer). */
export interface Shape {
  tool: "rect" | "ellipse" | "pen" | "arrow" | "text";
  color?: string;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  pts?: [number, number][];
  text?: string;
}

/** A comment of a video. */
export interface VideoComment {
  id: string;
  name: string;
  text?: string;
  t: number;
  out?: number | null;
  color?: string;
  verdict?: "bien" | "mal" | null;
  draw?: Shape[];
  pin?: { x: number; y: number } | null;
  resolved?: boolean;
  replies?: unknown[];
}

/** `GET /api/meta/<vid>`. */
export interface VideoMeta {
  vid: string;
  title?: string | null;
  status?: string | null;
  skill?: string | null;
  duration?: number | null;
  fps?: number | null;
  type?: string | null;
  cam?: boolean | null;
  camSize?: "S" | "M" | "L" | null;
  w?: number | null;
  h?: number | null;
  created?: string | null;
  author?: string | null;
  comments?: VideoComment[];
}

/** A row of `GET /api/pre` → `guiones`. */
export interface ScriptSummary {
  id: string;
  titulo?: string;
  estado?: "por grabar" | "grabado";
  palabras?: number;
  ganchos?: number;
  /** When Claude wrote it, in seconds since 1970. */
  creado?: number;
}

/** `GET /api/pre`. */
export interface ScriptsAnswer {
  guiones?: ScriptSummary[];
  ritmo?: { valor?: number } | null;
  ritmoPorDefecto?: number;
}

/** `GET /api/pre/guiones/<id>`. */
export interface Script {
  id: string;
  titulo?: string;
  estado?: "por grabar" | "grabado";
  ganchos?: { dice?: string }[];
  elegido?: number;
  variantes?: { dice?: string }[];
  partes?: { texto?: string }[];
  cierre?: string;
  editado?: number;
}

/** A skill to choose in the reel. */
export interface SkillOption {
  value: string;
  name: string;
}

export const liteKeys = {
  videos: ["lite", "videos"] as const,
  meta: (vid: string) => ["lite", "meta", vid] as const,
  scripts: ["lite", "scripts"] as const,
  script: (id: string) => ["lite", "script", id] as const,
  skills: ["lite", "skills"] as const,
  attentive: ["lite", "attentive"] as const,
};

/** The library's videos. Coming back to the list after a minute asks again (as the old page did). */
export function videosQuery(api: ApiClient) {
  return queryOptions({
    queryKey: liteKeys.videos,
    queryFn: () => api.get<LiteVideo[]>("/api/videos"),
    staleTime: LIST_STALE_MS,
  });
}

/** One video with its comments. */
export function videoMetaQuery(api: ApiClient, vid: string) {
  return queryOptions({ queryKey: liteKeys.meta(vid), queryFn: () => api.get<VideoMeta>(`/api/meta/${vid}`) });
}

/** The scripts of the Guiones page and the person's speaking rate. */
export function scriptsQuery(api: ApiClient) {
  return queryOptions({ queryKey: liteKeys.scripts, queryFn: () => api.get<ScriptsAnswer>("/api/pre") });
}

/** One script. */
export function scriptQuery(api: ApiClient, id: string) {
  return queryOptions({ queryKey: liteKeys.script(id), queryFn: () => api.get<Script>(`/api/pre/guiones/${id}`) });
}

/**
 * The skills to choose in the reel: the person's own list from `/api/skills` (only on the computer's Felia). When Felia
 * does not have that route, the kit's skills are a deliberate fallback (the old page did the same).
 */
export function skillsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: liteKeys.skills,
    queryFn: async (): Promise<SkillOption[]> => {
      try {
        const answer = await api.get<{ skills?: { v: string; n: string }[] }>("/api/skills");
        if (!Array.isArray(answer?.skills)) return [...DEFAULT_SKILLS];
        return answer.skills.map((skill) => ({ value: skill.v, name: skill.n }));
      } catch (skillsError) {
        console.warn("lite:skillsQuery no pudo leer /api/skills; quedan las skills del kit", skillsError);
        return [...DEFAULT_SKILLS];
      }
    },
    staleTime: Infinity,
  });
}

/**
 * «Claude atento» (`GET /api/atento`), to lock a video's status while Claude has it. It asks as often as the floating
 * button does: every 3 s while Claude has something, every 15 s otherwise.
 */
export function attentiveQuery(api: ApiClient) {
  return queryOptions({
    queryKey: liteKeys.attentive,
    queryFn: () => api.get<AttentiveResponse>("/api/atento"),
    refetchInterval: (query) => {
      const videos = query.state.data?.videos ?? {};
      const busy = !!query.state.data?.trabajando || busyVideoIds(query.state.data, Object.keys(videos)).length > 0;
      return busy ? ATTENTIVE_POLL_MS.ocupado : ATTENTIVE_POLL_MS.quieto;
    },
  });
}
