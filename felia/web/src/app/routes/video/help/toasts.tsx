/** The page's short notices («Comentario guardado», what Felia answered when something failed), at the bottom. */
import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Toast } from "../state/review-context.ts";
import styles from "./help.module.css";

/**
 * The toasts on screen, read by screen readers as they appear.
 *
 * @param props the toasts.
 * @returns the stack.
 */
export function Toasts(props: { toasts: Toast[] }): JSX.Element {
  return (
    <div class={styles.toasts} role="status" aria-live="polite">
      <For each={props.toasts}>{(toast) => <div class={styles.toast}>{toast.text}</div>}</For>
    </div>
  );
}
