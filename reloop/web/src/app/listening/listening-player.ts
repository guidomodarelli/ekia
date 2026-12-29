/**
 * Says some phrases one after the other and knows how much was heard. It has no page and no browser: the voice is a
 * {@link VoiceEngine}.
 *
 * Pausing stops the voice and remembers the word, because the pause of a browser is not reliable. The time counts from
 * the first sound, so three seconds are three seconds of voice and not of waiting for it.
 */
import { countWords } from "../../server/storage/short-text.ts";
import type { DeviceVoice, VoiceEngine } from "./voice-engine.ts";

/** What is said, without its place in a document. */
export interface Speakable {
  text: string;
}

export type ListeningStatus =
  | "idle"
  /** Asked for, and nothing sounds yet. */
  | "starting"
  | "playing"
  | "paused"
  /** It reached its time and there is more to hear. */
  | "cut"
  | "done"
  | "failed";

export interface ListeningView {
  status: ListeningStatus;
  /** The timed cut came without word positions from this voice. */
  approximate: boolean;
  /** The phrase that is being said. */
  index: number;
  /** How much was heard when it stopped by itself, in seconds. Null after going to another phrase: it is not the whole. */
  heard: number | null;
  /** Why the voice did not work, as the browser says it. */
  failure: string;
}

export interface VoiceSettings {
  voice: DeviceVoice;
  rate: number;
  /** Words per second of this device voice at normal speed. */
  voicePace: number;
  /** Between two phrases, in seconds. */
  pause: number;
}

export interface Playback<Phrase extends Speakable> {
  phrases: readonly Phrase[];
  settings: VoiceSettings;
  /** Stops at this time, in seconds. */
  limit?: number | undefined;
  /** Waits before the first phrase, in seconds. */
  wait?: number;
  /** It was cut or it ended, by itself. */
  onFinish?: () => void;
}

export interface ListeningPlayer<Phrase extends Speakable> {
  view: () => ListeningView;
  subscribe: (listener: () => void) => () => void;
  play: (playback: Playback<Phrase>) => void;
  pause: () => void;
  resume: () => void;
  /** From the beginning, with the same limit. */
  restart: () => void;
  /** To the phrase before or after, without a limit. */
  go: (step: 1 | -1) => void;
  /** Goes on from where it was cut, without a limit, and then says these. */
  keepGoing: (more: readonly Phrase[]) => void;
  /** Another voice, speed or pause from the word it is in. */
  change: (settings: VoiceSettings) => void;
  stop: () => void;
}

/** A phrase that does not begin in this time will not begin. */
const START_WAIT_MS = 5000;
/** How long a phrase may take before the voice is taken for stuck. */
const STUCK_BASE_MS = 4000;
const STUCK_PER_WORD_MS = 1000;
/** Shorter phrases do not say how fast a voice is. */
const MEASURED_WORDS = 5;

const IDLE: ListeningView = { status: "idle", approximate: false, index: 0, heard: null, failure: "" };

/** The browser stopped it, not a failure of the voice. */
const INTERRUPTED: ReadonlySet<string> = new Set(["canceled", "interrupted"]);

/** Two voices at once are not understood: the last one to start stops the other. */
let stopSpeaking: (() => void) | null = null;

