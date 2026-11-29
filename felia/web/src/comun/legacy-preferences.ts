/**
 * Migration of the preferences saved in the browser under the old name (`doom_*`) to the new one (`felia_*`).
 *
 * DOOM was renamed Felia on 28/11/2026 and, without this, the chosen view, the drawing color, the name and the other
 * preferences that each page saves in `localStorage` or `sessionStorage` would be lost.
 */

/** Prefix DOOM saved its preferences with. */
export const LEGACY_PREFIX = "doom_";

/** Prefix Felia saves its preferences with. */
export const CURRENT_PREFIX = "felia_";

/**
 * Moves each `doom_*` key of `storage` to its `felia_*` equivalent and deletes the old one.
 *
 * The new one wins: if the `felia_*` key already exists, its value is kept and the old one is only deleted. Keys
 * without the old prefix are left alone.
 *
 * @param storage the browser storage being migrated (`localStorage` or `sessionStorage`).
 * @returns the old keys that were migrated, in the order they were in.
 * @throws whatever the browser throws when reading or writing the storage (private mode, full quota, blocked).
 */
export function migrateLegacyPreferences(storage: Storage): string[] {
  const legacyKeys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key?.startsWith(LEGACY_PREFIX)) legacyKeys.push(key);
  }
  for (const legacyKey of legacyKeys) {
    const currentKey = CURRENT_PREFIX + legacyKey.slice(LEGACY_PREFIX.length);
    const legacyValue = storage.getItem(legacyKey);
    if (storage.getItem(currentKey) === null && legacyValue !== null) storage.setItem(currentKey, legacyValue);
    storage.removeItem(legacyKey);
  }
  return legacyKeys;
}
