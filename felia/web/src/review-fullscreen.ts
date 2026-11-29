/*
 * The two fullscreens of the review player (`review.html`): «Llenar la ventana» (the player covers the browser window)
 * and «Pantalla completa» (the browser's own). Vite compiles it to `/review-fullscreen.js`, a classic script (IIFE,
 * without `import` or `export`) the page loads before its inline script, which calls `window.installReviewFullscreen`.
 */
import { installReviewFullscreen } from "./review-fullscreen/install";

declare global {
  interface Window {
    /** Sets up the player's two fullscreens. `review-fullscreen.js` defines it before the page's inline script. */
    installReviewFullscreen: typeof installReviewFullscreen;
  }
}

window.installReviewFullscreen = installReviewFullscreen;
