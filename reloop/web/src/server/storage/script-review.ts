/**
 * Keeps a person's feedback attached to the exact words they read.
 * @module script-review
 */
import {
  closingReviewId,
  MAX_PHRASE_COMMENT_LENGTH,
  REVIEW_IN_PROGRESS,
  SCRIPT_STATE,
  type PhraseFeedback,
  type ScriptState,
} from "../../comun/script-review.ts";
import { fail, isPlainObject } from "../http.ts";
import { paragraphs, withinLimit } from "./document-text.ts";
import type { Script } from "./preproduction.ts";
import { followItems, recordingBlocks } from "./recording-session.ts";

/**
 * Starts new scripts in review and preserves the stored state on updates when omitted.
 * @param sent - Untrusted document or partial update field.
 * @param current - Last stored status, if any.
 * @returns A supported status.
 * @throws HTTP 400 for an unknown status or 409 if the review has not been approved.
 */
export function scriptState(sent: unknown, current?: ScriptState): ScriptState {
  if (sent === undefined) return current ?? SCRIPT_STATE.review;
  if (current === SCRIPT_STATE.review && sent === SCRIPT_STATE.recorded) return fail(409, REVIEW_IN_PROGRESS);
  if (sent === SCRIPT_STATE.review || sent === SCRIPT_STATE.ready || sent === SCRIPT_STATE.recorded) return sent;
  return fail(400, "Elegí En revisión, Por grabar o Grabado.");
}

function reviewablePhrases(script: Script) {
  return [
    ...recordingBlocks(script),
    ...script.cierres_extra.map((text, index) => ({ id: closingReviewId(index + 2), text })),
  ];
}

/**
 * Follows unchanged content across reordering, including alternate hooks and closings.
 * Replacements from the kit never supply the owner's feedback.
 * @param previous - Stored script before the edit.
 * @param script - Validated next script.
 * @param moved - Exact positions of the options moved without changing their text.
 * @returns The same updated document with only relevant feedback.
 */
export function carryPhraseReviews(
  previous: Script | null,
  script: Script,
  moved?: ReadonlyMap<string, string>,
): Script {
  if (!previous?.phraseReviews) return script;
  const positions = followItems(reviewablePhrases(previous), reviewablePhrases(script), moved);
  const retained: Record<string, PhraseFeedback> = {};
  for (const [id, feedback] of Object.entries(previous.phraseReviews)) {
    const next = positions.get(id);
    if (next) retained[next] = feedback;
  }
  if (Object.keys(retained).length) script.phraseReviews = retained;
  else delete script.phraseReviews;
  return script;
}

/**
 * Applies one field to one phrase in the version the owner actually saw.
 * @param script - Current stored script, version already matched by the route.
 * @param edit - One versioned input from an editor.
 * @returns A new document. Empty feedback leaves no record behind.
 * @throws HTTP 400 for a missing version, unrelated edit, invalid field or unknown phrase.
 */
export function reviewPhrase(script: Script, edit: Record<string, unknown>): Script {
  const change = edit.phraseReview;
  if (
    !Number.isFinite(edit.editado_base) ||
    Object.keys(edit).some((key) => key !== "editado_base" && key !== "phraseReview")
  )
    return fail(400, "Para revisar la frase, enviá solo la marca y la versión del guion.");
  if (script.estado !== SCRIPT_STATE.review) return fail(400, "Pasá el guion a revisión antes de comentar.");
  if (
    !isPlainObject(change) ||
    typeof change.id !== "string" ||
    !reviewablePhrases(script).some((phrase) => phrase.id === change.id)
  )
    return fail(400, "Elegí una frase del guion actual.");
  const reviews = { ...script.phraseReviews };
  const item = { ...reviews[change.id] };
  if (Object.keys(change).length !== 2) return fail(400, "Enviá un voto o un comentario por vez.");
  if ("vote" in change && (change.vote === "up" || change.vote === "down" || change.vote === null)) {
    if (change.vote) item.vote = change.vote;
    else delete item.vote;
  } else if (typeof change.comment === "string") {
    const comment = withinLimit(paragraphs(change.comment, "Comentario"), MAX_PHRASE_COMMENT_LENGTH, "Comentario");
    if (comment) item.comment = comment;
    else delete item.comment;
  } else return fail(400, "Elegí un pulgar válido o escribí un comentario.");
  if (item.comment || item.vote) reviews[change.id] = item;
  else delete reviews[change.id];
  const next = { ...script };
  if (Object.keys(reviews).length) next.phraseReviews = reviews;
  else delete next.phraseReviews;
  return next;
}
