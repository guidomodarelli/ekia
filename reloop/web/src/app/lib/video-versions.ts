/** Videos named as versions of each other («Mate · v1», «Mate · v2»): how a title says it and which one goes with which. */

/** The end of a title that says its version: «Mate · v2», «Mate v2b». */
export const versionSuffix = /\s*(?:[·_–-]\s*|\s+)v(\d+)([a-z]?)\s*$/i;

interface NamedVideo {
  title?: string | null;
  folder?: string | null | undefined;
}

/**
 * @param video a video's title and folder.
 * @returns the key every version of the same video shares.
 */
export function versionFamily({ title, folder }: NamedVideo): string {
  return JSON.stringify([folder ?? "", (title ?? "").replace(versionSuffix, "").trim().toLowerCase()]);
}

/**
 * Orders two titles of the same family, the highest version first.
 *
 * @param first a title.
 * @param second another title of its family.
 * @returns a sort order; 0 when both say the same version.
 */
export function newestVersionTitle(first: string, second: string): number {
  const left = first.match(versionSuffix);
  const right = second.match(versionSuffix);
  return Number(right?.[1] ?? 0) - Number(left?.[1] ?? 0) || (right?.[2] ?? "").localeCompare(left?.[2] ?? "");
}

/**
 * The version a video is compared with when nobody chose one: the one right before it or, for the first, the next.
 *
 * @param videos the library.
 * @param baseId the open video.
 * @returns its id, or undefined when no title says it is another version (equal titles do not say which is which).
 */
export function versionToCompare<Video extends NamedVideo & { vid: string }>(
  videos: readonly Video[],
  baseId: string,
): string | undefined {
  const base = videos.find((video) => video.vid === baseId);
  if (!base) return undefined;
  const family = versionFamily(base);
  const baseTitle = base.title ?? "";
  // the closest one wins: the highest of the older versions or, without any, the lowest of the newer ones
  let older: Video | undefined;
  let newer: Video | undefined;
  for (const video of videos) {
    if (versionFamily(video) !== family) continue;
    const title = video.title ?? "";
    const order = newestVersionTitle(baseTitle, title);
    if (order < 0 && (!older || newestVersionTitle(title, older.title ?? "") < 0)) older = video;
    if (order > 0 && (!newer || newestVersionTitle(title, newer.title ?? "") > 0)) newer = video;
  }
  return (older ?? newer)?.vid;
}
