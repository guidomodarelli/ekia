/**
 * «Leer mientras grabo», on the computer next to the camera: it says each sentence out loud, the person repeats it
 * looking at the camera and, while they talk, the words already said light up. A complete sentence: a second of silence,
 * a soft chime and the next one. A missing part: a short notice and they say it again. Chrome's speech recognition
 * listens (it uses the internet); nothing is recorded. Without recognition (Safari, Firefox), the person moves on with →.
 *
 * The first time it explains itself in three steps; then it starts at «Empezar». It lives in the browser's history:
 * «back» while reading returns to «Empezar», and back again closes it. What it does sentence by sentence is the engine
 * (reading-engine.ts); this is what it shows and what depends on the page (history, full screen, closing).
 *
 * It is a full-screen layer of its own (dark, over everything but the notices) and not the shared `Dialog`: it handles
 * its own keys (space, ← →, Escape only outside full screen) and the browser's full screen.
 */
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { cn } from "cn";
import { Button, type ButtonProps } from "../../../../ui/button.tsx";
import { Kbd } from "../../../../ui/feedback.tsx";
import { SelectField } from "../../../../ui/fields.tsx";
import { readPreference } from "../../lite/lite-storage.ts";
import { PREPRODUCTION_STORAGE_KEYS } from "../preproduction-constants.ts";
import { chosenVoice, spanishVoices, speechRecognition } from "./reading-audio.ts";
import {
  SEEN_TUTORIAL,
  TUTORIAL_STEPS,
  createReadingEngine,
  type ReadingPreferences,
  type ReadingStatusKind,
} from "./reading-engine.ts";
import { scriptSentences, sentenceWords, type Alignment, type ReadingSentence } from "./reading-match.ts";

const FOCUS_DELAY_MS = 30;

/** What the reader reads. */
export interface ReadingScript {
  title: string;
  hooks: string[];
  /** The body's lines. */
  lines: string[];
  closing: string;
}

/** The person's choices, as the browser kept them. */
const readPreferences = (): ReadingPreferences => ({
  tutorialStep:
    readPreference(PREPRODUCTION_STORAGE_KEYS.readingTutorial) === SEEN_TUTORIAL ? TUTORIAL_STEPS.length : 0,
  voiceOn: readPreference(PREPRODUCTION_STORAGE_KEYS.readingVoice) !== "no",
  soundsOn: readPreference(PREPRODUCTION_STORAGE_KEYS.readingSounds) !== "no",
  voiceName: readPreference(PREPRODUCTION_STORAGE_KEYS.readingVoiceName) ?? "",
});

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

/** A button of the dark reader: a thin line on the night, or `white` for the main action. */
function NightButton({
  white = false,
  dimmed = false,
  className,
  ...props
}: ButtonProps & { white?: boolean; dimmed?: boolean }) {
  return (
    <Button
      variant="outline"
      {...props}
      size="sm"
      className={cn(
        "h-auto rounded-full border-stage-line bg-stage-raised px-3.5 py-[7px] text-[13.5px] text-paper hover:border-ink-mute hover:bg-stage-raised focus-visible:outline-paper disabled:opacity-35",
        white && "border-paper bg-paper px-[22px] py-[11px] text-base text-ink hover:bg-white",
        dimmed && "text-ink-mute",
        className,
      )}
    />
  );
}

/** A key of the shortcuts line, on the night. */
function NightKey({ children }: { children: ReactNode }) {
  return <Kbd className="border-stage-line bg-transparent text-ink-mute">{children}</Kbd>;
}

/** What the status of each kind looks like (the reading's footer): its text and its dot. */
const STATUS_LOOK: Record<ReadingStatusKind, { text: string; dot: string }> = {
  "": { text: "text-on-stage-soft", dot: "bg-on-stage-faint" },
  lee: { text: "text-on-stage-soft", dot: "animate-pulse bg-paper" },
  oye: { text: "text-paper", dot: "animate-pulse bg-record" },
  bien: { text: "text-stage-good", dot: "bg-stage-good" },
  mal: { text: "text-stage-miss", dot: "bg-stage-miss" },
};

/** The look of the intro's and the end's big heading. */
const BIG_HEADING = "text-[34px] leading-[1.05] font-normal text-paper sm:text-[46px]";
/** A tutorial step appearing. */
const STEP_APPEARS = "mt-[30px] animate-in fade-in-0 slide-in-from-bottom-2 duration-300 motion-reduce:animate-none";
/** A row of the reader's buttons. */
const ACTIONS_ROW = "mt-7 flex flex-wrap items-center gap-2.5";

