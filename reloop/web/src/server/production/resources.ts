/** Resolve live references before recording a result. A syntactically valid id alone is not a delivery. */
import type { RecordingSources } from "../../comun/production/jobs.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { readIdeas } from "../storage/ideas.ts";
import { PRE_SCRIPTS, type Script } from "../storage/preproduction.ts";
import { supportProgress } from "../storage/recording-session.ts";
import { SCALE_BOARDS } from "../storage/render-queue.ts";
import { readSeries } from "../storage/series.ts";
import { readStory } from "../storage/stories.ts";
import { readPiece, pieceKey } from "../storage/studio.ts";
import { getMeta } from "../storage/video-meta.ts";

const PARALLEL_READS = 5;
/** Return only live references in their original order. A retained result can disappear between attempts. */
export async function availableResources(env: Bindings, refs: string[]) {
  const ideas = refs.some((ref) => ref.startsWith("idea:")) ? await readIdeas(env) : [];
  async function exists(ref: string) {
    const [kind, id] = ref.split(":") as [string, string];
    switch (kind) {
      case "idea":
        return ideas.some((idea) => idea.id === id);
      case "series":
        return !!(await readSeries(env, id));
      case "story":
        return !!(await readStory(env, id));
      case "piece":
        return !!(await readPiece(env, pieceKey(id)));
      case "script":
        return !!(await env.VIDEOS.head(PRE_SCRIPTS + id + ".json"));
      case "scale":
        return !!(await env.VIDEOS.head(SCALE_BOARDS + id + ".json"));
      case "video": {
        const video = await getMeta(env, id);
        if (!video || video.trashedAt) return false;
        const media = await env.VIDEOS.head("v/" + id);
        return !!media?.size && media.customMetadata?.hidden !== "1";
      }
      default:
        return false;
    }
  }
  const available: string[] = [];
  for (let index = 0; index < refs.length; index += PARALLEL_READS) {
    const batch = refs.slice(index, index + PARALLEL_READS);
    const found = await Promise.all(batch.map(exists));
    available.push(...batch.filter((_, offset) => found[offset]));
  }
  return available;
}

export async function checkResources(env: Bindings, refs: string[]) {
  if ((await availableResources(env, refs)).length !== refs.length)
    fail(422, "No encontré una de las piezas. Revisá si sigue en Reloop.");
}

/** Only pass the selected recordings. Removing an attachment also removes it from the editorial directions. */
export async function recordingSources(env: Bindings, refs: string[]) {
  const selected = new Set(refs);
  const sources: RecordingSources[] = [];
  for (const script of selected) {
    if (!script.startsWith("script:")) continue;
    const source = await (await env.VIDEOS.get(PRE_SCRIPTS + script.slice(7) + ".json"))?.json<Script>();
    if (!source?.recording) continue;
    const takes = source.recording.videoIds.map((id) => "video:" + id).filter((key) => selected.has(key));
    const supports: Record<string, string> = {};
    for (const [block, id] of Object.entries(supportProgress(source).supportVideos)) {
      const key = "video:" + id;
      if (selected.has(key)) supports[block] = key;
    }
    if (takes.length || Object.keys(supports).length) sources.push({ script, takes, supports });
  }
  return sources;
}
