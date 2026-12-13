/**
 * First-time tips, like Loom's: a bubble that points at ONE thing, a short title and one line, one button. Each one
 * shows once (remembered in this browser) and never two at a time. A floating surface over a dimmed page: ReUI's
 * popover on its dark tokens (the `dark` class), so it stands out from the light page.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../../../ui/button.tsx";
import { createStore } from "../state/store.ts";
import { useStoreValue } from "../state/use-store-value.ts";

/** A tip to show. */
export interface CoachTip {
  key: string;
  target: HTMLElement;
  title: string;
  text?: string;
  onDone?: () => void;
}

/** The tips of the page. */
export interface Coach {
  /** Shows the tip if it was not seen and nothing else is showing. Returns whether it showed. */
  show(tip: CoachTip): boolean;
  seen(key: string): boolean;
  markSeen(key: string): void;
  isOpen(): boolean;
}

const CoachContext = createContext<Coach | null>(null);

/** Space around the thing pointed at, the gap to the bubble and the margin to the window's edge, in px. */
const RING_PADDING_PX = 8;
const BUBBLE_GAP_PX = 18;
const WINDOW_MARGIN_PX = 16;

function storedSeen(key: string): boolean {
  try {
    return !!localStorage.getItem(key);
  } catch (readError) {
    console.warn(`video-page:coach no pudo leer ${key}`, readError);
    return false;
  }
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** Whether the person can see the element: on the page and not inside something hidden. */
function isShown(element: HTMLElement): boolean {
  return element.isConnected && !element.closest("[hidden]");
}

/**
 * Where the bubble goes next to a rectangle: right, left, below or above, the first that fits; otherwise centered
 * at the bottom.
 *
 * @param target the rectangle of what it points at.
 * @param bubble the bubble's size.
 * @param view the window's size.
 * @returns the bubble's position and the side its arrow points from.
 */
export function placeBubble(
  target: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  bubble: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number; side: "r" | "l" | "b" | "t" | "" } {
  const gap = RING_PADDING_PX + BUBBLE_GAP_PX;
  const middleY = target.top + target.height / 2 - bubble.height / 2;
  const middleX = target.left + target.width / 2 - bubble.width / 2;
  const options: ["r" | "l" | "b" | "t", number, number, boolean][] = [
    ["r", target.right + gap, middleY, target.right + gap + bubble.width <= view.width - WINDOW_MARGIN_PX],
    ["l", target.left - gap - bubble.width, middleY, target.left - gap - bubble.width >= WINDOW_MARGIN_PX],
    ["b", middleX, target.bottom + gap, target.bottom + gap + bubble.height <= view.height - WINDOW_MARGIN_PX],
    ["t", middleX, target.top - gap - bubble.height, target.top - gap - bubble.height >= WINDOW_MARGIN_PX],
  ];
  const fits = options.find((option) => option[3]);
  const [side, left, top] = fits ?? [
    "" as const,
    (view.width - bubble.width) / 2,
    view.height - bubble.height - WINDOW_MARGIN_PX,
  ];
  const inside = (value: number, max: number): number => clamp(value, WINDOW_MARGIN_PX, max - WINDOW_MARGIN_PX);
  return { left: inside(left, view.width - bubble.width), top: inside(top, view.height - bubble.height), side };
}

/** Marks a tip as seen in this browser. */
function rememberSeen(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch (saveError) {
    console.warn(`video-page:coach no pudo guardar ${key}`, saveError);
  }
}

/**
 * Creates the page's coach: the tip showing now and the rules to show one.
 *
 * @returns the coach and the store with the tip on screen.
 */
function createCoach() {
  const seenNow = new Set<string>();
  const store = createStore<{ tip: CoachTip | null }>({ tip: null });
  const seen = (key: string): boolean => seenNow.has(key) || storedSeen(key);
  const markSeen = (key: string): void => {
    seenNow.add(key);
    rememberSeen(key);
  };
  const coach: Coach = {
    show(next) {
      if (store.get().tip || seen(next.key) || !isShown(next.target) || document.querySelector("[data-modal-open]"))
        return false;
      markSeen(next.key);
      const rect = next.target.getBoundingClientRect();
      if (rect.bottom < 70 || rect.top > innerHeight - 70) next.target.scrollIntoView?.({ block: "center" });
      store.set({ tip: next });
      return true;
    },
    seen,
    markSeen,
    isOpen: () => !!store.get().tip,
  };
  const close = (): void => {
    const current = store.get().tip;
    if (!current) return;
    store.set({ tip: null });
    current.onDone?.();
  };
  return { coach, store, close };
}

/**
 * The bubble, its ring around what it points at and the dimmed page behind.
 *
 * @param props the tip and how to close it.
 * @returns the layer.
 */
function CoachBubble({ tip, onClose }: { tip: CoachTip; onClose: () => void }) {
  const bubbleRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<HTMLElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const position = (): void => {
      const bubble = bubbleRef.current;
      const ring = ringRef.current;
      const arrow = arrowRef.current;
      if (!bubble || !ring || !arrow) return;
      const rect = tip.target.getBoundingClientRect();
      Object.assign(ring.style, {
        left: `${rect.left - RING_PADDING_PX}px`,
        top: `${rect.top - RING_PADDING_PX}px`,
        width: `${rect.width + 2 * RING_PADDING_PX}px`,
        height: `${rect.height + 2 * RING_PADDING_PX}px`,
      });
      const place = placeBubble(
        rect,
        { width: bubble.offsetWidth, height: bubble.offsetHeight },
        { width: innerWidth, height: innerHeight },
      );
      bubble.style.left = `${place.left}px`;
      bubble.style.top = `${place.top}px`;
      arrow.hidden = !place.side;
      Object.assign(arrow.style, { left: "", right: "", top: "", bottom: "" });
      if (place.side === "r" || place.side === "l") {
        arrow.style.top = `${clamp(rect.top + rect.height / 2 - place.top - 7, 22, bubble.offsetHeight - 36)}px`;
        arrow.style[place.side === "r" ? "left" : "right"] = "-6px";
      } else if (place.side) {
        arrow.style.left = `${clamp(rect.left + rect.width / 2 - place.left - 7, 22, bubble.offsetWidth - 36)}px`;
        arrow.style[place.side === "b" ? "top" : "bottom"] = "-6px";
      }
    };
    position();
    okRef.current?.focus({ preventScroll: true });
    addEventListener("resize", position);
    addEventListener("scroll", position, true);
    return () => {
      removeEventListener("resize", position);
      removeEventListener("scroll", position, true);
    };
  }, [tip]);

  return (
    <>
      <div className="fixed inset-0 z-(--layer-modal)" onClick={onClose} />
      <div
        ref={ringRef}
        // a ring of the page's background around what it points at, and the rest of the page dimmed with the text's color
        className="pointer-events-none fixed z-(--layer-modal) rounded-xl shadow-[0_0_0_3px_var(--background),0_0_0_9999px_color-mix(in_oklch,var(--foreground)_40%,transparent)] transition-[left,top,width,height] duration-200 motion-reduce:transition-none"
      />
      <div
        ref={bubbleRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="video-coach-title"
        className="dark fixed z-(--layer-modal) w-[min(300px,calc(100vw-32px))] animate-in rounded-xl bg-popover p-5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-200 fade-in-0 slide-in-from-bottom-1.5 motion-reduce:animate-none"
      >
        <i ref={arrowRef} className="absolute size-3.5 rotate-45 rounded-[3px] bg-popover" />
        <h2 id="video-coach-title" className="m-0 display-title text-[29px] leading-[1.15]">
          {tip.title}
        </h2>
        {tip.text ? <p className="mt-3 mb-0 text-[15px] leading-normal text-muted-foreground">{tip.text}</p> : null}
        <Button ref={okRef} size="lg" className="mt-6 w-full" onClick={onClose}>
          Entendido
        </Button>
      </div>
    </>
  );
}

/**
 * The tips' layer and the context the page's pieces use to show one.
 *
 * @param props the page.
 * @returns the page with the layer.
 */
export function CoachProvider({ children }: { children: ReactNode }) {
  const [{ coach, store, close }] = useState(createCoach);
  const tip = useStoreValue(store, (state) => state.tip);

  useEffect(() => {
    /** Esc, Enter or the space bar close the tip (before the page's keys hear them). */
    const onKey = (event: KeyboardEvent): void => {
      if (!store.get().tip) return;
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [store, close]);

  return (
    <CoachContext value={coach}>
      {children}
      {tip ? <CoachBubble tip={tip} onClose={close} /> : null}
    </CoachContext>
  );
}

/**
 * The page's tips.
 *
 * @returns the coach {@link CoachProvider} created.
 * @throws when used outside the provider.
 */
export function useCoach(): Coach {
  const coach = useContext(CoachContext);
  if (!coach) throw new Error("useCoach: falta <CoachProvider> (lo pone la página del video)");
  return coach;
}
