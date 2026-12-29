import { readBefore, sameOutcome, sameWindow, type Outcome, type Revision } from "../../comun/outcomes.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { listObjects } from "./video-meta.ts";

const prefix = "outcomes/";
export const outcomesKey = (vid: string) => prefix + vid + ".json";
/** How it was saved: the request that read it, the files it read, and the revision the person was correcting. */
type Provenance = Pick<Revision, "job" | "captures" | "corrects">;
const conflict = "Alguien guardó otra revisión. Revisá los cambios antes de volver a guardar.";

export async function readResults(env: Bindings, vid: string) {
  const object = await env.VIDEOS.get(outcomesKey(vid));
  return object ? object.json<Revision[]>() : [];
}

/**
 * Append only if the caller's revision and the object seen by this request still agree. The same reading sent again
 * answers the observation that is already there. Another stretch of time is another observation, never a replacement,
 * unless it was read in the same files: a screenshot has the numbers of a single day, whenever it is sent.
 */
export async function appendResult(
  env: Bindings,
  vid: string,
  revision: number,
  values: Outcome,
  { job, captures, corrects }: Provenance = {},
) {
  const key = outcomesKey(vid);
  const object = await env.VIDEOS.get(key);
  const history = object ? await object.json<Revision[]>() : [];
  const known = history.find((entry) => sameWindow(entry.values, values));
  // without the day it was read, only a retry of that same save is known to be the same reading
  // telling one measurement again with the day of another is a change, although the numbers are the same
  const corrected = corrects ?? readBefore(history, captures)?.revision;
  const correctsAnother = corrects !== undefined && known && corrects !== known.revision && corrects !== known.corrects;
  const repeated =
    !correctsAnother &&
    known &&
    sameOutcome(known.values, values) &&
    Boolean(values.capturedAt || revision === known.revision - 1);
  if (repeated && (!job || known.job === job)) return known;
  if ((history[0]?.revision ?? 0) !== revision) fail(409, conflict);
  if (corrected !== undefined && !history.some((item) => item.revision === corrected))
    fail(400, "La medición que querés corregir ya no está. Volvé a abrir los resultados.");
  // the files go with the measurement: reading one of them again finds it, also after a correction by hand
  const before = history.find((item) => item.revision === corrected);
  const files = [...new Set([known, before].flatMap((item) => item?.captures ?? []).concat(captures ?? []))];
  const origin = { ...(job ? { job } : {}), ...(files.length ? { captures: files } : {}) };
  const entry: Revision = repeated
    ? { ...known, ...origin }
    : {
        revision: revision + 1,
        savedAt: new Date().toISOString(),
        values,
        ...origin,
        ...(corrected === undefined ? {} : { corrects: corrected }),
      };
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
