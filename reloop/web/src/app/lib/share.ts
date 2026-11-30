/** A video's public link and copying a text, the same in the library, the video page and Lite. */

/**
 * The video's link, the one that opens it on the computer or sends it by WhatsApp.
 *
 * @param vid the video.
 * @returns the URL.
 */
export const videoLink = (vid: string): string => `${location.origin}/v/${vid}`;

/**
 * Copies a text through a hidden field: old Safari has no `navigator.clipboard`.
 *
 * @param text what to copy.
 * @returns whether the browser copied it.
 */
function copyThroughField(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  field.setSelectionRange(0, text.length);
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
  }
}

/**
 * Copies a text to the clipboard (the page says whether it could).
 *
 * @param text what to copy.
 * @returns whether the browser let it.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (clipboardError) {
      console.warn("share:copyText el portapapeles no dejó copiar, pruebo con un campo oculto", clipboardError);
    }
  }
  try {
    return copyThroughField(text);
  } catch (fieldError) {
    console.warn("share:copyText tampoco se pudo copiar con un campo oculto", fieldError);
    return false;
  }
}
