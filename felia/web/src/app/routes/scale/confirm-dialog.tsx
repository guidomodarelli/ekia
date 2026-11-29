/**
 * The page's confirmation: «Esta combinación ya existe», «Esta variante la arma Claude» and «¿Seguro que querés
 * renderizar N videos?». It answers yes or no; after a yes it can stay open showing the mascot while the request
 * goes to Claude (`sending`) and is closed by the page.
 */
import { Show, createSignal, createUniqueId, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Mascot, SparkIcon } from "./scale-icons.tsx";
import gold from "./gold-button.module.css";
import styles from "./dialogs.module.css";

/** What a confirmation shows. */
export interface ConfirmContent {
  /** The small line above the title. */
  label: string;
  title: string;
  /** Drawn inside the dialog (a function, so it is created where it is shown). */
  body: () => JSX.Element;
  /** The confirming button (none: only «Entendido»). */
  yes?: string;
  /** A large gold button with the spark. */
  yesSpark?: boolean;
  no?: string;
  /** Focus the confirming button (instead of cancelling). */
  focusYes?: boolean;
}

/** What the page calls. */
export interface Confirm {
  /** Opens it; resolves `true` on yes (it stays open) or `false` on no (it closes). */
  ask(content: ConfirmContent): Promise<boolean>;
  /** Shows the mascot with `text` and blocks closing. */
  sending(text: string): void;
  close(): void;
}

/**
 * Creates the confirmation and its host.
 *
 * @returns the {@link Confirm} and `ConfirmHost`, which the page renders once.
 */
export function createConfirm(): { confirm: Confirm; ConfirmHost: () => JSX.Element } {
  const [open, setOpen] = createSignal<(ConfirmContent & { resolve: (yes: boolean) => void }) | null>(null);
  const [sendingText, setSendingText] = createSignal<string | null>(null);
  let pending: ((yes: boolean) => void) | null = null;
  const answer = (yes: boolean) => {
    const resolve = pending;
    pending = null;
    if (!yes) {
      setOpen(null);
      setSendingText(null);
    }
    resolve?.(yes);
  };
  const confirm: Confirm = {
    ask: (content) =>
      new Promise((resolve) => {
        pending?.(false);
        pending = resolve;
        setSendingText(null);
        setOpen({ ...content, resolve });
      }),
    sending: (text) => setSendingText(text),
    close: () => {
      pending?.(false);
      pending = null;
      setOpen(null);
      setSendingText(null);
    },
  };

  function ConfirmHost(): JSX.Element {
    const titleId = createUniqueId();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open() && !sendingText()) {
        event.stopPropagation();
        answer(false);
      }
    };
    onSettled(() => {
      document.addEventListener("keydown", onKey, true);
      return () => document.removeEventListener("keydown", onKey, true);
    });
    return (
      <Show when={open()}>
        {(content) => (
          <div
            class={styles.backdrop}
            onClick={(event) => {
              if (event.target === event.currentTarget && !sendingText()) answer(false);
            }}
          >
            <div class={styles.confirm} role="dialog" aria-modal="true" aria-labelledby={titleId}>
              <p class="label">{content().label}</p>
              <h3 id={titleId} class={styles.confirmTitle}>
                {content().title}
              </h3>
              {content().body()}
              <div class={styles.confirmActions}>
                <button
                  type="button"
                  class={styles.cancel}
                  ref={(element) => {
                    if (!content().focusYes) setTimeout(() => element.focus(), 30);
                  }}
                  onClick={() => answer(false)}
                >
                  {content().no ?? "Cancelar"}
                </button>
                <Show when={content().yes}>
                  {(yes) => (
                    <button
                      type="button"
                      class={[gold.gold, { [gold.big as string]: !!content().yesSpark }]}
                      ref={(element) => {
                        if (content().focusYes) setTimeout(() => element.focus(), 30);
                      }}
                      onClick={() => answer(true)}
                    >
                      {content().yesSpark ? <SparkIcon size={15} /> : null}
                      {yes()}
                    </button>
                  )}
                </Show>
              </div>
              <Show when={sendingText()}>
                {(text) => (
                  <div class={styles.sending} role="status">
                    <Mascot class={styles.mascot} />
                    <p>{text()}</p>
                    <div class={styles.sendingBar}>
                      <i />
                    </div>
                  </div>
                )}
              </Show>
            </div>
          </div>
        )}
      </Show>
    );
  }
  return { confirm, ConfirmHost };
}
