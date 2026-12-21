/** Resolve live references before recording a result. A syntactically valid id alone is not a delivery. */
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { readIdeas } from "../storage/ideas.ts";
import { PRE_SCRIPTS } from "../storage/preproduction.ts";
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
        return !!video && !video.trashedAt && !!(await env.VIDEOS.head("v/" + id))?.size;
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
