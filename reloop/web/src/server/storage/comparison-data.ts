/** Read an available pair and pin the selected edit revision for review, job creation and rendering. */
import {
  sharedDuration,
  type ComparisonMarker,
  type ComparisonVideo,
  type EditSource,
} from "../../comun/comparison.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { readComparison } from "./comparisons.ts";
import { getMeta, isVideoId, type VideoComment } from "./video-meta.ts";

export const missingEdit = "Una de las ediciones ya no está disponible en la biblioteca.";

async function availableEdit(env: Bindings, id: string) {
  const [meta, file] = await Promise.all([getMeta(env, id), env.VIDEOS.head(`v/${id}`)]);
  if (
    !meta ||
    meta.trashedAt ||
    !file ||
    file.customMetadata?.hidden === "1" ||
    /^(image|audio)\//i.test(file.httpMetadata?.contentType ?? "")
  )
    fail(404, missingEdit);
  const video: ComparisonVideo = {
    id,
    title: meta.title,
    duration: meta.duration && meta.duration > 0 ? meta.duration : null,
    etag: file.etag,
  };
  return { video, comments: meta.comments };
}

function markers(comments: VideoComment[], source: EditSource, duration: number): ComparisonMarker[] {
  return comments
    .filter(({ t }) => Number.isFinite(t) && t >= 0 && t < duration)
    .map(({ t, out, text }) => ({
      source,
      start: t,
      end: out && out > t ? Math.min(out, duration) : null,
      note: text,
    }));
}

export async function readPair(env: Bindings, baseId: string, alternativeId: string) {
  if (!isVideoId(baseId) || !isVideoId(alternativeId)) fail(404, missingEdit);
  if (baseId === alternativeId) fail(400, "Elegí dos ediciones distintas.");
  const [first, second] = await Promise.all([availableEdit(env, baseId), availableEdit(env, alternativeId)]);
  const duration = sharedDuration({ base: first.video, alternative: second.video });
  return {
    base: first.video,
    alternative: second.video,
    markers: [...markers(first.comments, "base", duration), ...markers(second.comments, "alternative", duration)].sort(
      (left, right) => left.start - right.start,
    ),
  };
}

export async function readRevision(
  env: Bindings,
  { baseId, alternativeId, revision }: { baseId: string; alternativeId: string; revision: string },
) {
  const target = Number(revision);
  const pair = await readPair(env, baseId, alternativeId);
  const { review } = await readComparison(env, pair);
  if (!/^[1-9]\d*$/.test(revision) || !review.history.some((decision) => decision.revision === target))
    fail(404, "Esa revisión de la comparación no existe.");
  return { review, target };
}