/**
 * The reader, full screen.
 *
 * @param props the script, whether it is already recorded, how to mark it recorded and how to close it.
 * @returns the layer.
 */
export function ReadingMode({
  script,
  recorded,
  onMarkRecorded,
  onClose,
}: {
  script: ReadingScript;
  recorded: boolean;
  onMarkRecorded: () => Promise<boolean>;
  onClose: () => void;
}) {
  const router = useRouter();
  const layer = useRef<HTMLDivElement>(null);
  const [sentences] = useState<ReadingSentence[]>(() => scriptSentences(script));
  const [hasRecognition] = useState(() => !!speechRecognition());
  const [engine] = useState(() =>
    createReadingEngine({
      sentences,
      preferences: readPreferences(),
      recorded,
      // «back» while recording returns to this screen, not to the list
      onReadingStarted: () => router.history.push(router.history.location.href, { lectura: 2 }),
    }),
  );
  const view = useSyncExternalStore(engine.subscribe, engine.view);
  // the engine reads it when the reading ends, after renders that may have changed it
  useEffect(() => engine.setRecorded(recorded), [engine, recorded]);
  // each tutorial step (and «Empezar») puts the focus on its main button, for Enter
  useEffect(() => {
    if (view.reading) return;
    const timer = setTimeout(() => {
      layer.current?.querySelector<HTMLButtonElement>("[data-tutorial-next], [data-start]")?.focus();
    }, FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [view.reading, view.tutorialStep]);
  const [voices, setVoices] = useState(spanishVoices);

  /** «Salir», «Cerrar» or Esc: closes and takes the reading out of the history. */
  function exit(): void {
    const depth = readingDepthOf(router.history.location.state);
    engine.stopReading();
    exitFullscreen();
    onClose();
    if (depth) router.history.go(-depth);
  }

  function toggleFullscreen(): void {
    const element = layer.current;
    if (document.fullscreenElement) exitFullscreen();
    else if (element?.requestFullscreen)
      void element
        .requestFullscreen()
        .catch((fullscreenError: unknown) => console.warn("reading-mode: sin pantalla completa", fullscreenError));
  }

  // Chrome's back and forward buttons (or the trackpad gesture)
  const onHistoryMove = useEffectEvent(() => {
    const depth = readingDepthOf(router.history.location.state);
    if (depth === 0) {
      engine.stopReading();
      exitFullscreen();
      onClose();
    } else if (depth === 1 && engine.isOn()) engine.backToStart();
  });
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("select")) return;
    if (event.key === "Escape") {
      if (!document.fullscreenElement) exit();
      return;
    }
    if (!engine.isOn() && target?.closest?.("[data-keep-keys]")) return;
    if (engine.handleKey(event)) event.preventDefault();
  });
  useEffect(() => {
    router.history.push(router.history.location.href, { lectura: 1 });
    engine.goToTutorialStep(engine.view().tutorialStep);
    document.body.style.overflow = "hidden";
    const refreshVoices = () => setVoices(spanishVoices());
    if ("speechSynthesis" in window) speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    const unsubscribe = router.history.subscribe(({ action }) => {
      if (action.type === "PUSH" || action.type === "REPLACE") return;
      onHistoryMove();
    });
    const listenKeys = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listenKeys);
    return () => {
      engine.stopReading();
      unsubscribe();
      document.removeEventListener("keydown", listenKeys);
      if ("speechSynthesis" in window) speechSynthesis.removeEventListener("voiceschanged", refreshVoices);
      document.body.style.overflow = "";
    };
  }, [engine, router]);

  const { tutorialStep, reading, finished, current, status, doneCount } = view;
  const progressWidth = `${finished ? 100 : reading ? (100 * current) / sentences.length : 0}%`;
  const shownVoice = chosenVoice(view.voiceName);
  const voiceOptions = voices.length
    ? voices.map((voice) => ({ value: voice.name, label: `${voice.name.replace(/^Google /, "")} · ${voice.lang}` }))
    : [{ value: "", label: "La de tu compu" }];
  const statusLook = STATUS_LOOK[status.kind];

  let center: ReactNode;
  if (!reading) {
    center = (
      <div className="max-w-[660px] text-left">
        <p className="text-xs font-medium text-ink-mute">Leer mientras grabo</p>
        <h2 className={BIG_HEADING}>Felia te va diciendo el guion</h2>
        {tutorialStep < TUTORIAL_STEPS.length ? (
          <div key={tutorialStep} className={STEP_APPEARS}>
            <p className="max-w-[640px] text-[clamp(22px,2.2vw,28px)] leading-[1.45] text-paper">
              {TUTORIAL_STEPS[tutorialStep]}
            </p>
            <div className={ACTIONS_ROW}>
              {tutorialStep > 0 ? (
                <NightButton onClick={() => engine.goToTutorialStep(tutorialStep - 1)}>Atrás</NightButton>
              ) : null}
              <NightButton white data-tutorial-next="" onClick={() => engine.goToTutorialStep(tutorialStep + 1)}>
                Siguiente
              </NightButton>
            </div>
            <div className="mt-[26px] flex gap-2" aria-hidden="true">
              {TUTORIAL_STEPS.map((step, index) => (
                <i
                  key={step}
                  className={cn(
                    "size-2 rounded-full",
                    index === tutorialStep ? "bg-paper" : index < tutorialStep ? "bg-ink-mute" : "bg-stage-line",
                  )}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className={STEP_APPEARS}>
            <div className="flex flex-wrap items-center gap-2 text-[14.5px] text-on-stage-soft" data-keep-keys="">
              Voz que te lee
              <SelectField
                compact
                aria-label="Voz que te lee"
                value={shownVoice?.name ?? ""}
                options={voiceOptions}
                onValueChange={engine.chooseVoice}
                className="ml-1.5 max-w-[260px] [&>select]:border-stage-line [&>select]:bg-stage-raised [&>select]:text-paper"
              />
              <NightButton data-keep-keys="" onClick={engine.testVoice}>
                Probar
              </NightButton>
            </div>
            {hasRecognition ? (
              <p className="mt-[18px] text-[14.5px] leading-normal text-ink-mute">
                Chrome te va a pedir permiso para usar el micrófono: tocá <b className="text-paper">Permitir</b>.
              </p>
            ) : (
              <p className="mt-[18px] text-[14.5px] leading-normal text-stage-miss">
                Este navegador no te puede escuchar: abrí Felia en Google Chrome. Igual podés usarlo pasando de frase
                con la flecha →.
              </p>
            )}
            <div className={ACTIONS_ROW}>
              <NightButton white data-start="" onClick={engine.startReading}>
                Empezar
              </NightButton>
              <NightButton data-keep-keys="" onClick={() => engine.goToTutorialStep(0)}>
                Ver cómo funciona
              </NightButton>
            </div>
          </div>
        )}
      </div>
    );
  } else if (finished) {
    center = (
      <div className="max-w-[660px] text-center">
        <h2 className={BIG_HEADING}>¡Listo, terminaste!</h2>
        <p className="mt-[18px] text-[17px] leading-normal text-on-stage-soft">
          {doneCount >= sentences.length
            ? `Dijiste las ${sentences.length} frases.`
            : `Dijiste ${doneCount} de ${sentences.length} frases; las otras las pasaste con la flecha.`}{" "}
          Pasá el video del teléfono a la compu y pedile a Claude que lo edite.
        </p>
        <div className={cn(ACTIONS_ROW, "justify-center")}>
          {!view.recordedAtEnd ? (
            <NightButton
              white
              disabled={view.marking || view.recordedNow}
              onClick={() => void engine.markRecorded(onMarkRecorded)}
            >
              {view.recordedNow ? "✓ Marcado como grabado" : "Marcar como grabado"}
            </NightButton>
          ) : null}
          <NightButton onClick={engine.startAgain}>Empezar de nuevo</NightButton>
          <NightButton onClick={exit}>Cerrar</NightButton>
        </div>
      </div>
    );
  } else {
    center = (
      <Sentence
        sentence={sentences[current]}
        next={sentences[current + 1]}
        alignment={view.alignment}
        missing={view.missing}
        ok={view.sentenceOk}
        heard={view.heard}
      />
    );
  }

  return (
    <div
      ref={layer}
      className="fixed inset-0 z-(--layer-modal) flex flex-col bg-stage text-paper"
      role="dialog"
      aria-modal="true"
      aria-label="Leer mientras grabo"
    >
      <div className="h-[3px] flex-none bg-stage-high">
        <i
          className="block h-full bg-stage-good transition-[width] duration-400 motion-reduce:transition-none"
          style={{ width: progressWidth }}
        />
      </div>
      <div className="flex flex-none flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b border-stage-high px-4 py-3 sm:px-[22px] sm:py-3.5">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-mute">
          Leer mientras grabo · {script.title}
        </span>
        <NightButton
          dimmed={!view.voiceOn}
          title="La compu te dice cada frase en voz alta"
          onClick={engine.toggleVoice}
        >
          {view.voiceOn ? "🔈 Voz alta" : "🔇 Sin voz"}
        </NightButton>
        <NightButton
          dimmed={!view.soundsOn}
          title="Campanita cuando sale bien y un aviso cuando falta una parte"
          onClick={engine.toggleSounds}
        >
          {view.soundsOn ? "🔔 Sonidos" : "🔕 Sin sonidos"}
        </NightButton>
        <NightButton title="Usar toda la pantalla" onClick={toggleFullscreen}>
          ⛶ Pantalla completa
        </NightButton>
        <NightButton onClick={exit}>Salir</NightButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto px-[6vw] py-6 text-center">
        {center}
      </div>
      {reading ? (
        <div className="flex flex-none flex-wrap items-center justify-between gap-x-3.5 gap-y-2.5 border-t border-stage-high px-4 py-3 sm:px-[22px] sm:py-3.5">
          <span
            className={cn("inline-flex min-w-[200px] items-center gap-2.5 text-[17px] font-medium", statusLook.text)}
            data-kind={status.kind || undefined}
            role="status"
          >
            <i className={cn("size-3 flex-none rounded-full motion-reduce:animate-none", statusLook.dot)} />
            <span>{status.text}</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <NightButton disabled={current === 0} onClick={engine.previousSentence}>
              ← Anterior
            </NightButton>
            <NightButton onClick={engine.repeat}>Repetir la frase</NightButton>
            <NightButton onClick={engine.nextSentence}>Siguiente →</NightButton>
          </div>
          <span className="hidden text-[11.5px] font-medium tracking-[0.03em] text-on-stage-faint sm:inline">
            <NightKey>espacio</NightKey> repetir · <NightKey>←</NightKey> <NightKey>→</NightKey> cambiar de frase ·{" "}
            <NightKey>esc</NightKey> salir
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** The sentence to say, its words lighting up as the person says them, and the next one below. */
function Sentence({
  sentence,
  next,
  alignment,
  missing,
  ok,
  heard,
}: {
  sentence: ReadingSentence | undefined;
  next: ReadingSentence | undefined;
  alignment: Alignment | null;
  missing: Set<number> | null;
  ok: boolean;
  heard: string;
}) {
  const words = sentenceWords(sentence?.html ?? "");
  const wordClass = (word: number) => {
    if (ok) return "text-stage-good";
    if (missing?.has(word)) return "text-stage-miss";
    const said = alignment && word < alignment.index && !alignment.skipped.has(word);
    const now = !missing && (alignment ? word === alignment.index : word === 0);
    return cn(
      "rounded-[0.1em] transition-colors duration-150 motion-reduce:transition-none",
      said ? "text-paper" : "text-on-stage-faint",
      now && "underline decoration-ink-mute decoration-[0.06em] underline-offset-[0.16em]",
    );
  };
  return (
    <>
      <p className="mb-6 text-xs font-medium text-ink-mute">
        {sentence?.chip}
        {sentence?.trial ? (
          <span className="ml-2 rounded-[5px] bg-status-review-soft px-2 py-[3px] text-status-review-foreground">
            Trial Reel
          </span>
        ) : null}
      </p>
      <p className="max-w-[1200px] text-[clamp(34px,5vw,76px)] leading-[1.2] font-semibold tracking-[-0.015em] [overflow-wrap:anywhere] [&_em]:font-bold [&_em]:text-brand [&_em]:not-italic">
        {words.pieces.map((piece, index) => {
          const text = piece.word === null ? piece.text : <span className={wordClass(piece.word)}>{piece.text}</span>;
          return piece.keyword ? <em key={index}>{text}</em> : <span key={index}>{text}</span>;
        })}
      </p>
      <p className="mt-7 min-h-[1.4em] max-w-[900px] text-[15px] leading-[1.4] text-muted-foreground">{heard}</p>
      <p className="mt-[34px] max-w-[1000px] text-[clamp(16px,1.6vw,22px)] leading-[1.4] text-on-stage-faint">
        <b className="mb-1.5 block text-[11px] font-medium text-on-stage-faint">Después</b>
        {next ? <span dangerouslySetInnerHTML={{ __html: next.html }} /> : "Terminaste"}
      </p>
    </>
  );
}
