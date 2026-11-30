/**
 * The preview's player: it plays a variant jumping through the edited versions already in Reloop, without rendering.
 * Two `<video>` take turns, so the cut between pieces does not wait for the next one to load; a slate stands for
 * what cannot be seen (a new scene, a piece not recorded, one without an edited version). A timer makes the exact
 * cut at the end of each piece and a frame loop moves the progress and the current line.
 */
import type { PreviewClip } from "./scale-model.ts";

/** What the player tells the dialog. */
export interface PlayerView {
  /** The pause button's label. */
  setButton(label: "❚❚ Pausa" | "▶ Seguir" | "▶ Ver de nuevo"): void;
  /** «Tocá para reproducir» (the browser did not let it play by itself). */
  setTapNeeded(needed: boolean): void;
  setLoading(loading: boolean): void;
  /** The slate on screen (`null`: the video shows). */
  setSlate(clip: PreviewClip | null): void;
  /** Which of the two videos shows. */
  setShownVideo(index: number | null): void;
  /** The builder line playing now, and how far the variant went (0 to 100). */
  setProgress(lineIndex: number | null, percent: number): void;
}

/** How long a video waits for its seek before going on anyway. */
const SEEK_LIMIT_MS = 5000;
/** How close to a piece's end counts as its end. */
const END_MARGIN_S = 0.03;

/**
 * Loads a clip's video in `video` and seeks to where it starts (or goes on after {@link SEEK_LIMIT_MS}).
 *
 * @returns when it is ready to play.
 */
function load(video: HTMLVideoElement, clip: PreviewClip): Promise<void> {
  return new Promise<void>((resolve) => {
    const url = `${location.origin}/raw/${clip.vid}`;
    let limit = 0;
    const done = () => {
      clearTimeout(limit);
      video.removeEventListener("seeked", done);
      resolve();
    };
    limit = window.setTimeout(done, SEEK_LIMIT_MS);
    const seek = () => {
      if (Math.abs(video.currentTime - clip.start) < 0.01 && !video.seeking) return done();
      video.addEventListener("seeked", done);
      video.currentTime = clip.start;
    };
    if (video.src !== url) {
      video.src = url;
      video.addEventListener("loadedmetadata", seek, { once: true });
      video.load();
    } else if (video.readyState >= 1) seek();
    else video.addEventListener("loadedmetadata", seek, { once: true });
  });
}

/**
 * Creates the player over two video elements.
 *
 * @param videos the two `<video>`.
 * @param view what the dialog shows.
 * @returns the controls.
 */
