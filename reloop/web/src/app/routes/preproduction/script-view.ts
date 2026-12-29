/**
 * What Guiones shows, from its address: one script (`#/g/<id>`, with its other hooks unfolded in `#/g/<id>/hooks`) or all of them with the composer (`#/all`). With neither,
 * the page picks a script to open ({@link scriptToOpen}): the script is the first thing the person sees. Also, what of
 * the open script is unfolded, kept by the page so a newer version from Claude does not fold it.
 */
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import type { ScriptPanelId } from "./script-panel-model.ts";

const OPEN_SCRIPT_HASH = /^\/g\/([\d-]+)(\/hooks)?$/;
/** The address (after the `#`) of «Tus guiones» with the composer. */
export const ALL_SCRIPTS_HASH = "/all";

/**
 * The address (after the `#`) of a script, the same `preproduction.py open` uses.
 *
 * @param id the script.
 */
export const scriptHash = (id: string): string => `/g/${id}`;

/**
 * The address of a script with its other hooks unfolded, to write one next to the opening that was published.
 *
 * @param id the script.
 */
export const scriptHooksHash = (id: string): string => `${scriptHash(id)}/hooks`;

/**
 * Whether an address asks for the other hooks of its script.
 *
 * @param hash what comes after the `#`.
 */
export const opensHooks = (hash: string): boolean => !!OPEN_SCRIPT_HASH.exec(hash)?.[2];

/**
 * The script an address opens.
 *
 * @param hash what comes after the `#`.
 * @returns its id, or null when the address is not a script's.
 */
export const scriptIdOf = (hash: string | undefined): string | null => OPEN_SCRIPT_HASH.exec(hash ?? "")?.[1] ?? null;

/**
 * The script to open when the person enters Guiones: the last one they were looking at, else the first still to record,
 * else the first.
 *
 * @param scripts the list, newest first.
 * @param lastSeenId the last script opened in this browser, or null.
 * @returns its id, or null without scripts.
 */
export function scriptToOpen(scripts: readonly ScriptSummary[], lastSeenId: string | null): string | null {
  const chosen =
    scripts.find((script) => script.id === lastSeenId) ??
    scripts.find((script) => script.estado !== "grabado") ??
    scripts[0];
  return chosen?.id ?? null;
}

/** What is open around the lines of the script: the selected tab and the folded hooks and closings. */
export interface ScriptUnfolded {
  panel: ScriptPanelId | null;
  details: boolean;
  hooks: boolean;
  closings: boolean;
}

/** How a script opens: only its lines. */
export const ONLY_THE_SCRIPT: ScriptUnfolded = { panel: null, details: false, hooks: false, closings: false };
