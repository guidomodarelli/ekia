/**
 * Where a page is inside others (a folder inside folders), on shadcn's breadcrumb (`reui/breadcrumb.tsx`, the
 * `radix-nova` style ReUI builds on) as it is: links to the places above, a `ChevronRight` between them and the current
 * one as text. Name the `<nav>` with `aria-label`.
 *
 * ```tsx
 * <Breadcrumb aria-label="Ruta de la carpeta">
 *   <BreadcrumbList>
 *     <BreadcrumbItem><BreadcrumbLink asChild><Link to="/">Biblioteca</Link></BreadcrumbLink></BreadcrumbItem>
 *     <BreadcrumbSeparator />
 *     <BreadcrumbItem><BreadcrumbPage>Reels</BreadcrumbPage></BreadcrumbItem>
 *   </BreadcrumbList>
 * </Breadcrumb>
 * ```
 */
export {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./reui/breadcrumb.tsx";
