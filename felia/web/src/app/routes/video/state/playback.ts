/**
 * The video element as signals: the page reads the time, the pause, the duration, the speed and the volume from here,
 * and plays, pauses and seeks through here. J and L (A and D) are the shuttle of Premiere: forward at 1×, 1.2×, 1.5×…
 * and backward stepping the frame (the browser does not play backwards).
 */
import { createSignal, type Accessor } from "solid-js";

/** The shuttle's speeds, one more with each press of J or L. */
export const SHUTTLE_SPEEDS = [1, 1.2, 1.5, 1.7, 2, 2.5] as const;
/** The speeds of the menu. */
export const PLAYBACK_RATES = [0.8, 1, 1.2, 1.5, 1.7, 2, 2.5] as const;
/** Where the chosen speed is remembered in this browser. */
const RATE_STORAGE_KEY = "playback_rate";

/** The playing video, as the page sees it. */
export interface Playback {
  attach(video: HTMLVideoElement): () => void;
  element(): HTMLVideoElement | null;
  currentTime: Accessor<number>;
  paused: Accessor<boolean>;
  /** The real duration once the video knows it, or the saved one. */
  duration: Accessor<number>;
  buffered: Accessor<number>;
  volume: Accessor<number>;
  muted: Accessor<boolean>;
  /** The chosen speed (the menu's). */
  rate: Accessor<number>;
  /** The shuttle: 0 when it is off, 1 forward, -1 backward, and its speed. */
  shuttle: Accessor<{ direction: -1 | 0 | 1; speed: number }>;
  videoSize: Accessor<{ width: number; height: number } | null>;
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
export function createPlayback(savedDuration: Accessor<number>): Playback {
  let video: HTMLVideoElement | null = null;
  const [currentTime, setCurrentTime] = createSignal(0);
  const [paused, setPaused] = createSignal(true);
  const [realDuration, setRealDuration] = createSignal(0);
  const [buffered, setBuffered] = createSignal(0);
  const [volume, setVolumeSignal] = createSignal(1);
  const [muted, setMuted] = createSignal(false);
  const [rate, setRateSignal] = createSignal(savedRate());
  const [shuttle, setShuttle] = createSignal<{ direction: -1 | 0 | 1; speed: number }>({ direction: 0, speed: 1 });
  const [videoSize, setVideoSize] = createSignal<{ width: number; height: number } | null>(null);
  let shuttleLevel = 0;
  let reverseFrame = 0;
  let reverseTime = 0;
  let reverseLast = 0;
  let reverseSeeking = false;

  const duration = (): number => realDuration() || savedDuration() || 0;

  const sync = (): void => {
    if (!video) return;
    setCurrentTime(video.currentTime);
    try {
      const ranges = video.buffered;
      if (ranges.length) setBuffered(ranges.end(ranges.length - 1));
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
        [
          "volumechange",
          () => {
            setVolumeSignal(element.volume);
            setMuted(element.muted);
          },
        ],
      ];
      for (const [name, listener] of listeners) element.addEventListener(name, listener);
      return () => {
        stopShuttle();
        for (const [name, listener] of listeners) element.removeEventListener(name, listener);
        video = null;
      };
    },
    element: () => video,
    currentTime,
    paused,
    duration,
    buffered,
    volume,
    muted,
    rate,
    shuttle,
    videoSize,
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
      setRateSignal(nextRate);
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
