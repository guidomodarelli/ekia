/** A person's manual publication mark is independent of review approval and never calls a social network. */
import type { Publication } from "../../comun/production/catalog.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { checkResources } from "./resources.ts";
import { isResource, revisionOf } from "./workspace.ts";

export const PUBLICATIONS = "production/publications/";
export function publicationKey(key: string) {
  return PUBLICATIONS + key + ".json";
}
export async function savePublication(env: Bindings, key: string, sent: Record<string, unknown>) {
  if (
    !isResource(key) ||
    (!key.startsWith("video:") && !key.startsWith("piece:")) ||
    typeof sent.published !== "boolean"
  )
    fail(400, "Elegí un video o una pieza del Estudio.");
  const revision = revisionOf(sent.revision);
  await checkResources(env, [key]);
  const object = await env.VIDEOS.get(publicationKey(key));
  const before = await object?.json<Publication>();
  if (before?.published === sent.published && before.revision === revision + 1) return before;
  const conflict = "La publicación cambió en otro lugar. Revisá su estado antes de volver a marcarla.";
  if ((before?.revision ?? 0) !== revision) fail(409, conflict);
  const entry: Publication = { published: sent.published, revision: revision + 1, updatedAt: new Date().toISOString() };
  const stored = await env.VIDEOS.put(publicationKey(key), JSON.stringify(entry), {
    httpMetadata: { contentType: "application/json" },
    onlyIf: object ? { etagMatches: object.etag } : { etagDoesNotMatch: "*" },
  });
  if (!stored) fail(409, conflict);
  return entry;
}
