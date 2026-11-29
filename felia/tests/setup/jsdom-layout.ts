/**
 * What jsdom lacks and every Felia page uses: `document.elementsFromPoint` and a `window.scrollTo` that answers like
 * the browsers do.
 *
 * - `elementsFromPoint`: the shared «Claude atento» button (`web/src/attentive-dock/install.ts`) asks which elements
 *   sit under it to shrink instead of covering a control. Chromium and WebKit have it; jsdom has no layout at all, so
 *   without this every test that mounts the app ends with unhandled `TypeError`s from the button's repositioning timer
 *   and Vitest exits with 1 even when all tests pass. The narrowest stand-in: nothing under any point (the button keeps
 *   its size).
 * - `scrollTo`: jsdom only says «Not implemented» and returns `undefined`, but Chromium's returns a Promise (the
 *   scroll's end). A Solid effect written `() => scrollTo(0, 0)` hands that Promise back as its cleanup, and the next
 *   run calls it: «f is not a function», the page breaks in the browser and not in the tests (the Studio, 29/11/2026).
 *   The stand-in does not scroll (there is no layout) and returns a Promise like Chromium, so a test catches it.
 *
 * Test files that run in Node (`@vitest-environment node`) have no `document` and skip it.
 */
if (typeof document !== "undefined" && !("elementsFromPoint" in document)) {
  Object.assign(document, { elementsFromPoint: (): Element[] => [] });
}
if (typeof window !== "undefined") {
  window.scrollTo = (): Promise<void> => Promise.resolve();
}
