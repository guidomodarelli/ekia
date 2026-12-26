/** Script labels and badge tones for the editor, list and series.
 * @module script-status
 */
import { SCRIPT_STATE, type ScriptState } from "../../../comun/script-review.ts";
import { StatusBadge } from "../../../ui/status.tsx";

export const SCRIPT_STATUS_LABELS = {
  [SCRIPT_STATE.review]: "En revisión",
  [SCRIPT_STATE.ready]: "Por grabar",
  [SCRIPT_STATE.recorded]: "Grabado",
} as const;

/** Shows a distinct cue for an editorial review and a pending recording. */
export function ScriptStatusBadge({ state }: { state: ScriptState }) {
  const tone = state === SCRIPT_STATE.recorded ? "approved" : state === SCRIPT_STATE.review ? "redo" : "review";
  return <StatusBadge tone={tone}>{SCRIPT_STATUS_LABELS[state]}</StatusBadge>;
}
