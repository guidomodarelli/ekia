/**
 * First-time tips, like Loom's: a bubble that points at ONE thing, a short title and one line, one button. Each one
 * shows once (remembered in this browser) and never two at a time. A floating surface over a dimmed page.
 */
import { Show, createContext, createSignal, onSettled, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./help.module.css";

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

const CoachContext = createContext<Coach>();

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

/**
 * The tips' layer and the context the page's pieces use to show one.
 *
 * @param props the page.
 * @returns the page with the layer.
 */
export function CoachProvider(props: { children: JSX.Element }): JSX.Element {
  const seenNow = new Set<string>();
  const [tip, setTip] = createSignal<CoachTip | null>(null);
  let bubble: HTMLDivElement | undefined;
  let ring: HTMLDivElement | undefined;
  let arrow: HTMLElement | undefined;
  let okButton: HTMLButtonElement | undefined;

  const seen = (key: string): boolean => seenNow.has(key) || storedSeen(key);
  const markSeen = (key: string): void => {
    seenNow.add(key);
    try {
      localStorage.setItem(key, "1");
    } catch (saveError) {
      console.warn(`video-page:coach no pudo guardar ${key}`, saveError);
    }
  };

  const position = (): void => {
    const current = tip();
    if (!current || !bubble || !ring || !arrow) return;
    const rect = current.target.getBoundingClientRect();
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

  const close = (): void => {
    const current = tip();
    if (!current) return;
    setTip(null);
    current.onDone?.();
  };

  const coach: Coach = {
    show(next) {
      if (tip() || seen(next.key) || !isShown(next.target) || document.querySelector("[data-modal-open]")) return false;
      markSeen(next.key);
      const rect = next.target.getBoundingClientRect();
      if (rect.bottom < 70 || rect.top > innerHeight - 70) next.target.scrollIntoView?.({ block: "center" });
      setTip(next);
      requestAnimationFrame(() => {
        position();
        okButton?.focus({ preventScroll: true });
      });
      return true;
    },
    seen,
    markSeen,
    isOpen: () => !!tip(),
  };

  /** Esc, Enter or the space bar close the tip (before the page's keys hear them). */
  const onKey = (event: KeyboardEvent): void => {
    if (!tip()) return;
    if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  };

  onSettled(() => {
    document.addEventListener("keydown", onKey, true);
    addEventListener("resize", position);
    addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      removeEventListener("resize", position);
      removeEventListener("scroll", position, true);
    };
  });

  return (
    <CoachContext value={coach}>
      {props.children}
      <Show when={tip()}>
        {(current) => (
          <>
            <div class={styles.coachBackdrop} onClick={close} />
            <div class={styles.coachRing} ref={(element) => (ring = element)} />
            <div
              class={styles.coach}
              ref={(element) => (bubble = element)}
              role="dialog"
              aria-modal="false"
              aria-labelledby="video-coach-title"
            >
              <i class={styles.coachArrow} ref={(element) => (arrow = element)} />
              <h2 id="video-coach-title" class={styles.coachTitle}>
                {current().title}
              </h2>
              <Show when={current().text}>
                <p class={styles.coachText}>{current().text}</p>
              </Show>
              <button type="button" class={styles.coachOk} ref={(element) => (okButton = element)} onClick={close}>
                Entendido
              </button>
            </div>
          </>
        )}
      </Show>
    </CoachContext>
  );
}

/**
 * The page's tips.
 *
 * @returns the coach {@link CoachProvider} created.
 */
export function useCoach(): Coach {
  return useContext(CoachContext);
}
