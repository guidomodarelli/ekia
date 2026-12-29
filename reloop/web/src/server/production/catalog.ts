/** Build a compact local catalog. Re-read only changed assets and discard missing or inaccessible ones. */
import type { Asset, Catalog } from "../../comun/production/catalog.ts";
import type { Bindings } from "../env.ts";
import { PRE_SCRIPTS } from "../storage/preproduction.ts";
import { SCALE_BOARDS } from "../storage/render-queue.ts";
import { SERIES_PREFIX } from "../storage/series.ts";
import { STORIES_PREFIX } from "../storage/stories.ts";
import { listObjects } from "../storage/video-meta.ts";
import { ideasOf, readAsset } from "./asset-readers.ts";
import { PUBLICATIONS, publicationKey } from "./publication-state.ts";
import { isResource } from "./workspace.ts";

const INDEX = "index/production-v1.json";
const BATCH_SIZE = 5;
/**
 * The version of each kind's summary. Change it when `readAsset` starts to say something else about the same data: a saved
 * summary is reused while its sources do not change, so without a new version the old one would stay.
 */
const PROJECTIONS: Record<string, string> = { script: "script-v3", video: "video-v3" };
const sources = {
  script: PRE_SCRIPTS,
  series: SERIES_PREFIX,
  story: STORIES_PREFIX,
  piece: "studio/pieces/",
  scale: SCALE_BOARDS,
  video: "v/",
};
const extraPrefixes = ["pauses/", "outcomes/", PUBLICATIONS, "m/"];
type Index = Record<string, { stamp: string; asset: Asset | null }>;
type Listed = Awaited<ReturnType<typeof listObjects>>[number];

async function cachedIndex(env: Bindings): Promise<Index> {
  try {
    const saved = await env.VIDEOS.get(INDEX);
    return saved ? await saved.json<Index>() : {};
  } catch (error) {
    console.warn("production.catalog: se vuelve a armar el índice local", error instanceof Error ? error.name : "read");
    return {};
  }
}

/**
 * Projections are an optimization, never the source of truth. Marks and outcomes invalidate only the affected video.
 * @param env - Local Worker bindings.
 * @returns Live summaries and the sources that could not be refreshed.
 */
export async function catalogOf(env: Bindings): Promise<Catalog> {
  const unavailable = new Set<string>();
  async function list(prefix: string) {
    try {
      return await listObjects(env.VIDEOS, prefix);
    } catch (error) {
      console.error(
        "production.catalog: no pude leer el listado",
        prefix,
        error instanceof Error ? error.name : "list",
      );
      unavailable.add(prefix);
      return [];
    }
  }
  const [cached, ideas, groups, extras] = await Promise.all([
    cachedIndex(env),
    ideasOf(env).catch((error: unknown) => {
      console.error("production.catalog: no pude leer las ideas", error instanceof Error ? error.name : "ideas");
      unavailable.add("ideas");
      return [];
    }),
    Promise.all(Object.entries(sources).map(async ([kind, prefix]) => ({ kind, prefix, entries: await list(prefix) }))),
    Promise.all(extraPrefixes.map(list)),
  ]);
  const extraObjects = new Map(extras.flat().map((item) => [item.key, item]));
  const extraKeys = new Set(extraObjects.keys());
  const next: Index = {};
  const changed: { key: string; source: Listed; stamp: string }[] = [];
  for (const { kind, prefix, entries } of groups) {
    for (const entry of entries) {
      const video = kind === "video";
      if (video) {
        if (
          !entry.size ||
          entry.customMetadata?.hidden === "1" ||
          /^image\//i.test(entry.httpMetadata?.contentType ?? "")
        )
          continue;
      } else if (!entry.key.endsWith(".json")) continue;
      const id = entry.key.slice(prefix.length, video ? undefined : -5);
      const key = kind + ":" + id;
      if (!isResource(key)) continue;
      // The library predates metadata documents. Use the media as a fallback until its first metadata edit.
      const metadata = video ? extraObjects.get("m/" + id + ".json") : undefined;
      const source = metadata ?? entry;
      const dependencies = [publicationKey(key)];
      if (video) dependencies.push("pauses/" + id + ".json", "outcomes/" + id + ".json");
      // Re-uploading the same bytes with another title does not change the content ETag.
      const version = video && !metadata ? source.version : source.etag;
      const stamp = [
        ...(PROJECTIONS[kind] ? [PROJECTIONS[kind]] : []),
        version,
        ...dependencies.map((path) => extraObjects.get(path)?.etag ?? ""),
      ].join("|");
      const saved = cached[key];
      if (saved?.stamp === stamp) next[key] = saved;
      else changed.push({ key, source, stamp });
    }
  }
  for (let offset = 0; offset < changed.length; offset += BATCH_SIZE) {
    await Promise.all(
      changed.slice(offset, offset + BATCH_SIZE).map(async ({ key, source, stamp }) => {
        try {
          next[key] = { stamp, asset: await readAsset(env, key, source.key, source.uploaded.toISOString(), extraKeys) };
        } catch (error) {
          console.error(
            "production.catalog: no pude resumir la pieza",
            key,
            error instanceof Error ? error.name : "read",
          );
          unavailable.add(key);
        }
      }),
    );
  }
  if (!unavailable.size && (changed.length || Object.keys(next).length !== Object.keys(cached).length)) {
    await env.VIDEOS.put(INDEX, JSON.stringify(next), { httpMetadata: { contentType: "application/json" } }).catch(
      (error: unknown) => {
        console.warn(
          "production.catalog: se leyó la biblioteca pero no se guardó el índice",
          error instanceof Error ? error.name : "write",
        );
      },
    );
  }
  const assets = [...ideas, ...Object.values(next).flatMap((item) => (item.asset ? [item.asset] : []))];
  assets.sort(
    (first, second) => second.updatedAt.localeCompare(first.updatedAt) || first.key.localeCompare(second.key),
  );
  return { assets, unavailable: [...unavailable] };
}
