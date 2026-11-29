/**
 * A text box that grows with what the person writes, up to the `max-height` its CSS sets (then it scrolls), and never
 * below its `min-height`. The CSS does it with `field-sizing: content` where the browser has it (Chromium, recent
 * Safari); where it does not, this sets the height from the text on each change.
 */

/** Whether the browser sizes the box to its text by itself. */
function browserSizesToContent(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing: content");
}

/**
 * Fits the box to its text, only where the CSS cannot. Call it on every input (and after setting the text from code).
 *
 * @param textarea the box, styled with `field-sizing: content`, a `min-height` and a `max-height`.
 */
export function growWithText(textarea: HTMLTextAreaElement): void {
  if (browserSizesToContent()) return;
  const style = getComputedStyle(textarea);
  const borders = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
  textarea.style.height = "auto"; // so it can also shrink when text is deleted
  textarea.style.height = `${textarea.scrollHeight + borders}px`;
}
