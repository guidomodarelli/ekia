import {
  VIDEO_ATTENTIVE_TEXTS,
  busyVideoIds,
  attentiveTurnedOnMessage,
  canAskAttentive,
  describeAttentive,
  describeVideoAttentive,
  statusLockedText,
} from "./attentive-status";
import { escapeHtml } from "./escape-html";
import { migrateBrowserKeys } from "./browser-keys";

/** The two browser storages where the pages save preferences. */
const STORAGE_NAMES = ["localStorage", "sessionStorage"] as const;

/** What `installCommon` needs from the window: its storages and where to put the shared helpers. */
export type CommonHost = Pick<Window, (typeof STORAGE_NAMES)[number]> & {
  escapeHtml?: typeof escapeHtml;
  describeAttentive?: typeof describeAttentive;
  attentiveTurnedOnMessage?: typeof attentiveTurnedOnMessage;
  canAskAttentive?: typeof canAskAttentive;
  describeVideoAttentive?: typeof describeVideoAttentive;
  VIDEO_ATTENTIVE_TEXTS?: typeof VIDEO_ATTENTIVE_TEXTS;
  busyVideoIds?: typeof busyVideoIds;
  statusLockedText?: typeof statusLockedText;
};

/**
 * Sets up what every Reloop page shares: moves the preferences of an older Reloop to their schema 2 names in each storage and puts
 * `escapeHtml` and the «Claude atento» texts (`describeAttentive`, `attentiveTurnedOnMessage`, and per video
 * `canAskAttentive`, `describeVideoAttentive`, `VIDEO_ATTENTIVE_TEXTS`, and the status lock `busyVideoIds`,
 * `statusLockedText`) on the window.
 *
 * If a storage cannot be read (private or blocked mode), the page still works, only without the old preferences: it
 * warns on the console and goes on with the other one.
 *
 * @param host the page's window (in the tests, an object with the same shape).
 */
export function installCommon(host: CommonHost): void {
  for (const storageName of STORAGE_NAMES) {
    try {
      migrateBrowserKeys(host[storageName]);
    } catch (storageError) {
      console.warn(
        `comun:installCommon no pudo pasar las preferencias viejas de ${storageName} a sus nombres nuevos`,
        storageError,
      );
    }
  }
  host.escapeHtml = escapeHtml;
  host.describeAttentive = describeAttentive;
  host.attentiveTurnedOnMessage = attentiveTurnedOnMessage;
  host.canAskAttentive = canAskAttentive;
  host.describeVideoAttentive = describeVideoAttentive;
  host.VIDEO_ATTENTIVE_TEXTS = VIDEO_ATTENTIVE_TEXTS;
  host.busyVideoIds = busyVideoIds;
  host.statusLockedText = statusLockedText;
}
