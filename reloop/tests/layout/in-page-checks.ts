/**
 * What the layout checks ask the page, in the page itself (`page.evaluate`): whether something is in view without
 * scrolling and which buttons and links have no text to read. Only what a person sees counts: an element covered by
 * another, cut off by a scrolled container or outside the viewport is not in view.
 */
import type { Locator, Page } from "playwright-core";

/** Where an element is and whether the person can see its beginning right now. */
export interface InViewResult {
  inView: boolean;
  top: number;
  bottom: number;
  viewportHeight: number;
  /** What is at the element's first pixels instead of it, when it is covered. */
  coveredBy: string | null;
}

/** How long a screen may take to draw its protagonist: with the whole suite running (workerd servers, jsdom) the machine is busy. */
const PAGE_DRAWN_TIMEOUT_MS = 60_000;

/** How far from the element's edges the check looks: its first pixels are what the person sees first. */
const PROBE_OFFSET_PX = 8;

/**
 * Whether `target` is in view with no scroll: one of a few points of it (its corners a few pixels in and its center)
 * is inside the viewport and is what the browser paints there. A point that lands on something else (a card's
 * buttons over its link) does not count against the element while another point shows it; an element covered
 * everywhere, cut off by a scrolled container or outside the viewport is not in view.
 *
 * @param target the element to find (the first match).
 * @returns where it is and whether it is in view.
 */
export async function inViewWithoutScrolling(target: Locator): Promise<InViewResult> {
  await target.first().waitFor({ state: "attached", timeout: PAGE_DRAWN_TIMEOUT_MS });
  return target.first().evaluate((element, offset): InViewResult => {
    const box = element.getBoundingClientRect();
    const xs = [box.left + offset, (box.left + box.right) / 2, box.right - offset].map((x) =>
      Math.max(box.left, Math.min(x, box.right - 1)),
    );
    const ys = [box.top + offset, (box.top + Math.min(box.bottom, window.innerHeight)) / 2].map((y) =>
      Math.max(box.top, Math.min(y, box.bottom - 1)),
    );
    let coveredBy: string | null = null;
    // `opacity: 0` (on it or on an ancestor) and `visibility: hidden` keep the box and the hit test but paint nothing
    let inView = false;
    const painted = element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    for (const x of xs) {
      for (const y of ys) {
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        // only a hit on the element itself (or inside it) proves it is painted there: a hit on an ancestor does not
        if (hit && element.contains(hit)) inView = true;
        else if (hit && !coveredBy) {
          coveredBy = `${hit.tagName.toLowerCase()}${hit.className ? `.${String(hit.className).split(" ")[0]}` : ""}`;
        }
      }
    }
    return {
      inView: inView && painted,
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      viewportHeight: window.innerHeight,
      coveredBy,
    };
  }, PROBE_OFFSET_PX);
}

/** A button or link the page shows with an icon and no text. */
export interface IconOnlyControl {
  /** The marker `data-icon-only-check` the check put on it, to find it again. */
  marker: string;
  /** What it is, for the message: its tag and what identifies it. */
  description: string;
  /** Its accessible name (empty when it has none). */
  accessibleName: string;
  /** A disabled control gets no pointer or focus: it needs its name, and its tooltip is not asked of it. */
  disabled: boolean;
}

const MARKER_ATTRIBUTE = "data-icon-only-check";

/**
 * Finds every button and link in view that shows no text, and marks each with `data-icon-only-check="<n>"`.
 *
 * @param page the page.
 * @returns the controls with their accessible name.
 */
