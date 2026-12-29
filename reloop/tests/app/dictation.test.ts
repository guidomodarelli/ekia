/**
 * The one dictation of the app (`web/src/app/lib/dictation.ts`), used by the video page's composer:
 * live text where the browser has SpeechRecognition, the recording transcribed by Reloop otherwise, the iPhone's mp4,
 * what the person is told when something fails and ⌃ Control on the computer. The microphone is the fake of
 * `fake-microphone.ts` (jsdom has none); the dictation itself runs for real.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  DICTATION_HOLD_MS,
  DICTATION_MESSAGES,
  createDictation,
  listenToControlKey,
  type DictationOptions,
} from "../../web/src/app/lib/dictation.ts";
import { installFakeMicrophone, type FakeMicrophone } from "./fake-microphone.ts";

let microphone: FakeMicrophone | null = null;
let stopListening: (() => void) | null = null;

afterEach(() => {
  stopListening?.();
  stopListening = null;
  microphone?.uninstall();
  microphone = null;
});

/** A dictation over a plain text, recording what the page is told and what Reloop gets. */
function dictationOver(initialText: string, overrides: Partial<DictationOptions> = {}) {
  let text = initialText;
  const notices: string[] = [];
  const transcribed: Blob[] = [];
  let started = 0;
  const dictation = createDictation({
    target: () => ({ read: () => text, write: (written) => void (text = written) }),
    onStart: () => void (started += 1),
    transcribe: async (audio) => {
      transcribed.push(audio);
      return "lo que dijo Whisper";
    },
    notify: (notice) => void notices.push(notice),
    ...overrides,
  });
  return { dictation, text: () => text, notices, transcribed, started: () => started };
}

/** Waits for the recorder's `onstop` (it transcribes after an await). */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 5; round++) await Promise.resolve();
};

