/**
 * What Reloop Lite reads from the API, one `queryOptions` per resource, and the shapes Reloop answers with (only the
 * fields Lite uses). They are Lite's own for now: the library and the video page may read the same routes; unify them
 * in `api/queries/` once those pages are migrated. «Claude atento» is not here: Lite reads it from the floating
 * button's store (`useAttentiveResponse()`), like every page.
 */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../api/api-client.ts";
import { scriptOf, type RecordingPlan, type ShareResources } from "../../api/queries/scripts.ts";
import { DEFAULT_SKILLS, LIST_STALE_MS } from "./lite-constants.ts";

/** A row of `GET /api/videos`. */
export interface LiteVideo {
  vid: string;
  title?: string | null;
  status?: string | null;
  created?: string | null;
  /** Missing in a meta that never had one. */
  duration?: number | null | undefined;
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
  verdict?: "good" | "bad" | null;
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
  /** «S», «M» or «L» as the recorder saves it; the server keeps what it gets. */
  camSize?: string | null;
  w?: number | null;
  h?: number | null;
  created?: string | null;
  author?: string | null;
  comments?: VideoComment[];
  /** It was uploaded with its pauses: the pauses button asks for them. */
  hasPauses?: boolean;
}

/** A row of `GET /api/preproduction` → `guiones`. */
export interface ScriptSummary {
  id: string;
  titulo?: string;
  estado?: "por grabar" | "grabado";
  palabras?: number;
  ganchos?: number;
  /** The reference for the complete video's duration range, or zero for free duration. */
  segundos?: number;
  /** What the video is for and its format (the values of `SCRIPT_INTENTS` and `SCRIPT_SHAPES`), or "". */
  intencion?: string;
  forma?: string;
  /** When Claude wrote it, in seconds since 1970. */
  creado?: number;
}

/** `GET /api/preproduction`. */
export interface ScriptsAnswer {
  guiones?: ScriptSummary[];
  ritmo?: { valor?: number } | null;
  ritmoPorDefecto?: number;
}

/** `GET /api/preproduction/scripts/<id>`. */
export interface Script {
  id: string;
  titulo?: string;
  estado?: "por grabar" | "grabado";
  /** The reference for the complete video's duration range, or zero for free duration. */
  segundos?: number;
  ganchos?: { dice?: string; como_decirlo?: string }[];
  elegido?: number;
  variantes?: { dice?: string; como_decirlo?: string }[];
  partes?: { texto?: string; como_decirlo?: string }[];
  cierre?: string;
  /** How to say the closing, when Claude said so. */
  cierre_como_decirlo?: string;
  /** What the video is for, how it is built and what it asks at the end ("" in a script saved before them). */
  intencion?: string;
  forma?: string;
  pedido?: { tipo?: string; palabra?: string; que?: string };
  /** «Para grabar» and the resources to share ("missing" in a script saved before them). */
  para_grabar?: RecordingPlan;
  recursos?: ShareResources;
  /** The text of the post, plain with its paragraphs. */
  descripcion?: string;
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
};

/** The library's videos. Coming back to the list after a minute asks again (as the old page did). */
export function videosQuery(api: ApiClient) {
  return queryOptions({
    queryKey: liteKeys.videos,
    queryFn: (): Promise<LiteVideo[]> => api.call(api.rpc.api.videos.$get()),
    staleTime: LIST_STALE_MS,
  });
}

/** One video with its comments. */
export function videoMetaQuery(api: ApiClient, vid: string) {
  return queryOptions({
    queryKey: liteKeys.meta(vid),
    queryFn: (): Promise<VideoMeta> => api.call(api.rpc.api.meta[":vid"].$get({ param: { vid } })),
  });
}

/** The scripts of the Guiones page and the person's speaking rate. */
export function scriptsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: liteKeys.scripts,
    queryFn: (): Promise<ScriptsAnswer> => api.call(api.rpc.api.preproduction.$get()),
  });
}

/** One script. */
export function scriptQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: liteKeys.script(id),
    queryFn: async (): Promise<Script> =>
      scriptOf(await api.call(api.rpc.api.preproduction[":kind"][":id"].$get({ param: { kind: "scripts", id } }))),
  });
}

/**
 * The skills to choose in the reel: the person's own list from `/api/skills` (only on the computer's Reloop). When Reloop
 * does not have that route, the kit's skills are a deliberate fallback (the old page did the same).
 */
export function skillsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: liteKeys.skills,
    queryFn: async (): Promise<SkillOption[]> => {
      try {
        const answer = await api.call(api.rpc.api.skills.$get());
        return answer.skills.map((skill) => ({ value: skill.v, name: skill.n }));
      } catch (skillsError) {
        console.warn("lite:skillsQuery no pudo leer /api/skills; quedan las skills del kit", skillsError);
        return [...DEFAULT_SKILLS];
      }
    },
    staleTime: Infinity,
  });
}
