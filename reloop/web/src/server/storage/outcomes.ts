import { sameOutcome, sameWindow, type Outcome, type Revision } from "../../comun/outcomes.ts";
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

/**
 * Append only if the caller's revision and the object seen by this request still agree. The same reading sent again
 * answers the observation that is already there. Another stretch of time is another observation, never a replacement.
 */
export async function appendResult(env: Bindings, vid: string, revision: number, values: Outcome, job?: string) {
  const key = outcomesKey(vid);
  const object = await env.VIDEOS.get(key);
  const history = object ? await object.json<Revision[]>() : [];
  const known = history.find((entry) => sameWindow(entry.values, values));
  // without the day it was read, only a retry of that same save is known to be the same reading
  const repeated =
    known && sameOutcome(known.values, values) && Boolean(values.capturedAt || revision === known.revision - 1);
  if (repeated && (!job || known.job === job)) return known;
  if ((history[0]?.revision ?? 0) !== revision) fail(409, conflict);
  const entry: Revision = repeated
    ? { ...known, ...(job ? { job } : {}) }
    : { revision: revision + 1, savedAt: new Date().toISOString(), values, ...(job ? { job } : {}) };
  // the same numbers read in another capture: only the reading that confirmed them last changes
  const next = repeated ? history.map((item) => (item === known ? entry : item)) : [entry, ...history];
  const written = await env.VIDEOS.put(key, JSON.stringify(next), {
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
