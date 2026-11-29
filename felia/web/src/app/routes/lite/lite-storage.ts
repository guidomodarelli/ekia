/**
 * The phone's localStorage for Lite's preferences (filters, seen scripts, reading speed, drawing color). A browser that
 * blocks storage (private mode) keeps working without them: it warns on the console and goes on.
 */

/**
 * Reads a preference.
 *
 * @param key the key.
 * @returns its value, or null when there is none or storage is blocked.
 */
export function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (storageError) {
    console.warn(`lite-storage:readPreference no pudo leer ${key}`, storageError);
    return null;
  }
}

/**
 * Saves a preference (or removes it with `null`).
 *
 * @param key the key.
 * @param value what to save.
 */
export function savePreference(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (storageError) {
    console.warn(`lite-storage:savePreference no pudo guardar ${key}`, storageError);
  }
}
