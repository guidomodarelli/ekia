/**
 * How a script (`preproduction/scripts/<id>.json`) is read and written. Two writers meet in it, the page (`POST`, with
 * the `editado` it had: a 409 when the script changed meanwhile) and Claude (`PUT` with `tools/preproduction.py`).
 * Every save moves `editado` strictly forward (`storage/preproduction.ts`).
 */
import type { Bindings } from "../env.ts";
import { checkAssistantSave, PRE_SCRIPTS, type Script } from "./preproduction.ts";
import { trackChange, type Signature } from "./revisions.ts";
import { settleScriptFiles } from "./script-files.ts";

const jsonHeaders = { httpMetadata: { contentType: "application/json" } };
/** How many times a save that another one crossed reads the script again before giving up. */
const SAVE_ATTEMPTS = 12;

/** When a script was saved, for the history. */
export const savedAt = (script: Script | null) =>
  new Date((script?.editado || script?.creado || 0) * 1000).toISOString();

/** The key of a script. */
export const scriptKey = (id: string) => `${PRE_SCRIPTS}${id}.json`;

/**
 * Changes a script without ever overwriting a save that came in after the read: the put only goes through if the script
 * is still the version that was read (`etagMatches`; for one that did not exist, if it still does not). If it crossed
 * with another save or a delete, it reads again and evaluates the change on what is there now: an older base answers
 * the 409 with the current script, a script that is gone the 404 (it is never created again by an edit).
 *
 * Every file the changed script lists is checked to be stored (`settleScriptFiles`) before the put.
 *
 * `change` may run more than once: it must not read the request body nor have effects outside the script it returns.
 *
 * @param env the bindings.
 * @param id the script's id.
 * @param change the stored script (null when there is none) → the changed one; it throws the 400, 404 or 409 of a wrong change.
 * @param signature who writes: what someone else left unconfirmed becomes a revision before it is replaced.
 * @returns the saved script.
 * @throws what `change` threw, or an Error after {@link SAVE_ATTEMPTS} crossed attempts.
 */
export async function changeScript(
  env: Bindings,
  id: string,
  change: (existing: Script | null) => Script,
  signature: Signature,
): Promise<Script> {
  const key = scriptKey(id);
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    const existing = stored ? await stored.json<Script>() : null;
    // `change` may edit the script it receives: the history compares with the one that was stored
    const before = existing && structuredClone(existing);
    const next = change(existing);
    if (signature.author === "claude") checkAssistantSave(before, next);
    const changed = await trackChange(env, "scripts", before, next, {
      ...signature,
      at: new Date().toISOString(),
      previousSavedAt: savedAt(before),
    });
    // what the script lists must be there at the moment it is written (a file may have been removed since it was uploaded)
    await settleScriptFiles(env, changed);
    const written = await env.VIDEOS.put(key, JSON.stringify(changed), {
      ...jsonHeaders,
      onlyIf: stored ? { etagMatches: stored.etag } : { etagDoesNotMatch: "*" },
    });
    if (written) return changed;
    await new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));
  }
  throw new Error(
    `changeScript: no se pudo guardar ${key} después de ${SAVE_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}
