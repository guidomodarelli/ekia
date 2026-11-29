/**
 * The comment box: who comments, the text (written or dictated), good or bad, in and out for a range, and «Comentar en
 * <moment>» (or «Guardar cambios en» while editing). It starts compact, like Loom: «Esto está» and the range show up
 * when it is touched or when a comment is already under way.
 */
import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { cn } from "cn";
import { Button } from "../../../../ui/button.tsx";
import { AutoGrowTextarea, TextInput } from "../../../../ui/fields.tsx";
import { useDictation } from "../../../lib/use-dictation.ts";
import type { DictationTarget } from "../../../lib/dictation.ts";
import { useCoach } from "../help/coach.tsx";
import { TOUCH_QUERY, mediaMatches } from "../model/media-query.ts";
import { timecode } from "../model/time.ts";
import { colorForName, type Verdict } from "../model/video-meta.ts";
import { usePlayback, useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";
import { clearRange, markIn, markOut } from "./draft-actions.ts";

/** The first-time tip about dictating, shown the first time the comment box is touched. */
const DICTATION_TIP_KEY = "tip_dictation_seen";
/** After the focus leaves the box, it waits this long before folding (a tap on one of its buttons moves the focus). */
const FOLD_DELAY_MS = 120;

const HINTS = {
  listening: "● Escuchando… tocá ⌃ Control para terminar",
  holding: "● Escuchando… soltá ⌃ Control para terminar",
  transcribing: "Transcribiendo…",
} as const;

/** «Esto está» and the range's small buttons. */
const CHIP = "cursor-pointer border border-solid border-line text-xs";

/**
 * The moment the comment goes to: its in, or where the video is (it changes on every frame while it plays, so it
 * re-renders alone).
 *
 * @param props the comment's in.
 * @returns the timecode.
 */
function CommentMoment({ tin }: { tin: number | null }) {
  const { fps } = useVideoMeta();
  const currentTime = usePlayback((state) => state.currentTime);
  return <span className="tabular-nums">{timecode(tin ?? currentTime, fps)}</span>;
}

/**
 * The composer.
 *
 * @returns the comment box.
 */
export function Composer() {
  const review = useReview();
  const coach = useCoach();
  const { meta, fps, settings, canComment } = useVideoMeta();
  const draft = useReviewValue((state) => state.draft);
  const name = useReviewValue((state) => state.name);
  const composerText = useReviewValue((state) => state.composerText);
  const editing = useReviewValue((state) => state.editing);
  const pinOpen = useReviewValue((state) => state.pinOpen);
  const pinText = useReviewValue((state) => state.pinText);
  const [focused, setFocused] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const micRef = useRef<HTMLButtonElement>(null);
  const isTouch = mediaMatches(TOUCH_QUERY);

  const composerTarget: DictationTarget = {
    read: () => composerText,
    write: (text) => review.setComposerText(text),
    focus: () => textRef.current?.focus(),
  };
  const pinTarget: DictationTarget = {
    read: () => pinText,
    write: (text) => review.setPinText(text),
    focus: () => document.querySelector<HTMLTextAreaElement>("[data-pin-text]")?.focus(),
  };
  const dictation = useDictation(
    {
      target: () => (pinOpen ? pinTarget : composerTarget),
      canStart: () => canComment,
      onStart: () => {
        review.playback.pause();
        if (review.state().draft.tin == null) review.updateDraft({ tin: review.playback.state().currentTime });
      },
      transcribe: async (audio) => (await review.calls.dictate(audio)).text ?? "",
      notify: (text) => review.toast(text, 4000),
    },
    true,
  );

  useEffect(() => {
    review.registerComposerFocus(() => textRef.current?.focus());
    return () => review.registerComposerFocus(null);
  }, [review]);

  const inUse =
    focused ||
    !!composerText.trim() ||
    draft.tin != null ||
    draft.draw.length > 0 ||
    !!draft.pin ||
    !!draft.verdict ||
    !!editing ||
    dictation.recording;

  const range =
    draft.tin == null
      ? ""
      : (draft.tout != null
          ? `${timecode(draft.tin, fps)} → ${timecode(draft.tout, fps)}`
          : `desde ${timecode(draft.tin, fps)}`) +
        (draft.pin ? " · 📍" : "") +
        (draft.draw.length ? ` · ${draft.draw.length} trazo${draft.draw.length > 1 ? "s" : ""}` : "");

  /** The first time the box is touched: how to dictate (a tip pointing at the microphone). */
  const dictationTip = (): boolean => {
    const mic = micRef.current;
    if (dictation.recording || coach.seen(DICTATION_TIP_KEY) || !mic) return false;
    return coach.show({
      key: DICTATION_TIP_KEY,
      target: mic,
      title: isTouch ? "Dictá con el micrófono" : "Dictá con ⌃ Control",
      text: isTouch ? "Tocalo para hablar y otra vez para terminar." : "Un toque para hablar, otro para terminar.",
      onDone: () => textRef.current?.focus(),
    });
  };

  const setVerdict = (verdict: Verdict): void =>
    review.updateDraft((current) => ({ verdict: current.verdict === verdict ? null : verdict }));

  const send = async (): Promise<void> => {
    const current = review.state();
    const author = current.name.trim();
    const text = current.composerText.trim();
    const { draft: written } = current;
    if (!author) return review.toast("Poné tu nombre");
    if (!text && !written.draw.length && !written.pin) return review.toast("Escribí algo o dibujá sobre el video");
    review.rememberName(author);
    const body = {
      name: author,
      text,
      t: written.tin ?? review.playback.state().currentTime,
      out: written.tout,
      draw: [...written.draw],
      pin: written.pin,
      verdict: written.verdict,
    };
    const editingId = current.editing;
    const saved = await review.save(
      () => (editingId ? review.calls.editComment(editingId, body) : review.calls.comment(body)),
      "No se pudo guardar el comentario.",
    );
    if (!saved) return;
    review.resetDraft();
    review.chooseTool(null);
    review.toast(editingId ? "Comentario actualizado" : "Comentario guardado");
  };

  return (
    <div
      ref={boxRef}
      className="flex flex-none flex-col gap-2 border-t border-line pt-3.5 pb-1"
      onFocus={() => setFocused(true)}
      onBlur={() => setTimeout(() => setFocused(!!boxRef.current?.contains(document.activeElement)), FOLD_DELAY_MS)}
    >
      {review.isOwner && !settings.com ? (
        <p className="m-0 mb-0.5 text-[11px] font-medium text-ink-mute">Cerrados para los demás · vos sí podés</p>
      ) : null}
      <div className="flex items-center gap-2">
        <span
          className="size-3 flex-none rounded-full"
          style={{ background: colorForName(meta, name, review.ownerName) }}
          aria-hidden="true"
        />
        <TextInput
          className="h-9"
          placeholder="Tu nombre"
          aria-label="Tu nombre"
          value={name}
          onChange={(event) => review.setName(event.currentTarget.value)}
        />
      </div>
      <div className="relative">
        <AutoGrowTextarea
          ref={textRef}
          // it grows with the text up to a third of the screen (then it scrolls), never shorter than three lines
          className="block min-h-[82px] max-h-[33svh] w-full pr-11 text-sm"
          rows={3}
          placeholder="Escribí o dictá con ⌃ Control… (podés dibujar sobre el video)"
          aria-label="Comentario"
          value={composerText}
          onChange={(event) => review.setComposerText(event.currentTarget.value)}
          onFocus={() => {
            review.uncover();
            dictationTip();
          }}
        />
        <Button
          variant="outline"
          ref={micRef}
          size="icon-sm"
          aria-label="Dictar"
          aria-pressed={dictation.recording}
          title="Dictar (tocá ⌃ Control, o mantenela apretada mientras hablás)"
          className={cn(
            "absolute right-2 bottom-2 [&_svg]:size-4",
            dictation.recording &&
              "animate-recording-glow border-record bg-record text-white hover:border-record hover:bg-record motion-reduce:animate-none",
          )}
          onClick={() => {
            // the first time, the tip explains how to dictate instead of starting
            if (!dictationTip()) void dictation.toggle(false);
          }}
        >
          <Mic aria-hidden="true" />
        </Button>
      </div>
      {dictation.hint ? (
        <p role="status" className="m-0 text-[11px] text-record">
          {HINTS[dictation.hint]}
        </p>
      ) : null}
      <div className={cn("flex flex-wrap items-center gap-1.5", !inUse && "hidden")}>
        <span className="text-xs font-medium text-ink-soft">Esto está</span>
        <button
          type="button"
          aria-pressed={draft.verdict === "good"}
          className={cn(
            CHIP,
            "rounded-full bg-white px-2.5 py-[3px] font-medium",
            draft.verdict === "good" &&
              "border-status-approved bg-status-approved-soft text-status-approved-foreground",
          )}
          onClick={() => setVerdict("good")}
        >
          ✓ Bien
        </button>
        <button
          type="button"
          aria-pressed={draft.verdict === "bad"}
          className={cn(
            CHIP,
            "rounded-full bg-white px-2.5 py-[3px] font-medium",
            draft.verdict === "bad" && "border-status-rejected bg-status-rejected-soft text-status-rejected-foreground",
          )}
          onClick={() => setVerdict("bad")}
        >
          ✗ Mal
        </button>
        <span className="ml-auto text-[10px] text-ink-mute">opcional</span>
      </div>
      <div className={cn("flex flex-wrap items-center gap-1.5", !inUse && "hidden")}>
        <button
          type="button"
          aria-pressed={draft.tin != null}
          className={cn(
            CHIP,
            "rounded-md bg-paper px-2 py-1 text-ink-mute",
            draft.tin != null && "animate-range-glow border-brand bg-brand text-white motion-reduce:animate-none",
          )}
          onClick={() => markIn(review)}
        >
          Entrada (Q)
        </button>
        <button
          type="button"
          aria-pressed={draft.tout != null}
          className={cn(
            CHIP,
            "rounded-md bg-paper px-2 py-1 text-ink-mute",
            draft.tout != null && "animate-range-glow border-brand bg-brand text-white motion-reduce:animate-none",
          )}
          onClick={() => markOut(review)}
        >
          Salida (E)
        </button>
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent px-2 py-1 text-xs text-ink-soft"
          onClick={() => clearRange(review)}
        >
          Quitar rango
        </button>
        {draft.tin != null && draft.tout != null ? (
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent px-2 py-1 text-xs text-brand"
            onClick={() => review.startLoop(draft.tin ?? 0, draft.tout ?? 0)}
          >
            ↻ Repetir rango
          </button>
        ) : null}
        <span className="ml-auto text-[11px] text-ink-soft tabular-nums">{range}</span>
      </div>
      <Button variant="default" className="w-full" onClick={() => void send()}>
        {editing ? "Guardar cambios en " : "Comentar en "}
        <CommentMoment tin={draft.tin} />
      </Button>
      {editing ? (
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent p-1 text-xs text-ink-soft"
          onClick={() => review.resetDraft()}
        >
          Cancelar edición
        </button>
      ) : null}
    </div>
  );
}
