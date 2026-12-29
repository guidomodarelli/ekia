/** How a failed API call reaches the person: what could not be done and what Reloop said, in an `alert`. */
import type { Ref } from "react";
import { Button } from "../../ui/button.tsx";
import { Notice } from "../../ui/notice.tsx";
import { ApiError } from "../api/api-client.ts";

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
 * The reason to put in a toast for a failed call: Reloop's own words when it sent them (the 409 of a locked status says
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
export function ApiErrorNotice({
  title,
  error,
  onRetry,
  retryRef,
}: {
  title: string;
  error: unknown;
  onRetry?: () => void;
  retryRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <Notice
      tone="error"
      title={title}
      action={
        onRetry ? (
          <Button ref={retryRef} variant="default" size="sm" onClick={onRetry}>
            Probar de nuevo
          </Button>
        ) : null
      }
    >
      {messageForPerson(error)}
    </Notice>
  );
}
