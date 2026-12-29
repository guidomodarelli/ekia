/** The measured videos of the library, with what their script was for, to compare one with the rest. */
import { referenceOf, type MeasuredVideo, type Reference } from "../../comun/references.ts";
import type { Bindings } from "../env.ts";
import { readForecasts } from "./forecasts.ts";
import { measuredVideos, readResults } from "./outcomes.ts";
import type { Script } from "./preproduction.ts";
import { scriptKey } from "./script-documents.ts";
import { getMeta } from "./video-meta.ts";

/** Each video takes a few reads: the last ones measured are enough for a median. */
const MOST_READ = 200;
const AT_ONCE = 20;

async function measured(env: Bindings, vid: string): Promise<MeasuredVideo | null> {
  const [meta, history, forecasts] = await Promise.all([
    getMeta(env, vid),
    readResults(env, vid),
    readForecasts(env, vid),
  ]);
  if (!meta || meta.trashedAt || !history.length) return null;
  const [forecast] = forecasts.history;
  // what the script did not say that day may be there now: it is what it is for, not what was expected
  const incomplete = forecast && !(forecast.intent && forecast.format);
  const script = incomplete ? await (await env.VIDEOS.get(scriptKey(forecast.script)))?.json<Script>() : undefined;
  const intent = forecast?.intent || script?.intencion;
  const format = forecast?.format || script?.forma;
  const seconds = forecast?.file.seconds ?? meta.duration;
  return {
    vid,
    title: meta.title,
    history,
    ...(intent ? { intent } : {}),
    ...(format ? { format } : {}),
    ...(seconds ? { seconds } : {}),
  };
}

/** The reference of a video, or null when nobody measured it. */
export async function readReference(env: Bindings, vid: string): Promise<Reference | null> {
  const own = await measured(env, vid);
  if (!own) return null;
  const all = await measuredVideos(env, vid);
  const others: MeasuredVideo[] = [];
  for (let start = 0; start < Math.min(all.length, MOST_READ); start += AT_ONCE) {
    const group = all.slice(start, Math.min(start + AT_ONCE, MOST_READ));
    const read = await Promise.all(group.map((other) => measured(env, other)));
    others.push(...read.flatMap((video) => (video ? [video] : [])));
  }
  const reference = referenceOf(own, others);
  return reference && all.length > MOST_READ ? { ...reference, truncated: true } : reference;
}
