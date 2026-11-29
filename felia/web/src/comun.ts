/*
 * Lo que comparten todas las páginas de Felia. Vite lo compila a `/comun.js`, un script clásico (IIFE, sin `import`
 * ni `export`) que cada página carga primero en el <head>, antes que cualquier otro script.
 *
 * Tiene que ser clásico y no `type="module"`: un módulo se ejecuta recién al terminar de leer la página (como `defer`),
 * y los scripts inline de cada página usan `esc` y leen las preferencias `felia_*` mientras se va leyendo el HTML.
 *
 * 1. Pasa las preferencias guardadas con el nombre viejo (doom_*) al nuevo (felia_*).
 * 2. `esc`: la única forma de meter texto en HTML.
 */
import { installCommon } from "./comun/install";
import type { escapeHtml } from "./comun/escape-html";

declare global {
  interface Window {
    /** Escapa texto para meterlo en HTML. Lo define `comun.js` antes que cualquier otro script. */
    esc: typeof escapeHtml;
  }
}

installCommon(window);
