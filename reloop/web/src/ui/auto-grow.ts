/**
 * A text box that grows with what the person writes, up to the `max-height` its CSS sets (then it scrolls), and never
 * below its `min-height`. The CSS does it with `field-sizing: content` where the browser has it (Chromium, recent
 * Safari); where it does not, this sets the height from the text on each change. WebKit makes an empty box a few pixels
 * shorter than its placeholder, so there this sets the height too, until the person writes.
 */

/** Whether the browser sizes the box to its text by itself. */
function browserSizesToContent(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing: content");
}

/**
 * Fits the box to its text (or, empty, to its placeholder), only where the CSS cannot. Call it on every input (and after
 * setting the text from code).
 *
 * @param textarea the box, styled with `field-sizing: content`, a `min-height` and a `max-height`.
 */
export function growWithText(textarea: HTMLTextAreaElement): void {
  const sizedByCss = browserSizesToContent();
  if (sizedByCss) {
    textarea.style.height = ""; // the CSS measures it
    const cutsPlaceholder = !!textarea.placeholder && !textarea.value && textarea.scrollHeight > textarea.clientHeight;
    if (!cutsPlaceholder) return;
  }
  const style = getComputedStyle(textarea);
  const borders = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
  // the height WebKit gives for a placeholder leaves out the space under it
  const spaceBelow = sizedByCss ? parseFloat(style.paddingBottom) || 0 : 0;
  textarea.style.height = "auto"; // so it can also shrink when text is deleted
  textarea.style.height = `${textarea.scrollHeight + spaceBelow + borders}px`;
}

/**
 * Fits the box again each time its width changes (the phone turned, a panel opened): the height set here does not follow
 * the lines the text takes at the new width.
 *
 * @param textarea the box {@link growWithText} sizes.
 * @returns what stops it, to call when the box goes away.
 */
export function followWidth(textarea: HTMLTextAreaElement): () => void {
  let width = textarea.offsetWidth;
  const observer = new ResizeObserver(() => {
    if (textarea.offsetWidth === width) return; // only its height changed, which is what this sets
    width = textarea.offsetWidth;
    growWithText(textarea);
  });
  observer.observe(textarea);
  return () => observer.disconnect();
}
