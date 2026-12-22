/** The library folders: `f/folders.json` = `[{id, name, created, parent?, old?}]`; each video keeps its folder in its meta. */
import type { Bindings } from "../env.ts";
import { withinLimit } from "./document-text.ts";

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

const MAX_FOLDER_NAME_LENGTH = 60;

/** A folder name as it is saved: one space between words. A 400 when it is over its limit. */
export const folderName = (name: unknown): string =>
  withinLimit(
    String(name || "")
      .replace(/\s+/g, " ")
      .trim(),
    MAX_FOLDER_NAME_LENGTH,
    "El nombre de la carpeta",
  );

/**
 * The name of the folder Reloop makes for a project, from the project's own (which admits more): cut to a folder's
 * length, and with a number when that name is taken («Nombre 2»).
 */
export function projectFolderName(folders: Folder[], projectName: string): string {
  let name = projectName.slice(0, MAX_FOLDER_NAME_LENGTH);
  for (let number = 2; sameName(folders, name, null); number++)
    name = `${projectName.slice(0, MAX_FOLDER_NAME_LENGTH - ` ${number}`.length)} ${number}`;
  return name;
}
