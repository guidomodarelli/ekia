/**
 * The nested rows of ReUI's sidebar menu (`reui/sidebar.tsx`), as they are: {@link SidebarMenuSub} holds a row's
 * nested rows (a folder's subfolders) with ReUI's thin line on the left. Each row inside is a `<li>` with a
 * `SidebarItem` (`sidebar.tsx`).
 *
 * ```tsx
 * <SidebarMenuSub aria-label="Carpetas">
 *   <li><SidebarItem asChild compact><a href="/biblioteca?carpeta=reels">Reels</a></SidebarItem></li>
 * </SidebarMenuSub>
 * ```
 */
export { SidebarMenuSub } from "./reui/sidebar.tsx";
