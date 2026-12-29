/** How fast the person speaks, to turn the words of a script into seconds. */
import type { Bindings } from "../env.ts";
import type { PaceRecord, Script } from "./preproduction.ts";

export const PACE_KEY = "preproduction/pace.json";
/** Words per second until somebody measures the person's. */
export const DEFAULT_PACE = 2.7;

/** The words per second a script is timed with: the ones it was written for, else the measured ones. */
export async function paceOf(env: Bindings, script: Pick<Script, "ritmo">): Promise<number> {
  if (script.ritmo) return script.ritmo;
  const stored = await env.VIDEOS.get(PACE_KEY);
  return (stored && (await stored.json<PaceRecord>()).valor) || DEFAULT_PACE;
}
