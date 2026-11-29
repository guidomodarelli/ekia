/**
 * What the composer's buttons and the keyboard do to the comment being written: in (Q), out (E), clear the range,
 * good or bad (W), edit a saved comment and start over.
 */
import type { VideoComment } from "../model/video-meta.ts";
import type { Review } from "../state/review-context.ts";

/** Q: the comment starts at the current moment (an out before it is dropped). */
export function markIn(review: Review): void {
  review.uncover();
  const now = review.playback.currentTime();
  review.setDraft((draft) => {
    draft.tin = now;
    if (draft.tout != null && draft.tout <= now) draft.tout = null;
  });
}

/** E: the comment ends at the current moment (without an in, it starts at 0). */
export function markOut(review: Review): void {
  review.uncover();
  const now = review.playback.currentTime();
  review.setDraft((draft) => {
    if (draft.tin == null) draft.tin = 0;
    if (now > draft.tin) draft.tout = now;
  });
}

/** «Quitar rango». */
export function clearRange(review: Review): void {
  review.setDraft((draft) => {
    draft.tin = null;
    draft.tout = null;
  });
}

/** The verdict's cycle: nothing → good → bad. */
const VERDICT_CYCLE = [null, "good", "bad"] as const;

/** W: nothing → good → bad, with a toast that says where it is. */
export function cycleVerdict(review: Review): void {
  const index = VERDICT_CYCLE.indexOf(review.draft.verdict);
  const next = VERDICT_CYCLE[(index + 1) % VERDICT_CYCLE.length] ?? null;
  review.setDraft((draft) => void (draft.verdict = next));
  review.toast(next ? `Esto está ${next}` : "Sin bien ni mal");
}

/**
 * Edits a saved comment: its text, range, drawings, pin and verdict go to the composer. Only its author (the same
 * name) or the owner.
 *
 * @returns whether it started editing.
 */
export function editComment(review: Review, comment: VideoComment): boolean {
  const me = review.name().trim().toLowerCase();
  if (!review.isOwner && me !== comment.name.trim().toLowerCase()) {
    review.toast(`Escribí tu nombre como ${comment.name} para editarlo`);
    return false;
  }
  review.setEditing(comment.id);
  review.setComposerText(comment.text ?? "");
  review.setDraft(() => ({
    tin: comment.t,
    tout: comment.out ?? null,
    draw: structuredClone(comment.draw ?? []),
    pin: comment.pin ? { ...comment.pin } : null,
    verdict: comment.verdict ?? null,
  }));
  review.goToComment(comment);
  review.focusComposer();
  return true;
}

/** Whether there is a comment written and not sent (to warn before leaving the video). */
export function hasUnsentDraft(review: Review): boolean {
  return (
    !!review.composerText().trim() ||
    review.draft.draw.length > 0 ||
    !!review.draft.pin ||
    (review.pinOpen() && !!review.pinText().trim())
  );
}
