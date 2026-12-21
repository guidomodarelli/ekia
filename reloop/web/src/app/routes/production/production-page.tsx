/** Shared hierarchy and recovery states on the computer and in Lite. */
import { Navigate, useLocation, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { Layers3, NotebookPen, Plus, RefreshCw, Search } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { SidebarLayout } from "../../components/sidebar-layout.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { LiteNavigation } from "../lite/home-page.tsx";
import { BOTTOM_SAFE_AREA } from "../lite/lite-classes.ts";
import { address, LocalLink, sections, type Section } from "./links.tsx";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { useProduction } from "./data.ts";
import { Today } from "./today.tsx";
import { openQuickRequest } from "./quick-request.tsx";

const Create = lazy(() => import("./create.tsx"));

const Projects = lazy(() => import("./projects.tsx"));

const Lessons = lazy(() => import("./lessons.tsx"));

export function ProductionPage({ section, lite = false }: { section: Section; lite?: boolean }) {
  if (!hasLocalWorkspace())
    return lite ? <Navigate to="/lite" replace /> : <Navigate to="/biblioteca" search={{}} replace />;
  return <Workspace section={section} lite={lite} />;
}
function Workspace({ section, lite }: { section: Section; lite: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.searchStr);
  const data = useProduction();
  const props = { lite, data, params };
  const title = sections[section];
  useEffect(() => {
    document.title = title + " | Reloop";
  }, [title]);
  const header = (
    <>
      <span className="mr-auto font-semibold tracking-tight">{title}</span>
      {lite && section !== "projects" ? (
        <IconButton
          label="Proyectos"
          icon={<Layers3 />}
          onClick={() => void navigate({ href: address("projects", lite) })}
        />
      ) : null}
      {lite && section !== "lessons" ? (
        <IconButton
          label="Aprendizajes"
          icon={<NotebookPen />}
          onClick={() => void navigate({ href: address("lessons", lite) })}
        />
      ) : null}
      <Button variant="ghost" size="sm" onClick={openQuickRequest}>
        <Search /> Pedir o buscar <span className="hidden text-xs text-muted-foreground lg:inline">Ctrl K</span>
      </Button>
      {!lite && section !== "create" ? (
        <Button variant="outline" size="sm" asChild>
          <LocalLink href={address("create", lite, { project: params.get("project") ?? "" })}>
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
      {data.partial ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          Faltan algunas piezas por leer.{" "}
          <Button variant="outline" size="sm" onClick={data.retry}>
            <RefreshCw />
            Reintentar
          </Button>
        </div>
      ) : null}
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
          <Lessons key={location.searchStr} {...props} />
        )}
      </Suspense>
    </main>
  );
  if (lite)
    return (
      <section className="min-h-svh select-text" style={{ paddingBottom: BOTTOM_SAFE_AREA }}>
        <header className="flex min-h-14 flex-wrap items-center gap-1 border-b px-4 pt-[env(safe-area-inset-top,0px)]">
          {header}
        </header>
        {body}
        <LiteNavigation />
      </section>
    );
  return (
    <SidebarLayout sidebar={{ active: section }} header={header}>
      {body}
    </SidebarLayout>
  );
}
