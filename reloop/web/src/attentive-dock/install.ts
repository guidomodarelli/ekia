/**
 * Puts «Claude atento» on the page (the React app's layout mounts it, components/claude-attentive-dock.tsx): the floating
 * button, and the check that moves it up above a bar fixed at the bottom of the page (the library's bulk bar,
 * the phone's tabs and buttons in Reloop Lite, `/lite`) so it never covers their controls, and leaves only the light (or
 * nothing) where the light and the switch would cover a control of the page.
 */
import type { AttentiveStore } from "./store";
import type { DockSize } from "./styles";
import { type AttentiveDock, mountAttentiveDock } from "./view";

/** How often it checks the bars at the bottom (they appear and go without the button hearing it). */
export const BOTTOM_BAR_CHECK_MS = 500;
/** The space between a bar at the bottom and the button above it. */
const GAP_ABOVE_BAR_PX = 10;
/** A fixed element this tall is a full-screen layer (the recorder, a sheet): the button stays under it, it does not climb. */
const FULL_SCREEN_SHARE = 0.5;
/** A sticky element whose bottom is this close to the window's is a bar stuck to the bottom. */
const STUCK_TO_BOTTOM_PX = 24;

/** The fixed element (or its fixed ancestor) under a point, if it is a bar and not the button nor a full-screen layer. */
function fixedBarAt(doc: Document, dock: HTMLElement, x: number, y: number): DOMRect | null {
  const view = doc.defaultView!;
  for (const element of doc.elementsFromPoint(x, y)) {
    if (dock.contains(element)) continue;
    for (let node: Element | null = element; node && node !== doc.documentElement; node = node.parentElement) {
      const position = view.getComputedStyle(node).position,
        rect = node.getBoundingClientRect();
      // a fixed bar, or a sticky one stuck to the bottom (the composer of Guiones)
      const isBottomBar =
        position === "fixed" || (position === "sticky" && rect.bottom >= view.innerHeight - STUCK_TO_BOTTOM_PX);
      if (!isBottomBar) continue;
      if (rect.height > 0 && rect.height < view.innerHeight * FULL_SCREEN_SHARE) return rect;
      break;
    }
  }
  return null;
}

/**
 * Where the button has to go so it does not cover a bar fixed at the bottom: px from the bottom, or `null` for its
 * place. It looks under the closed bar's own place.
 */
export function bottomAboveBars(doc: Document, dock: AttentiveDock): number | null {
  const view = doc.defaultView!;
  if (dock.root.hidden) return null;
  const previousBottom = dock.root.style.bottom;
  dock.root.style.bottom = ""; // measure from its own place
  const rect = dock.bar.getBoundingClientRect();
  dock.root.style.bottom = previousBottom;
  let top = Infinity;
  for (const x of [rect.left + 4, rect.left + rect.width / 2, rect.right - 4])
    for (const y of [rect.top + 4, rect.top + rect.height / 2, rect.bottom - 4, view.innerHeight - 4]) {
      const bar = fixedBarAt(doc, dock.root, x, y);
      if (bar) top = Math.min(top, bar.top);
    }
  return top === Infinity ? null : view.innerHeight - top + GAP_ABOVE_BAR_PX;
}

/** The attribute of the element that takes the button's room at the page's end (the content's column). */
export const ROOM_HOST_ATTRIBUTE = "data-attentive-room";

/**
 * Where the button reserves its room at the page's end: the content's column (`[data-attentive-room]`, SidebarLayout's)
 * or, in a page without one, the body. Not the body when there is a column: the room would fall outside the frame and
 * the sticky sidebar would end before the page does, leaving a blank strip under it (29/11/2026).
 */
function roomHost(doc: Document): HTMLElement {
  return doc.querySelector<HTMLElement>(`[${ROOM_HOST_ATTRIBUTE}]`) ?? doc.body;
}

/** Whether the page scrolls, without the room the button itself reserved at its end (see `reserveRoomBelow`). */
export function pageScrolls(doc: Document): boolean {
  const scroller = doc.scrollingElement ?? doc.documentElement;
  const reserved = parseFloat(roomHost(doc).style.paddingBottom) || 0;
  return scroller.scrollHeight - reserved > scroller.clientHeight + 1;
}

