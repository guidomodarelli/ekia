/**
 * The video element as a store: the page reads the time, the pause, the duration, the speed and the volume from here
 * (`usePlayback` in a component, `playback.state()` in a listener), and plays, pauses and seeks through here. J and L
 * (A and D) are the shuttle of Premiere: forward at 1×, 1.2×, 1.5×… and backward stepping the frame (the browser does not
 * play backwards).
 */
import { createStore, type Store } from "./store.ts";

/** The shuttle's speeds, one more with each press of J or L. */
export const SHUTTLE_SPEEDS = [1, 1.2, 1.5, 1.7, 2, 2.5] as const;
/** The speeds of the menu. */
export const PLAYBACK_RATES = [0.8, 1, 1.2, 1.5, 1.7, 2, 2.5] as const;
/** Where the chosen speed is remembered in this browser. */
const RATE_STORAGE_KEY = "playback_rate";

/** The shuttle: 0 when it is off, 1 forward, -1 backward, and its speed. */
export interface Shuttle {
  direction: -1 | 0 | 1;
  speed: number;
}

/** What the video is doing now. */
export interface PlaybackState {
  currentTime: number;
  paused: boolean;
  /** The duration the video knows (0 until it knows it: {@link Playback.duration} falls back to the saved one). */
  realDuration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  /** The chosen speed (the menu's). */
  rate: number;
  shuttle: Shuttle;
  videoSize: { width: number; height: number } | null;
}

/** The playing video, as the page sees it. */
export interface Playback {
  /** The state, to follow it in a component (`usePlayback`). */
  store: Store<PlaybackState>;
  attach(video: HTMLVideoElement): () => void;
  element(): HTMLVideoElement | null;
  /** The state now (for listeners and actions). */
  state(): PlaybackState;
  /** The real duration once the video knows it, or the saved one. */
  duration(): number;
  play(): void;
  pause(): void;
  togglePlay(): void;
  seek(seconds: number): void;
  stepFrame(direction: 1 | -1, framesPerSecond: number): void;
  setRate(rate: number): void;
  setVolume(volume: number): void;
  toggleMute(): void;
  /** J/L: the same direction goes faster; the other one starts at 1×. Returns the shuttle level (for the flash). */
  shuttleStep(direction: 1 | -1): number;
  /** S or K: stops the backward shuttle, or plays or pauses. */
  playPauseKey(): void;
  /** Reads the time from the video now (the progress loop, while playing or dragging the bar). */
  sync(): void;
}

function savedRate(): number {
  try {
    const rate = Number(localStorage.getItem(RATE_STORAGE_KEY) || 1);
    return (PLAYBACK_RATES as readonly number[]).includes(rate) ? rate : 1;
  } catch (readError) {
    console.warn(`video-page:playback no pudo leer ${RATE_STORAGE_KEY}`, readError);
    return 1;
  }
}

/**
 * Creates the playback of the page. It does nothing until the player attaches its `<video>`.
 *
 * @param savedDuration the duration in the meta, until the video knows its own.
 * @returns the playback.
 */
