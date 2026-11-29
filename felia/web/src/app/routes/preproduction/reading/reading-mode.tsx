/**
 * «Leer mientras grabo», on the computer next to the camera: it says each sentence out loud, the person repeats it
 * looking at the camera and, while they talk, the words already said light up. A complete sentence: a second of silence,
 * a soft chime and the next one. A missing part: a short notice and they say it again. Chrome's speech recognition
 * listens (it uses the internet); nothing is recorded. Without recognition (Safari, Firefox), the person moves on with →.
 *
 * The first time it explains itself in three steps; then it starts at «Empezar». It lives in the browser's history:
 * «back» while reading returns to «Empezar», and back again closes it.
 */
import { For, Show, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useRouter } from "@tanstack/solid-router";
import { readPreference, savePreference } from "../../lite/lite-storage.ts";
import { PREPRODUCTION_STORAGE_KEYS } from "../preproduction-constants.ts";
import { countWords } from "../script-text.ts";
import {
  playSound,
  speechRecognition,
  spanishVoices,
  stopVoice,
  utteranceFor,
  wakeAudio,
  chosenVoice,
  type ReadingSound,
  type SpeechErrorEvent,
  type SpeechRecognitionLike,
  type SpeechResultEvent,
} from "./reading-audio.ts";
import {
  alignWords,
  normalizeWord,
  scriptSentences,
  sentenceWords,
  speakableText,
  type Alignment,
  type ReadingSentence,
} from "./reading-match.ts";
import styles from "./reading.module.css";

/** How it works, one step at a time. */
const TUTORIAL_STEPS = [
  "Poné la compu al costado de la cámara, con el volumen bajo, y arrancá a grabar con el teléfono.",
  "Felia te dice una frase y vos la repetís mirando a cámara. Mientras hablás, se iluminan las palabras que ya dijiste.",
  "Si la dijiste completa, en un segundo suena una campanita y pasa a la que sigue. Si faltó una parte, suena un aviso y la volvés a decir.",
];
const SEEN_TUTORIAL = "visto";

/** Timings, in ms. */
const SILENCE_BEFORE_CHIME_MS = 1000;
const PAUSE_BEFORE_INCOMPLETE_MS = 1900;
const NEXT_SENTENCE_MS = 1000;
const LISTEN_AGAIN_AFTER_MISS_MS = 1300;
const READ_AGAIN_IF_SILENT_MS = 4000;
const AFTER_VOICE_MS = 250;
const VOICE_START_DELAY_MS = 60;
/** In case Chrome does not say the voice finished: a fixed part and a part per word. */
const VOICE_TIMEOUT_BASE_MS = 3000;
const VOICE_TIMEOUT_PER_WORD_MS = 650;
const RESTART_LISTENING_MS = 120;
const RESTART_AFTER_NETWORK_ERROR_MS = 2000;
const NETWORK_ERROR_WINDOW_MS = 3000;
const FOCUS_DELAY_MS = 30;
/** How much of what was heard is shown. */
const HEARD_TAIL_CHARACTERS = 140;

type Phase = "" | "lee" | "oye" | "bien" | "mal" | "fin";
type StatusKind = "" | "lee" | "oye" | "bien" | "mal";

/** What the reader reads. */
export interface ReadingScript {
  title: string;
  hooks: string[];
  /** The body's lines. */
  lines: string[];
  closing: string;
}

/** Leaves full screen, if the reader is in it. */
function exitFullscreen(): void {
  if (document.fullscreenElement)
    void document
      .exitFullscreen()
      .catch((fullscreenError: unknown) => console.warn("reading-mode:exitFullscreen", fullscreenError));
}

/** The browser history entries the reader adds: 1 when it opens, 2 when the reading starts. */
const readingDepthOf = (state: unknown): number => {
  const depth = (state as { lectura?: unknown } | null)?.lectura;
  return typeof depth === "number" ? depth : 0;
};

/**
 * The reader, full screen.
 *
 * @param props the script, whether it is already recorded, how to mark it recorded and how to close it.
 * @returns the layer.
 */