/** Whether the element stays put when the page scrolls (it or an ancestor is fixed or sticky). */
function staysWhenScrolling(doc: Document, element: Element): boolean {
  const view = doc.defaultView!;
  for (let node: Element | null = element; node && node !== doc.documentElement; node = node.parentElement) {
    const position = view.getComputedStyle(node).position;
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

/**
 * How much of a control in the page's flow the button has to cover for it to count: the small controls it covered on
 * the phone went from 21% (the corner of «✓ Bien» under the light alone) to 90% (a drawing tool); a list's row, which
 * still takes the tap elsewhere, stays under 10%.
 */
const COVERED_SHARE = 0.15;

/** What counts as a control of the page: what the person taps or types in. */
const PAGE_CONTROLS =
  "a[href],button,input,select,textarea,label,summary,[role=button],[role=switch],[tabindex]:not([tabindex='-1'])";

/**
 * Whether the closed button, at this size, covers a control of the page where it is now: a control whose box overlaps
 * the button's and that is really there under it (not clipped by a list that scrolled it away). It compares boxes
 * instead of sampling a few points, which missed short controls between the points (the people's legend under the
 * video, 29/11/2026).
 */
function coversControlsAt(doc: Document, dock: AttentiveDock, size: DockSize): boolean {
  dock.setSize(size);
  const area = dock.bar.getBoundingClientRect();
  const scrolls = pageScrolls(doc);
  for (const control of doc.querySelectorAll<HTMLElement>(PAGE_CONTROLS)) {
    if (dock.root.contains(control)) continue;
    const box = control.getBoundingClientRect();
    const left = Math.max(box.left, area.left);
    const right = Math.min(box.right, area.right);
    const top = Math.max(box.top, area.top);
    const bottom = Math.min(box.bottom, area.bottom);
    if (right <= left || bottom <= top) continue;
    // on a page that scrolls, a control in its flow counts only if the button covers a good part of it: a drawing tool
    // or «✓ Bien» under it when the page opens (29/11/2026), not the corner of a list's row, which still takes the tap
    // and fills the phone's screen (counting those, the button was always hidden, 29/11/2026).
    if (scrolls && !staysWhenScrolling(doc, control)) {
      const coveredShare = ((right - left) * (bottom - top)) / (box.width * box.height);
      if (coveredShare < COVERED_SHARE) continue;
    }
    // really there: the first thing seen at that point (leaving out the button) is the control, not something on top
    // of it (a list's row over the «Eliminar» it hides, 29/11/2026) nor a list that scrolled it away
    const seen = doc
      .elementsFromPoint((left + right) / 2, (top + bottom) / 2)
      .find((element) => !dock.root.contains(element));
    if (seen && control.contains(seen)) return true;
  }
  return false;
}

/**
 * The biggest size of the closed bar that does not cover a control of the page where it is now (the review's tools
 * and reactions, a sidebar's links): the light and the switch, only the light (the switch goes into the panel) or hidden.
 */
export function sizeThatFits(doc: Document, dock: AttentiveDock): DockSize {
  if (dock.root.hidden) return dock.size();
  const current = dock.size();
  const fits = (["normal", "light"] as const).find((size) => !coversControlsAt(doc, dock, size)) || "hidden";
  dock.setSize(current); // measuring left it at another size
  return fits;
}

/**
 * Room at the page's end for the button, when the page scrolls: the last control (the review's «Comentar») can go
 * above the button instead of under it, and does not end stuck to the screen's edge. A page that fits in the screen
 * gets none (it would start scrolling just for that).
 *
 * @returns `apply` (measure again and set it) and `remove` (give the page back its own padding).
 */
function reserveRoomBelow(doc: Document, dock: AttentiveDock): { apply: () => void; remove: () => void } {
  const view = doc.defaultView!;
  // the element holding the room and its own padding, given back when the room moves (the app changed page) or goes
  let host: HTMLElement | null = null;
  let previous = "";
  let reserved = "";
  const release = (): void => {
    if (host) host.style.paddingBottom = previous;
    host = null;
    reserved = "";
  };
  const apply = (): void => {
    const target = roomHost(doc);
    if (target !== host) {
      release();
      host = target;
      previous = target.style.paddingBottom;
    }
    const room =
      !dock.root.hidden && pageScrolls(doc)
        ? `${Math.ceil(view.innerHeight - dock.bar.getBoundingClientRect().top + GAP_ABOVE_BAR_PX)}px`
        : "";
    if (room === reserved) return;
    reserved = room;
    target.style.paddingBottom = room || previous;
  };
  return { apply, remove: release };
}

/** This page's video, on the review (`/v/<id>`). */
const currentVideo = (path: string): string | null => /^\/v\/([a-f0-9]{10})(?:\/|$)/.exec(path)?.[1] || null;

/**
 * Puts the floating button in a page that has its body, with the check that keeps it off the page's bars and
 * controls. The video it calls «este video» is read from the address on every paint, so it also follows the React
 * app's navigation.
 *
 * @param win the page's window.
 * @param store the page's store.
 * @returns how to take the button and its listeners out (the React app's layout calls it when it unmounts).
 */
export function mountDockOnPage(win: Window, store: AttentiveStore): () => void {
  const doc = win.document;
  const dock = mountAttentiveDock(doc, store, {
    get currentVid() {
      return currentVideo(win.location.pathname);
    },
    now: () => Date.now(),
  });
  const room = reserveRoomBelow(doc, dock);
  const fitToPage = (): void => {
    room.apply();
    dock.liftTo(bottomAboveBars(doc, dock));
    if (!dock.isOpen()) dock.setSize(sizeThatFits(doc, dock)); // open, the person is using it: it stays as it is
  };
  const fitTimer = win.setInterval(() => {
    if (!doc.hidden) fitToPage();
  }, BOTTOM_BAR_CHECK_MS);
  win.addEventListener("resize", fitToPage);
  const stopHearing = store.subscribe(() => win.requestAnimationFrame(fitToPage));
  return () => {
    stopHearing();
    win.clearInterval(fitTimer);
    win.removeEventListener("resize", fitToPage);
    room.remove();
    dock.root.remove();
  };
}
