import { escapeHtml } from "./escape-html";
import { migrateLegacyPreferences } from "./legacy-preferences";

/** Los dos almacenamientos del navegador donde las páginas guardan preferencias. */
const STORAGE_NAMES = ["localStorage", "sessionStorage"] as const;

/** Lo que `installCommon` necesita de la ventana: sus almacenamientos y dónde dejar `esc`. */
export type CommonHost = Pick<Window, (typeof STORAGE_NAMES)[number]> & { esc?: typeof escapeHtml };

/**
 * Prepara lo que comparten todas las páginas de Felia: migra las preferencias `doom_*` a `felia_*` en cada
 * almacenamiento y deja `esc` en la ventana.
 *
 * Si un almacenamiento no se puede leer (modo privado o bloqueado), la página anda igual, solo sin las preferencias
 * viejas: se avisa por consola y se sigue con el otro.
 *
 * @param host la ventana de la página (en los tests, un objeto con la misma forma).
 */
export function installCommon(host: CommonHost): void {
  for (const storageName of STORAGE_NAMES) {
    try {
      migrateLegacyPreferences(host[storageName]);
    } catch (storageError) {
      console.warn(`comun:installCommon no pudo migrar las preferencias doom_* de ${storageName}`, storageError);
    }
  }
  host.esc = escapeHtml;
}
