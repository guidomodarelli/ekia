import type { Outcome, Revision } from "../../comun/outcomes.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { listObjects } from "./video-meta.ts";

const prefix = "outcomes/";
export const outcomesKey = (vid: string) => prefix + vid + ".json";
const conflict = "Alguien guardó otra revisión. Revisá los cambios antes de volver a guardar.";

export async function readResults(env: Bindings, vid: string) {
  const object = await env.VIDEOS.get(outcomesKey(vid));
  return object ? object.json<Revision[]>() : [];
}

/** Append only if the caller's revision and the object seen by this request still agree. */
export async function appendResult(env: Bindings, vid: string, revision: number, values: Outcome, job?: string) {
  const key = outcomesKey(vid);
  const object = await env.VIDEOS.get(key);
  const history = object ? await object.json<Revision[]>() : [];
  if ((history[0]?.revision ?? 0) !== revision) fail(409, conflict);
  const entry = { revision: revision + 1, savedAt: new Date().toISOString(), values, ...(job ? { job } : {}) };
  const written = await env.VIDEOS.put(key, JSON.stringify([entry, ...history]), {
    onlyIf: object ? { etagMatches: object.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  if (!written) fail(409, conflict);
  return entry;
}

/** The other videos with a measurement, the last one measured first. */
export async function measuredVideos(env: Bindings, vid: string) {
  return (await listObjects(env.VIDEOS, prefix))
    .filter(({ key }) => key !== outcomesKey(vid) && key.endsWith(".json"))
    .sort((first, second) => second.uploaded.getTime() - first.uploaded.getTime())
    .map(({ key }) => key.slice(prefix.length, -".json".length));
}
