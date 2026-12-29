/**
 * What a person writes about a confirmed version to find it again: a name, a star and notes. It is kept apart from the
 * version, so it never makes another one, changes its text or says that it can be recorded.
 */
export interface VersionMark {
  name?: string;
  favorite?: true;
  note?: string;
}

/** What the page changes. What is not sent stays as it was; an empty text takes it off. */
export interface VersionMarkChange {
  name?: string;
  favorite?: boolean;
  note?: string;
}

export const MAX_VERSION_NAME = 60;
export const MAX_VERSION_NOTE = 1000;

/** The mark with a change over it, without what was left empty. */
export function markWith(mark: VersionMark | undefined, change: VersionMarkChange): VersionMark {
  const next = { ...mark, ...change };
  const [name, note] = [next.name?.trim(), next.note?.trim()];
  return {
    ...(name ? { name } : {}),
    ...(next.favorite ? { favorite: true as const } : {}),
    ...(note ? { note } : {}),
  };
}
