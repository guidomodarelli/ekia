/**
 * The move of the preferences each page saves in the browser (`localStorage`, `sessionStorage`) to their schema 2 names
 * (29/11/2026): English and without the app's name, so renaming the app does not move them again.
 *
 * Before they had a Spanish name (`escala_*`, `pre_*`, `est_*`, `lite_*`). Without this, the drafts, the filters, the
 * reading voice and the other preferences would be lost.
 */

/** Old key → new key. */
export const RENAMED_KEYS: Readonly<Record<string, string>> = {
  lite_filtro: "lite_video_filter",
  lite_gfiltro: "lite_script_filter",
  lite_gvistos: "lite_seen_scripts",
  lite_gtp_vel: "lite_reader_speed",
  pre_idea: "preproduction_idea",
  pre_seg: "preproduction_seconds",
  pre_pedido: "preproduction_requested_at",
  pre_lec_voz: "reading_voice",
  pre_lec_son: "reading_sounds",
  pre_lec_voz_nombre: "reading_voice_name",
  pre_lec_tuto: "reading_tutorial_seen",
  escala_proy: "scale_project",
  escala_filtro: "scale_filter",
  escala_todo: "scale_show_all",
  escala_fijar_ficha: "scale_pin_sheet",
  escala_fijar_arm: "scale_pin_builder",
  escala_imp_fil: "scale_importer_filter",
  est_modo: "studio_mode",
  est_vid: "studio_video",
  est_quien: "studio_author",
  est_pedido: "studio_pending_request",
  est_motor: "studio_engine_url",
};

/** Old prefix → new prefix, for the keys that carry an id (a board and its sheet, the Studio's mode). */
export const RENAMED_PREFIXES: readonly (readonly [string, string])[] = [
  ["escala_arm_", "scale_draft_"],
  ["escala_est_", "scale_draft_style_"],
  ["est_origen_", "studio_source_"],
  ["est_texto_", "studio_draft_"],
  ["est_caps_", "studio_captures_"],
];

/**
 * The schema 2 name of a key saved by an older version of the app, or null if it is not one of those.
 *
 * @param key a key read from a browser storage.
 */
export function newKeyFor(key: string): string | null {
  if (Object.hasOwn(RENAMED_KEYS, key)) return RENAMED_KEYS[key] ?? null;
  for (const [oldPrefix, newPrefix] of RENAMED_PREFIXES) {
    if (key.startsWith(oldPrefix)) return newPrefix + key.slice(oldPrefix.length);
  }
  return null;
}

/**
 * Moves each old key of `storage` to its schema 2 name and deletes the old one.
 *
 * The new one wins: if the new key already exists, its value is kept and the old one is only deleted. Keys that are
 * not an old preference of the app are left alone.
 *
 * @param storage the browser storage being migrated (`localStorage` or `sessionStorage`).
 * @returns the old keys that were migrated.
 * @throws whatever the browser throws when reading or writing the storage (private mode, full quota, blocked).
 */
export function migrateBrowserKeys(storage: Storage): string[] {
  const moves: [string, string][] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    const target = key === null ? null : newKeyFor(key);
    if (key !== null && target !== null) moves.push([key, target]);
  }
  for (const [oldKey, target] of moves) {
    const oldValue = storage.getItem(oldKey);
    if (storage.getItem(target) === null && oldValue !== null) storage.setItem(target, oldValue);
    storage.removeItem(oldKey);
  }
  return moves.map(([oldKey]) => oldKey);
}
