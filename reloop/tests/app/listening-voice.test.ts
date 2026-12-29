/** Which voice reads and with which words, over a browser with voices of the device and of the internet. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const guide =
  "ERROR: la voz no es la que corresponde. POR QUÉ: el guion no sale de este dispositivo y el acento cambia cómo suena. " +
  "CÓMO: revisá app/listening/voice-engine.ts, listening-voice.ts y phrases.ts.";

type Voice = Pick<SpeechSynthesisVoice, "name" | "lang" | "localService">;
const local = (name: string, lang: string): Voice => ({ name, lang, localService: true });
const online = (name: string, lang: string): Voice => ({ name, lang, localService: false });

class FakeUtterance extends EventTarget {
  voice: Voice | null = null;
  lang = "";
  rate = 1;
  constructor(readonly text: string) {
    super();
  }
}
class FakeSynthesis extends EventTarget {
  voices: Voice[] = [];
  spoken: FakeUtterance[] = [];
  cancel = vi.fn<() => void>();
  getVoices = () => this.voices;
  speak = (utterance: FakeUtterance) => void this.spoken.push(utterance);
}

let synthesis: FakeSynthesis;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  localStorage.clear();
  synthesis = new FakeSynthesis();
  vi.stubGlobal("speechSynthesis", synthesis);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** Each test has its own page. */
async function openPage(voices: Voice[]) {
  synthesis.voices = voices;
  const { browserVoice } = await import("../../web/src/app/listening/voice-engine.ts");
  const model = await import("../../web/src/app/listening/listening-voice.ts");
  browserVoice.subscribe(() => {});
  return { browserVoice, model };
}
const EVENTS = {
  onStart: vi.fn<() => void>(),
  onWord: vi.fn<() => void>(),
  onEnd: vi.fn<() => void>(),
  onError: vi.fn<(reason: string) => void>(),
};

describe("the voices of the device", () => {
  it("never offers one that sends the text to the internet", async () => {
    const { browserVoice, model } = await openPage([online("Google español", "es-419"), local("Samantha", "en-US")]);
    expect(browserVoice.view(), `${guide}`).toEqual({ searching: false, voices: [], onlineOnly: true });
    expect(model.voiceSettings(browserVoice.view(), 2.7), `${guide}`).toBeNull();
    expect(model.voiceNotice(browserVoice.view(), null).text, `${guide}`).toContain("mandan el texto a internet");
  });

  it("does not speak with another voice when the chosen one is gone", async () => {
    const { browserVoice } = await openPage([local("Paulina", "es-MX")]);
    synthesis.voices = [online("Paulina", "es-MX")];
    browserVoice.speak("Hola", { voice: { name: "Paulina", lang: "es-MX" }, rate: 1 }, EVENTS);
    expect(synthesis.spoken, `${guide}`).toEqual([]);
    expect(EVENTS.onError, `${guide}`).toHaveBeenCalledWith("voice-unavailable");
  });

  it("waits for the voices that come late, and then says that there are none", async () => {
    const { browserVoice, model } = await openPage([]);
    expect(browserVoice.view().searching, `${guide}`).toBe(true);
    synthesis.voices = [local("Diego", "es_AR")];
    synthesis.dispatchEvent(new Event("voiceschanged"));
    expect(browserVoice.view().voices, `${guide}`).toEqual([{ name: "Diego", lang: "es-AR" }]);

    vi.resetModules();
    const empty = await openPage([]);
    vi.advanceTimersByTime(2000);
    expect(empty.model.voiceNotice(empty.browserVoice.view(), null).text, `${guide}`).toContain(
      "no tiene una voz en español",
    );
    expect(model, `${guide}`).not.toBe(empty.model);
  });

  it("a browser without speech says it at once", async () => {
    vi.unstubAllGlobals();
    const { browserVoice } = await openPage([]);
    expect(browserVoice.view(), `${guide}`).toEqual({ searching: false, voices: [], onlineOnly: false });
  });

  it("forgets the events of what was stopped and speaks inside the first tap", async () => {
    const { browserVoice } = await openPage([local("Diego", "es-AR")]);
    const voice = { name: "Diego", lang: "es-AR" };
    const onEnd = vi.fn<() => void>();
    browserVoice.speak("Una", { voice, rate: 1.1 }, { ...EVENTS, onEnd });
    expect(synthesis.spoken[0], `${guide}`).toMatchObject({ text: "Una", rate: 1.1, lang: "es-AR" });
    browserVoice.speak("Dos", { voice, rate: 1 }, EVENTS);
    synthesis.spoken[0]!.dispatchEvent(new Event("end"));
    expect(onEnd, `${guide}`).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(synthesis.spoken.at(-1)!.text, `${guide}`).toBe("Dos");
    expect(synthesis.cancel, `${guide}`).toHaveBeenCalledTimes(1);
  });
});