describe("dictation", () => {
  it("conserva lo escrito mientras se habilita el micrófono al dictar y cancelar", async () => {
    microphone = installFakeMicrophone();
    let text = "Borrador";
    const page = dictationOver(text, {
      target: () => ({ read: () => text, write: (written) => void (text = written) }),
    });
    const opening = page.dictation.toggle();
    text += " con cambios";
    await opening;
    microphone.recognitions[0]!.hear("y dictado");
    const issue =
      "ERROR: El dictado perdió el borrador. POR QUÉ: se escribió durante el permiso. CÓMO: leé el campo al recibir el micrófono.";
    expect(text, `${issue}`).toBe("Borrador con cambios y dictado");
    page.dictation.cancel();
    await settle();
    expect(text, `${issue}`).toBe("Borrador con cambios");
  });

  it("writes live after what was already written and does not send the audio to Reloop", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("Ojo con");
    await page.dictation.toggle();
    expect(page.started()).toBe(1);
    expect(page.dictation.recording()).toBe(true);
    expect(page.dictation.hint()).toBe("listening");
    expect(microphone.recognitions[0]?.lang).toBe("es-AR");

    microphone.recognitions[0]!.hear("el corte ", " del final");
    expect(page.text()).toBe("Ojo con el corte del final");

    page.dictation.stop();
    await settle();
    expect(page.dictation.recording()).toBe(false);
    expect(page.dictation.hint()).toBe(null);
    expect(page.transcribed).toEqual([]);
    expect(microphone.stoppedTracks()).toBe(1);
  });

  it("waits for the browser's last result after stopping: what it writes live is not sent to Reloop", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("", {
      transcribe: async () => {
        throw new Error("POST /api/dictate respondió 501");
      },
    });
    await page.dictation.toggle();
    microphone.recognitions[0]!.hearWhenStopped("Hola cómo estás todo bien");

    page.dictation.stop();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await settle();
    expect(page.text()).toBe("Hola cómo estás todo bien");
    expect(
      { transcribed: page.transcribed.length, notices: page.notices },
      `ERROR: el dictado mandó el audio a Reloop y avisó que falló aunque el navegador escribió el texto. POR QUÉ: Chromium entrega el resultado final un momento después de stop(); decidir antes avisa «No se pudo transcribir» con el texto bien escrito (29/11/2026). CÓMO: en dictation.ts, esperá el end del reconocimiento antes de mirar si se escribió algo.`,
    ).toEqual({ transcribed: 0, notices: [] });
  });

  it("knows by itself what it wrote live, even when the page reads the text of its last render (React)", async () => {
    microphone = installFakeMicrophone();
    let shown = "";
    const notices: string[] = [];
    const transcribed: Blob[] = [];
    const renderedText = shown; // a React component's `read` returns the state of the render that made it: ""
    const dictation = createDictation({
      target: () => ({ read: () => renderedText, write: (text) => void (shown = text) }),
      onStart: () => undefined,
      transcribe: async (audio) => {
        transcribed.push(audio);
        throw new Error("POST /api/dictate respondió 501");
      },
      notify: (notice) => void notices.push(notice),
    });
    await dictation.toggle();
    microphone.recognitions[0]!.hear("Hola cómo estás todo bien");
    dictation.stop();
    await settle();
    expect(shown).toBe("Hola cómo estás todo bien");
    expect(
      { transcribed: transcribed.length, notices },
      `ERROR: el dictado mandó el audio a Reloop y avisó «No se pudo transcribir» con el texto escrito en vivo. POR QUÉ: el editor de comentarios lee el texto de su último render (vacío), así que el dictado creía que no se había escrito nada (29/11/2026). CÓMO: en dictation.ts, decidí si hace falta Reloop con lo que escribió el reconocimiento en vivo, no releyendo target.read().`,
    ).toEqual({ transcribed: 0, notices: [] });
  });

  it("without live text, Reloop transcribes the recording, in mp4 where the browser only records that (iPhone)", async () => {
    microphone = installFakeMicrophone({ liveRecognition: false, recordingTypes: ["audio/mp4"] });
    const page = dictationOver("");
    await page.dictation.toggle();
    expect(microphone.recorders[0]?.mimeType).toBe("audio/mp4");

    const transcription = page.dictation.stop();
    expect(page.dictation.hint()).toBe("transcribing");
    await transcription;
    await settle();
    expect(page.transcribed.map((audio) => audio.type)).toEqual(["audio/mp4"]);
    expect(page.text()).toBe("lo que dijo Whisper");
    expect(page.dictation.hint()).toBe(null);
  });

  it("says when Reloop understood nothing and when it could not transcribe", async () => {
    microphone = installFakeMicrophone({ liveRecognition: false });
    const silent = dictationOver("", { transcribe: async () => "" });
    await silent.dictation.toggle();
    silent.dictation.stop();
    await settle();
    expect(silent.notices).toEqual([DICTATION_MESSAGES.notUnderstood]);

    const failing = dictationOver("", {
      transcribe: async () => {
        throw new Error("POST /api/dictate respondió 500");
      },
    });
    await failing.dictation.toggle();
    failing.dictation.stop();
    await settle();
    expect(failing.notices).toEqual([DICTATION_MESSAGES.transcribeFailed]);
    expect(failing.dictation.hint()).toBe(null);
  });

  it("without the microphone it says how to dictate: allow it, or the keyboard's microphone without HTTPS", async () => {
    microphone = installFakeMicrophone({ allowed: false });
    const computer = dictationOver("");
    await computer.dictation.toggle();
    expect(computer.notices).toEqual([DICTATION_MESSAGES.microphoneDenied]);
    expect(computer.dictation.recording()).toBe(false);
    microphone.uninstall();

    microphone = installFakeMicrophone({ allowed: false, secureContext: false });
    const phone = dictationOver("");
    await phone.dictation.toggle();
    expect(phone.notices).toEqual([DICTATION_MESSAGES.noMicrophoneWithoutHttps]);
  });

  it("does not start when the person cannot comment", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("", { canStart: () => false });
    await page.dictation.toggle();
    expect(page.started()).toBe(0);
    expect(microphone.recorders).toEqual([]);
  });

  it("keeps listening when the browser stops the live recognition after a pause (iOS)", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("");
    await page.dictation.toggle();
    microphone.recognitions[0]!.onend?.();
    expect(microphone.recognitions[0]!.started).toBe(2);
  });
});

