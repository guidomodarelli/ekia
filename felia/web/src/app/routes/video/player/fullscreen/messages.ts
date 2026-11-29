/**
 * The texts of the review player's two fullscreen buttons and of the notice when the browser does not grant the real
 * fullscreen. They live here, and not in the page, so the tests and the page read the same ones.
 */

/** Which of the two fullscreens is active: none, the one that fills the browser window, or the browser's own. */
export type FullscreenMode = "normal" | "window" | "browser";

/** Why the browser fullscreen did not start. */
export type BrowserFullscreenFailure = "unsupported" | "rejected" | "ignored";

/** The key that fills the window (`f` is the drawing arrow, `t` the text: YouTube's keys are taken). */
export const FILL_WINDOW_KEY = "v";

/** What each button says (on hover and to screen readers) and whether it shows as pressed. */
export interface FullscreenButtonState {
  label: string;
  pressed: boolean;
}

/** The state of both buttons for one mode. */
export interface FullscreenButtonsState {
  window: FullscreenButtonState;
  browser: FullscreenButtonState;
}

/**
 * The labels of the two buttons for a mode: each one says what pressing it does.
 *
 * @param mode the active mode.
 * @returns the label and pressed state of the «fill the window» and «fullscreen» buttons.
 */
export function fullscreenButtonsState(mode: FullscreenMode): FullscreenButtonsState {
  const key = FILL_WINDOW_KEY.toUpperCase();
  return {
    window:
      mode === "window"
        ? { label: `Salir de llenar la ventana (${key})`, pressed: true }
        : { label: `Llenar la ventana (${key})`, pressed: false },
    browser:
      mode === "browser"
        ? { label: "Salir de pantalla completa", pressed: true }
        : { label: "Pantalla completa", pressed: false },
  };
}

/** What the notice says for each reason the browser fullscreen did not start. All of them point to the other button. */
const FAILURE_MESSAGES: Record<BrowserFullscreenFailure, string> = {
  unsupported: "Este navegador no tiene pantalla completa. Usá «Llenar la ventana»: el video ocupa toda la ventana.",
  rejected: "El navegador no dejó pasar a pantalla completa. Usá «Llenar la ventana»: el video ocupa toda la ventana.",
  ignored:
    "El navegador no entró en pantalla completa (este visor la bloquea). Usá «Llenar la ventana»: el video ocupa toda la ventana.",
};

/**
 * The notice for the person when the browser fullscreen did not start.
 *
 * @param reason why it did not start.
 * @returns a short text that says it could not and which button to use instead.
 */
export function browserFullscreenFailureMessage(reason: BrowserFullscreenFailure): string {
  return FAILURE_MESSAGES[reason];
}
