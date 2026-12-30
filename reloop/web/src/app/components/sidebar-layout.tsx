/**
 * The frames of the pages with the shared sidebar ({@link AppSidebar}):
 *
 * - {@link SidebarLayout} (the library, Guiones, Estudio, Variantes de video): the sidebar on the left and, on the
 *   right, a header that stays on top and the page. Under 768 px the sidebar hides and the header's first button
 *   («Abrir el menú») opens it as a panel; following a link, tapping outside or Escape closes it.
 * - {@link SidebarPanelLayout} (the video page, which needs the whole width): the sidebar is always a panel; the page
 *   puts {@link SidebarToggle} (its ☰) where it wants.
 *
 * ```tsx
 * <SidebarLayout sidebar={{ active: "scale" }} header={<MyHeaderControls />}>
 *   <main>…</main>
 * </SidebarLayout>
 * ```
 */
import { createPortal } from "react-dom";
import { ThemeToggle } from "./theme-toggle.tsx";
import { createContext, useContext, useState, type ReactNode } from "react";
import { SidebarFrame, SidebarToggle } from "../../ui/sidebar.tsx";
import { AppSidebar, type AppSidebarProps } from "./app-sidebar.tsx";
import { ROOM_HOST_ATTRIBUTE } from "../../attentive-dock/install.ts";

const HeaderSlot = createContext<HTMLDivElement | null>(null);

/** Keep page actions tied to the open document while displaying them beside the theme control. */
export function HeaderActions({ children }: { children: ReactNode }) {
  const target = useContext(HeaderSlot);
  return target ? createPortal(children, target) : null;
}

/**
 * Lays out a page with the shared sidebar as a column (a panel on the phone).
 *
 * @param props `sidebar`: what the sidebar marks; `header`: the page's controls for the top bar; `children`: the page.
 * @returns the frame.
 */
export function SidebarLayout({
  sidebar,
  header,
  children,
}: {
  sidebar: AppSidebarProps;
  header?: ReactNode;
  children: ReactNode;
}) {
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  return (
    <SidebarFrame>
      <AppSidebar {...sidebar} />
      {/* the column takes Faro's room at the page's end, so the sticky sidebar reaches the bottom */}
      <div className="min-w-0 flex-1" {...{ [ROOM_HOST_ATTRIBUTE]: "" }}>
        <header className="sticky top-0 z-(--layer-bar) flex min-h-[61px] items-center gap-2 border-b border-border bg-background/90 px-4 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pb-2.5 backdrop-blur-sm md:gap-3 md:px-10 md:pt-[calc(0.75rem+env(safe-area-inset-top,0px))] md:pb-3">
          <SidebarToggle />
          <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">{header}</div>
          <div ref={setActions} className="flex shrink-0 empty:hidden" />
          <ThemeToggle />
        </header>
        <HeaderSlot value={actions}>{children}</HeaderSlot>
      </div>
    </SidebarFrame>
  );
}

/**
 * Gives the page the shared sidebar as a panel at every width. The page renders {@link SidebarToggle} inside.
 *
 * @param props what the sidebar marks and the page.
 * @returns the frame.
 */
export function SidebarPanelLayout({ sidebar, children }: { sidebar: AppSidebarProps; children: ReactNode }) {
  return (
    <SidebarFrame panelOnly>
      <AppSidebar {...sidebar} />
      {children}
    </SidebarFrame>
  );
}

export { SidebarToggle };
