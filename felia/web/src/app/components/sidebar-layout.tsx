/**
 * The frame of the pages with the sidebar (the library, Guiones, Estudio, Contenido a escala): the sidebar on the left
 * and, on the right, a header that stays on top and the page. On a narrow screen (under 768 px) the sidebar hides and
 * the header's first button opens it as a panel over the page; following a link, tapping outside or Escape closes it.
 *
 * Usage, from a page's component:
 *
 * ```tsx
 * <SidebarLayout sidebar={{ active: "scale" }} header={<MyHeaderControls />}>
 *   <main>…</main>
 * </SidebarLayout>
 * ```
 */
import { createSignal, createUniqueId, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { AppSidebar, type AppSidebarProps } from "./app-sidebar.tsx";
import { MenuIcon } from "./icons.tsx";
import styles from "./sidebar-layout.module.css";

/**
 * Lays out a page with the shared sidebar.
 *
 * @param props `sidebar`: what the sidebar marks (see {@link AppSidebarProps}, without `onNavigate`); `header`: the
 *   page's controls for the top bar; `children`: the page.
 * @returns the frame.
 */
export function SidebarLayout(props: {
  sidebar: Omit<AppSidebarProps, "onNavigate">;
  header?: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const panelId = createUniqueId();
  const close = () => setOpen(false);

  const closeOnEscape = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && open()) close();
  };
  onSettled(() => {
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  });

  return (
    <div class={styles.frame}>
      <aside id={`sidebar-${panelId}`} class={styles.sidebar} data-open={open() ? "" : undefined}>
        <AppSidebar {...props.sidebar} onNavigate={close} />
      </aside>
      {open() ? <div class={styles.backdrop} onClick={close} aria-hidden="true" /> : null}
      <div class={styles.content}>
        <header class={styles.topbar}>
          <button
            type="button"
            class={styles.menuButton}
            aria-label={open() ? "Cerrar el menú" : "Abrir el menú"}
            aria-expanded={open() ? "true" : "false"}
            aria-controls={`sidebar-${panelId}`}
            onClick={() => setOpen((value) => !value)}
          >
            <MenuIcon />
          </button>
          {props.header}
        </header>
        {props.children}
      </div>
    </div>
  );
}
