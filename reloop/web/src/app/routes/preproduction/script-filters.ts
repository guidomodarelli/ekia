/** Script list preferences stay on this device. They never change a script's editorial state. */
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { readPreference, savePreference } from "../../lib/preferences.ts";
import { PREPRODUCTION_STORAGE_KEYS } from "./preproduction-constants.ts";

export type ScriptFilter = keyof typeof SCRIPT_STATE;
const RECENT_SECONDS = 2 * 24 * 60 * 60;
const SEEN_LIMIT = 200;

/** Ignore an unknown value instead of hiding every row. */
export function savedFilter(): ScriptFilter | null {
  const filter = readPreference(PREPRODUCTION_STORAGE_KEYS.filter);
  return filter === "recorded" || filter === "review" || filter === "ready" ? filter : null;
}

/** A filter that loses its last match falls back to the whole list, including for bulk actions. */
export function filterScripts(scripts: readonly ScriptSummary[], preferred: ScriptFilter | null) {
  const counts = { review: 0, ready: 0, recorded: 0 };
  for (const script of scripts) {
    if (script.estado === SCRIPT_STATE.review) counts.review++;
    if (script.estado === SCRIPT_STATE.ready) counts.ready++;
    if (script.estado === SCRIPT_STATE.recorded) counts.recorded++;
  }
  const activeFilter = preferred && counts[preferred] ? preferred : null;
  const listed = activeFilter ? scripts.filter((script) => script.estado === SCRIPT_STATE[activeFilter]) : scripts;
  return { activeFilter, listed, counts };
}

/** Generated script ids contain date, time and a sequence number separated by dashes. */
function seenScripts() {
  return new Set(readPreference(PREPRODUCTION_STORAGE_KEYS.seen)?.split(",") ?? []);
}

/** Remember only successful opens and bound the amount of local history. */
export function rememberScript(id: string) {
  const seen = seenScripts();
  seen.delete(id);
  seen.add(id);
  savePreference(PREPRODUCTION_STORAGE_KEYS.seen, [...seen].slice(-SEEN_LIMIT).join(","));
}

/** Read the clock and the device's history once per list visit. */
export function recentScripts() {
  const seen = seenScripts();
  const cutoff = Date.now() / 1000 - RECENT_SECONDS;
  return (script: ScriptSummary) =>
    script.estado !== SCRIPT_STATE.recorded && (script.creado ?? 0) > cutoff && !seen.has(script.id);
}
