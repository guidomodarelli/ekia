import { createFullscreenController, type FullscreenController } from "./controller.ts";
import {
  BROWSER_FULLSCREEN_DOCUMENT_EVENTS,
  BROWSER_FULLSCREEN_VIDEO_EVENTS,
  createBrowserFullscreenPort,
  createWindowFillPort,
} from "./dom-ports.ts";
import {
  browserFullscreenFailureMessage,
  fullscreenButtonsState,
  type FullscreenButtonsState,
  type FullscreenMode,
} from "./messages.ts";

/** The installed fullscreens: the controller and how to take them out when the page leaves. */
export interface InstalledReviewFullscreen {
  controller: FullscreenController;
  /** Leaves the window mode and stops hearing the browser (the Solid page unmounts without reloading). */
  dispose(): void;
}

/** What the video page passes to set up its two fullscreens. */
export interface ReviewFullscreenOptions {
  /** The player: video, drawing layer and controls. */
  player: HTMLElement;
  /** The video. */
  video: HTMLVideoElement;
  /** The mode changed: the page paints the buttons with `buttons` and refits the player and the drawing layer. */
  onModeChange(mode: FullscreenMode, buttons: FullscreenButtonsState): void;
  /** A button asked for the browser fullscreen and it did not start: the page shows `message` in a toast. */
  onBrowserUnavailable(message: string): void;
}

/**
 * Sets up the two fullscreens of the video player on the real page: the ports over the DOM, and the browser events
 * (an Esc or the iPhone's «Done» leave the browser fullscreen without going through the page).
 *
 * @param options the player, the video and the page's callbacks.
 * @returns the controller the page wires to its buttons, its keys and the double click, and how to take it out.
 */
export function installReviewFullscreen(options: ReviewFullscreenOptions): InstalledReviewFullscreen {
  const { player, video } = options;
  const windowFill = createWindowFillPort(player);
  const controller = createFullscreenController({
    browser: createBrowserFullscreenPort(player, video),
    windowFill,
    onModeChange: (mode) => options.onModeChange(mode, fullscreenButtonsState(mode)),
    onBrowserUnavailable: (reason) => options.onBrowserUnavailable(browserFullscreenFailureMessage(reason)),
  });
  const sync = (): void => controller.syncBrowserState();
  for (const eventName of BROWSER_FULLSCREEN_DOCUMENT_EVENTS) player.ownerDocument.addEventListener(eventName, sync);
  for (const eventName of BROWSER_FULLSCREEN_VIDEO_EVENTS) video.addEventListener(eventName, sync);
  options.onModeChange("normal", fullscreenButtonsState("normal"));
  return {
    controller,
    dispose() {
      for (const eventName of BROWSER_FULLSCREEN_DOCUMENT_EVENTS)
        player.ownerDocument.removeEventListener(eventName, sync);
      for (const eventName of BROWSER_FULLSCREEN_VIDEO_EVENTS) video.removeEventListener(eventName, sync);
      windowFill.apply(false); // the class on <body> would keep the next page from scrolling
    },
  };
}