export function findIconOnlyControls(page: Page): Promise<IconOnlyControl[]> {
  return page.evaluate((markerAttribute): IconOnlyControl[] => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page: it cannot live outside this function
    const hasVisibleText = (control: Element): boolean => {
      // a text is read only when it is drawn: not `display: none`, `visibility: hidden` or transparent, and not cut
      // down to nothing (the `sr-only` recipe: 1px, `clip`, `clip-path`, `overflow: hidden` on a tiny box)
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page: it cannot live outside this function
      const isCutDown = (element: Element): boolean => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const clipsContent =
          style.overflow !== "visible" || style.overflowX !== "visible" || style.overflowY !== "visible";
        return (
          (style.clip !== "auto" &&
            /rect\(\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\s*\)|rect\(\s*1px[ ,]+1px[ ,]+1px[ ,]+1px\s*\)/.test(
              style.clip,
            )) ||
          (style.clipPath !== "none" && /inset\(\s*(50|100)%/.test(style.clipPath)) ||
          (clipsContent && (box.width <= 1 || box.height <= 1))
        );
      };
      const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const holder = node.parentElement;
        if (!holder || !holder.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        let cut = false;
        for (
          let element: Element | null = holder;
          element;
          element = element === control ? null : element.parentElement
        ) {
          if (isCutDown(element)) cut = true;
        }
        if (cut) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (box.width > 1 && box.height > 1) return true;
      }
      return false;
    };
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page: it cannot live outside this function
    const nameOf = (control: Element): string => {
      const labelledBy = control.getAttribute("aria-labelledby");
      if (labelledBy) {
        const text = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
          .join(" ")
          .trim();
        if (text) return text;
      }
      return (
        control.getAttribute("aria-label")?.trim() ||
        control.textContent?.trim() ||
        control.querySelector("img[alt]")?.getAttribute("alt")?.trim() ||
        control.querySelector("svg title")?.textContent?.trim() ||
        control.getAttribute("title")?.trim() ||
        ""
      );
    };
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page: it cannot live outside this function
    const isShown = (control: Element): boolean => {
      const box = control.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return false;
      if (control.closest("[hidden], [aria-hidden='true'], [inert]")) return false;
      // transparent (it appears on hover) or `visibility: hidden`, on it or on an ancestor: nobody can see it
      return control.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    };
    const found: IconOnlyControl[] = [];
    // switches, checkboxes, radios and tabs are form controls: their label is the text next to them, not an icon
    const controls = document.querySelectorAll(
      "button:not([role='switch'], [role='checkbox'], [role='radio'], [role='tab']), a[href], [role='button'], [role='link']",
    );
    controls.forEach((control, index) => {
      if (!isShown(control) || hasVisibleText(control)) return;
      const marker = String(index);
      control.setAttribute(markerAttribute, marker);
      const identity =
        control.getAttribute("href") ?? control.getAttribute("data-slot") ?? control.className.toString().slice(0, 40);
      found.push({
        marker,
        description: `<${control.tagName.toLowerCase()}> ${identity}`.trim(),
        accessibleName: nameOf(control),
        disabled: control.matches(":disabled, [aria-disabled='true']"),
      });
    });
    return found;
  }, MARKER_ATTRIBUTE);
}

/**
 * Whether pointing at the control, or else focusing it, opens its own tooltip with text (the trigger points at it with `aria-describedby` while it is open:
 * a tooltip left from the previous control does not count).
 *
 * @param page the page.
 * @param control a control {@link findIconOnlyControls} marked.
 * @returns the tooltip's text, or null when none showed.
 */
export async function tooltipOf(page: Page, control: IconOnlyControl): Promise<string | null> {
  const selector = `[${MARKER_ATTRIBUTE}="${control.marker}"]`;
  const target = page.locator(selector);
  const anyTooltip = page.locator('[data-slot="tooltip-content"]');
  const closeEveryTooltip = async () => {
    await page.mouse.move(0, 0);
    await anyTooltip
      .first()
      .waitFor({ state: "hidden", timeout: 1_500 })
      .catch(() => undefined);
  };
  const openTooltipText = async (): Promise<string | null> => {
    try {
      await page.waitForFunction(
        // Radix points the trigger at its tooltip only while it is open (its `data-state` can belong to a menu on the same button)
        (markedSelector) => {
          const describedBy = document.querySelector(markedSelector)?.getAttribute("aria-describedby");
          return !!describedBy && !!document.getElementById(describedBy)?.closest('[data-slot="tooltip-content"]');
        },
        selector,
        { timeout: 1_500 },
      );
      // the content this trigger points to (Radix sets aria-describedby while it is open), not a previous one still fading
      const text = await page.evaluate((markedSelector) => {
        const describedBy = document.querySelector(markedSelector)?.getAttribute("aria-describedby");
        return describedBy ? (document.getElementById(describedBy)?.textContent ?? "") : "";
      }, selector);
      return text.trim() || null;
    } catch {
      return null;
    }
  };
  await closeEveryTooltip();
  try {
    await target.hover({ timeout: 2_000 });
  } catch {
    // the pointer cannot reach it (covered or disabled): the keyboard focus below is the other way
  }
  const onHover = await openTooltipText();
  if (onHover) return onHover;
  await closeEveryTooltip();
  try {
    await target.focus({ timeout: 2_000 });
  } catch {
    return null;
  }
  return openTooltipText();
}

/** Measure tracking in em so the same rule applies to the page and the smaller dialog heading. */
export async function typography(locator: Locator) {
  return locator.evaluate(async (element) => {
    await document.fonts.ready;
    const style = getComputedStyle(element);
    return {
      family: style.fontFamily.split(",")[0]?.replaceAll('"', ""),
      weight: style.fontWeight,
      tracking:
        style.letterSpacing === "normal"
          ? 0
          : Number.parseFloat(style.letterSpacing) / Number.parseFloat(style.fontSize),
    };
  });
}

/**
 * The page's main actions in view: the filled buttons (the default `Button`), without the ones that say a choice is on
 * (a filter, a project), which use the same fill.
 *
 * @param page the open page.
 * @returns the name of each one.
 */
export function mainActionsInView(page: Page): Promise<string[]> {
  return page
    .locator('[data-variant="default"]:is(button, a):not([aria-pressed], [aria-current], [aria-selected])')
    .evaluateAll((controls) =>
      controls
        .filter((control) => {
          const box = control.getBoundingClientRect();
          return control.checkVisibility() && box.width > 0 && box.top < window.innerHeight && box.bottom > 0;
        })
        .map((control) => (control.getAttribute("aria-label") ?? control.textContent).trim()),
    );
}
