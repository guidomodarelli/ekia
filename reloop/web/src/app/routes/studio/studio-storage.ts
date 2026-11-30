/**
 * What the Studio remembers in the browser, with the old page's keys so nothing is lost on the move: the tab, the
 * source and the draft of each tab, the chosen video, the other creator's name, the request waiting for its piece
 * (`localStorage`) and the captures of this visit (`sessionStorage`). A browser that blocks storage keeps working
 * without remembering.
 */
import type { PendingRequest, StudioMode, StudioSource } from "./studio-model.ts";

export const STUDIO_STORAGE_KEYS = {
  mode: "studio_mode",
  source: (mode: StudioMode) => `studio_source_${mode}`,
  draft: (mode: StudioMode) => `studio_draft_${mode}`,
  video: "studio_video",
  author: "studio_author",
  pendingRequest: "studio_pending_request",
  captures: (mode: StudioMode) => `studio_captures_${mode}`,
  /** The person's name for the comments (the same one every Reloop page uses). */
  ownerName: "reviewer_name",
} as const;

/** A capture's id in Reloop. */
const CAPTURE_ID_PATTERN = /^[a-f0-9]{10}$/;
const SOURCES: readonly StudioSource[] = ["video", "tema", "inspirado"];

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch (storageError) {
    console.warn(`studio-storage:read no se pudo leer ${key}`, storageError);
    return null;
  }
}

function write(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null || value === "") storage().removeItem(key);
    else storage().setItem(key, value);
  } catch (storageError) {
    console.warn(`studio-storage:write no se pudo guardar ${key}`, storageError);
  }
}

const local = () => localStorage;
const session = () => sessionStorage;

export const readMode = (): StudioMode =>
  read(local, STUDIO_STORAGE_KEYS.mode) === "carrusel" ? "carrusel" : "historias";
export const writeMode = (mode: StudioMode): void => write(local, STUDIO_STORAGE_KEYS.mode, mode);

export function readSource(mode: StudioMode): StudioSource {
  const saved = read(local, STUDIO_STORAGE_KEYS.source(mode));
  return SOURCES.find((source) => source === saved) ?? "video";
}
export const writeSource = (mode: StudioMode, source: StudioSource): void =>
  write(local, STUDIO_STORAGE_KEYS.source(mode), source);

export const readDraft = (mode: StudioMode): string => read(local, STUDIO_STORAGE_KEYS.draft(mode)) ?? "";
export const writeDraft = (mode: StudioMode, text: string): void => write(local, STUDIO_STORAGE_KEYS.draft(mode), text);

export const readVideo = (): string => read(local, STUDIO_STORAGE_KEYS.video) ?? "";
export const writeVideo = (vid: string): void => write(local, STUDIO_STORAGE_KEYS.video, vid);

export const readAuthor = (): string => read(local, STUDIO_STORAGE_KEYS.author) ?? "";
export const writeAuthor = (author: string): void => write(local, STUDIO_STORAGE_KEYS.author, author);

/** The name the comments go with: the person's, or «Vos». */
export const readOwnerName = (): string =>
  read(local, STUDIO_STORAGE_KEYS.ownerName) || (window as { RELOOP_OWNER?: string }).RELOOP_OWNER || "Vos";

export function readPendingRequest(): PendingRequest | null {
  const saved = read(local, STUDIO_STORAGE_KEYS.pendingRequest);
  if (!saved) return null;
  try {
    const parsed = JSON.parse(saved) as PendingRequest | null;
    return parsed && typeof parsed.t === "number" && typeof parsed.p === "string" ? parsed : null;
  } catch (parseError) {
    console.warn("studio-storage:readPendingRequest est_pedido no es JSON; lo ignoro", parseError);
    return null;
  }
}
export const writePendingRequest = (request: PendingRequest | null): void =>
  write(local, STUDIO_STORAGE_KEYS.pendingRequest, request ? JSON.stringify(request) : null);

export function readCaptures(mode: StudioMode): string[] {
  const saved = read(session, STUDIO_STORAGE_KEYS.captures(mode));
  if (!saved) return [];
  try {
    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string" && CAPTURE_ID_PATTERN.test(id))
      : [];
  } catch (parseError) {
    console.warn(`studio-storage:readCaptures ${STUDIO_STORAGE_KEYS.captures(mode)} no es JSON; lo ignoro`, parseError);
    return [];
  }
}
export const writeCaptures = (mode: StudioMode, ids: readonly string[]): void =>
  write(session, STUDIO_STORAGE_KEYS.captures(mode), ids.length ? JSON.stringify(ids) : null);
