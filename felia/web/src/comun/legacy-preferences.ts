/**
 * Migración de las preferencias guardadas en el navegador con el nombre viejo (`doom_*`) al nuevo (`felia_*`).
 *
 * DOOM pasó a llamarse Felia el 28/11/2026 y, sin esto, se perderían la vista elegida, el color del dibujo, el nombre
 * y demás preferencias que cada página guarda en `localStorage` o `sessionStorage`.
 */

/** Prefijo con el que DOOM guardaba sus preferencias. */
export const LEGACY_PREFIX = "doom_";

/** Prefijo con el que Felia guarda sus preferencias. */
export const CURRENT_PREFIX = "felia_";

/**
 * Pasa cada clave `doom_*` de `storage` a su equivalente `felia_*` y borra la vieja.
 *
 * Lo nuevo gana: si la clave `felia_*` ya existe, se conserva su valor y la vieja solo se borra. Las claves sin el
 * prefijo viejo no se tocan.
 *
 * @param storage el almacenamiento del navegador que se migra (`localStorage` o `sessionStorage`).
 * @returns las claves viejas que se migraron, en el orden en que estaban.
 * @throws lo que lance el navegador al leer o escribir el almacenamiento (modo privado, cuota llena, bloqueado).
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
