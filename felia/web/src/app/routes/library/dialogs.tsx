/**
 * The library's own dialogs (not the browser's): «¿Borrar …?» with its button, and asking for a name (a new folder,
 * renaming one). Asking for a name can check it with the server before closing: its error shows inside the dialog.
 */
import { Show, createSignal, createUniqueId } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./dialogs.module.css";

/** What every dialog says. */
interface DialogTexts {
  title: string;
  text?: string;
  /** The confirming button's label. */
  ok: string;
  /** A red confirming button (deleting). */
  danger?: boolean;
}

/** A name dialog: its starting value, a hint, and the check that runs before closing (an error text, or null). */
interface PromptOptions extends DialogTexts {
  value?: string;
  placeholder?: string;
  check: (name: string) => Promise<string | null>;
}

interface OpenDialog extends DialogTexts {
  input: { value: string; placeholder: string } | null;
  check: ((name: string) => Promise<string | null>) | null;
  resolve: (answer: string | boolean | null) => void;
}

/** What the page calls. */
export interface Dialogs {
  /** Resolves `true` when confirmed, `false` when cancelled. */
  confirm(texts: DialogTexts): Promise<boolean>;
  /** Resolves the name (spaces collapsed) once `check` accepts it, or `null` when cancelled. */
  prompt(options: PromptOptions): Promise<string | null>;
}

/** Puts the focus on the dialog's field (or its button) once it is on the page. */
const focusFirst = (element: HTMLElement) => setTimeout(() => element.focus(), 30);

/** Collapses spaces the way the old page did: «  Clientes   nuevos » → «Clientes nuevos». */
const tidyName = (raw: string): string => raw.replace(/\s+/g, " ").trim();

/**
 * Creates the dialogs and their host.
 *
 * @returns the {@link Dialogs} and `DialogHost`, which the page renders once.
 */
export function createDialogs(): { dialogs: Dialogs; DialogHost: () => JSX.Element } {
  const [current, setCurrent] = createSignal<OpenDialog | null>(null);
  const open = (dialog: OpenDialog) => {
    current()?.resolve(dialog.input ? null : false); // a new one replaces an open one, which counts as cancelled
    setCurrent(dialog);
  };
  const dialogs: Dialogs = {
    confirm: (texts) =>
      new Promise((resolve) =>
        open({ ...texts, input: null, check: null, resolve: (answer) => resolve(answer === true) }),
      ),
    prompt: ({ value = "", placeholder = "", check, ...texts }) =>
      new Promise((resolve) =>
        open({
          ...texts,
          input: { value, placeholder },
          check,
          resolve: (answer) => resolve(typeof answer === "string" ? answer : null),
        }),
      ),
  };

  function DialogHost(): JSX.Element {
    const titleId = createUniqueId();
    const [error, setError] = createSignal("");
    const [busy, setBusy] = createSignal(false);
    let inputElement: HTMLInputElement | undefined;
    const finish = (answer: string | boolean | null) => {
      const dialog = current();
      setCurrent(null);
      setError("");
      setBusy(false);
      dialog?.resolve(answer);
    };
    const cancel = () => finish(current()?.input ? null : false);
    const accept = async () => {
      const dialog = current();
      if (!dialog || busy()) return;
      if (!dialog.input) return finish(true);
      const name = tidyName(inputElement?.value ?? "");
      if (dialog.check) {
        setBusy(true);
        const problem = await dialog.check(name);
        setBusy(false);
        if (problem) {
          setError(problem);
          inputElement?.focus();
          return;
        }
      }
      finish(name);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancel();
      } else if (event.key === "Enter" && current()?.input) {
        event.preventDefault();
        void accept();
      }
    };
    return (
      <Show when={current()}>
        {(dialog) => (
          <div
            class="modal"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) cancel();
            }}
          >
            <div
              class={`sheet ${styles.sheet}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              onKeyDown={onKeyDown}
            >
              <h2 id={titleId} class={`font-serif ${styles.title}`}>
                {dialog().title}
              </h2>
              <Show when={dialog().text}>
                <p class={styles.text}>{dialog().text}</p>
              </Show>
              <Show when={dialog().input}>
                {(input) => (
                  <input
                    ref={(element) => {
                      inputElement = element;
                      focusFirst(element);
                    }}
                    class={styles.input}
                    value={input().value}
                    placeholder={input().placeholder}
                    aria-label={dialog().title}
                    autocomplete="off"
                    data-lpignore="true"
                    data-1p-ignore=""
                  />
                )}
              </Show>
              <p class={styles.error}>{error()}</p>
              <div class={styles.actions}>
                <button type="button" class="btn-line" onClick={cancel}>
                  Cancelar
                </button>
                <button
                  type="button"
                  ref={(element) => {
                    if (!dialog().input) focusFirst(element);
                  }}
                  class={dialog().danger ? "btn-rec" : "btn-ink"}
                  disabled={busy()}
                  onClick={() => void accept()}
                >
                  {dialog().ok}
                </button>
              </div>
            </div>
          </div>
        )}
      </Show>
    );
  }
  return { dialogs, DialogHost };
}
