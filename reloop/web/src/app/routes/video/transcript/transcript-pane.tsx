/**
 * The transcript tab: the sentences with their moment, the one being said lit up and in view (unless the mouse is
 * over it); tapping one goes there and plays. The owner can ask Reloop to transcribe (outside the local Reloop, where
 * Claude does it on the computer) and anyone with it visible can copy the text. While it is transcribing, it asks
 * again every few seconds.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { cn } from "cn";
import { videoMetaKey } from "../../../api/queries/video.ts";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import { Button } from "../../../../ui/button.tsx";
import { Spinner } from "../../../../ui/feedback.tsx";
import { currentSentenceIndex, sentencesOf, type TranscriptSentence } from "../model/sentences.ts";
import { clockTime } from "../model/time.ts";
import { scenesBetween, useSceneBoard } from "../scenes/scene-queries.ts";
import { usePlayback, useReview, useVideoMeta } from "../state/review-context.tsx";

/** While Reloop transcribes, the page asks for the meta again this often. */
const TRANSCRIBING_POLL_MS = 4000;

/** A line of the pane that says how the transcript is. */
const NOTE = "m-0 flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground";

/**
 * The sentences, the one being said lit up and in view.
 *
 * @param props the sentences and whether the tab is the one showing (only then the current one scrolls into view).
 * @returns the list.
 */
function Sentences({ sentences, active }: { sentences: TranscriptSentence[]; active: boolean }) {
  const review = useReview();
  const currentTime = usePlayback((state) => state.currentTime);
  const current = currentSentenceIndex(sentences, currentTime);
  const board = useSceneBoard().data;
  const boxRef = useRef<HTMLDivElement>(null);
  const hoveringRef = useRef(false);
  const wasActiveRef = useRef<boolean | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    // the first time and when the tab comes into view it jumps; while it plays it slides
    const instant = wasActiveRef.current !== active;
    wasActiveRef.current = active;
    if (!box || hoveringRef.current || !active) return;
    const row = box.querySelector<HTMLElement>(`[data-sentence="${current}"]`);
    if (!row) return;
    const rowRect = row.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (rowRect.top < boxRect.top || rowRect.bottom > boxRect.bottom)
      box.scrollTo?.({
        top: box.scrollTop + rowRect.top - boxRect.top - box.clientHeight / 3,
        behavior: instant ? "auto" : "smooth",
      });
  }, [current, active]);

  return (
    <div
      ref={boxRef}
      className="min-h-[120px] flex-1 overflow-y-auto py-1.5"
      onMouseEnter={() => {
        hoveringRef.current = true;
      }}
      onMouseLeave={() => {
        hoveringRef.current = false;
      }}
    >
      {sentences.map((sentence, index) => (
        // a sentence is its place in the transcript
        // oxlint-disable-next-line react/no-array-index-key
        <div key={index}>
          <Button
            variant="ghost"
            data-sentence={index}
            aria-current={index === current ? "true" : undefined}
            // a row of text: as tall as its sentence, which wraps; the one being said, ReUI's primary tint
            className={cn(
              "h-auto w-full items-start justify-start gap-4 py-2 text-left leading-normal font-normal whitespace-normal",
              index === current && "bg-primary/10 hover:bg-primary/10",
            )}
            onClick={() => {
              review.playback.seek(sentence.start);
              review.playback.play();
            }}
          >
            <span className="w-10 flex-none pt-0.5 text-xs text-muted-foreground tabular-nums">
              {clockTime(sentence.start)}
            </span>
            <span className="[overflow-wrap:anywhere]">{sentence.text}</span>
          </Button>
          {scenesBetween(board, sentence.start, sentences[index + 1]?.start ?? Number.POSITIVE_INFINITY).map(
            ({ link }) => (
              <Button
                key={link}
                variant="link"
                size="xs"
                className="ml-16 h-auto max-w-[calc(100%-4rem)] justify-start pb-2 text-left whitespace-normal"
                aria-label={`Ver la escena de «${link}»`}
                onClick={() => review.showScene(link)}
              >
                Ver escena
              </Button>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The pane.
 *
 * @param props whether the tab is the one showing.
 * @returns the transcript.
 */
export function TranscriptPane({ active }: { active: boolean }) {
  const review = useReview();
  const queryClient = useQueryClient();
  const { meta } = useVideoMeta();
  const transcript = meta.tx;
  const sentences = sentencesOf(transcript?.segments);
  const working = transcript?.status === "working";

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(
      () => void queryClient.invalidateQueries({ queryKey: videoMetaKey(review.vid) }),
      TRANSCRIBING_POLL_MS,
    );
    return () => clearInterval(timer);
  }, [working, queryClient, review]);

  const copy = (): void => {
    const text = sentences.map((sentence) => sentence.text).join(" ");
    const written = navigator.clipboard?.writeText(text || transcript?.text || "");
    if (!written) {
      review.toast("No se pudo copiar la transcripción");
      return;
    }
    written.then(
      () => review.toast("Transcripción copiada"),
      (copyError: unknown) => {
        console.warn("video-page:TranscriptPane el navegador no dejó copiar", copyError);
        review.toast("No se pudo copiar la transcripción");
      },
    );
  };

  const transcribe = async (): Promise<void> => {
    try {
      await review.calls.transcribe();
      review.setMeta((current) => ({ ...current, tx: { status: "working" } }));
    } catch (transcribeError) {
      console.error(`video-page:transcribe POST /api/transcribe/${review.vid} falló`, transcribeError);
      review.toast(`No se pudo transcribir. ${reasonForPerson(transcribeError)}`, 6000);
    }
  };

  const hasSentences = !!transcript && !working && transcript.status !== "error" && sentences.length > 0;
  let note = "";
  if (!transcript) note = review.isOwner ? "Este video todavía no tiene transcripción." : "Sin transcripción.";
  else if (transcript.status === "error") note = "No se pudo transcribir.";
  else if (!working && !sentences.length) note = "No se detectó voz en este video.";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-end gap-2 border-b py-2 empty:hidden">
        {review.isOwner && !review.isLocal && (!transcript || transcript.status === "error") ? (
          <Button variant="outline" size="sm" onClick={() => void transcribe()}>
            Transcribir
          </Button>
        ) : null}
        {transcript?.status === "done" ? (
          <Button variant="outline" size="sm" onClick={copy}>
            Copiar texto
          </Button>
        ) : null}
      </div>
      {hasSentences ? (
        <Sentences sentences={sentences} active={active} />
      ) : (
        <div className="min-h-[120px] flex-1 overflow-y-auto py-1.5">
          {working ? (
            <p className={NOTE}>
              <Spinner aria-hidden="true" role="presentation" className="text-primary" />
              Transcribiendo… aparece acá sola en unos segundos.
            </p>
          ) : (
            <p className={cn(NOTE, transcript?.status === "error" && "text-destructive")}>{note}</p>
          )}
        </div>
      )}
    </div>
  );
}
