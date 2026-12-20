import type { Outcome, Revision } from "../../comun/outcomes.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";

const prefix = "outcomes/";
export const outcomesKey = (vid: string) => prefix + vid + ".json";
const conflict = "Alguien guardó otra revisión. Revisá los cambios antes de volver a guardar.";

/** Match calendar dates exactly. Store only a compact comparison key in the bucket's listing. */
export function cohort(values: Outcome) {
  return JSON.stringify([
    values.campaign.trim().toLowerCase(),
    values.audience.trim().toLowerCase(),
    values.from,
    values.to,
  ]);
}

/** Keep R2 metadata fixed-size even with non-ASCII campaign and audience names. */
async function groupIndex(group: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(group));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export async function readResults(env: Bindings, vid: string) {
  const object = await env.VIDEOS.get(outcomesKey(vid));
  return object ? object.json<Revision[]>() : [];
}

/** Append only if the caller's revision and the object seen by this request still agree. */
export async function appendResult(env: Bindings, vid: string, revision: number, values: Outcome) {
  const key = outcomesKey(vid);
  const object = await env.VIDEOS.get(key);
  const history = object ? await object.json<Revision[]>() : [];
  if ((history[0]?.revision ?? 0) !== revision) fail(409, conflict);
  const entry = { revision: revision + 1, savedAt: new Date().toISOString(), values };
  const written = await env.VIDEOS.put(key, JSON.stringify([entry, ...history]), {
    onlyIf: object ? { etagMatches: object.etag } : { etagDoesNotMatch: "*" },
    customMetadata: { cohort: await groupIndex(cohort(values)) },
    httpMetadata: { contentType: "application/json" },
  });
  if (!written) fail(409, conflict);
  return entry;
}

/** List only videos whose latest result covers the same campaign, audience and dates. */
export async function* matchingVideos(env: Bindings, vid: string, group: string) {
  const index = await groupIndex(group);
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix, include: ["customMetadata"], ...(cursor ? { cursor } : {}) });
    for (const item of page.objects) {
      // Backups created before the comparison index was preserved have no metadata.
      // The route rechecks each candidate against its current saved values.
      const savedGroup = item.customMetadata?.cohort;
      if (item.key !== outcomesKey(vid) && (!savedGroup || savedGroup === index))
        yield item.key.slice(prefix.length, -".json".length);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
