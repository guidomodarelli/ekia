/*
 * The floating «Claude atento» button, bottom left on every Felia page: the light, the general state and what Claude is
 * doing; open, the detail and the switch. Vite compiles it to `/claude-atento.js`, a classic script (IIFE, without
 * `import` or `export`) each page loads in the <head> right after `/comun.js`, so its inline scripts can already use
 * `window.feliaAttentive` (the same `GET /api/atento` the button reads) while the page is being read.
 */
import { installAttentiveDock } from "./attentive-dock/install";
import type { AttentiveStore } from "./attentive-dock/store";

declare global {
  interface Window {
    /** The page's reader of `GET /api/atento`: `get`, `refresh`, `subscribe`, `setSwitch`. `claude-atento.js` defines it. */
    feliaAttentive: AttentiveStore;
  }
}

window.feliaAttentive = installAttentiveDock(window);
