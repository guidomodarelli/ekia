/*
 * What every Felia page shares. Vite compiles it to `/comun.js`, a classic script (IIFE, without `import` or
 * `export`) that each page loads first in the <head>, before any other script.
 *
 * It has to be classic and not `type="module"`: a module runs only once the page has been read (like `defer`), and
 * each page's inline scripts use `escapeHtml` and read the `felia_*` preferences while the HTML is being read.
 *
 * 1. Moves the preferences saved under the old name (doom_*) to the new one (felia_*).
 * 2. `escapeHtml`: the only way to put text into HTML.
 */
import { installCommon } from "./comun/install";
import type { escapeHtml } from "./comun/escape-html";

declare global {
  interface Window {
    /** Escapes text to put it into HTML. `comun.js` defines it before any other script. */
    escapeHtml: typeof escapeHtml;
  }
}

installCommon(window);