describe("dictation: cancelling", () => {
  it("leaves the text as it was, closes the microphone and sends no audio", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("Ojo con ");
    await page.dictation.toggle();
    microphone.recognitions[0]!.hear("el corte");
    expect(page.text()).toBe("Ojo con el corte");

    page.dictation.cancel();
    microphone.recognitions[0]!.hear("el corte del final");
    await settle();
    expect(page.text()).toBe("Ojo con ");
    expect([page.dictation.recording(), page.dictation.hint(), page.dictation.wrote()]).toEqual([false, null, false]);
    expect([page.transcribed.length, page.notices.length, microphone.stoppedTracks()]).toEqual([0, 0, 1]);

    // and it can start again
    await page.dictation.toggle();
    microphone.recognitions[1]!.hear("la luz");
    page.dictation.stop();
    await settle();
    expect([page.text(), page.dictation.wrote()]).toEqual(["Ojo con la luz", true]);
  });

  it("ignores the transcription that arrives after it", async () => {
    microphone = installFakeMicrophone({ liveRecognition: false });
    const answers: ((text: string) => void)[] = [];
    const page = dictationOver("", { transcribe: () => new Promise((resolve) => void answers.push(resolve)) });
    await page.dictation.toggle();
    page.dictation.stop();
    await settle();
    expect(page.dictation.hint()).toBe("transcribing");
    page.dictation.cancel();
    answers[0]!("tarde");
    await settle();
    expect([page.text(), page.dictation.hint(), page.notices]).toEqual(["", null, []]);
  });

  it("while the browser asks for the microphone, stopping or tapping again never opens it", async () => {
    microphone = installFakeMicrophone();
    for (const change of ["stop", "toggle"] as const) {
      const page = dictationOver("");
      const opening = page.dictation.toggle();
      expect(page.dictation.starting()).toBe(true);
      void page.dictation[change]();
      expect(page.dictation.starting()).toBe(false);
      await opening;
      expect(page.dictation.recording()).toBe(false);
    }
    expect([microphone.recorders.length, microphone.stoppedTracks()]).toEqual([0, 2]);
  });
});

it("tells a missing microphone from one without permission", async () => {
  microphone = installFakeMicrophone({ connected: false });
  const page = dictationOver("lo escrito");
  await page.dictation.toggle();
  expect([page.notices, page.text(), page.dictation.starting()]).toEqual([
    [DICTATION_MESSAGES.noMicrophone],
    "lo escrito",
    false,
  ]);
});

/** Presses or lets go of ⌃ Control alone. */
const press = (type: "keydown" | "keyup"): void =>
  void document.dispatchEvent(new KeyboardEvent(type, { key: "Control", bubbles: true }));

describe("dictation: ⌃ Control", () => {
  it("a tap opens the microphone and another closes it; with another key it does nothing", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("");
    stopListening = listenToControlKey(page.dictation);

    press("keydown");
    press("keyup");
    await settle();
    expect(page.dictation.recording()).toBe(true);
    expect(page.dictation.hint()).toBe("listening");
    press("keydown");
    press("keyup");
    await settle();
    expect(page.dictation.recording()).toBe(false);

    press("keydown");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }));
    press("keyup");
    await settle();
    expect(page.dictation.recording()).toBe(false);
  });

  it("holding it dictates while it is held", async () => {
    microphone = installFakeMicrophone();
    const page = dictationOver("");
    stopListening = listenToControlKey(page.dictation);

    press("keydown");
    await new Promise((resolve) => setTimeout(resolve, DICTATION_HOLD_MS + 50));
    await settle();
    expect(page.dictation.recording()).toBe(true);
    expect(page.dictation.hint()).toBe("holding");
    press("keyup");
    await settle();
    expect(page.dictation.recording()).toBe(false);
  });
});
