/** Append-only review decisions. The first save fixes the media and titles used in every brief. */
import type { ComparisonPair, EditSelection, SavedSelection } from "../../comun/comparison.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";

const prefix = "comparisons/";
const comparisonKey = (pair: ComparisonPair) => `${prefix}${pair.base.id}/${pair.alternative.id}.json`;
const conflict = "Alguien guardó otra decisión. Revisá el historial antes de volver a guardar.";
export const MEDIA_CHANGED = "Cambió uno de los archivos. Volvé a elegir las ediciones para comparar.";

/**
 * Removes decisions only on permanent deletion, whether this was the base or the alternative edit.
 * @param env - Storage bindings.
 * @param ids - All videos in a single manual or automatic purge.
 * @returns When the final matching object has been deleted.
 */
export async function deleteComparisons(env: Bindings, ids: readonly string[]) {
  if (!ids.length) return;
  const removed = new Set(ids);
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix, ...(cursor ? { cursor } : {}) });
    const keys = page.objects
      .map(({ key }) => key)
      .filter((key) => {
        const [base, alternative] = key.slice(prefix.length).split("/");
        return !!base && !!alternative && (removed.has(base) || removed.has(alternative.replace(/\.json$/, "")));
      });
    if (keys.length) await env.VIDEOS.delete(keys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

interface StoredComparison extends ComparisonPair {
  history: SavedSelection[];
}

/** Check media identity separately from the revision, which covers editorial changes only. */
export function checkMedia(pair: ComparisonPair, baseEtag: unknown, alternativeEtag: unknown) {
  if (pair.base.etag !== baseEtag || pair.alternative.etag !== alternativeEtag) fail(409, MEDIA_CHANGED);
}

/**
 * Loads a review together with the R2 version needed for the next conditional write.
 * @param env - Storage bindings.
 * @param pair - Both available videos in editorial order.
 * @returns The saved source snapshots, newest-first decisions and conditional token.
 * @throws A conflict when the id of an edited video now points to different bytes.
 */
export async function readComparison(env: Bindings, pair: ComparisonPair) {
  const object = await env.VIDEOS.get(comparisonKey(pair));
  const review = object
    ? await object.json<StoredComparison>()
    : { base: pair.base, alternative: pair.alternative, history: [] };
  checkMedia(pair, review.base.etag, review.alternative.etag);
  return { review, etag: object?.etag, revision: review.history[0]?.revision ?? 0 };
}

/**
 * Commits a single choice with server-owned attribution without touching either original.
 * @param env - Storage bindings.
 * @param pair - Current media snapshots.
 * @param revision - Last revision actually seen by the reviewer.
 * @param selection - The checked time range, choices and reason.
 * @param savedBy - Display name from the authenticated session.
 * @returns The new revision and the complete decision history.
 * @throws A conflict if another save won the race.
 */
export async function saveSelection(
  env: Bindings,
  pair: ComparisonPair,
  revision: number,
  selection: EditSelection,
  savedBy: string,
) {
  const current = await readComparison(env, pair);
  if (revision !== current.revision) fail(409, conflict);
  const decision = { ...selection, revision: revision + 1, savedAt: new Date().toISOString(), savedBy };
  const history = [decision, ...current.review.history];
  const saved = await env.VIDEOS.put(comparisonKey(pair), JSON.stringify({ ...current.review, history }), {
    onlyIf: current.etag ? { etagMatches: current.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  if (!saved) fail(409, conflict);
  return { history, revision: decision.revision };
}
