/**
 * The camera viewer's player, without React nor the 3D: which shot it is on, how far into it and whether it plays.
 * The page's animation loop calls `tick` with the seconds of each frame and reads `state()`; the controls call `play`,
 * `pause`, `next`… Playing, it goes on by itself to the next shot and stops at the end of the last one. Who shows the
 * shot and the play button subscribes: it hears only when the shot or the play state change, never on every frame.
 */

/** Where the player is. */
export interface PlayerState {
  step: number;
  /** Seconds into the shot. */
  time: number;
  playing: boolean;
}

/** What the page shows of the player (it changes only when the shot or the play state change). */
export interface PlayerView {
  step: number;
  playing: boolean;
}

/** The player of {@link createShotPlayer}. */
export interface ShotPlayer {
  state(): PlayerState;
  /** The same object until the shot or the play state change (for `useSyncExternalStore`). */
  view(): PlayerView;
  /** Moves the time forward, if it plays. */
  tick(seconds: number): void;
  /** Plays (from the start of the shot if it was at its end). */
  play(): void;
  pause(): void;
  toggle(): void;
  next(): void;
  /** The previous shot (the first one starts again). */
  previous(): void;
  subscribe(listener: () => void): () => void;
}

/**
 * A player for shots of these lengths.
 *
 * @param options each shot's seconds, the one to start at and whether it starts playing (not with reduced motion).
 * @returns the player.
 */
export function createShotPlayer(options: {
  durations: readonly number[];
  start: number;
  playing: boolean;
}): ShotPlayer {
  const { durations } = options;
  const last = Math.max(0, durations.length - 1);
  const durationOf = (index: number) => durations[index] ?? 0;
  let step = Math.min(Math.max(0, options.start), last);
  let time = 0;
  let playing = options.playing && durations.length > 0;
  let view: PlayerView = { step, playing };
  const listeners = new Set<() => void>();
  const changed = () => {
    view = { step, playing };
    for (const listener of listeners) listener();
  };

  const play = () => {
    if (time >= durationOf(step)) time = 0;
    playing = durations.length > 0;
    changed();
  };
  const pause = () => {
    playing = false;
    changed();
  };
  return {
    state: () => ({ step, time, playing }),
    view: () => view,
    tick(seconds) {
      if (!playing) return;
      let moved = false;
      time += seconds;
      while (time >= durationOf(step)) {
        if (step >= last) {
          time = durationOf(step);
          playing = false;
          moved = true;
          break;
        }
        time -= durationOf(step);
        step += 1;
        moved = true;
      }
      if (moved) changed();
    },
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    next() {
      if (step >= last) return;
      step += 1;
      time = 0;
      changed();
    },
    previous() {
      step = Math.max(0, step - 1);
      time = 0;
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