export function createPreviewPlayer(videos: [HTMLVideoElement, HTMLVideoElement], view: PlayerView) {
  let clips: PreviewClip[] = [];
  let index = -1;
  let current = 0;
  let prepared: { index: number; video: HTMLVideoElement; ready: Promise<void> } | null = null;
  let playing = false;
  let busy = false;
  let token = 0;
  let slateUntil = 0;
  let slateLeft = 0;
  let timer = 0;
  let frame = 0;
  /** After a «salto» (2 seconds around a cut) the next «Ver de nuevo» plays the whole variant again. */
  let afterJump: (() => PreviewClip[]) | null = null;

  const prepare = (next: number, run: number) => {
    prepared = null;
    const clip = clips[next];
    if (!clip || clip.slate || run !== token) return;
    const video = videos[1 - current] as HTMLVideoElement;
    prepared = { index: next, video, ready: load(video, clip) };
  };

  const schedule = (at: number, run: number) => {
    clearTimeout(timer);
    const clip = clips[at];
    if (!clip || !playing || run !== token) return;
    const video = videos[current] as HTMLVideoElement;
    const ms = clip.slate
      ? slateUntil - performance.now()
      : ((clip.end - video.currentTime) * 1000) / (video.playbackRate || 1);
    timer = window.setTimeout(
      () => {
        if (run !== token || index !== at || !playing || busy) return;
        if (clip.slate) return performance.now() >= slateUntil - 5 ? void go(at + 1, run) : schedule(at, run);
        if (video.currentTime >= clip.end - END_MARGIN_S || video.ended) {
          video.pause();
          void go(at + 1, run);
        } else schedule(at, run);
      },
      Math.max(0, ms - 15),
    );
  };

  const end = () => {
    playing = false;
    view.setButton("▶ Ver de nuevo");
    if (afterJump) {
      clips = afterJump();
      afterJump = null;
      index = -1;
    }
  };

  async function go(at: number, run: number): Promise<void> {
    if (run !== token) return;
    const clip = clips[at];
    busy = true;
    index = at;
    if (!clip) {
      busy = false;
      return end();
    }
    if (clip.slate) {
      for (const video of videos) video.pause();
      view.setShownVideo(null);
      view.setSlate(clip);
      slateUntil = performance.now() + (clip.end - clip.start) * 1000;
      slateLeft = (clip.end - clip.start) * 1000;
      busy = false;
      prepare(at + 1, run);
      schedule(at, run);
      return;
    }
    view.setLoading(true);
    let video: HTMLVideoElement;
    if (prepared && prepared.index === at) {
      video = prepared.video;
      await prepared.ready;
    } else {
      video = videos[current] as HTMLVideoElement;
      await load(video, clip);
    }
    view.setLoading(false);
    if (run !== token) return;
    view.setSlate(null);
    for (const other of videos) if (other !== video) other.pause();
    current = videos.indexOf(video);
    view.setShownVideo(current);
    if (playing) {
      try {
        await video.play();
        view.setTapNeeded(false);
        schedule(at, run);
      } catch (playError) {
        console.warn("scale-preview:go el navegador no dejó reproducir solo", playError);
        playing = false;
        view.setTapNeeded(true);
        view.setButton("▶ Seguir");
      }
    }
    busy = false;
    prepare(at + 1, run);
  }

  const tick = () => {
    frame = requestAnimationFrame(tick);
    const clip = clips[index];
    if (index < 0 || !clip) return;
    let time = clip.start;
    if (clip.slate) {
      const left = playing ? slateUntil - performance.now() : slateLeft;
      time = clip.end - Math.max(0, left) / 1000;
      if (playing && !busy && left <= 0) void go(index + 1, token);
    } else {
      const video = videos[current] as HTMLVideoElement;
      time = video.currentTime;
      if (playing && !busy && !video.paused && (video.currentTime >= clip.end - 0.02 || video.ended)) {
        video.pause();
        void go(index + 1, token);
      }
    }
    const part = clip.parts.find((candidate) => time < candidate.end - 0.01) ?? clip.parts[clip.parts.length - 1];
    const total = clips.reduce((sum, one) => sum + (one.end - one.start), 0);
    const elapsed =
      clips.slice(0, index).reduce((sum, one) => sum + (one.end - one.start), 0) + Math.max(0, time - clip.start);
    view.setProgress(part ? part.index : null, total ? Math.min(100, (elapsed / total) * 100) : 0);
  };

  return {
    /** Plays `list` from the start; `whole` is what «Ver de nuevo» plays after a jump. */
    start(list: PreviewClip[], whole: (() => PreviewClip[]) | null = null) {
      token++;
      clearTimeout(timer);
      for (const video of videos) video.pause();
      clips = list;
      afterJump = whole;
      index = -1;
      prepared = null;
      playing = true;
      busy = false;
      view.setButton("❚❚ Pausa");
      void go(0, token);
      if (!frame) frame = requestAnimationFrame(tick);
    },
    /** Pauses or resumes; returns whether it plays now. */
    togglePause(restart: () => void): boolean {
      if (playing) {
        playing = false;
        clearTimeout(timer);
        view.setButton("▶ Seguir");
        const clip = clips[index];
        if (clip?.slate) slateLeft = Math.max(0, slateUntil - performance.now());
        else videos[current]?.pause();
        return false;
      }
      const clip = clips[index];
      if (!clip) {
        restart();
        return true;
      }
      playing = true;
      view.setButton("❚❚ Pausa");
      view.setTapNeeded(false);
      if (clip.slate) {
        slateUntil = performance.now() + slateLeft;
        schedule(index, token);
      } else
        (videos[current] as HTMLVideoElement).play().then(
          () => schedule(index, token),
          (playError: unknown) => {
            console.warn("scale-preview:togglePause el navegador no dejó reproducir", playError);
            playing = false;
            view.setTapNeeded(true);
          },
        );
      return true;
    },
    /** Stops (a line is being edited): «Seguir» starts again from `fromLine`. */
    stop() {
      token++;
      clearTimeout(timer);
      for (const video of videos) video.pause();
      playing = false;
      busy = false;
      clips = [];
      index = -1;
      prepared = null;
      view.setButton("▶ Seguir");
      view.setTapNeeded(false);
    },
    /** Shows a slate still (a new scene being edited). */
    showStill(clip: PreviewClip) {
      view.setShownVideo(null);
      view.setSlate(clip);
    },
    isPlaying: () => playing,
    dispose() {
      token++;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      frame = 0;
      for (const video of videos) video.pause();
    },
  };
}

/** The preview's player. */
export type PreviewPlayer = ReturnType<typeof createPreviewPlayer>;