/** @param onMeasured says how many words per second a voice says at its normal speed. */
export function createListeningPlayer<Phrase extends Speakable>(
  engine: VoiceEngine,
  onMeasured?: (voice: DeviceVoice, wordsPerSecond: number) => void,
): ListeningPlayer<Phrase> {
  let view = IDLE;
  let playback: Playback<Phrase> | null = null;
  let limit: number | undefined;
  let jumped = false;
  /** Where to go on from: the phrase, the place in its text and what was heard until there, in ms. */
  let mark = { index: 0, at: 0, heard: 0 };
  /** When the time that counts would have begun, or null while nothing sounds. */
  let since: number | null = null;
  /** Time already counted when the current utterance started. A word event supersedes it. */
  let unmarkedSince: number | null = null;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();

  const show = (change: Partial<ListeningView>): void => {
    view = { ...view, ...change };
    for (const listener of listeners) listener();
  };
  const setTimer = (name: string, run: () => void, ms: number): void => {
    clearTimeout(timers.get(name));
    timers.set(name, setTimeout(run, ms));
  };
  const heardMs = () => (since === null ? mark.heard : performance.now() - since);

  function silence(): void {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    // the voice may be saying what another player asked for
    if (stopSpeaking === stop) engine.stop();
    since = null;
    unmarkedSince = null;
  }
  function stop(): void {
    silence();
    if (stopSpeaking === stop) stopSpeaking = null;
    playback = null;
    jumped = false;
    mark = { index: 0, at: 0, heard: 0 };
    if (view !== IDLE) show(IDLE);
  }
  function finish(status: "cut" | "done", heard: number): void {
    const onFinish = playback?.onFinish;
    const start = unmarkedSince;
    const approximate = status === "cut" && start !== null;
    if (approximate && playback) {
      // Only time inside this utterance counts. It has not ended, so keep at least the last word.
      const { voicePace, rate } = playback.settings;
      const text = playback.phrases[mark.index]!.text.slice(mark.at);
      const words = [...text.matchAll(/\S+/g)];
      const passed = Math.round((Math.max(0, heard - start) * voicePace * rate) / 1000);
      const offset = words[Math.min(passed, words.length - 1)]?.index ?? 0;
      mark = { ...mark, at: mark.at + offset, heard };
    }
    silence();
    show({ status, approximate, heard: jumped ? null : heard / 1000 });
    onFinish?.();
  }
  function fail(failure: string): void {
    silence();
    show({ status: "failed", failure });
  }

  function pause(): void {
    if (!sounding()) return;
    silence();
    show({ status: "paused" });
  }

  function say(): void {
    const phrase = playback?.phrases[mark.index];
    if (!playback || !phrase) return;
    const { settings } = playback;
    const { index, at: from } = mark;
    const text = phrase.text.slice(from);
    const words = countWords(text);
    let startedAt = 0;
    show({ index });
    setTimer("voice", () => fail("no-start"), START_WAIT_MS);
    engine.speak(text, settings, {
      onStart: () => {
        startedAt = performance.now();
        if (since === null) {
          since = startedAt - mark.heard;
          if (limit !== undefined) {
            const stopAt = limit * 1000;
            setTimer("limit", () => finish("cut", stopAt), stopAt - mark.heard);
          }
        }
        unmarkedSince = startedAt - since;
        show({ status: "playing" });
        setTimer("voice", () => fail("stuck"), (STUCK_BASE_MS + words * STUCK_PER_WORD_MS) / settings.rate);
      },
      onWord: (at) => {
        unmarkedSince = null;
        mark = { index, at: from + at, heard: heardMs() };
      },
      onEnd: () => {
        unmarkedSince = null;
        clearTimeout(timers.get("voice"));
        const heard = heardMs();
        if (from === 0 && words >= MEASURED_WORDS && startedAt)
          onMeasured?.(settings.voice, (words * 1000) / (performance.now() - startedAt) / settings.rate);
        mark = { index: index + 1, at: 0, heard };
        if (index + 1 >= (playback?.phrases.length ?? 0)) finish("done", heard);
        else setTimer("next", say, settings.pause * 1000);
      },
      onError: (reason) => (INTERRUPTED.has(reason) ? pause() : fail(reason)),
    });
  }

  function takeTheVoice(): void {
    if (stopSpeaking !== stop) stopSpeaking?.();
    stopSpeaking = stop;
  }
  /** Goes on from the mark. */
  function go(): void {
    silence();
    takeTheVoice();
    show({ status: "starting", failure: "", heard: null, approximate: false });
    say();
  }
  const sounding = () => view.status === "playing" || view.status === "starting";

  return {
    view: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    play: (next) => {
      stop();
      if (!next.phrases.length) return;
      playback = next;
      limit = next.limit;
      if (!next.wait) return go();
      takeTheVoice();
      show({ status: "starting" });
      setTimer("wait", go, next.wait * 1000);
    },
    pause,
    resume: () => {
      if (view.status === "paused") go();
    },
    restart: () => {
      if (!playback) return;
      mark = { index: 0, at: 0, heard: 0 };
      jumped = false;
      limit = playback.limit;
      go();
    },
    go: (step) => {
      if (!playback) return;
      limit = undefined;
      jumped = true;
      mark = { index: Math.min(Math.max(view.index + step, 0), playback.phrases.length - 1), at: 0, heard: 0 };
      go();
    },
    keepGoing: (more) => {
      if (!playback || (view.status !== "cut" && view.status !== "done")) return;
      limit = undefined;
      const { phrases, settings } = playback;
      playback = { phrases: [...phrases, ...more], settings };
      if (mark.index < playback.phrases.length) go();
    },
    change: (settings) => {
      if (!playback) return;
      playback = { ...playback, settings };
      if (sounding()) go();
    },
    stop,
  };
}
