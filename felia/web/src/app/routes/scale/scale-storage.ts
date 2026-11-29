/**
 * What Contenido a escala remembers in this browser (the same keys the old page used, so nothing is lost): the
 * project opened last, the tab, «Ver todo», the two «Fijar» switches, the importer's filter, each builder's draft and
 * the style chosen for it.
 */
import { normalizeItem, type DraftItem } from "./scale-model.ts";

export const STORAGE_KEYS = {
  project: "scale_project",
  filter: "scale_filter",
  showAll: "scale_show_all",
  pinSheet: "scale_pin_sheet",
  pinBuilder: "scale_pin_builder",
  importerFilter: "scale_importer_filter",
  draft: (boardId: string, sourceId: string) => `scale_draft_${boardId}_${sourceId}`,
  draftStyle: (boardId: string, sourceId: string) => `scale_draft_style_${boardId}_${sourceId}`,
} as const;

/** Reads a key; a browser that blocks storage reads nothing (the page works the same, it just forgets). */
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (storageError) {
    console.warn(`scale-storage:readStored no se pudo leer ${key}`, storageError);
    return null;
  }
}

/** Writes a key; if the browser refuses, the page keeps going with what it has in memory. */
export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (storageError) {
    console.warn(`scale-storage:writeStored no se pudo guardar ${key}`, storageError);
  }
}

/** A builder's saved draft (old drafts, a list of ids, still work). */
export function readDraft(boardId: string, sourceId: string): DraftItem[] {
  const raw = readStored(STORAGE_KEYS.draft(boardId, sourceId));
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return (Array.isArray(parsed) ? parsed : [])
      .map((item) => normalizeItem(item, boardId))
      .filter((item): item is DraftItem => !!item);
  } catch (parseError) {
    console.warn(`scale-storage:readDraft el borrador de ${boardId}/${sourceId} no es JSON`, parseError);
    return [];
  }
}

/** Saves a builder's draft. */
export const writeDraft = (boardId: string, sourceId: string, items: readonly DraftItem[]): void =>
  writeStored(STORAGE_KEYS.draft(boardId, sourceId), JSON.stringify(items));

/** «Como siempre» (older boards without a mode: the helper or Claude do it as until now). */
export const AS_ALWAYS = "__";

/**
 * The style a builder renders with: `""` crudo cortado, a skill, or {@link AS_ALWAYS}. What the person chose for this
 * builder wins; otherwise the project's mode.
 */
export function readDraftStyle(
  boardId: string,
  sourceId: string,
  mode: string | null | undefined,
  style: string | null | undefined,
): string {
  const saved = readStored(STORAGE_KEYS.draftStyle(boardId, sourceId));
  if (saved === "-") return "";
  if (saved != null && (saved !== AS_ALWAYS || !mode)) return saved;
  if (!mode) return AS_ALWAYS;
  return mode === "estilo" ? (style ?? "") : "";
}

/** Saves the builder's style (`""` is stored as `-`, so it is not taken for «nothing chosen»). */
export const writeDraftStyle = (boardId: string, sourceId: string, value: string): void =>
  writeStored(STORAGE_KEYS.draftStyle(boardId, sourceId), value || "-");
