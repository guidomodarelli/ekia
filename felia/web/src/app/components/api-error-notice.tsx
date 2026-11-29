/** How a failed API call reaches the person: what could not be done and what Felia said, in an `alert`. */
import type { JSX } from "@solidjs/web";
import { ApiError } from "../api/api-client.ts";
import styles from "./api-error-notice.module.css";

/**
 * The message for the person for any error a page can get: an {@link ApiError} brings its own; anything else says it
 * failed on the page itself, with its message.
 *
 * @param error what the query, the mutation or the boundary caught.
 * @returns a short message, safe to show.
 */
export function messageForPerson(error: unknown): string {
  if (error instanceof ApiError) return error.userMessage;
  const detail = error instanceof Error ? error.message : String(error);
  return `La página falló: ${detail.slice(0, 200)}`;
}

/**
 * The reason to put in a toast for a failed call: Felia's own words when it sent them (the 409 of a locked status says
 * why), {@link messageForPerson} otherwise.
 *
 * @param error what the call threw.
 * @returns a short text, safe to show.
 */
export function reasonForPerson(error: unknown): string {
  if (error instanceof ApiError && error.serverMessage) return error.serverMessage;
  return messageForPerson(error);
}

/**
 * Shows `title` (what could not be done, as a sentence) and the error's message.
 *
 * @param props the title, the error and, optionally, a «Probar de nuevo» action.
 * @returns the notice.
 */
export function ApiErrorNotice(props: { title: string; error: unknown; onRetry?: () => void }): JSX.Element {
  return (
    <div role="alert" class={styles.notice}>
      <p class={styles.title}>{props.title}</p>
      <p class={styles.detail}>{messageForPerson(props.error)}</p>
      {props.onRetry ? (
        <button type="button" class="btn-ink" onClick={() => props.onRetry?.()}>
          Probar de nuevo
        </button>
      ) : null}
    </div>
  );
}
