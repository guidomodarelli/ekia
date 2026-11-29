/**
 * The library's menus (a video's «⋯», «Mover a», «Cambiar estado», the account): a list under the button that opened
 * it (or above, if it does not fit), closed by choosing, tapping outside, Escape or scrolling.
 */
import { For, Match, Show, Switch, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./popup-menu.module.css";

/** One line of a menu. */
export type MenuEntry =
  | { kind: "title"; text: string }
  | { kind: "note"; text: string }
  | { kind: "separator" }
  | {
      kind: "item";
      label: string;
      icon?: JSX.Element;
      /** A color dot before the label (the statuses). */
      dot?: string;
      danger?: boolean;
      /** Where the videos already are («Mover a»): marked with ✓. */
      current?: boolean;
      disabled?: boolean;
      /** Indentation level (subfolders in «Mover a»). */
      depth?: number;
      run: () => void;
    };

/** What the page calls. */
export interface PopupMenu {
  open(anchor: HTMLElement, entries: MenuEntry[]): void;
  close(): void;
  isOpen(): boolean;
}

/** The space kept between the menu and the window's edge, and between it and its button. */
const EDGE_PX = 8;
const GAP_PX = 6;

/** Puts the menu under its button (or above, if it does not fit), inside the window, and focuses its first option. */
function place(element: HTMLDivElement, anchor: HTMLElement): void {
  const anchorRect = anchor.getBoundingClientRect();
  const width = element.offsetWidth,
    height = element.offsetHeight;
  const left = Math.min(innerWidth - width - EDGE_PX, Math.max(EDGE_PX, anchorRect.right - width));
  let top = anchorRect.bottom + GAP_PX;
  if (top + height > innerHeight - EDGE_PX) top = Math.max(EDGE_PX, anchorRect.top - height - GAP_PX);
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
}

/**
 * Creates the menu and its host.
 *
 * @returns the {@link PopupMenu} and `MenuHost`, which the page renders once.
 */
export function createPopupMenu(): { menu: PopupMenu; MenuHost: () => JSX.Element } {
  const [state, setState] = createSignal<{ anchor: HTMLElement; entries: MenuEntry[] } | null>(null);
  const menu: PopupMenu = {
    open: (anchor, entries) => setState({ anchor, entries }),
    close: () => setState(null),
    isOpen: () => state() !== null,
  };

  function MenuHost(): JSX.Element {
    let menuElement: HTMLDivElement | undefined;
    const closeOutside = (event: PointerEvent) => {
      if (state() && menuElement && !menuElement.contains(event.target as Node)) menu.close();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && state()) menu.close();
    };
    const closeNow = () => {
      if (state()) menu.close();
    };
    onSettled(() => {
      document.addEventListener("pointerdown", closeOutside, true);
      document.addEventListener("keydown", closeOnEscape);
      addEventListener("scroll", closeNow, true);
      addEventListener("resize", closeNow);
      return () => {
        document.removeEventListener("pointerdown", closeOutside, true);
        document.removeEventListener("keydown", closeOnEscape);
        removeEventListener("scroll", closeNow, true);
        removeEventListener("resize", closeNow);
      };
    });
    return (
      <Show when={state()}>
        {(open) => (
          <div
            ref={(element) => {
              menuElement = element;
              queueMicrotask(() => place(element, open().anchor));
            }}
            class={styles.menu}
            role="menu"
          >
            <For each={open().entries}>
              {(entry) => (
                <Switch>
                  <Match when={entry.kind === "separator"}>
                    <hr class={styles.separator} />
                  </Match>
                  <Match when={entry.kind === "title" && entry}>
                    {(title) => <p class={styles.title}>{title().text}</p>}
                  </Match>
                  <Match when={entry.kind === "note" && entry}>
                    {(note) => <p class={styles.note}>{note().text}</p>}
                  </Match>
                  <Match when={entry.kind === "item" && entry}>
                    {(item) => (
                      <button
                        type="button"
                        role="menuitem"
                        class={styles.item}
                        data-danger={item().danger ? "" : undefined}
                        data-current={item().current ? "" : undefined}
                        disabled={item().disabled}
                        style={item().depth ? { "padding-left": `${10 + (item().depth ?? 0) * 14}px` } : undefined}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          menu.close();
                          item().run();
                        }}
                      >
                        {item().icon}
                        {item().dot ? (
                          <i class={styles.dot} style={{ background: item().dot }} aria-hidden="true" />
                        ) : null}
                        <span>{item().label}</span>
                      </button>
                    )}
                  </Match>
                </Switch>
              )}
            </For>
          </div>
        )}
      </Show>
    );
  }
  return { menu, MenuHost };
}