export function ReadingMode(props: {
  script: ReadingScript;
  recorded: boolean;
  onMarkRecorded: () => Promise<boolean>;
  onClose: () => void;
}): JSX.Element {
  const router = useRouter();
  const sentences: ReadingSentence[] = scriptSentences(props.script);
  const hasRecognition = !!speechRecognition();

  const initial = {
    tutorialStep:
      readPreference(PREPRODUCTION_STORAGE_KEYS.readingTutorial) === SEEN_TUTORIAL ? TUTORIAL_STEPS.length : 0,
    voiceOn: readPreference(PREPRODUCTION_STORAGE_KEYS.readingVoice) !== "no",
    soundsOn: readPreference(PREPRODUCTION_STORAGE_KEYS.readingSounds) !== "no",
    voiceName: readPreference(PREPRODUCTION_STORAGE_KEYS.readingVoiceName) ?? "",
  };
  const [tutorialStep, setTutorialStep] = createSignal(initial.tutorialStep);
  const [reading, setReading] = createSignal(false);
  const [finished, setFinished] = createSignal(false);
  const [current, setCurrent] = createSignal(0);
  const [status, setStatus] = createSignal<{ kind: StatusKind; text: string }>({ kind: "", text: "" });
  const [alignment, setAlignment] = createSignal<Alignment | null>(null);
  const [missing, setMissing] = createSignal<Set<number> | null>(null);
  const [sentenceOk, setSentenceOk] = createSignal(false);
  const [heardText, setHeardText] = createSignal("");
  const [voiceOn, setVoiceOn] = createSignal(initial.voiceOn);
  const [soundsOn, setSoundsOn] = createSignal(initial.soundsOn);
  const [voiceName, setVoiceName] = createSignal(initial.voiceName);
  const [voices, setVoices] = createSignal(spanishVoices());
  const [doneCount, setDoneCount] = createSignal(0);
  const [recordedNow, setRecordedNow] = createSignal(false);
  /** Whether it was already recorded when the reading ended (then there is nothing to mark). */
  const [recordedAtEnd, setRecordedAtEnd] = createSignal(false);
  const [marking, setMarking] = createSignal(false);

  // The engine's state, read right after it changes (signals give the new value only after the next flush).
  const engine = {
    on: false,
    phase: "" as Phase,
    index: 0,
    expected: [] as string[],
    attempt: 0,
    recognition: null as SpeechRecognitionLike | null,
    utterance: null as SpeechSynthesisUtterance | null,
    accumulated: "",
    session: "",
    spoke: false,
    statusWasMiss: false,
    networkErrorAt: 0,
    done: new Set<number>(),
    timers: new Map<string, ReturnType<typeof setTimeout>>(),
    ...initial,
  };
  let layer!: HTMLDivElement;
  let wakeLock: WakeLockSentinel | null = null;

  const setTimer = (name: string, run: () => void, delayMs: number) => {
    clearTimeout(engine.timers.get(name));
    engine.timers.set(name, setTimeout(run, delayMs));
  };
  const clearTimer = (name: string) => clearTimeout(engine.timers.get(name));
  const clearTimers = () => {
    engine.timers.forEach((timer) => clearTimeout(timer));
    engine.timers.clear();
  };
  const sound = (kind: ReadingSound) => {
    if (engine.soundsOn) playSound(kind);
  };
  const showStatus = (kind: StatusKind, text: string): void => {
    setStatus({ kind, text });
  };

  function stopListening(): void {
    engine.attempt++;
    const recognition = engine.recognition;
    engine.recognition = null;
    recognition?.abort();
  }
  function stopSpeaking(): void {
    engine.utterance = null;
    stopVoice();
  }

  function goToSentence(index: number): void {
    if (index >= sentences.length && engine.phase === "fin") return;
    clearTimers();
    stopListening();
    stopSpeaking();
    if (index >= sentences.length) return finishReading();
    engine.index = Math.max(0, index);
    engine.phase = "";
    engine.expected = sentenceWords(sentences[engine.index]!.html).expected;
    setCurrent(engine.index);
    setHeardText("");
    readSentence();
  }

  function readSentence(): void {
    clearTimers();
    stopListening();
    stopSpeaking();
    if (!engine.on || engine.phase === "fin") return;
    const sentence = sentences[engine.index];
    if (!sentence) return;
    setAlignment(null);
    setMissing(null);
    setSentenceOk(false);
    if (!engine.voiceOn || !("speechSynthesis" in window)) return listen();
    engine.phase = "lee";
    showStatus("lee", "Escuchá…");
    const utterance = utteranceFor(speakableText(sentence.html), engine.voiceName);
    engine.utterance = utterance;
    const onSpoken = () => {
      if (engine.utterance !== utterance || engine.phase !== "lee") return;
      engine.phase = "";
      setTimer("after-voice", listen, AFTER_VOICE_MS);
    };
    utterance.addEventListener("end", onSpoken);
    utterance.addEventListener("error", onSpoken);
    setTimer("voice-timeout", onSpoken, VOICE_TIMEOUT_BASE_MS + countWords(sentence.html) * VOICE_TIMEOUT_PER_WORD_MS);
    setTimeout(() => {
      if (engine.utterance === utterance && engine.phase === "lee") speechSynthesis.speak(utterance);
    }, VOICE_START_DELAY_MS);
  }

  function listen(): void {
    if (!engine.on) return;
    clearTimers();
    stopListening();
    engine.phase = "oye";
    engine.accumulated = "";
    engine.session = "";
    engine.spoke = false;
    setAlignment(null);
    setMissing(null);
    setHeardText("");
    if (!hasRecognition) return showStatus("oye", "Decila y pasá con →");
    showStatus("oye", "Tu turno");
    startListening();
  }

  function startListening(): void {
    const Recognition = speechRecognition();
    if (!Recognition) return;
    const recognition = new Recognition();
    const attempt = ++engine.attempt;
    recognition.lang = "es-AR";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.addEventListener("result", (event) => {
      if (attempt !== engine.attempt) return;
      let text = "";
      const { results } = event as SpeechResultEvent;
      for (let index = 0; index < results.length; index++) text += ` ${results[index]![0]!.transcript}`;
      engine.session = text;
      onHeard(`${engine.accumulated} ${text}`.trim());
    });
    recognition.addEventListener("error", (errorEvent) => {
      if (attempt !== engine.attempt) return;
      const event = errorEvent as SpeechErrorEvent;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        engine.phase = "";
        showStatus(
          "mal",
          "Chrome no nos deja usar el micrófono: tocá el candado al lado de la dirección → Micrófono → Permitir, y después «Repetir la frase».",
        );
      } else if (event.error === "network") {
        engine.networkErrorAt = Date.now();
        showStatus("mal", "Sin internet: Chrome necesita conexión para escucharte.");
      } else if (event.error === "audio-capture") {
        engine.phase = "";
        showStatus("mal", "No encontramos el micrófono de la compu.");
      }
    });
    recognition.addEventListener("end", () => {
      // Chrome stops by itself every so often: keep listening
      if (attempt !== engine.attempt || engine.phase !== "oye") return;
      engine.accumulated = `${engine.accumulated} ${engine.session}`.trim();
      engine.session = "";
      const delay =
        Date.now() - engine.networkErrorAt < NETWORK_ERROR_WINDOW_MS
          ? RESTART_AFTER_NETWORK_ERROR_MS
          : RESTART_LISTENING_MS;
      setTimer(
        "listen-again",
        () => {
          if (attempt !== engine.attempt || engine.phase !== "oye") return;
          try {
            recognition.start();
          } catch (restartError) {
            console.warn(
              "reading-mode:startListening el reconocimiento no volvió a arrancar, uso uno nuevo",
              restartError,
            );
            startListening();
          }
        },
        delay,
      );
    });
    engine.recognition = recognition;
    try {
      recognition.start();
    } catch (startError) {
      console.warn("reading-mode:startListening el reconocimiento no arrancó", startError);
    }
  }

  function onHeard(text: string): void {
    if (engine.phase !== "oye") return;
    const heard = text.split(/\s+/).map(normalizeWord).filter(Boolean);
    if (!heard.length) return;
    engine.spoke = true;
    const result = alignWords(engine.expected, heard);
    setAlignment(result);
    setHeardText(
      `Te escucho: «${text.length > HEARD_TAIL_CHARACTERS ? `…${text.slice(-HEARD_TAIL_CHARACTERS)}` : text}»`,
    );
    if (engine.statusWasMiss) {
      engine.statusWasMiss = false;
      showStatus("oye", "Tu turno");
    }
    clearTimer("good");
    clearTimer("miss");
    clearTimer("read-again");
    if (result.complete) setTimer("good", onCorrect, SILENCE_BEFORE_CHIME_MS);
    else setTimer("miss", () => onIncomplete(result), PAUSE_BEFORE_INCOMPLETE_MS);
  }

  function onCorrect(): void {
    if (engine.phase !== "oye") return;
    engine.phase = "bien";
    stopListening();
    sound("bien");
    showStatus("bien", "¡Bien!");
    engine.done.add(engine.index);
    setDoneCount(engine.done.size);
    setSentenceOk(true);
    setTimer("next", () => goToSentence(engine.index + 1), NEXT_SENTENCE_MS);
  }

  function onIncomplete(result: Alignment): void {
    if (engine.phase !== "oye") return;
    engine.phase = "mal";
    stopListening();
    sound("mal");
    showStatus("mal", "Faltó una parte: decila de nuevo, completa");
    setMissing(
      new Set(
        engine.expected.map((_, index) => index).filter((index) => index >= result.index || result.skipped.has(index)),
      ),
    );
    setTimer(
      "listen-after-miss",
      () => {
        if (engine.phase !== "mal") return;
        listen();
        showStatus("mal", "Faltó una parte: decila de nuevo, completa");
        engine.statusWasMiss = true;
        // if the person does not start, it says the sentence again
        setTimer(
          "read-again",
          () => {
            if (engine.phase === "oye" && !engine.spoke && engine.voiceOn) readSentence();
          },
          READ_AGAIN_IF_SILENT_MS,
        );
      },
      LISTEN_AGAIN_AFTER_MISS_MS,
    );
  }

  function finishReading(): void {
    clearTimers();
    stopListening();
    stopSpeaking();
    engine.phase = "fin";
    engine.index = sentences.length;
    setCurrent(sentences.length);
    sound("fin");
    showStatus("bien", "Terminaste");
    setRecordedAtEnd(props.recorded);
    setRecordedNow(false);
    setFinished(true);
  }

  function requestWakeLock(): void {
    if (!("wakeLock" in navigator)) return;
    navigator.wakeLock
      .request("screen")
      .then((lock) => {
        if (engine.on) wakeLock = lock;
        else void lock.release();
      })
      .catch((lockError: unknown) =>
        console.warn("reading-mode: la pantalla se puede apagar (sin wake lock)", lockError),
      );
  }

  function startReading(): void {
    if (engine.on) return;
    engine.on = true;
    engine.done = new Set();
    setDoneCount(0);
    setFinished(false);
    setReading(true);
    // «back» while recording returns to this screen, not to the list
    router.history.push(router.history.location.href, { lectura: 2 });
    wakeAudio();
    requestWakeLock();
    goToSentence(0);
  }

  function stopReading(): void {
    engine.on = false;
    engine.phase = "";
    clearTimers();
    stopListening();
    stopSpeaking();
    void wakeLock?.release().catch((releaseError: unknown) => console.warn("reading-mode:wakeLock", releaseError));
    wakeLock = null;
  }

  function backToStart(): void {
    stopReading();
    setReading(false);
    setFinished(false);
    showStatus("", "");
    goToTutorialStep(TUTORIAL_STEPS.length);
  }

  /** «Salir», «Cerrar» or Esc: closes and takes the reading out of the history. */
  function exit(): void {
    const depth = readingDepthOf(router.history.location.state);
    stopReading();
    exitFullscreen();
    props.onClose();
    if (depth) router.history.go(-depth);
  }

  function goToTutorialStep(step: number): void {
    const bounded = Math.max(0, Math.min(TUTORIAL_STEPS.length, step));
    engine.tutorialStep = bounded;
    setTutorialStep(bounded);
    if (bounded >= TUTORIAL_STEPS.length) savePreference(PREPRODUCTION_STORAGE_KEYS.readingTutorial, SEEN_TUTORIAL);
    setTimeout(() => {
      layer?.querySelector<HTMLButtonElement>("[data-tutorial-next], [data-start]")?.focus();
    }, FOCUS_DELAY_MS);
  }

  function toggleVoice(): void {
    engine.voiceOn = !engine.voiceOn;
    setVoiceOn(engine.voiceOn);
    savePreference(PREPRODUCTION_STORAGE_KEYS.readingVoice, engine.voiceOn ? "si" : "no");
    if (!engine.voiceOn && engine.phase === "lee") {
      stopSpeaking();
      listen();
    }
  }
  function toggleSounds(): void {
    engine.soundsOn = !engine.soundsOn;
    setSoundsOn(engine.soundsOn);
    savePreference(PREPRODUCTION_STORAGE_KEYS.readingSounds, engine.soundsOn ? "si" : "no");
  }
  function chooseVoice(name: string): void {
    engine.voiceName = name;
    setVoiceName(name);
    savePreference(PREPRODUCTION_STORAGE_KEYS.readingVoiceName, name);
  }
  function testVoice(): void {
    if (!("speechSynthesis" in window)) return;
    stopSpeaking();
    speechSynthesis.speak(utteranceFor("Hola. Así te voy a decir cada frase.", engine.voiceName));
  }
  function toggleFullscreen(): void {
    if (document.fullscreenElement) exitFullscreen();
    else if (layer.requestFullscreen)
      void layer
        .requestFullscreen()
        .catch((fullscreenError: unknown) => console.warn("reading-mode: sin pantalla completa", fullscreenError));
  }
  async function markRecorded(): Promise<void> {
    setMarking(true);
    try {
      setRecordedNow(await props.onMarkRecorded());
    } finally {
      setMarking(false);
    }
  }

  const refreshVoices = () => setVoices(spanishVoices());
  onSettled(() => {
    router.history.push(router.history.location.href, { lectura: 1 });
    document.body.style.overflow = "hidden";
    goToTutorialStep(engine.tutorialStep);
    if ("speechSynthesis" in window) speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    // Chrome's back and forward buttons (or the trackpad gesture)
    const unsubscribe = router.history.subscribe(({ action }) => {
      if (action.type === "PUSH" || action.type === "REPLACE") return;
      const depth = readingDepthOf(router.history.location.state);
      if (depth === 0) {
        stopReading();
        exitFullscreen();
        props.onClose();
      } else if (depth === 1 && engine.on) backToStart();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("select")) return;
      if (event.key === "Escape") {
        if (!document.fullscreenElement) exit();
        return;
      }
      if (!engine.on) {
        const isTutorialDone = engine.tutorialStep >= TUTORIAL_STEPS.length;
        if (target?.closest?.("[data-keep-keys]")) return;
        if (event.key === "Enter") {
          event.preventDefault();
          if (isTutorialDone) startReading();
          else goToTutorialStep(engine.tutorialStep + 1);
        } else if (event.key === "ArrowRight" && !isTutorialDone) {
          event.preventDefault();
          goToTutorialStep(engine.tutorialStep + 1);
        } else if (event.key === "ArrowLeft" && engine.tutorialStep > 0 && !isTutorialDone) {
          event.preventDefault();
          goToTutorialStep(engine.tutorialStep - 1);
        }
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        if (engine.phase !== "fin") readSentence();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goToSentence(engine.index + 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goToSentence(Math.max(0, engine.index - 1));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      stopReading();
      unsubscribe();
      document.removeEventListener("keydown", onKeyDown);
      if ("speechSynthesis" in window) speechSynthesis.removeEventListener("voiceschanged", refreshVoices);
      document.body.style.overflow = "";
    };
  });

  const progressWidth = () => `${finished() ? 100 : reading() ? (100 * current()) / sentences.length : 0}%`;
  const shownVoice = () => chosenVoice(voiceName());

  return (
    <div
      class={styles.reading}
      ref={(element) => (layer = element)}
      role="dialog"
      aria-modal="true"
      aria-label="Leer mientras grabo"
    >
      <div class={styles.progress}>
        <i style={{ width: progressWidth() }} />
      </div>
      <div class={styles.top}>
        <span class={styles.title}>Leer mientras grabo · {props.script.title}</span>
        <button
          type="button"
          class={[styles.button, !voiceOn() && styles.off]}
          title="La compu te dice cada frase en voz alta"
          onClick={toggleVoice}
        >
          {voiceOn() ? "🔈 Voz alta" : "🔇 Sin voz"}
        </button>
        <button
          type="button"
          class={[styles.button, !soundsOn() && styles.off]}
          title="Campanita cuando sale bien y un aviso cuando falta una parte"
          onClick={toggleSounds}
        >
          {soundsOn() ? "🔔 Sonidos" : "🔕 Sin sonidos"}
        </button>
        <button type="button" class={styles.button} title="Usar toda la pantalla" onClick={toggleFullscreen}>
          ⛶ Pantalla completa
        </button>
        <button type="button" class={styles.button} onClick={exit}>
          Salir
        </button>
      </div>
      <div class={styles.center}>
        <Show
          when={reading()}
          fallback={
            <div class={styles.intro}>
              <p class={`label ${styles.introLabel}`}>Leer mientras grabo</p>
              <h2>Felia te va diciendo el guion</h2>
              <Show
                when={tutorialStep() < TUTORIAL_STEPS.length}
                fallback={
                  <div class={styles.step}>
                    <div class={styles.voiceRow} data-keep-keys>
                      Voz que te lee
                      <select
                        aria-label="Voz que te lee"
                        value={shownVoice()?.name ?? ""}
                        onChange={(event) => chooseVoice(event.currentTarget.value)}
                      >
                        <Show when={voices().length} fallback={<option value="">La de tu compu</option>}>
                          <For each={voices()}>
                            {(voice) => (
                              <option value={voice.name}>
                                {voice.name.replace(/^Google /, "")} · {voice.lang}
                              </option>
                            )}
                          </For>
                        </Show>
                      </select>
                      <button type="button" class={styles.button} data-keep-keys onClick={testVoice}>
                        Probar
                      </button>
                    </div>
                    <Show
                      when={hasRecognition}
                      fallback={
                        <p class={`${styles.tip} ${styles.tipWarning}`}>
                          Este navegador no te puede escuchar: abrí Felia en Google Chrome. Igual podés usarlo pasando
                          de frase con la flecha →.
                        </p>
                      }
                    >
                      <p class={styles.tip}>
                        Chrome te va a pedir permiso para usar el micrófono: tocá <b>Permitir</b>.
                      </p>
                    </Show>
                    <div class={styles.tutorialActions}>
                      <button
                        type="button"
                        class={`${styles.button} ${styles.white}`}
                        data-start
                        onClick={startReading}
                      >
                        Empezar
                      </button>
                      <button type="button" class={styles.button} data-keep-keys onClick={() => goToTutorialStep(0)}>
                        Ver cómo funciona
                      </button>
                    </div>
                  </div>
                }
              >
                <div class={styles.step}>
                  <p class={styles.tutorialText}>{TUTORIAL_STEPS[tutorialStep()]}</p>
                  <div class={styles.tutorialActions}>
                    <Show when={tutorialStep() > 0}>
                      <button
                        type="button"
                        class={styles.button}
                        onClick={() => goToTutorialStep(engine.tutorialStep - 1)}
                      >
                        Atrás
                      </button>
                    </Show>
                    <button
                      type="button"
                      class={`${styles.button} ${styles.white}`}
                      data-tutorial-next
                      onClick={() => goToTutorialStep(engine.tutorialStep + 1)}
                    >
                      Siguiente
                    </button>
                  </div>
                  <div class={styles.dots} aria-hidden="true">
                    <For each={TUTORIAL_STEPS}>
                      {(_, index) => (
                        <i
                          class={[
                            index() === tutorialStep() && styles.dotOn,
                            index() < tutorialStep() && styles.dotSeen,
                          ]}
                        />
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          }
        >
          <Show
            when={!finished()}
            fallback={
              <div class={`${styles.intro} ${styles.finished}`}>
                <h2>¡Listo, terminaste!</h2>
                <p class={styles.tip}>
                  {doneCount() >= sentences.length
                    ? `Dijiste las ${sentences.length} frases.`
                    : `Dijiste ${doneCount()} de ${sentences.length} frases; las otras las pasaste con la flecha.`}{" "}
                  Pasá el video del teléfono a la compu y pedile a Claude que lo edite.
                </p>
                <div class={styles.finishedActions}>
                  <Show when={!recordedAtEnd()}>
                    <button
                      type="button"
                      class={`${styles.button} ${styles.white}`}
                      disabled={marking() || recordedNow()}
                      onClick={() => void markRecorded()}
                    >
                      {recordedNow() ? "✓ Marcado como grabado" : "Marcar como grabado"}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class={styles.button}
                    onClick={() => {
                      engine.done = new Set();
                      setDoneCount(0);
                      setFinished(false);
                      engine.phase = "";
                      goToSentence(0);
                    }}
                  >
                    Empezar de nuevo
                  </button>
                  <button type="button" class={styles.button} onClick={exit}>
                    Cerrar
                  </button>
                </div>
              </div>
            }
          >
            <Sentence
              sentence={sentences[current()]}
              next={sentences[current() + 1]}
              alignment={alignment()}
              missing={missing()}
              ok={sentenceOk()}
              heard={heardText()}
            />
          </Show>
        </Show>
      </div>
      <Show when={reading()}>
        <div class={styles.footer}>
          <span class={styles.status} data-kind={status().kind || undefined} role="status">
            <i />
            <span>{status().text}</span>
          </span>
          <div class={styles.footerButtons}>
            <button
              type="button"
              class={styles.button}
              disabled={current() === 0}
              onClick={() => goToSentence(Math.max(0, engine.index - 1))}
            >
              ← Anterior
            </button>
            <button
              type="button"
              class={styles.button}
              onClick={() => (engine.phase === "fin" ? goToSentence(0) : readSentence())}
            >
              Repetir la frase
            </button>
            <button type="button" class={styles.button} onClick={() => goToSentence(engine.index + 1)}>
              Siguiente →
            </button>
          </div>
          <span class={styles.keys}>
            <kbd>espacio</kbd> repetir · <kbd>←</kbd> <kbd>→</kbd> cambiar de frase · <kbd>esc</kbd> salir
          </span>
        </div>
      </Show>
    </div>
  );
}

/** The sentence to say, its words lighting up as the person says them, and the next one below. */
function Sentence(props: {
  sentence: ReadingSentence | undefined;
  next: ReadingSentence | undefined;
  alignment: Alignment | null;
  missing: Set<number> | null;
  ok: boolean;
  heard: string;
}): JSX.Element {
  const words = () => sentenceWords(props.sentence?.html ?? "");
  const wordClass = (word: number) => {
    const alignment = props.alignment;
    const classes = [styles.word];
    if (props.missing?.has(word)) classes.push(styles.wordMissing);
    else if (alignment && word < alignment.index && !alignment.skipped.has(word)) classes.push(styles.wordSaid);
    if (!props.missing && (alignment ? word === alignment.index : word === 0)) classes.push(styles.wordNow);
    return classes.join(" ");
  };
  return (
    <>
      <p class={styles.chip}>
        {props.sentence?.chip}
        <Show when={props.sentence?.trial}>
          <span class={styles.trial}>Trial Reel</span>
        </Show>
      </p>
      <p class={[styles.sentence, props.ok && styles.sentenceOk]}>
        <For each={words().pieces}>
          {(piece) => {
            const text = () =>
              piece.word === null ? piece.text : <span class={wordClass(piece.word!)}>{piece.text}</span>;
            return piece.keyword ? <em>{text()}</em> : text();
          }}
        </For>
      </p>
      <p class={styles.heard}>{props.heard}</p>
      <p class={styles.next}>
        <b>Después</b>
        <Show when={props.next} fallback="Terminaste">
          {(next) => <span innerHTML={next().html} />}
        </Show>
      </p>
    </>
  );
}
