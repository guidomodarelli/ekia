/**
 * The left sidebar's frame, on ReUI's sidebar (`reui/sidebar.tsx`, shadcn's, adapted: a sticky column inside Felia's
 * centered frame, no cookie, no ⌘B). On the computer it is a column that scrolls on its own; under 768 px, or always
 * with `panelOnly` (the video page, which needs the whole width), it is a panel from the left (ReUI's sheet: Escape,
 * tapping outside and following a link close it, and the focus goes back to the ☰ button). While open as a panel it is
 * marked `data-modal-open`, so the video page's shortcuts do not run under it.
 *
 * Usage (the app's `AppSidebar` puts the content):
 *
 * ```tsx
 * <SidebarFrame>
 *   <SidebarColumn label="Felia"> …<SidebarItem asChild current><a href="/">Biblioteca</a></SidebarItem>… </SidebarColumn>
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
    <Sidebar collapsible="offcanvas" className="border-r border-line bg-paper">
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
      className={cn("-ml-2 rounded-lg", className)}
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
 * One row of the sidebar: an icon, the text and, optionally, a count at the end. The current one has a thin violet
 * rule on its left and more weight (not a box). Usually `asChild` around a link.
 *
 * @param props `current` (the page it is on), `depth` (a subfolder's indentation) and the row's props.
 * @returns the row.
 */
export function SidebarItem({
  current = false,
  depth = 0,
  compact = false,
  className,
  style,
  ...props
}: ComponentProps<typeof SidebarMenuButton> & { current?: boolean; depth?: number; compact?: boolean }) {
  return (
    <SidebarMenuButton
      {...props}
      aria-current={current ? "page" : undefined}
      style={depth ? { paddingLeft: `${10 + depth * 14}px`, ...style } : style}
      className={cn(
        "relative h-auto min-h-9 gap-2.5 rounded-md px-2.5 py-2 text-sm leading-tight font-medium text-ink-soft no-underline",
        "hover:bg-transparent hover:text-ink active:bg-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-brand",
        "aria-[current=page]:font-semibold aria-[current=page]:text-ink",
        "aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-2 aria-[current=page]:before:left-0 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-sm aria-[current=page]:before:bg-brand",
        "data-[drop-active]:bg-brand-soft data-[drop-active]:text-brand",
        compact && "min-h-8 py-1.5 text-[13.5px]",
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
  return <p className="mb-2 text-[12.5px] font-medium text-ink-mute">{children}</p>;
}
