/**
 * Lite's way to hand a video's link over: copy it and say so in a toast, or the phone's share sheet. The link and the
 * copying itself are the app's (`lib/share.ts`).
 */
import { copyText } from "../../lib/share.ts";
import type { LiteUi } from "./lite-ui.tsx";

/**
 * Copies a text and says whether it could.
 *
 * @param text what to copy.
 * @param ui where to show the toast.
 * @param message what the toast says when it copied.
 */
export async function copyAndSay(text: string, ui: LiteUi, message = "Copiado"): Promise<void> {
  ui.toast((await copyText(text)) ? message : "No se pudo copiar");
}

/**
 * Opens the phone's share sheet with the link, or copies it where there is none.
 *
 * @param url the link.
 * @param title the video's title.
 * @param ui where to show the toast.
 */
export async function shareOrCopyLink(url: string, title: string, ui: LiteUi): Promise<void> {
  if (!("share" in navigator)) return copyAndSay(url, ui, "Link copiado");
  try {
    await navigator.share({ url, title });
  } catch (shareError) {
    // closing the sheet without choosing is not an error
    if (!(shareError instanceof Error && shareError.name === "AbortError"))
      console.warn("lite:shareOrCopyLink la hoja de compartir falló", shareError);
  }
}
