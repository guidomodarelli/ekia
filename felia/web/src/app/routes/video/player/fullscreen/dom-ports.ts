import type { BrowserFullscreenPort, WindowFillPort } from "./controller";

/** The class that makes the player fill the window (the page's CSS: `#pl.ventana-completa`). */
export const WINDOW_FILL_PLAYER_CLASS = "ventana-completa";
/** The class on `<body>` while the player fills the window, so the page does not scroll underneath. */
export const WINDOW_FILL_BODY_CLASS = "con-ventana-completa";

/** The prefixed Fullscreen API that Safari on the Mac used before the standard one. */
interface WebkitFullscreenElement {
  webkitRequestFullscreen?: () => void;
}
interface WebkitFullscreenDocument {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}
/** The iPhone's video: no Fullscreen API on elements, only the native player. */
interface WebkitFullscreenVideo {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
}

/**
 * The browser's real fullscreen for the player: the standard Fullscreen API, the `webkit` one of the old Safari on the
 * Mac and, on the iPhone (which only has it for the video), its native player.
 *
 * @param player the player (video, drawing layer and controls), which goes fullscreen whole.
 * @param video the video, for the iPhone.
 * @returns the port the controller uses.
 */
export function createBrowserFullscreenPort(player: HTMLElement, video: HTMLVideoElement): BrowserFullscreenPort {
  const doc = player.ownerDocument;
  const webkitDocument = doc as Document & WebkitFullscreenDocument;
  const webkitPlayer = player as HTMLElement & WebkitFullscreenElement;
  const webkitVideo = video as HTMLVideoElement & WebkitFullscreenVideo;
  const hasStandard = typeof player.requestFullscreen === "function";
  const hasWebkitElement = typeof webkitPlayer.webkitRequestFullscreen === "function";
  const hasNativeVideo = typeof webkitVideo.webkitEnterFullscreen === "function";

  return {
    isSupported: () => hasStandard || hasWebkitElement || hasNativeVideo,
    isActive: () =>
      Boolean(
        doc.fullscreenElement || webkitDocument.webkitFullscreenElement || webkitVideo.webkitDisplayingFullscreen,
      ),
    async request() {
      if (hasStandard) return player.requestFullscreen();
      if (hasWebkitElement) return webkitPlayer.webkitRequestFullscreen?.();
      webkitVideo.webkitEnterFullscreen?.();
    },
    async exit() {
      if (doc.fullscreenElement) return doc.exitFullscreen();
      if (webkitDocument.webkitFullscreenElement) return webkitDocument.webkitExitFullscreen?.();
      if (webkitVideo.webkitDisplayingFullscreen) webkitVideo.webkitExitFullscreen?.();
    },
  };
}

/**
 * Our own mode: the player covers the whole browser window, with its classes on the player and on `<body>`.
 *
 * @param player the player.
 * @returns the port the controller uses.
 */
export function createWindowFillPort(player: HTMLElement): WindowFillPort {
  return {
    apply(on) {
      player.classList.toggle(WINDOW_FILL_PLAYER_CLASS, on);
      player.ownerDocument.body.classList.toggle(WINDOW_FILL_BODY_CLASS, on);
    },
  };
}

/** The events with which each browser says its fullscreen started or ended. */
export const BROWSER_FULLSCREEN_DOCUMENT_EVENTS = ["fullscreenchange", "webkitfullscreenchange"] as const;
export const BROWSER_FULLSCREEN_VIDEO_EVENTS = ["webkitbeginfullscreen", "webkitendfullscreen"] as const;
