// @vitest-environment node
/** Hearing phrases one after the other, with a voice that says each word in a fixed time. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createListeningPlayer, type ListeningPlayer } from "../../web/src/app/listening/listening-player.ts";
import type { SpeechEvents, VoiceEngine } from "../../web/src/app/listening/voice-engine.ts";

const guide =
  "ERROR: la escucha no hizo lo que se le pidió. POR QUÉ: la persona decide con lo que oye, así que el corte, la pausa y " +
  "el texto tienen que ser exactos. CÓMO: revisá app/listening/listening-player.ts.";

const VOICE = { name: "Prueba", lang: "es-AR" };
const WORD_MS = 400;
const SETTINGS = { voice: VOICE, voicePace: 1000 / WORD_MS, rate: 1, pause: 0.5 };
/** How long the voice takes to begin. It is not part of what is heard. */
const DELAY_MS = 700;

/** A voice made of timers. `boundaries: false` is a voice that does not say where it is. */
function timedVoice({ boundaries = true, silent = false } = {}) {
  const said: { text: string; at: number }[] = [];
  let timers: ReturnType<typeof setTimeout>[] = [];
  let events: SpeechEvents | null = null;
  const stop = () => {
    timers.forEach(clearTimeout);
    timers = [];
    events = null;
  };
  const engine: VoiceEngine = {
    subscribe: () => () => {},
    view: () => ({ searching: false, voices: [VOICE], onlineOnly: false }),
    speak: (text, _options, next) => {
      stop();
      said.push({ text, at: performance.now() });
      events = next;
      if (silent) return;
      const words = [...text.matchAll(/\S+/g)];
      timers = [
        setTimeout(next.onStart, DELAY_MS),
        ...(boundaries
          ? words.map((word, index) => setTimeout(() => next.onWord(word.index), DELAY_MS + index * WORD_MS + 1))
          : []),
        setTimeout(next.onEnd, DELAY_MS + words.length * WORD_MS),
      ];
    },
    stop,
  };
  return { engine, said, texts: () => said.map(({ text }) => text), events: () => events };
}

const phrases = (...texts: string[]) => texts.map((text) => ({ text }));
const LONG = "uno dos tres cuatro cinco seis siete ocho nueve diez";
const players: ListeningPlayer<{ text: string }>[] = [];
function playerWith(engine: VoiceEngine, onMeasured?: (voice: { name: string }, pace: number) => void) {
  const player = createListeningPlayer<{ text: string }>(engine, onMeasured);
  players.push(player);
  return player;
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  players.splice(0).forEach((player) => player.stop());
  vi.useRealTimers();
});

describe("the first three seconds", () => {
  it("stops at three seconds of voice, not of waiting, and goes on from the same word", () => {
    const { engine, texts, events } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases(LONG), settings: SETTINGS, limit: 3 });
    vi.advanceTimersByTime(DELAY_MS + 2999);
    expect(player.view().status, `${guide}`).toBe("playing");
    vi.advanceTimersByTime(1);
    expect(player.view(), `${guide}`).toMatchObject({ status: "cut", heard: 3, approximate: false });
    expect(events(), `${guide}`).toBeNull();
    player.keepGoing(phrases("Sigue acá."));
    expect(texts().at(-1), `${guide}`).toBe("ocho nueve diez");
    vi.advanceTimersByTime(20_000);
    expect(texts().at(-1), `${guide}`).toBe("Sigue acá.");
    expect(player.view().status, `${guide}`).toBe("done");
  });

  it("sin posiciones de palabra estima solo la frase en curso y avisa al cortar", () => {
    const { engine, texts } = timedVoice({ boundaries: false });
    const player = playerWith(engine);
    player.play({ phrases: phrases("Primero.", LONG), settings: SETTINGS, limit: 3 });
    vi.advanceTimersByTime(DELAY_MS + 3000);
    expect(player.view().approximate, `${guide}`).toBe(true);
    player.keepGoing(phrases("Después."));
    expect(player.view().approximate, `${guide}`).toBe(false);
    // 3 seconds minus 400 ms of voice, 500 ms of pause and 700 ms waiting for the second phrase.
    expect(texts().at(-1), `${guide}`).toBe("cinco seis siete ocho nueve diez");
    vi.advanceTimersByTime(20_000);
    expect(texts().at(-1), `${guide}`).toBe("Después.");
  });
  it("sin posiciones de palabra conserva la última palabra incluso si la voz va más lenta", () => {
    const { engine, texts } = timedVoice({ boundaries: false });
    const player = playerWith(engine);
    player.play({ phrases: phrases(LONG), settings: { ...SETTINGS, rate: 2 }, limit: 3 });
    vi.advanceTimersByTime(DELAY_MS + 3000);
    player.keepGoing([]);
    expect(texts().at(-1), `${guide}`).toBe("diez");
  });
  it("a shorter one ends when the voice ends, without filling the time", () => {
    const { engine } = timedVoice();
    const finished = vi.fn<() => void>();
    const player = playerWith(engine);
    player.play({ phrases: phrases("Tres palabras nomás."), settings: SETTINGS, limit: 3, onFinish: finished });
    vi.advanceTimersByTime(DELAY_MS + 3 * WORD_MS);
    expect(player.view(), `${guide}`).toMatchObject({ status: "done", heard: 1.2 });
    expect(finished, `${guide}`).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(player.view().status, `${guide}`).toBe("done");
    expect(finished, `${guide}`).toHaveBeenCalledTimes(1);
  });

  it("counts what was heard before a pause", () => {
    const { engine, texts } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases(LONG), settings: SETTINGS, limit: 3 });
    vi.advanceTimersByTime(DELAY_MS + 5 * WORD_MS + 10);
    player.pause();
    vi.advanceTimersByTime(60_000);
    expect(player.view().status, `${guide}`).toBe("paused");
    player.resume();
    expect(texts().at(-1), `${guide}`).toBe("seis siete ocho nueve diez");
    vi.advanceTimersByTime(DELAY_MS + 998);
    expect(player.view().status, `${guide}`).toBe("playing");
    vi.advanceTimersByTime(2);
    expect(player.view().status, `${guide}`).toBe("cut");
  });

  it("the silence between two phrases is part of the time", () => {
    const { engine } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases("Hola.", LONG), settings: { ...SETTINGS, pause: 2 }, limit: 2 });
    vi.advanceTimersByTime(DELAY_MS + 2000);
    expect(player.view(), `${guide}`).toMatchObject({ status: "cut", approximate: false });
  });
});

