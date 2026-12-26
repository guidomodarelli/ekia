/** Shared hierarchy and recovery states on the computer and phone. */
import { cn } from "cn";
import { Navigate, useLocation } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { Plus, Search } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { address, LocalLink, sections, type Section } from "./links.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { useProduction } from "./data.ts";
import { PartialCatalogNotice } from "./partial-catalog-notice.tsx";
import { Today } from "./today.tsx";
import { openQuickRequest } from "./quick-request.tsx";

const Create = lazy(() => import("./create.tsx"));

const Projects = lazy(() => import("./projects.tsx"));

const Memory = lazy(() => import("./memory.tsx"));

export function ProductionPage({ section }: { section: Section }) {
  if (!hasLocalWorkspace()) return <Navigate to="/biblioteca" search={{}} replace />;
  return <Workspace section={section} />;
}
function Workspace({ section }: { section: Section }) {
  const location = useLocation();
  const params = new URLSearchParams(location.searchStr);
  const data = useProduction();
  const props = { data, params };
  const title = sections[section];
  useEffect(() => {
    document.title = title + " | Reloop";
  }, [title]);
  const header = (
    <>
      <span className="mr-auto min-w-0 truncate font-semibold tracking-tight">{title}</span>
      {/* on the computer the sidebar already has it, always in the same place */}
      <Tooltip label="Pedir o buscar" side="bottom">
        <Button
          variant="ghost"
          size="sm"
          className={"max-[425px]:size-8 max-[425px]:p-0 md:hidden"}
          onClick={openQuickRequest}
        >
          <Search aria-hidden="true" /> <span className="max-[425px]:sr-only">Pedir o buscar</span>
        </Button>
      </Tooltip>
      {section !== "create" ? (
        <Button variant="outline" size="sm" className={cn(!params.get("project") && "md:hidden")} asChild>
          <LocalLink href={address("create", { project: params.get("project") ?? "" })}>
            <Plus />
            Crear
          </LocalLink>
        </Button>
      ) : null}
    </>
  );
  const body = (
    <main className="mx-auto w-full max-w-5xl px-5 pt-6 pb-28 wrap-anywhere sm:px-10 sm:pt-10 lg:pt-14">
      {data.error ? (
        <ApiErrorNotice error={data.error} title="No pude actualizar tu producción." onRetry={data.retry} />
      ) : null}
      {data.partial ? <PartialCatalogNotice onRetry={data.retry} /> : null}
      <Suspense fallback={<p role="status">Abriendo {title}…</p>}>
        {data.loading || (section === "create" && data.refreshingSources) ? (
          <p role="status">Buscando tus piezas…</p>
        ) : data.error && !data.projects.length ? null : section === "today" ? (
          <Today {...props} />
        ) : section === "projects" ? (
          <Projects key={params.get("project") || location.searchStr} {...props} />
        ) : section === "create" ? (
          <Create key={location.state.productionDraft?.id ?? location.searchStr} {...props} />
        ) : (
          <Memory {...props} />
        )}
      </Suspense>
    </main>
  );
  return (
    <SidebarLayout sidebar={{ active: section }} header={header}>
      {body}
    </SidebarLayout>
  );
}
