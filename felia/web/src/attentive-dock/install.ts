/**
 * Sets up «Claude atento» on a real page: the store over `fetch` (with the owner's session), the floating button once
 * the body exists, and the check that moves it up above a bar fixed at the bottom of the page (the library's bulk bar,
 * the phone's tabs and buttons in Felia Lite, `/lite`) so it never covers their controls, and takes a smaller size where the
 * full one would cover a control of the page.
 */
import { type AttentiveRequest, type AttentiveStore, createAttentiveStore } from "./store";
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

/** The owner's session, as every page reads it (`felia_token`; in the local Felia the server sets «local»). */
function sessionToken(): string {
  try {
    return localStorage.getItem("felia_token") || "";
  } catch (storageError) {
    console.warn("attentive-dock:install no pudo leer felia_token", storageError);
    return "";
  }
}

/** `/api/atento` through `fetch`, with the session. Without a session it answers 401 without asking. */
export const fetchAttentive: AttentiveRequest = async (method, body) => {
  const token = sessionToken();
  if (!token) return { status: 401, body: null };
  const response = await fetch("/api/atento", {
    method,
    cache: "no-store",
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};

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
 * place. It looks under the button's own place, closed.
 */
export function bottomAboveBars(doc: Document, dock: AttentiveDock): number | null {
  const view = doc.defaultView!,
    toggle = dock.root.querySelector<HTMLElement>("[data-atento-abrir]");
  if (dock.root.hidden || !toggle) return null;
  const previousBottom = dock.root.style.bottom;
  dock.root.style.bottom = ""; // measure from its own place
  const rect = toggle.getBoundingClientRect();
  dock.root.style.bottom = previousBottom;
  let top = Infinity;
  for (const x of [rect.left + 4, rect.left + rect.width / 2, rect.right - 4])
    for (const y of [rect.top + 4, rect.top + rect.height / 2, rect.bottom - 4, view.innerHeight - 4]) {
      const bar = fixedBarAt(doc, dock.root, x, y);
      if (bar) top = Math.min(top, bar.top);
    }
  return top === Infinity ? null : view.innerHeight - top + GAP_ABOVE_BAR_PX;
}

/** Whether the page scrolls, without the room the button itself reserved at its end (see `reserveRoomBelow`). */
export function pageScrolls(doc: Document): boolean {
  const scroller = doc.scrollingElement ?? doc.documentElement;
  const reserved = parseFloat(doc.body.style.paddingBottom) || 0;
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

/** What counts as a control of the page: what the person taps or types in. */
const PAGE_CONTROLS =
  "a[href],button,input,select,textarea,label,summary,[role=button],[role=switch],[tabindex]:not([tabindex='-1'])";

/**
 * Whether the closed button, at this size, covers a control of the page where it is now: a control whose box overlaps
 * the button's and that is really there under it (not clipped by a list that scrolled it away). It compares boxes
 * instead of sampling a few points, which missed short controls between the points (the people's legend under the
 * video, 29/11/2026).
 */
function coversControlsAt(doc: Document, dock: AttentiveDock, toggle: HTMLElement, size: DockSize): boolean {
  dock.setSize(size);
  const area = toggle.getBoundingClientRect();
  const scrolls = pageScrolls(doc);
  for (const control of doc.querySelectorAll<HTMLElement>(PAGE_CONTROLS)) {
    if (dock.root.contains(control)) continue;
    // on a page that scrolls, a control in its flow goes out from under the button with a swipe (and the page's end
    // has room for it, see `reserveRoomBelow`): only the ones that stay put count. Without this, on the phone some
    // control was always under it and the button hid (29/11/2026).
    if (scrolls && !staysWhenScrolling(doc, control)) continue;
    const box = control.getBoundingClientRect();
    const left = Math.max(box.left, area.left);
    const right = Math.min(box.right, area.right);
    const top = Math.max(box.top, area.top);
    const bottom = Math.min(box.bottom, area.bottom);
    if (right <= left || bottom <= top) continue;
    const under = doc.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
    if (under.some((element) => control.contains(element))) return true;
  }
  return false;
}

/**
 * The biggest size of the closed button that does not cover a control of the page where it is now (the review's tools
 * and reactions, a sidebar's links): full, minimal (like on the phone), only the light or hidden.
 */
export function sizeThatFits(doc: Document, dock: AttentiveDock): DockSize {
  const toggle = dock.root.querySelector<HTMLElement>("[data-atento-abrir]");
  if (dock.root.hidden || !toggle) return dock.size();
  const current = dock.size();
  const fits =
    (["completo", "minimo", "luz"] as const).find((size) => !coversControlsAt(doc, dock, toggle, size)) || "oculto";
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
  const body = doc.body,
    view = doc.defaultView!;
  const previous = body.style.paddingBottom;
  let reserved = "";
  const apply = (): void => {
    const toggle = dock.root.querySelector<HTMLElement>("[data-atento-abrir]");
    const room =
      toggle && !dock.root.hidden && pageScrolls(doc)
        ? `${Math.ceil(view.innerHeight - toggle.getBoundingClientRect().top + GAP_ABOVE_BAR_PX)}px`
        : "";
    if (room === reserved) return;
    reserved = room;
    body.style.paddingBottom = room || previous;
  };
  return {
    apply,
    remove: () => {
      body.style.paddingBottom = previous;
    },
  };
}

/** This page's video, on the review (`/v/<id>`). */
const currentVideo = (path: string): string | null => /^\/v\/([a-f0-9]{10})(?:\/|$)/.exec(path)?.[1] || null;

/**
 * The store of «Claude atento» for a page: `GET /api/atento` with the session, quiet while the tab is hidden.
 *
 * @param win the page's window.
 * @returns the store (it starts asking with `start()`).
 */
export function createPageAttentiveStore(win: Window): AttentiveStore {
  return createAttentiveStore({ request: fetchAttentive, isHidden: () => win.document.hidden });
}

/**
 * Puts the floating button in a page that has its body, with the check that keeps it off the page's bars and
 * controls. The video it calls «este video» is read from the address on every paint, so it also follows the Solid
 * app's navigation.
 *
 * @param win the page's window.
 * @param store the page's store.
 * @returns how to take the button and its listeners out (the Solid app's layout calls it when it unmounts).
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

/**
 * Sets up «Claude atento» on an old page: the store starts asking right away and the button appears when the body exists.
 *
 * @param win the page's window.
 * @returns the store the page's own scripts can read (`window.feliaAttentive`).
 */
export function installAttentiveDock(win: Window): AttentiveStore {
  const doc = win.document;
  const store = createPageAttentiveStore(win);
  const mount = (): void => {
    mountDockOnPage(win, store);
  };
  if (doc.body) mount();
  else doc.addEventListener("DOMContentLoaded", mount, { once: true });
  doc.addEventListener("visibilitychange", () => {
    if (!doc.hidden) void store.refresh();
  });
  void store.start();
  return store;
}
