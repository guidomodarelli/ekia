import type { BrowserFullscreenFailure, FullscreenMode } from "./messages.ts";

/** How long the browser has to enter fullscreen before it counts as ignored (the app's built-in viewer ignores it silently). */
export const BROWSER_FULLSCREEN_WAIT_MS = 400;

/** The browser's real fullscreen (the Fullscreen API, or the iPhone's native video player). */
export interface BrowserFullscreenPort {
  /** Whether the browser can try it at all. */
  isSupported(): boolean;
  /** Whether the player (or the video, on the iPhone) is in the browser's fullscreen now. */
  isActive(): boolean;
  /** Asks for it. It may reject (the browser refused) or never settle (it was ignored). */
  request(): Promise<void>;
  /** Leaves it. */
  exit(): Promise<void>;
}

/** The mode of our own that makes the player fill the browser window. */
export interface WindowFillPort {
  apply(on: boolean): void;
}

/** What `createFullscreenController` needs. */
export interface FullscreenControllerOptions {
  browser: BrowserFullscreenPort;
  windowFill: WindowFillPort;
  /** Called each time the mode changes: the page repaints the buttons and refits the player and the drawing layer. */
  onModeChange(mode: FullscreenMode): void;
  /** Called when a button asked for the browser fullscreen and it did not start. */
  onBrowserUnavailable(reason: BrowserFullscreenFailure): void;
  /** Waits `ms` milliseconds. The tests pass one that does not wait. */
  wait?: (ms: number) => Promise<void>;
}

/** The two fullscreens of the review player and the rules between them. */
export interface FullscreenController {
  /** The active mode. */
  mode(): FullscreenMode;
  /** «Fill the window» button and its key: enters (leaving the browser fullscreen if it was on) or leaves. */
  toggleWindow(): Promise<void>;
  /** «Fullscreen» button: enters the browser's (leaving the window one once it starts) or leaves. If it does not start, warns. */
  toggleBrowser(): Promise<void>;
  /**
   * Double click on the video, like YouTube: from the normal size it asks for the browser fullscreen and, if it does not
   * start, fills the window without a notice; from either mode it goes back to normal.
   */
  toggleFromDoubleClick(): Promise<void>;
  /** Esc: leaves the window mode. Returns whether it did (the browser handles Esc in its own fullscreen). */
  exitWindowOnEscape(): boolean;
  /** To call when the browser enters or leaves its fullscreen (`fullscreenchange` and the like). */
  syncBrowserState(): void;
}

/** The outcome of asking for the browser fullscreen. */
type BrowserRequestOutcome = { entered: true } | { entered: false; reason: BrowserFullscreenFailure; cause?: unknown };

const defaultWait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Creates the controller of the two fullscreens. The window mode is its own state; the browser one is read from the
 * browser each time, so an Esc or a gesture the page did not see is never out of sync.
 *
 * @param options the two fullscreens and what to do when the mode changes or the browser one does not start.
 * @returns the controller the page wires to its buttons, its keys and the double click.
 */
export function createFullscreenController(options: FullscreenControllerOptions): FullscreenController {
  const { browser, windowFill, onModeChange, onBrowserUnavailable } = options;
  const wait = options.wait ?? defaultWait;
  let windowOn = false;
  let lastMode: FullscreenMode = "normal";

  const mode = (): FullscreenMode => (browser.isActive() ? "browser" : windowOn ? "window" : "normal");

  const notifyIfChanged = (): void => {
    const current = mode();
    if (current === lastMode) return;
    lastMode = current;
    onModeChange(current);
  };

  const setWindow = (on: boolean): void => {
    if (windowOn === on) return;
    windowOn = on;
    windowFill.apply(on);
  };

  const exitBrowser = async (): Promise<void> => {
    try {
      await browser.exit();
    } catch (exitError) {
      console.warn("reviewFullscreen:exitBrowser no pudo salir de la pantalla completa del navegador", exitError);
    }
  };

  const requestBrowser = async (): Promise<BrowserRequestOutcome> => {
    if (!browser.isSupported()) return { entered: false, reason: "unsupported" };
    let rejection: { cause: unknown } | null = null;
    const request = browser.request().catch((requestError: unknown) => {
      rejection = { cause: requestError };
    });
    await Promise.race([request, wait(BROWSER_FULLSCREEN_WAIT_MS)]);
    if (browser.isActive()) return { entered: true };
    const settledRejection = rejection as { cause: unknown } | null;
    return settledRejection
      ? { entered: false, reason: "rejected", cause: settledRejection.cause }
      : { entered: false, reason: "ignored" };
  };

  /** Asks for the browser fullscreen; once it starts, the window mode turns off (the browser one replaces it). */
  const enterBrowser = async (): Promise<BrowserRequestOutcome> => {
    const outcome = await requestBrowser();
    if (outcome.entered) setWindow(false);
    notifyIfChanged();
    return outcome;
  };

  return {
    mode,

    async toggleWindow() {
      if (windowOn) {
        setWindow(false);
        notifyIfChanged();
        return;
      }
      // First the class and then leaving the browser one: when it leaves, the player is already filling the window.
      setWindow(true);
      if (browser.isActive()) await exitBrowser();
      notifyIfChanged();
    },

    async toggleBrowser() {
      if (browser.isActive()) {
        await exitBrowser();
        notifyIfChanged();
        return;
      }
      const outcome = await enterBrowser();
      if (outcome.entered) return;
      console.warn(
        `reviewFullscreen:toggleBrowser el navegador no dio la pantalla completa (${outcome.reason})`,
        outcome.cause ?? "",
      );
      onBrowserUnavailable(outcome.reason);
    },

    async toggleFromDoubleClick() {
      if (browser.isActive()) {
        await exitBrowser();
        notifyIfChanged();
        return;
      }
      if (windowOn) {
        setWindow(false);
        notifyIfChanged();
        return;
      }
      const outcome = await enterBrowser();
      if (outcome.entered) return;
      setWindow(true); // the double click is a shortcut: without the browser's, the window one, with no notice
      notifyIfChanged();
    },

    exitWindowOnEscape() {
      if (!windowOn) return false;
      setWindow(false);
      notifyIfChanged();
      return true;
    },

    syncBrowserState() {
      if (browser.isActive()) setWindow(false);
      notifyIfChanged();
    },
  };
}
