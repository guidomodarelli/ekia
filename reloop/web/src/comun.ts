/*
 * What every Reloop page shares. Vite compiles it to `/comun.js`, a classic script (IIFE, without `import` or
 * `export`) that each page loads first in the <head>, before any other script.
 *
 * It has to be classic and not `type="module"`: a module runs only once the page has been read (like `defer`), and
 * each page's inline scripts use `escapeHtml` and read the saved preferences while the HTML is being read.
 *
 * 1. Moves the preferences an older Reloop saved to their schema 2 names (comun/browser-keys.ts).
 * 2. `escapeHtml`: the only way to put text into HTML.
 * 3. `describeAttentive` and `attentiveTurnedOnMessage`: what the «Claude atento» card says, the same on every page.
 * 4. `canAskAttentive`, `describeVideoAttentive` and `VIDEO_ATTENTIVE_TEXTS`: each video with Claude atento (review and
 *    library), and `busyVideoIds` and `statusLockedText`: the status is locked while Claude has the video.
 */
import { installCommon } from "./comun/install";
import type {
  VIDEO_ATTENTIVE_TEXTS,
  busyVideoIds,
  attentiveTurnedOnMessage,
  canAskAttentive,
  describeAttentive,
  describeVideoAttentive,
  statusLockedText,
} from "./comun/attentive-status";
import type { escapeHtml } from "./comun/escape-html";

declare global {
  interface Window {
    /** Escapes text to put it into HTML. `comun.js` defines it before any other script. */
    escapeHtml: typeof escapeHtml;
    /** The «Claude atento» card's state and texts for a `GET /api/watch` response. */
    describeAttentive: typeof describeAttentive;
    /** The toast after turning «Claude atento» on. */
    attentiveTurnedOnMessage: typeof attentiveTurnedOnMessage;
    /** Whether the review offers «Hacer de nuevo con Claude atento». */
    canAskAttentive: typeof canAskAttentive;
    /** One video's state with Claude atento (review and library). */
    describeVideoAttentive: typeof describeVideoAttentive;
    /** The per-video Claude atento texts. */
    VIDEO_ATTENTIVE_TEXTS: typeof VIDEO_ATTENTIVE_TEXTS;
    /** The videos Claude has now among some (their status is locked). */
    busyVideoIds: typeof busyVideoIds;
    /** Why the status cannot change now (one video or a selection). */
    statusLockedText: typeof statusLockedText;
  }
}

installCommon(window);
