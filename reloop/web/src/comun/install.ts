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

/** Where `installCommon` puts the shared helpers: the page's window. */
export type CommonHost = {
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
 * Sets up what every Reloop page shares: puts `escapeHtml` and the «Claude atento» texts (`describeAttentive`,
 * `attentiveTurnedOnMessage`, and per video `canAskAttentive`, `describeVideoAttentive`, `VIDEO_ATTENTIVE_TEXTS`, and
 * the status lock `busyVideoIds`, `statusLockedText`) on the window.
 *
 * @param host the page's window (in the tests, an object with the same shape).
 */
export function installCommon(host: CommonHost): void {
  host.escapeHtml = escapeHtml;
  host.describeAttentive = describeAttentive;
  host.attentiveTurnedOnMessage = attentiveTurnedOnMessage;
  host.canAskAttentive = canAskAttentive;
  host.describeVideoAttentive = describeVideoAttentive;
  host.VIDEO_ATTENTIVE_TEXTS = VIDEO_ATTENTIVE_TEXTS;
  host.busyVideoIds = busyVideoIds;
  host.statusLockedText = statusLockedText;
}
