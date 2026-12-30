/**
 * Puts «Claude atento» on the page (the React app's layout mounts it, components/faro-dock.tsx): the floating
 * button, and the check that moves it up above a bar fixed at the bottom of the page (the library's bulk bar,
 * the phone's video controls) so it never covers their controls, that moves it beside a side
 * panel the page marks (the video page's comments column on the computer), and leaves only the light (or nothing) where
 * the light and the switch would cover a control of the page.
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

/** Which bars at the bottom count: the ones there now, or only the fixed ones, which stay at the page's end too. */
type BottomBars = "current" | "fixed";

/** The fixed element (or its fixed ancestor) under a point, if it is a bar and not the button nor a full-screen layer. */
function fixedBarAt(doc: Document, dock: HTMLElement, x: number, y: number, bars: BottomBars): DOMRect | null {
  const view = doc.defaultView!;
  for (const element of doc.elementsFromPoint(x, y)) {
    if (dock.contains(element)) continue;
    for (let node: Element | null = element; node && node !== doc.documentElement; node = node.parentElement) {
      const position = view.getComputedStyle(node).position,
        rect = node.getBoundingClientRect();
      // a fixed bar, or a sticky one stuck to the bottom (the composer of Guiones)
      const isBottomBar =
        position === "fixed" ||
        (bars === "current" && position === "sticky" && rect.bottom >= view.innerHeight - STUCK_TO_BOTTOM_PX);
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
export function bottomAboveBars(doc: Document, dock: AttentiveDock, bars: BottomBars = "current"): number | null {
  const view = doc.defaultView!;
  if (dock.root.hidden) return null;
  const previousBottom = dock.root.style.bottom;
  dock.root.style.bottom = ""; // measure from its own place
  const rect = dock.bar.getBoundingClientRect();
  dock.root.style.bottom = previousBottom;
  let top = Infinity;
  for (const x of [rect.left + 4, rect.left + rect.width / 2, rect.right - 4])
    for (const y of [rect.top + 4, rect.top + rect.height / 2, rect.bottom - 4, view.innerHeight - 4]) {
      const bar = fixedBarAt(doc, dock.root, x, y, bars);
      if (bar) top = Math.min(top, bar.top);
    }
  return top === Infinity ? null : view.innerHeight - top + GAP_ABOVE_BAR_PX;
}

/**
 * The attribute of a side panel the button goes beside instead of over (the video page's comments column on the
 * computer: a column as tall as the screen, with «Comentar» at its bottom right, where the button hid in all its sizes
 * because the page does not scroll, 30/11/2026).
 */
export const SIDE_PANEL_ATTRIBUTE = "data-attentive-beside";
/** The space between a side panel's left edge and the button beside it. */
const GAP_BESIDE_PANEL_PX = 16;

/** Whether two boxes overlap. */
const boxesOverlap = (first: DOMRect, second: DOMRect): boolean =>
  first.left < second.right && second.left < first.right && first.top < second.bottom && second.top < first.bottom;

/**
 * Where the button has to go so it sits beside the page's side panel (`[data-attentive-beside]`) instead of over
 * it: px from the right (the panel's left edge and a gap), or `null` for its corner. Only a panel on the window's right
 * half that is under the button's own place counts: on the phone the same column goes under the video, as wide as the
 * screen, and the button keeps its corner.
 */
export function rightBesidePanel(doc: Document, dock: AttentiveDock): number | null {
  if (dock.root.hidden) return null;
  const sidePanel = doc.querySelector<HTMLElement>(`[${SIDE_PANEL_ATTRIBUTE}]`);
  if (!sidePanel) return null;
  const previousRight = dock.root.style.right;
  dock.root.style.right = ""; // measure from its own place
  const ownPlace = dock.bar.getBoundingClientRect();
  dock.root.style.right = previousRight;
  const panelBox = sidePanel.getBoundingClientRect();
  // the window's width without its scrollbar: what a fixed element's `right` counts from
  const windowWidth = (doc.scrollingElement ?? doc.documentElement).clientWidth;
  const isOnRightSide = panelBox.width > 0 && panelBox.left >= windowWidth / 2;
  return isOnRightSide && boxesOverlap(panelBox, ownPlace) ? windowWidth - panelBox.left + GAP_BESIDE_PANEL_PX : null;
}

/** The attribute of the place a page keeps for the button: the left end of the document chat input. */
export const SEAT_ATTRIBUTE = "data-attentive-seat";

const seatOf = (doc: Document): HTMLElement | null => doc.querySelector<HTMLElement>(`[${SEAT_ATTRIBUTE}]`);

/** Puts the button, compact, in the place the page keeps for it. That place takes the button's size. */
function sit(doc: Document, dock: AttentiveDock, seat: HTMLElement): void {
  dock.setSize("light");
  const bar = dock.bar.getBoundingClientRect();
  seat.style.width = `${Math.ceil(bar.width)}px`;
  seat.style.height = `${Math.ceil(bar.height)}px`;
  const place = seat.getBoundingClientRect();
  dock.moveLeftTo((doc.scrollingElement ?? doc.documentElement).clientWidth - place.right);
  dock.liftTo(doc.defaultView!.innerHeight - place.bottom);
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
  "a[href],button,input,select,textarea,label,summary,[contenteditable=true],[data-script-phrase],[role=button],[role=switch],[role=option],[tabindex]:not([tabindex='-1'])";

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
    // Inline phrases wrap. The middle of the whole box can be empty even when an earlier line is covered.
    const lines = control.hasAttribute("data-script-phrase") ? control.getClientRects() : null;
    for (const box of lines?.length ? lines : [control.getBoundingClientRect()]) {
      const left = Math.max(box.left, area.left);
      const right = Math.min(box.right, area.right);
      const top = Math.max(box.top, area.top);
      const bottom = Math.min(box.bottom, area.bottom);
      if (right <= left || bottom <= top) continue;
      // on a page that scrolls, a control in its flow counts only if the button covers a good part of it: a drawing tool
      // or «✓ Bien» under it when the page opens (29/11/2026), not the corner of a list's row, which still takes the tap
      // and fills the phone's screen (counting those, the button was always hidden, 29/11/2026).
      // Even a small overlap hides the native menu arrow or the selected option or the insertion point on a wide editing field.
      // The page's main action (the default Button) is read whole too: «Comentar en 00:12».
      const keptWhole = control.matches(
        'input,select,textarea,button[aria-pressed],[data-variant="default"],[role="combobox"],[role="option"],[contenteditable="true"],[data-script-phrase]',
      );
      if (!keptWhole && scrolls && !staysWhenScrolling(doc, control)) {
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
  }
  return false;
}

/** Below this width (Tailwind's `sm`) the screen is a phone's: every pixel the closed bar takes covers text. */
const PHONE_MAX_WIDTH_PX = 640;

/**
 * The biggest size of the closed bar that does not cover a control of the page where it is now (the review's tools
 * and reactions, editable phrases, a sidebar's links): the full controls, the name with the switch in the panel,
 * or hidden. On the phone it starts with the compact version.
 */
export function sizeThatFits(doc: Document, dock: AttentiveDock): DockSize {
  if (dock.root.hidden) return dock.size();
  const current = dock.size();
  const isPhone = (doc.scrollingElement ?? doc.documentElement).clientWidth < PHONE_MAX_WIDTH_PX;
  const sizes: readonly DockSize[] = isPhone ? ["light"] : ["normal", "light"];
  const fits = sizes.find((size) => !coversControlsAt(doc, dock, size)) ?? "hidden";
  dock.setSize(current); // measuring left it at another size
  return fits;
}

/**
 * Room at the page's end for the button, when the page scrolls: the last control (the review's «Comentar») can go
 * above the button instead of under it, and does not end stuck to the screen's edge. A page that fits in the screen
 * gets none (it would start scrolling just for that). A sticky bar the button is above now adds nothing: at the page's
 * end it goes back to its place, and the room it had added would go with it, making the page jump.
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
  /** What the button takes up at the page's end, wherever it is now. */
  const roomAtPageEnd = (): number => {
    const currentBottom = dock.root.style.bottom;
    dock.liftTo(bottomAboveBars(doc, dock, "fixed"));
    const { top } = dock.bar.getBoundingClientRect();
    dock.root.style.bottom = currentBottom;
    return Math.ceil(view.innerHeight - top + GAP_ABOVE_BAR_PX);
  };
  const apply = (): void => {
    const target = roomHost(doc);
    if (target !== host) {
      release();
      host = target;
      previous = target.style.paddingBottom;
    }
    const room = !dock.root.hidden && !seatOf(doc) && pageScrolls(doc) ? `${roomAtPageEnd()}px` : "";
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
 * @param onPageChange Reposition immediately when navigation replaces a sticky composer.
 * @returns how to take the button and its listeners out (the React app's layout calls it when it unmounts).
 */
export function mountDockOnPage(
  win: Window,
  store: AttentiveStore,
  onPageChange?: (listener: () => void) => () => void,
): () => void {
  const doc = win.document;
  const dock = mountAttentiveDock(doc, store, {
    get currentVid() {
      return currentVideo(win.location.pathname);
    },
    now: () => Date.now(),
  });
  const room = reserveRoomBelow(doc, dock);
  // the chat grows with what the person writes and with the on-screen keyboard
  const seatMoves = typeof ResizeObserver === "function" ? new ResizeObserver(() => scheduleFit()) : null;
  let watched: Element | null = null;
  const fitToPage = (): void => {
    room.apply();
    const seat = seatOf(doc);
    dock.setEmbedded(!!seat);
    const around = seat?.offsetParent ?? null;
    if (around !== watched) {
      seatMoves?.disconnect();
      if (around) seatMoves?.observe(around);
      // The footer can move the field without resizing the field itself.
      const chat = seat?.closest("[data-attentive-chat]");
      if (chat) seatMoves?.observe(chat);
      watched = around;
    }
    if (seat && !dock.root.hidden) return sit(doc, dock, seat);
    dock.moveLeftTo(rightBesidePanel(doc, dock));
    dock.liftTo(bottomAboveBars(doc, dock));
    if (!dock.isOpen()) dock.setSize(sizeThatFits(doc, dock)); // open, the person is using it: it stays as it is
  };
  const fitTimer = win.setInterval(() => {
    if (!doc.hidden) fitToPage();
  }, BOTTOM_BAR_CHECK_MS);
  win.addEventListener("resize", fitToPage);
  let frame = 0;
  const scheduleFit = () => {
    if (frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      fitToPage();
    });
  };
  const stopHearing = store.subscribe(scheduleFit);
  const stopWatchingPages = onPageChange?.(scheduleFit);
  return () => {
    stopHearing();
    stopWatchingPages?.();
    if (frame) win.cancelAnimationFrame(frame);
    win.clearInterval(fitTimer);
    seatMoves?.disconnect();
    win.removeEventListener("resize", fitToPage);
    room.remove();
    dock.unmount();
  };
}
