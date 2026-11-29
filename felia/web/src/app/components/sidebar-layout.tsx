/**
 * The frame of the pages with the sidebar (the library, Guiones, Estudio, Contenido a escala): the sidebar on the left
 * and, on the right, a header that stays on top and the page. On a narrow screen (under 768 px) the sidebar hides and
 * the header's first button opens it as a panel over the page; following a link, tapping outside or Escape closes it
 * (the panel is `SidebarPanel`, the same one the video page opens with its ☰).
 *
 * Usage, from a page's component:
 *
 * ```tsx
 * <SidebarLayout sidebar={{ active: "scale" }} header={<MyHeaderControls />}>
 *   <main>…</main>
 * </SidebarLayout>
 * ```
 */
import type { JSX } from "@solidjs/web";
import type { AppSidebarProps } from "./app-sidebar.tsx";
import { SidebarMenuButton, SidebarPanel, createSidebarPanel } from "./sidebar-panel.tsx";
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
  const panel = createSidebarPanel();
  return (
    <div class={styles.frame}>
      <SidebarPanel panel={panel} mode="narrow" sidebar={props.sidebar} />
      <div class={styles.content}>
        <header class={styles.topbar}>
          <SidebarMenuButton panel={panel} mode="narrow" />
          {props.header}
        </header>
        {props.children}
      </div>
    </div>
  );
}
