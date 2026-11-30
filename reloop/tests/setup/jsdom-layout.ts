/**
 * What jsdom lacks and every Reloop page uses: `document.elementsFromPoint`, a `window.scrollTo` that answers like the
 * browsers do, `matchMedia` for the width, and the few element methods Radix (ReUI's primitives) calls.
 *
 * - `elementsFromPoint`: the shared «Claude atento» button (`web/src/attentive-dock/install.ts`) asks which elements
 *   sit under it to shrink instead of covering a control. Chromium and WebKit have it; jsdom has no layout at all, so
 *   without this every test that mounts the app ends with unhandled `TypeError`s from the button's repositioning timer
 *   and Vitest exits with 1 even when all tests pass. The narrowest stand-in: nothing under any point (the button keeps
 *   its size).
 * - `scrollTo`: jsdom only says «Not implemented» and returns `undefined`, but Chromium's returns a Promise (the
 *   scroll's end). A cleanup written `() => scrollTo(0, 0)` hands that Promise back, and code that calls it breaks in
 *   the browser and not in the tests (the Studio, 29/11/2026). The stand-in does not scroll (there is no layout) and
 *   returns a Promise like Chromium, so a test catches it.
 * - `matchMedia`: jsdom has none. The sidebar (a column from 768 px, a panel under it) and the video page ask for the
 *   width; the stand-in answers `min-width`/`max-width` queries from `window.innerWidth` (1024 by default, set it to
 *   375 for the phone and fire `resize`) and `false` for anything else.
 * - `hasPointerCapture`, `releasePointerCapture`, `scrollIntoView`: Radix's menus and sliders call them; jsdom has none.
 *   They do nothing (there is no pointer nor layout).
 * - `ResizeObserver`: Radix's slider and switch measure their thumb with one (Chromium and WebKit have it). The stand-in never
 *   reports a size (there is no layout), so the thumb keeps the position its value gives.
 * - A `<video>` or `<audio>` given a `blob:` source (a file of the person: a raw video dropped in a project, a recording
 *   checked before it goes up): jsdom has no media pipeline and fires nothing, so code that waits for `loadedmetadata`
 *   or `error` waits until its own timeout. The stand-in fires `error` right after, what Chromium and WebKit do with a
 *   file they cannot decode (and no test file is a real video).
 *
 * Test files that run in Node (`@vitest-environment node`) have no `document` and skip it.
 */
if (typeof document !== "undefined" && !("elementsFromPoint" in document)) {
  Object.assign(document, { elementsFromPoint: (): Element[] => [] });
}

/** Whether a `(min-width: Npx)` / `(max-width: Npx)` query holds at the current `innerWidth`. */
function widthMatches(query: string): boolean {
  const conditions = [...query.matchAll(/\((min|max)-width:\s*(\d+(?:\.\d+)?)px\)/g)];
  if (conditions.length === 0) return false;
  return conditions.every(([, bound, pixels]) =>
    bound === "min" ? window.innerWidth >= Number(pixels) : window.innerWidth <= Number(pixels),
  );
}

if (typeof window !== "undefined") {
  window.scrollTo = (): Promise<void> => Promise.resolve();

  window.matchMedia = (query: string): MediaQueryList => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const list = {
      media: query,
      get matches() {
        return widthMatches(query);
      },
      onchange: null,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) =>
        listeners.delete(listener),
      addListener: (listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeListener: (listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
      dispatchEvent: () => false,
    };
    window.addEventListener("resize", () => {
      for (const listener of listeners) listener({ matches: list.matches, media: query } as MediaQueryListEvent);
    });
    return list as unknown as MediaQueryList;
  };

  const elementPrototype = window.Element.prototype as Element & {
    hasPointerCapture?: (pointerId: number) => boolean;
    releasePointerCapture?: (pointerId: number) => void;
    setPointerCapture?: (pointerId: number) => void;
  };
  elementPrototype.hasPointerCapture ??= () => false;
  elementPrototype.releasePointerCapture ??= () => undefined;
  elementPrototype.setPointerCapture ??= () => undefined;
  elementPrototype.scrollIntoView ??= () => undefined;

  window.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };

  const mediaSource = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  if (mediaSource?.set && mediaSource.get) {
    const setSource = mediaSource.set;
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      ...mediaSource,
      set(this: HTMLMediaElement, value: string) {
        setSource.call(this, value);
        if (String(value).startsWith("blob:")) setTimeout(() => this.dispatchEvent(new Event("error")), 0);
      },
    });
  }
}
