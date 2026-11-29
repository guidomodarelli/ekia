/**
 * The shared sidebar ({@link AppSidebar}) as a panel that slides in from the left, opened with a ☰ button. The pages
 * with the sidebar (`SidebarLayout`) use it as a fixed column that only becomes a panel under 768 px (`mode="narrow"`);
 * the video page, which needs the whole width, always has it as a panel (`mode="always"`). Following a link, tapping
 * outside or Escape closes it. While it is open as a panel it marks itself `data-modal-open`, so the video page's
 * keyboard shortcuts do not fire under it.
 *
 * Usage:
 *
 * ```tsx
 * const panel = createSidebarPanel();
 * <SidebarMenuButton panel={panel} mode="always" />
 * <SidebarPanel panel={panel} mode="always" sidebar={{ active: "library" }} />
 * ```
 */
import { createSignal, createUniqueId, onSettled, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import { AppSidebar, type AppSidebarProps } from "./app-sidebar.tsx";
import { MenuIcon } from "./icons.tsx";
import styles from "./sidebar-panel.module.css";

/** `narrow`: a column on the computer, a panel under 768 px. `always`: a panel at every width. */
export type SidebarPanelMode = "narrow" | "always";

/** Whether the panel is open, shared by its button and the panel. */
export interface SidebarPanelControl {
  /** The panel's id, for the button's `aria-controls`. */
  id: string;
  open: Accessor<boolean>;
  toggle(): void;
  /** Closes it; `restoreFocus` puts the focus back on the ☰ button (Escape, the backdrop). */
  close(restoreFocus?: boolean): void;
  /** The ☰ button registers itself here, to get the focus back. */
  setButton(button: HTMLButtonElement): void;
}

/**
 * Creates the panel's state and closes it with Escape.
 *
 * @returns the state its button and the panel share.
 */
export function createSidebarPanel(): SidebarPanelControl {
  const [open, setOpen] = createSignal(false);
  const id = `sidebar-${createUniqueId()}`;
  let button: HTMLButtonElement | undefined;
  const close = (restoreFocus = false): void => {
    if (!open()) return;
    setOpen(false);
    if (restoreFocus) button?.focus({ preventScroll: true });
  };
  const closeOnEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !open()) return;
    event.stopImmediatePropagation();
    close(true);
  };
  onSettled(() => {
    document.addEventListener("keydown", closeOnEscape, true);
    return () => document.removeEventListener("keydown", closeOnEscape, true);
  });
  return {
    id,
    open,
    toggle: () => (open() ? close() : setOpen(true)),
    close,
    setButton: (element) => void (button = element),
  };
}

/**
 * The ☰ button that opens and closes the panel.
 *
 * @param props the panel's state and its mode (with `narrow` the button only shows under 768 px).
 * @returns the button.
 */
export function SidebarMenuButton(props: { panel: SidebarPanelControl; mode: SidebarPanelMode }): JSX.Element {
  return (
    <button
      type="button"
      ref={(element) => props.panel.setButton(element)}
      class={styles.menuButton}
      data-mode={props.mode}
      aria-label={props.panel.open() ? "Cerrar el menú" : "Abrir el menú"}
      aria-expanded={props.panel.open() ? "true" : "false"}
      aria-controls={props.panel.id}
      onClick={() => props.panel.toggle()}
    >
      <MenuIcon />
    </button>
  );
}

/**
 * The sidebar in its column or panel, with the backdrop behind the open panel.
 *
 * @param props the panel's state, its mode and what the sidebar marks (see {@link AppSidebarProps}).
 * @returns the sidebar.
 */
export function SidebarPanel(props: {
  panel: SidebarPanelControl;
  mode: SidebarPanelMode;
  sidebar: Omit<AppSidebarProps, "onNavigate">;
}): JSX.Element {
  return (
    <>
      <aside
        id={props.panel.id}
        class={styles.sidebar}
        data-mode={props.mode}
        data-open={props.panel.open() ? "" : undefined}
        data-modal-open={props.panel.open() ? "" : undefined}
      >
        <AppSidebar {...props.sidebar} onNavigate={() => props.panel.close()} />
      </aside>
      {props.panel.open() ? (
        <div
          class={styles.backdrop}
          data-mode={props.mode}
          onClick={() => props.panel.close(true)}
          aria-hidden="true"
        />
      ) : null}
    </>
  );
}
