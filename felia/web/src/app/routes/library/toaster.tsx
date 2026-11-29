/**
 * The library's short notices at the bottom: what just happened («Fijado arriba»), what failed (stays until tapped)
 * and what can be undone («Video en la papelera · Deshacer», 8 seconds).
 */
import { For, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./toaster.module.css";

const INFO_MS = 2600;
const UNDO_MS = 8000;

interface Toast {
  id: number;
  text: string;
  kind: "info" | "error" | "undo";
  undo?: () => void;
}

/** What the page calls to show a notice. */
export interface Toaster {
  /** Something that went well; a long notice can stay longer than the usual 2.6 s. */
  show(text: string, durationMs?: number): void;
  /** Something that failed: it stays until the person taps it. */
  error(text: string): void;
  /** Something that can be undone, with a «Deshacer» button (replaces the other notices). */
  undoable(text: string, undo: () => void): void;
}

/**
 * Creates the notices and their host.
 *
 * @returns the {@link Toaster} and `ToastHost`, which the page renders once.
 */
export function createToaster(): { toaster: Toaster; ToastHost: (props: { raised: boolean }) => JSX.Element } {
  const [toasts, setToasts] = createSignal<Toast[]>([]);
  let nextId = 0;
  const remove = (id: number) => setToasts((list) => list.filter((toast) => toast.id !== id));
  const add = (toast: Omit<Toast, "id">, lifetimeMs: number | null, replace = false) => {
    const id = ++nextId;
    setToasts((list) => [...(replace ? [] : list), { ...toast, id }]);
    if (lifetimeMs) setTimeout(() => remove(id), lifetimeMs);
  };
  const toaster: Toaster = {
    show: (text, durationMs = INFO_MS) => add({ text, kind: "info" }, durationMs),
    error: (text) => add({ text, kind: "error" }, null),
    undoable: (text, undo) => add({ text, kind: "undo", undo }, UNDO_MS, true),
  };
  const ToastHost = (props: { raised: boolean }): JSX.Element => (
    <div class={styles.stack} data-raised={props.raised ? "" : undefined}>
      <For each={toasts()} keyed={(toast) => toast.id}>
        {(toast) =>
          toast().kind === "error" ? (
            <div role="alert" class={`${styles.toast} ${styles.error}`} onClick={() => remove(toast().id)}>
              {toast().text}
              <button type="button" class={styles.close} onClick={() => remove(toast().id)}>
                Cerrar
              </button>
            </div>
          ) : (
            <div role="status" class={styles.toast}>
              {toast().text}
              {toast().undo ? (
                <button
                  type="button"
                  class={styles.undo}
                  onClick={() => {
                    remove(toast().id);
                    toast().undo?.();
                  }}
                >
                  Deshacer
                </button>
              ) : null}
            </div>
          )
        }
      </For>
    </div>
  );
  return { toaster, ToastHost };
}
