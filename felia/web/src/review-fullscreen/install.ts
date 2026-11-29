import { createFullscreenController, type FullscreenController } from "./controller";
import {
  BROWSER_FULLSCREEN_DOCUMENT_EVENTS,
  BROWSER_FULLSCREEN_VIDEO_EVENTS,
  createBrowserFullscreenPort,
  createWindowFillPort,
} from "./dom-ports";
import {
  browserFullscreenFailureMessage,
  fullscreenButtonsState,
  type FullscreenButtonsState,
  type FullscreenMode,
} from "./messages";

/** What the review page passes to set up its two fullscreens. */
export interface ReviewFullscreenOptions {
  /** The player (`#pl`): video, drawing layer and controls. */
  player: HTMLElement;
  /** The video (`#v`). */
  video: HTMLVideoElement;
  /** The mode changed: the page paints the buttons with `buttons` and refits the player and the drawing layer. */
  onModeChange(mode: FullscreenMode, buttons: FullscreenButtonsState): void;
  /** A button asked for the browser fullscreen and it did not start: the page shows `message` in a toast. */
  onBrowserUnavailable(message: string): void;
}

/**
 * Sets up the two fullscreens of the review player on the real page: the ports over the DOM, and the browser events
 * (an Esc or the iPhone's «Done» leave the browser fullscreen without going through the page).
 *
 * @param options the player, the video and the page's callbacks.
 * @returns the controller the page wires to its buttons, its keys and the double click.
 */
export function installReviewFullscreen(options: ReviewFullscreenOptions): FullscreenController {
  const { player, video } = options;
  const controller = createFullscreenController({
    browser: createBrowserFullscreenPort(player, video),
    windowFill: createWindowFillPort(player),
    onModeChange: (mode) => options.onModeChange(mode, fullscreenButtonsState(mode)),
    onBrowserUnavailable: (reason) => options.onBrowserUnavailable(browserFullscreenFailureMessage(reason)),
  });
  const sync = (): void => controller.syncBrowserState();
  for (const eventName of BROWSER_FULLSCREEN_DOCUMENT_EVENTS) player.ownerDocument.addEventListener(eventName, sync);
  for (const eventName of BROWSER_FULLSCREEN_VIDEO_EVENTS) video.addEventListener(eventName, sync);
  options.onModeChange("normal", fullscreenButtonsState("normal"));
  return controller;
}