describe("the voice that reads", () => {
  const VOICES = [local("Mónica", "es-ES"), local("Paulina", "es-MX"), local("Diego", "es-AR")];

  it("is the Argentine one until the person chooses", async () => {
    const { browserVoice, model } = await openPage(VOICES);
    const chosen = () => model.voiceSettings(browserVoice.view(), 2.7)!.voice.name;
    expect(chosen(), `${guide}`).toBe("Diego");
    model.listeningSettings.change({ voiceName: "Mónica" });
    expect(chosen(), `${guide}`).toBe("Mónica");
  });

  it("says that it is not from here", async () => {
    const { browserVoice, model } = await openPage(VOICES.slice(0, 2));
    const view = browserVoice.view();
    const notice = model.voiceNotice(view, model.voiceFor(view.voices, ""));
    expect(notice.warning, `${guide}`).toBe(true);
    expect(notice.text, `${guide}`).toContain("no tiene una voz rioplatense");
    expect(notice.text, `${guide}`).toContain("Paulina, de México");
  });

  it("goes at the pace of the person, and keeps it while the page is open", async () => {
    const { browserVoice, model } = await openPage(VOICES);
    const rate = (pace: number) => model.voiceSettings(browserVoice.view(), pace)!.rate;
    const before = rate(2.7);
    expect(rate(3.2), `${guide}`).toBeGreaterThan(before);
    expect(rate(50), `${guide}`).toBe(2);
    model.rememberVoicePace("Diego", 4);
    expect(rate(2.7), `${guide}`).toBe(before);
    vi.resetModules();
    const next = await openPage(VOICES);
    expect(next.model.voiceSettings(next.browserVoice.view(), 2.7)!.rate, `${guide}`).toBeLessThan(before);
  });

  it("ignores saved values that are not options", async () => {
    localStorage.setItem("listening_speed", "99");
    localStorage.setItem("listening_pause", "nada");
    localStorage.setItem("listening_voice_paces", "{");
    const { model } = await openPage(VOICES);
    expect(model.listeningSettings.view(), `${guide}`).toMatchObject({ speed: "1", pause: "0.3" });
  });
});

describe("the phrases", () => {
  it("leaves out the notes for the camera and keeps every place", async () => {
    const { phrasesOf } = await import("../../web/src/app/listening/phrases.ts");
    const shown = "Abrí CLAUDE. [mostrá la pantalla] ¿Y ahora? [corte]";
    const phrases = phrasesOf("hook-1", shown);
    expect(
      phrases.map(({ text }) => text),
      `${guide}`,
    ).toEqual(["Abrí Claude.", "¿Y ahora?"]);
    expect(
      phrases.map(({ from, to }) => shown.slice(from, to)),
      `${guide}`,
    ).toEqual(["Abrí CLAUDE.", "¿Y ahora?"]);
  });

  it("says only the selected part, and nothing of a text without words", async () => {
    const { phrasesOf } = await import("../../web/src/app/listening/phrases.ts");
    expect(phrasesOf("body-1", "Una frase. Otra frase.", 4, 16), `${guide}`).toEqual([
      { field: "body-1", text: "frase.", from: 4, to: 10 },
      { field: "body-1", text: "Otra", from: 11, to: 15 },
    ]);
    expect(phrasesOf("body-1", " … [mirá] "), `${guide}`).toEqual([]);
  });
});

it("the image of an opening is what happens first, apart from its words", async () => {
  const { openingSides } = await import("../../web/src/app/listening/listening-side.ts");
  const sides = openingSides(
    {
      ganchos: [{ dice: "Mirá <em>esto</em>.", placa: "Mirá esto.", tomas: [{ accion: "Tira la planilla." }] }],
      variantes: [{ dice: "Hay dos.", placa: "¿Cuál va?" }, { dice: " " }],
      partes: [{ texto: "Compará." }],
      cierre: "¿Y vos?",
      cierres_extra: ["Otro cierre"],
    },
    2.7,
  );
  expect(sides, `${guide}`).toEqual([
    {
      id: "hook-1",
      name: "Gancho 1",
      opening: "Mirá esto.",
      rest: ["Compará.", "¿Y vos?"],
      image: "Tira la planilla.",
    },
    {
      id: "hook-2",
      name: "Gancho 2",
      opening: "Hay dos.",
      rest: ["Compará.", "¿Y vos?"],
      image: "En pantalla dice «¿Cuál va?».",
    },
  ]);
});
