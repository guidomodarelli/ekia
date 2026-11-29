/*
 * What every Felia page shares. Vite compiles it to `/comun.js`, a classic script (IIFE, without `import` or
 * `export`) that each page loads first in the <head>, before any other script.
 *
 * It has to be classic and not `type="module"`: a module runs only once the page has been read (like `defer`), and
 * each page's inline scripts use `escapeHtml` and read the `felia_*` preferences while the HTML is being read.
 *
 * 1. Moves the preferences saved under the old name (doom_*) to the new one (felia_*).
 * 2. `escapeHtml`: the only way to put text into HTML.
 * 3. `describeAttentive` and `attentiveTurnedOnMessage`: what the «Claude atento» card says, the same on every page.
 * 4. `groupReactions` and `placeReactionPopover`: the reactions over the review bar that would overlap, joined.
 */
import { installCommon } from "./comun/install";
import type { attentiveTurnedOnMessage, describeAttentive } from "./comun/attentive-status";
import type { escapeHtml } from "./comun/escape-html";
import type { groupReactions, placeReactionPopover } from "./comun/reaction-groups";

declare global {
  interface Window {
    /** Escapes text to put it into HTML. `comun.js` defines it before any other script. */
    escapeHtml: typeof escapeHtml;
    /** The «Claude atento» card's state and texts for a `GET /api/atento` response. */
    describeAttentive: typeof describeAttentive;
    /** The toast after turning «Claude atento» on. */
    attentiveTurnedOnMessage: typeof attentiveTurnedOnMessage;
    /** The review bar's reactions, with the ones that would overlap joined into one marker. */
    groupReactions: typeof groupReactions;
    /** Where a reaction group's popover starts so it stays inside the player. */
    placeReactionPopover: typeof placeReactionPopover;
  }
}

installCommon(window);