export function createPlayback(savedDuration: () => number): Playback {
  let video: HTMLVideoElement | null = null;
  const store = createStore<PlaybackState>({
    currentTime: 0,
    paused: true,
    realDuration: 0,
    buffered: 0,
    volume: 1,
    muted: false,
    rate: savedRate(),
    shuttle: { direction: 0, speed: 1 },
    videoSize: null,
  });
  const setCurrentTime = (currentTime: number): void => store.set({ currentTime });
  const setPaused = (paused: boolean): void => store.set({ paused });
  const setRealDuration = (realDuration: number): void => store.set({ realDuration });
  const setShuttle = (shuttle: Shuttle): void => store.set({ shuttle });
  const setVideoSize = (videoSize: { width: number; height: number }): void => {
    const current = store.get().videoSize;
    if (current?.width !== videoSize.width || current.height !== videoSize.height) store.set({ videoSize });
  };
  const rate = (): number => store.get().rate;
  const shuttle = (): Shuttle => store.get().shuttle;
  let shuttleLevel = 0;
  let reverseFrame = 0;
  let reverseTime = 0;
  let reverseLast = 0;
  let reverseSeeking = false;

  const duration = (): number => store.get().realDuration || savedDuration() || 0;

  const sync = (): void => {
    if (!video) return;
    setCurrentTime(video.currentTime);
    try {
      const ranges = video.buffered;
      if (ranges.length) store.set({ buffered: ranges.end(ranges.length - 1) });
    } catch (bufferError) {
      console.warn("video-page:playback no pudo leer lo cargado del video", bufferError);
    }
  };

  const stopShuttle = (): void => {
    shuttleLevel = 0;
    if (reverseFrame) cancelAnimationFrame(reverseFrame);
    reverseFrame = 0;
    setShuttle({ direction: 0, speed: 1 });
  };

  const startReverse = (): void => {
    if (reverseFrame || !video) return;
    reverseTime = video.currentTime;
    reverseLast = performance.now();
    const step = (now: number): void => {
      if (!video) return;
      reverseTime = Math.max(0, reverseTime - ((now - reverseLast) / 1000) * (SHUTTLE_SPEEDS[shuttleLevel] ?? 1));
      reverseLast = now;
      if (!reverseSeeking) {
        reverseSeeking = true;
        video.currentTime = reverseTime;
      }
      if (reverseTime <= 0) {
        stopShuttle();
        return;
      }
      reverseFrame = requestAnimationFrame(step);
    };
    reverseFrame = requestAnimationFrame(step);
  };

  const play = (): void => {
    if (!video) return;
    video
      .play()
      ?.catch((playError: unknown) => console.warn("video-page:playback el navegador no reprodujo", playError));
  };

  const seek = (seconds: number): void => {
    if (!video) return;
    video.currentTime = Math.max(0, Math.min(duration() || Number.MAX_SAFE_INTEGER, seconds));
    setCurrentTime(video.currentTime);
  };

  return {
    attach(element) {
      video = element;
      element.playbackRate = rate();
      const listeners: [string, () => void][] = [
        ["timeupdate", sync],
        [
          "seeked",
          () => {
            reverseSeeking = false;
            sync();
          },
        ],
        ["progress", sync],
        [
          "play",
          () => {
            setPaused(false);
            if (shuttle().direction === -1) stopShuttle();
          },
        ],
        [
          "pause",
          () => {
            setPaused(true);
            if (shuttle().direction === 1) {
              shuttleLevel = 0;
              element.playbackRate = rate();
              setShuttle({ direction: 0, speed: 1 });
            }
          },
        ],
        ["durationchange", () => setRealDuration(Number.isFinite(element.duration) ? element.duration : 0)],
        [
          "loadedmetadata",
          () => {
            setRealDuration(Number.isFinite(element.duration) ? element.duration : 0);
            if (element.videoWidth && element.videoHeight)
              setVideoSize({ width: element.videoWidth, height: element.videoHeight });
            element.playbackRate = rate();
            sync();
          },
        ],
        [
          "resize",
          () => {
            if (element.videoWidth && element.videoHeight)
              setVideoSize({ width: element.videoWidth, height: element.videoHeight });
          },
        ],
        ["volumechange", () => store.set({ volume: element.volume, muted: element.muted })],
      ];
      for (const [name, listener] of listeners) element.addEventListener(name, listener);
      return () => {
        stopShuttle();
        for (const [name, listener] of listeners) element.removeEventListener(name, listener);
        video = null;
      };
    },
    store,
    element: () => video,
    state: store.get,
    duration,
    play,
    pause: () => video?.pause(),
    togglePlay: () => (video?.paused ? play() : video?.pause()),
    seek,
    stepFrame(direction, framesPerSecond) {
      if (!video) return;
      stopShuttle();
      video.pause();
      seek(video.currentTime + direction / framesPerSecond);
    },
    setRate(nextRate) {
      stopShuttle();
      store.set({ rate: nextRate });
      if (video) video.playbackRate = nextRate;
      try {
        localStorage.setItem(RATE_STORAGE_KEY, String(nextRate));
      } catch (saveError) {
        console.warn(`video-page:playback no pudo guardar ${RATE_STORAGE_KEY}`, saveError);
      }
    },
    setVolume(nextVolume) {
      if (!video) return;
      video.volume = nextVolume;
      video.muted = nextVolume === 0;
    },
    toggleMute() {
      if (!video) return;
      video.muted = !video.muted;
      if (!video.muted && video.volume === 0) video.volume = 1;
    },
    shuttleStep(direction) {
      if (!video) return 0;
      const current = shuttle();
      const going =
        direction === 1 ? current.direction === 1 && !video.paused : current.direction === -1 && !!reverseFrame;
      shuttleLevel = going ? Math.min(SHUTTLE_SPEEDS.length - 1, shuttleLevel + 1) : 0;
      const speed = SHUTTLE_SPEEDS[shuttleLevel] ?? 1;
      setShuttle({ direction, speed });
      if (direction === 1) {
        if (reverseFrame) cancelAnimationFrame(reverseFrame);
        reverseFrame = 0;
        video.playbackRate = speed;
        if (video.paused) play();
      } else {
        if (!video.paused) video.pause();
        setShuttle({ direction: -1, speed });
        startReverse();
      }
      return shuttleLevel;
    },
    playPauseKey() {
      if (!video) return;
      const wasReversing = !!reverseFrame;
      stopShuttle();
      video.playbackRate = rate();
      if (!wasReversing) {
        if (video.paused) play();
        else video.pause();
      }
    },
    sync,
  };
}