describe("moving through what is heard", () => {
  it("leaves the pause between phrases and ends once", () => {
    const { engine, said } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases("Una.", "Dos."), settings: SETTINGS });
    vi.advanceTimersByTime(20_000);
    expect(said[1]!.at - said[0]!.at, `${guide}`).toBe(DELAY_MS + WORD_MS + 500);
    expect(player.view(), `${guide}`).toMatchObject({ status: "done", index: 1 });
  });

  it("goes to another phrase and does not say how long the whole took", () => {
    const { engine, texts } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases("Una.", "Dos.", "Tres."), settings: SETTINGS, limit: 3 });
    player.go(1);
    player.go(1);
    player.go(1);
    expect(texts(), `${guide}`).toEqual(["Una.", "Dos.", "Tres.", "Tres."]);
    vi.advanceTimersByTime(20_000);
    expect(player.view(), `${guide}`).toMatchObject({ status: "done", heard: null });
    player.restart();
    expect(texts().at(-1), `${guide}`).toBe("Una.");
    vi.advanceTimersByTime(20_000);
    expect(player.view().heard, `${guide}`).not.toBeNull();
  });

  it("a voice that does not say its words repeats the phrase after a pause", () => {
    const { engine, texts } = timedVoice({ boundaries: false });
    const player = playerWith(engine);
    player.play({ phrases: phrases(LONG), settings: SETTINGS });
    vi.advanceTimersByTime(DELAY_MS + 1500);
    player.pause();
    player.resume();
    expect(texts(), `${guide}`).toEqual([LONG, LONG]);
  });

  it("takes another voice from the word it is in", () => {
    const { engine, texts } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases(LONG), settings: SETTINGS });
    vi.advanceTimersByTime(DELAY_MS + 2 * WORD_MS + 10);
    player.change({ ...SETTINGS, rate: 1.4 });
    expect(texts().at(-1), `${guide}`).toBe("tres cuatro cinco seis siete ocho nueve diez");
  });
});

describe("one voice at a time", () => {
  it("the last one to start stops the other, and the one that was stopped cannot silence it", () => {
    const { engine, events } = timedVoice();
    const [first, second] = [playerWith(engine), playerWith(engine)];
    first.play({ phrases: phrases(LONG), settings: SETTINGS });
    second.play({ phrases: phrases(LONG), settings: SETTINGS });
    expect(first.view().status, `${guide}`).toBe("idle");
    first.stop();
    expect(events(), `${guide}`).not.toBeNull();
    vi.advanceTimersByTime(DELAY_MS + 10);
    expect(second.view().status, `${guide}`).toBe("playing");
  });

  it("stopping leaves nothing waiting", () => {
    const { engine, texts } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases("Una.", "Dos."), settings: SETTINGS, wait: 1 });
    player.stop();
    vi.advanceTimersByTime(20_000);
    expect(texts(), `${guide}`).toEqual([]);
    expect(player.view().status, `${guide}`).toBe("idle");
  });
});

describe("when the voice does not work", () => {
  it("says it when it never begins", () => {
    const player = playerWith(timedVoice({ silent: true }).engine);
    player.play({ phrases: phrases("Hola."), settings: SETTINGS });
    vi.advanceTimersByTime(5000);
    expect(player.view(), `${guide}`).toMatchObject({ status: "failed", failure: "no-start" });
  });

  it("says it when it begins and never ends", () => {
    const { engine, events } = timedVoice({ silent: true });
    const player = playerWith(engine);
    player.play({ phrases: phrases("Hola."), settings: SETTINGS });
    events()!.onStart();
    vi.advanceTimersByTime(5000);
    expect(player.view(), `${guide}`).toMatchObject({ status: "failed", failure: "stuck" });
  });

  it("waits when the browser interrupts it, and fails with what the browser says otherwise", () => {
    const { engine, events } = timedVoice();
    const player = playerWith(engine);
    player.play({ phrases: phrases("Hola."), settings: SETTINGS });
    events()!.onError("interrupted");
    expect(player.view().status, `${guide}`).toBe("paused");
    player.resume();
    events()!.onError("synthesis-failed");
    expect(player.view(), `${guide}`).toMatchObject({ status: "failed", failure: "synthesis-failed" });
  });
});

it("learns how fast a voice is only from a phrase it said whole", () => {
  const measured = vi.fn<(voice: { name: string }, pace: number) => void>();
  const { engine } = timedVoice();
  const player = playerWith(engine, measured);
  player.play({ phrases: phrases(LONG), settings: { ...SETTINGS, rate: 1.25 } });
  vi.advanceTimersByTime(DELAY_MS + 3 * WORD_MS + 10);
  player.pause();
  player.resume();
  vi.advanceTimersByTime(20_000);
  expect(measured, `${guide}`).not.toHaveBeenCalled();
  player.restart();
  vi.advanceTimersByTime(20_000);
  expect(measured, `${guide}`).toHaveBeenCalledExactlyOnceWith(VOICE, 2);
});
