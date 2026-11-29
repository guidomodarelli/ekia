import { attentiveTurnedOnMessage, describeAttentive } from "./attentive-status";
import { escapeHtml } from "./escape-html";
import { migrateLegacyPreferences } from "./legacy-preferences";
import { groupReactions, placeReactionPopover } from "./reaction-groups";

/** The two browser storages where the pages save preferences. */
const STORAGE_NAMES = ["localStorage", "sessionStorage"] as const;

/** What `installCommon` needs from the window: its storages and where to put the shared helpers. */
export type CommonHost = Pick<Window, (typeof STORAGE_NAMES)[number]> & {
  escapeHtml?: typeof escapeHtml;
  describeAttentive?: typeof describeAttentive;
  attentiveTurnedOnMessage?: typeof attentiveTurnedOnMessage;
  groupReactions?: typeof groupReactions;
  placeReactionPopover?: typeof placeReactionPopover;
};

/**
 * Sets up what every Felia page shares: migrates the `doom_*` preferences to `felia_*` in each storage and puts
 * `escapeHtml`, the «Claude atento» card texts (`describeAttentive`, `attentiveTurnedOnMessage`) and the review bar's
 * reaction groups (`groupReactions`, `placeReactionPopover`) on the window.
 *
 * If a storage cannot be read (private or blocked mode), the page still works, only without the old preferences: it
 * warns on the console and goes on with the other one.
 *
 * @param host the page's window (in the tests, an object with the same shape).
 */
export function installCommon(host: CommonHost): void {
  for (const storageName of STORAGE_NAMES) {
    try {
      migrateLegacyPreferences(host[storageName]);
    } catch (storageError) {
      console.warn(`comun:installCommon no pudo migrar las preferencias doom_* de ${storageName}`, storageError);
    }
  }
  host.escapeHtml = escapeHtml;
  host.describeAttentive = describeAttentive;
  host.attentiveTurnedOnMessage = attentiveTurnedOnMessage;
  host.groupReactions = groupReactions;
  host.placeReactionPopover = placeReactionPopover;
}
