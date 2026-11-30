/**
 * The left sidebar's frame, on ReUI's sidebar (`reui/sidebar.tsx`, shadcn's, adapted: a sticky column inside Reloop's
 * centered frame, no cookie, no ⌘B). On the computer it is a column that scrolls on its own; under 768 px, or always
 * with `panelOnly` (the video page, which needs the whole width), it is a panel from the left (ReUI's sheet: Escape,
 * tapping outside and following a link close it, and the focus goes back to the ☰ button). While open as a panel it is
 * marked `data-modal-open`, so the video page's shortcuts do not run under it.
 *
 * Usage (the app's `AppSidebar` puts the content):
 *
 * ```tsx
 * <SidebarFrame>
 *   <SidebarColumn label="Reloop"> …<SidebarItem asChild current><a href="/">Biblioteca</a></SidebarItem>… </SidebarColumn>
 *   <div><SidebarToggle /> …the page…</div>
 * </SidebarFrame>
 * ```
 */
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Menu as MenuIcon } from "lucide-react";
import { cn } from "cn";
import { Sidebar, SidebarContent, SidebarMenuButton, SidebarProvider, useSidebar } from "./reui/sidebar.tsx";
import { Button } from "./button.tsx";

/**
 * Holds the sidebar's state (column or panel, open or closed) for the column and its ☰ button.
 *
 * @param props `panelOnly` (a panel at every width) and the frame's content.
 * @returns the frame.
 */
export function SidebarFrame({
  panelOnly = false,
  className,
  children,
}: {
  panelOnly?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <SidebarProvider
      panelOnly={panelOnly}
      className={cn(panelOnly ? "contents" : "mx-auto max-w-[1600px] min-h-svh", className)}
      style={{ "--sidebar-width": "256px" } as CSSProperties}
    >
      {children}
    </SidebarProvider>
  );
}

/**
 * The sidebar itself: a `<nav>` with its rows.
 *
 * @param props the nav's accessible name and its content.
 * @returns the column (or the panel).
 */
export function SidebarColumn({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Sidebar collapsible="offcanvas">
      <SidebarContent className="gap-0 overscroll-contain">
        <nav aria-label={label} className="flex min-h-full flex-col px-5 pt-6 pb-4">
          {children}
        </nav>
      </SidebarContent>
    </Sidebar>
  );
}

/**
 * The ☰ button that opens and closes the panel. In a column layout it only shows under 768 px.
 *
 * @param props extra classes (the page's margin).
 * @returns the button, or nothing while the sidebar is a column.
 */
export function SidebarToggle({ className }: { className?: string }) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  if (!isMobile) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("-ml-2", className)}
      aria-label={openMobile ? "Cerrar el menú" : "Abrir el menú"}
      aria-expanded={openMobile}
      onClick={() => setOpenMobile(!openMobile)}
    >
      <MenuIcon aria-hidden="true" className="size-5" />
    </Button>
  );
}

/**
 * Closes the panel (after following one of its links). Does nothing while the sidebar is a column.
 *
 * @returns the function that closes it.
 */
export function useCloseSidebarPanel(): () => void {
  const { isMobile, setOpenMobile } = useSidebar();
  return () => {
    if (isMobile) setOpenMobile(false);
  };
}

/**
 * One row of the sidebar: ReUI's menu button as it is (an icon, the text and, optionally, a count at the end). The
 * current one is ReUI's active row (`isActive`) and says so to screen readers (`aria-current="page"`); a folder that
 * takes the videos dragged over it (`data-drop-active`) lights up like a hovered row. Usually `asChild` around a link.
 *
 * @param props `current` (the page it is on), `depth` (a subfolder's indentation), `compact` (ReUI's `sm` row) and the
 *   row's props.
 * @returns the row.
 */
export function SidebarItem({
  current = false,
  depth = 0,
  compact = false,
  className,
  style,
  ...props
}: Omit<ComponentProps<typeof SidebarMenuButton>, "isActive" | "size"> & {
  current?: boolean;
  depth?: number;
  compact?: boolean;
}) {
  return (
    <SidebarMenuButton
      {...props}
      isActive={current}
      size={compact ? "sm" : "default"}
      aria-current={current ? "page" : undefined}
      style={depth ? { paddingLeft: `${8 + depth * 14}px`, ...style } : style}
      className={cn(
        "data-[drop-active]:bg-sidebar-accent data-[drop-active]:text-sidebar-accent-foreground",
        className,
      )}
    />
  );
}

/**
 * A section's small heading in the sidebar («Espacio», «Almacenamiento»).
 *
 * @param props the text.
 * @returns the heading.
 */
export function SidebarHeading({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-xs font-medium text-sidebar-foreground/70">{children}</p>;
}
