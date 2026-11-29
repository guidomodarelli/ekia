/**
 * The transcript tab: the sentences with their moment, the one being said lit up and in view (unless the mouse is
 * over it); tapping one goes there and plays. The owner can ask Felia to transcribe (outside the local Felia, where
 * Claude does it on the computer) and anyone with it visible can copy the text. While it is transcribing, it asks
 * again every few seconds.
 */
import { useQueryClient } from "@tanstack/solid-query";
import { For, Match, Show, Switch, createEffect, createMemo, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { videoMetaKey } from "../../../api/queries/video.ts";
import { currentSentenceIndex, sentencesOf } from "../model/sentences.ts";
import { clockTime } from "../model/time.ts";
import { useReview } from "../state/review-context.ts";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import styles from "./transcript.module.css";

/** While Felia transcribes, the page asks for the meta again this often. */
const TRANSCRIBING_POLL_MS = 4000;

/**
 * The pane.
 *
 * @param props whether the tab is the one showing (only then the current sentence scrolls into view).
 * @returns the transcript.
 */
export function TranscriptPane(props: { active: boolean }): JSX.Element {
  const review = useReview();
  const queryClient = useQueryClient();
  let box: HTMLDivElement | undefined;
  let hovering = false;
  const transcript = (): ReturnType<typeof review.meta>["tx"] => review.meta().tx;
  const sentences = createMemo(() => sentencesOf(transcript()?.segments));
  const current = createMemo(() => currentSentenceIndex(sentences(), review.playback.currentTime()));

  const scrollToCurrent = (instant: boolean): void => {
    if (!box || hovering || !props.active) return;
    const row = box.querySelector<HTMLElement>(`[data-sentence="${current()}"]`);
    if (!row) return;
    const rowRect = row.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (rowRect.top < boxRect.top || rowRect.bottom > boxRect.bottom)
      box.scrollTo?.({
        top: box.scrollTop + rowRect.top - boxRect.top - box.clientHeight / 3,
        behavior: instant ? "auto" : "smooth",
      });
  };

  createEffect(
    () => [current(), props.active] as const,
    ([, active], previous) => scrollToCurrent(!previous || previous[1] !== active),
  );

  onSettled(() => {
    const timer = window.setInterval(() => {
      if (transcript()?.status !== "working") return;
      void queryClient.invalidateQueries({ queryKey: videoMetaKey(review.vid) });
    }, TRANSCRIBING_POLL_MS);
    return () => clearInterval(timer);
  });

  const copy = (): void => {
    const text = sentences()
      .map((sentence) => sentence.text)
      .join(" ");
    navigator.clipboard?.writeText(text || transcript()?.text || "").then(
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
      review.setMeta((meta) => ({ ...meta, tx: { status: "working" } }));
    } catch (transcribeError) {
      console.error(`video-page:transcribe POST /api/transcribe/${review.vid} falló`, transcribeError);
      review.toast(`No se pudo transcribir. ${reasonForPerson(transcribeError)}`, 6000);
    }
  };

  return (
    <div class={styles.pane}>
      <div class={styles.head}>
        <span class={styles.hint}>Tocá una frase para ir a ese momento</span>
        <Show when={review.isOwner && !review.isLocal && (!transcript() || transcript()?.status === "error")}>
          <button type="button" class={`btn-line ${styles.headButton}`} onClick={() => void transcribe()}>
            Transcribir
          </button>
        </Show>
        <Show when={transcript()?.status === "done"}>
          <button type="button" class={`btn-line ${styles.headButton}`} onClick={copy}>
            Copiar texto
          </button>
        </Show>
      </div>
      <div
        ref={(element) => (box = element)}
        class={styles.sentences}
        onMouseEnter={() => (hovering = true)}
        onMouseLeave={() => (hovering = false)}
      >
        <Switch>
          <Match when={!transcript()}>
            <p class={styles.note}>
              {review.isOwner ? "Este video todavía no tiene transcripción." : "Sin transcripción."}
            </p>
          </Match>
          <Match when={transcript()?.status === "working"}>
            <p class={styles.note}>
              <span class={styles.working} aria-hidden="true" />
              Transcribiendo… aparece acá sola en unos segundos.
            </p>
          </Match>
          <Match when={transcript()?.status === "error"}>
            <p class={`${styles.note} ${styles.failed}`}>No se pudo transcribir. Probá de nuevo con «Transcribir».</p>
          </Match>
          <Match when={!sentences().length}>
            <p class={styles.note}>No se detectó voz en este video.</p>
          </Match>
          <Match when={sentences().length}>
            <For each={sentences()}>
              {(sentence, index) => (
                <button
                  type="button"
                  class={[styles.sentence, { [styles.sentenceOn ?? ""]: index() === current() }]}
                  data-sentence={index()}
                  aria-current={index() === current() ? "true" : undefined}
                  onClick={() => {
                    review.playback.seek(sentence.start);
                    review.playback.play();
                  }}
                >
                  <span class={styles.at}>{clockTime(sentence.start)}</span>
                  <span>{sentence.text}</span>
                </button>
              )}
            </For>
          </Match>
        </Switch>
      </div>
    </div>
  );
}
