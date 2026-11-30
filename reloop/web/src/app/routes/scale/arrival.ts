/**
 * The variant sent to Claude «flies» from the builder to its new row in the list: a copy of the row travels from where
 * the builder was to where the row is. Without room on the screen or with reduced motion, the row is scrolled into
 * view instead. The row is marked `data-arrived` so it gives a small jump.
 */

const FLIGHT_MS = 850;
/** The flying copy's shadow: ReUI's for what floats (a Tailwind class, so it follows the theme). */
const FLYER_SHADOW = "shadow-lg";
/** In a background tab the animation stalls: the row shows up anyway after this. */
const FLIGHT_LIMIT_MS = 1700;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long the new row may take to reach the page (the queue's cache tells the list on its next tick). */
const ROW_WAIT_MS = 1000;
/** How often the page is looked at while waiting for the row. */
const ROW_POLL_MS = 16;

/**
 * The row `[data-code=code]`, once the list has drawn it.
 *
 * @param code the row's video code.
 * @returns the row, or `null` when it did not show up in {@link ROW_WAIT_MS}.
 */
async function rowOnPage(code: string): Promise<HTMLElement | null> {
  const selector = `[data-code="${CSS.escape(code)}"]`;
  for (let waited = 0; waited <= ROW_WAIT_MS; waited += ROW_POLL_MS) {
    const row = document.querySelector<HTMLElement>(selector);
    if (row) return row;
    await sleep(ROW_POLL_MS);
  }
  return null;
}

/** A rectangle as fixed-position CSS. */
const box = (rect: DOMRect) => ({
  left: `${rect.left}px`,
  top: `${rect.top}px`,
  width: `${rect.width}px`,
  height: `${rect.height}px`,
});

/**
 * Animates the arrival of the row `[data-code=code]`.
 *
 * @param from where it starts (the builder), or `null` to only scroll to it.
 * @param code the row's video code.
 */
export async function animateArrival(from: DOMRect | null, code: string): Promise<void> {
  const target = await rowOnPage(code);
  if (!target) return;
  const to = target.getBoundingClientRect();
  const offScreen = to.bottom < 0 || to.top > innerHeight;
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!from || offScreen || still || typeof target.animate !== "function") {
    if (offScreen) target.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  } else {
    const flyer = target.cloneNode(true) as HTMLElement;
    flyer.removeAttribute("data-code");
    flyer.setAttribute("aria-hidden", "true");
    flyer.dataset["flying"] = "";
    flyer.classList.add(FLYER_SHADOW);
    Object.assign(flyer.style, {
      position: "fixed",
      zIndex: "var(--layer-drawer)",
      margin: "0",
      pointerEvents: "none",
      overflow: "hidden",
      visibility: "visible",
      ...box(from),
    });
    document.body.append(flyer);
    const flight = flyer.animate([box(from), box(to)], {
      duration: FLIGHT_MS,
      easing: "cubic-bezier(.25,.8,.25,1)",
      fill: "forwards",
    });
    try {
      await Promise.race([flight.finished, sleep(FLIGHT_LIMIT_MS)]);
    } catch (flightError) {
      console.warn("scale-arrival:animateArrival la animación se canceló", flightError);
    }
    flight.cancel();
    flyer.remove();
  }
  target.dataset["arrived"] = "";
  setTimeout(() => delete target.dataset["arrived"], 700);
}
