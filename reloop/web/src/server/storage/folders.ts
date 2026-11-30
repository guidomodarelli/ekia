/** The library folders: `f/folders.json` = `[{id, name, created, parent?, old?}]`; each video keeps its folder in its meta. */
import type { Bindings } from "../env.ts";

/** A library folder. `old`: «Anteriores», where the versions already redone go. */
export interface Folder {
  id: string;
  name: string;
  created: string;
  parent?: string;
  old?: boolean;
}

const FOLDERS_KEY = "f/folders.json";
/** The first time, these folders are created (fixed ids: if two requests arrive together, they write the same thing). */
const SEED_FOLDERS: [id: string, name: string][] = [
  ["reels", "Reels"],
  ["podcast", "Podcast"],
  ["anuncios", "Anuncios"],
];
const SEED_CREATED = "2026-10-27T00:00:00.000Z";

/** True for a folder id. */
export const isFolderId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{4,16}$/.test(id);

/** Saves the whole list. */
export async function putFolders(env: Bindings, folders: Folder[]): Promise<void> {
  await env.VIDEOS.put(FOLDERS_KEY, JSON.stringify(folders), { httpMetadata: { contentType: "application/json" } });
}

/** The folders; the first time, the seed ones (saved). */
export async function getFolders(env: Bindings): Promise<Folder[]> {
  const stored = await env.VIDEOS.get(FOLDERS_KEY);
  if (stored) return await stored.json<Folder[]>();
  const folders = SEED_FOLDERS.map(([id, name]) => ({ id, name, created: SEED_CREATED }));
  await putFolders(env, folders);
  return folders;
}

/** The folder with the same name (ignoring case) under the same parent, other than `not`. */
export function sameName(
  folders: Folder[],
  name: string,
  parent: string | null | undefined,
  not?: Folder,
): Folder | undefined {
  return folders.find(
    (folder) =>
      folder !== not &&
      (folder.parent || null) === (parent || null) &&
      folder.name.toLowerCase() === name.toLowerCase(),
  );
}

/** A folder name as it is saved: one space between words, up to 60 characters. */
export const folderName = (name: unknown) =>
  String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
