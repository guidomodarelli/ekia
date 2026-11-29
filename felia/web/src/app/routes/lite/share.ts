/** A video's public link, and copying or sharing it from the phone (with a fallback for old Safari). */
import type { LiteUi } from "./lite-ui.tsx";

/**
 * The video's link, the one that opens it on the computer or sends it by WhatsApp.
 *
 * @param vid the video.
 * @returns the URL.
 */
export const videoLink = (vid: string): string => `${location.origin}/v/${vid}`;

/**
 * Copies a text to the clipboard and says so. Old Safari without `navigator.clipboard` copies through a hidden field.
 *
 * @param text what to copy.
 * @param ui where to show the toast.
 * @param message what the toast says.
 */
export async function copyText(text: string, ui: LiteUi, message = "Copiado"): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (clipboardError) {
    console.warn("lite:copyText sin navigator.clipboard, copio con un campo oculto", clipboardError);
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    field.setSelectionRange(0, text.length);
    document.execCommand("copy");
    field.remove();
  }
  ui.toast(message);
}

/**
 * Opens the phone's share sheet with the link, or copies it where there is none.
 *
 * @param url the link.
 * @param title the video's title.
 * @param ui where to show the toast.
 */
export async function shareOrCopyLink(url: string, title: string, ui: LiteUi): Promise<void> {
  if (!("share" in navigator)) return copyText(url, ui, "Link copiado");
  try {
    await navigator.share({ url, title });
  } catch (shareError) {
    // closing the sheet without choosing is not an error
    if (!(shareError instanceof Error && shareError.name === "AbortError"))
      console.warn("lite:shareOrCopyLink la hoja de compartir falló", shareError);
  }
}
