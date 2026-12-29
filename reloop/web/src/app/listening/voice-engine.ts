/**
 * The only place that talks to the browser's voice. Everything else uses {@link VoiceEngine}, so a browser without a
 * voice, or a test, puts another one in its place.
 *
 * It only offers the voices of the device. The ones a browser gets from the internet (`localService: false`) would send
 * the script to another company.
 */

export interface DeviceVoice {
  name: string;
  /** «es-AR». */
  lang: string;
}

export interface VoicesView {
  /** A browser may take a moment to say which voices it has. */
  searching: boolean;
  /** The Spanish ones of the device. */
  voices: readonly DeviceVoice[];
  /** There are Spanish voices, but they need to send the text somewhere else. */
  onlineOnly: boolean;
}

export interface SpeechEvents {
  onStart: () => void;
  /** A word begins, at this place of the text. Not every voice says it. */
  onWord: (at: number) => void;
  onEnd: () => void;
  onError: (reason: string) => void;
}

export interface VoiceEngine {
  subscribe: (listener: () => void) => () => void;
  /** The same object until the voices change. */
  view: () => VoicesView;
  /** Says a text. The events of a text that was stopped never arrive. */
  speak: (text: string, options: { voice: DeviceVoice; rate: number }, events: SpeechEvents) => void;
  stop: () => void;
}

/** How long a browser has to say its voices before there are none. */
const VOICES_WAIT_MS = 2000;
/** Chrome loses what is said right after stopping. */
const AFTER_STOP_MS = 60;

const SEARCHING: VoicesView = { searching: true, voices: [], onlineOnly: false };
const NONE: VoicesView = { searching: false, voices: [], onlineOnly: false };

const isSpanish = ({ lang }: SpeechSynthesisVoice) => /^es([-_]|$)/i.test(lang);

function createBrowserVoice(): VoiceEngine {
  const listeners = new Set<() => void>();
  let view = SEARCHING;
  let started = false;
  let current: SpeechSynthesisUtterance | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let stoppedAt = -Infinity;

  function publish(next: VoicesView): void {
    if (JSON.stringify(next) === JSON.stringify(view)) return;
    view = next;
    for (const listener of listeners) listener();
  }
  function readVoices(): void {
    const all = speechSynthesis.getVoices();
    if (!all.length) return;
    const spanish = all.filter(isSpanish);
    const voices = spanish
      .filter(({ localService }) => localService)
      .map(({ name, lang }) => ({ name, lang: lang.replace("_", "-") }));
    publish({ searching: false, voices, onlineOnly: !voices.length && spanish.length > 0 });
  }
  function start(): void {
    if (started) return;
    started = true;
    if (!("speechSynthesis" in window)) return publish(NONE);
    readVoices();
    // Chrome keeps talking after leaving the page
    addEventListener("pagehide", () => speechSynthesis.cancel());
    speechSynthesis.addEventListener?.("voiceschanged", readVoices);
    setTimeout(() => {
      readVoices();
      if (view.searching) publish(NONE);
    }, VOICES_WAIT_MS);
  }
  function stop(): void {
    clearTimeout(waiting);
    if (!current) return;
    current = null;
    stoppedAt = performance.now();
    speechSynthesis.cancel();
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      start();
      return () => {
        listeners.delete(listener);
      };
    },
    view: () => view,
    speak: (text, { voice, rate }, events) => {
      stop();
      const utterance = new SpeechSynthesisUtterance(text);
      const own = speechSynthesis.getVoices().find(({ name, localService }) => localService && name === voice.name);
      // without its voice the browser would choose another one, which may be online
      if (!own) return events.onError("voice-unavailable");
      utterance.voice = own;
      utterance.lang = own.lang;
      utterance.rate = rate;
      // kept while it speaks: Chrome forgets the events of an utterance nobody holds
      current = utterance;
      const whileCurrent = (run: () => void) => {
        if (current === utterance) run();
      };
      const finish = (run: () => void) =>
        whileCurrent(() => {
          current = null;
          run();
        });
      utterance.addEventListener("start", () => whileCurrent(events.onStart));
      utterance.addEventListener("boundary", (event) => {
        if (event.name !== "sentence") whileCurrent(() => events.onWord(event.charIndex));
      });
      utterance.addEventListener("end", () => finish(events.onEnd));
      utterance.addEventListener("error", (event) => finish(() => events.onError(event.error)));
      const speak = () => whileCurrent(() => speechSynthesis.speak(utterance));
      // an iPhone only speaks inside the tap, so it waits only when something was just stopped
      const wait = AFTER_STOP_MS - (performance.now() - stoppedAt);
      if (wait > 0) waiting = setTimeout(speak, wait);
      else speak();
    },
    stop,
  };
}

export const browserVoice: VoiceEngine = createBrowserVoice();
