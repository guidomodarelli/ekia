/** A search across projects and a timeline of existing pieces, requests, decisions and deliveries. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ChevronRight, Layers3, NotebookPen, Plus, Save } from "lucide-react";
import { useState } from "react";
import { emptyBrief, briefLimits } from "../../../comun/production/constants/brief.ts";
import { jobStateNames, taskNames } from "../../../comun/production/constants/jobs.ts";
import { stages } from "../../../comun/production/catalog.ts";
import { Button } from "../../../ui/button.tsx";
import { SelectField, TextInput } from "../../../ui/fields.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { OutcomeDialog } from "../../components/outcomes/outcome-dialog.tsx";
import { address, focusHref, LocalLink } from "./links.tsx";
import { keys, newId, type ScreenProps } from "./data.ts";
import { familyOf, findProjects, footage, type Project } from "./project-model.ts";
import { AssetRow } from "./asset-row.tsx";
import { fieldLabels } from "./brief-changes.tsx";
import { BriefEditor } from "./brief-editor.tsx";
import { JobPanel } from "./job-panel.tsx";

const filters = [
  { value: "", label: "Todos" },
  { value: "record", label: "Para grabar" },
  { value: "review", label: "Para revisar" },
  { value: "unpublished", label: "Sin publicar" },
  { value: "published", label: "Publicados" },
  { value: "active", label: "Con pedidos pendientes" },
];
const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });

function NewProject({ lite }: { lite: boolean }) {
  const api = useApi();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [id] = useState(() => "project:" + newId());
  const [title, setTitle] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api.call(
        api.rpc.api.production.projects[":id"].$put({
          param: { id },
          json: { ...emptyBrief, title: title.trim(), revision: 0 },
        }),
      ),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: keys.workspace });
      void navigate({ href: address("projects", lite, { project: id }) });
    },
  });
  return (
    <form
      className="my-5 space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim() && !save.isPending) save.mutate();
      }}
    >
      <label className="grid gap-1 text-sm font-medium">
        Nombre del proyecto
        <TextInput
          value={title}
          disabled={save.isPending}
          maxLength={briefLimits.title}
          placeholder="Por ejemplo, cómo reservar un turno"
          onChange={(event) => {
            setTitle(event.currentTarget.value);
            save.reset();
          }}
        />
      </label>
      <Button type="submit" disabled={!title.trim() || save.isPending}>
        <Save />
        {save.isPending ? "Guardando…" : "Crear proyecto"}
      </Button>
      {save.error ? (
        <ApiErrorNotice error={save.error} title="No pude confirmar el proyecto. Tu texto sigue acá." />
      ) : null}
    </form>
  );
}
export default function Projects(props: ScreenProps) {
  const { params, data, lite } = props;
  const selected = params.get("project");
  const project = data.projects.find((item) => item.id === selected);
  const [query, setQuery] = useState(params.get("find") ?? "");
  const [filter, setFilter] = useState(params.get("filter") ?? "");
  const [creating, setCreating] = useState(false);
  const [more, setMore] = useState(30);
  if (project) return <ProjectDetail {...props} project={project} />;
  const projects = findProjects(data.projects, query).filter((item) => {
    if (!filter) return true;
    if (filter === "active") return item.jobs.some((job) => job.state !== "completed" && job.state !== "cancelled");
    if (filter === "unpublished") return item.assets.some((asset) => asset.stage === "approved");
    return item.assets.some((asset) => asset.stage === filter || (filter === "review" && asset.stage === "redo"));
  });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="display-title text-4xl sm:text-5xl">Proyectos</h1>
        <Button
          aria-expanded={creating}
          variant={creating ? "secondary" : "default"}
          onClick={() => setCreating(!creating)}
        >
          <Plus />
          Nuevo proyecto
        </Button>
      </div>
      <div hidden={!creating}>
        <NewProject lite={lite} />
      </div>
      {selected ? (
        <p role="alert" className="my-4">
          No encontré ese proyecto. Podés buscarlo por nombre.
        </p>
      ) : null}
      <div className="mt-6 mb-4 grid gap-2 sm:grid-cols-[1fr_auto]">
        <TextInput
          type="search"
          aria-label="Buscar proyectos"
          placeholder="Buscá una idea, persona o pieza…"
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setMore(30);
          }}
        />
        <SelectField
          aria-label="Filtrar proyectos"
          options={filters}
          value={filter}
          onValueChange={(value) => {
            setFilter(value);
            setMore(30);
          }}
        />
      </div>
      {filter === "unpublished" ? (
        <p className="mb-3 text-sm text-muted-foreground">Piezas aprobadas que todavía no marcaste como publicadas.</p>
      ) : null}
      {!projects.length ? (
        <EmptyState
          title={filter || query ? "No encontré coincidencias" : "Empezá por una idea"}
          icon={<Layers3 />}
          action={
            filter || query ? (
              <Button
                variant="outline"
                onClick={() => {
                  setFilter("");
                  setQuery("");
                }}
              >
                <ArrowLeft />
                Ver todos
              </Button>
            ) : (
              <Button asChild>
                <LocalLink href={address("create", lite)}>
                  <Plus />
                  Crear una pieza
                </LocalLink>
              </Button>
            )
          }
        >
          Cada proyecto reúne el guion, las tomas, las entregas y sus resultados.
        </EmptyState>
      ) : null}
      <ul className="divide-y border-y">
        {projects.slice(0, more).map((item) => (
          <li key={item.id}>
            <LocalLink
              href={address("projects", lite, { project: item.id })}
              className="flex items-center gap-3 py-4 hover:text-primary"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{item.title}</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {[
                    item.plan?.profile,
                    item.next?.reason ?? (item.assets[0] ? stages[item.assets[0].stage] : "Sin material"),
                    item.assets.length === 1 ? "Una pieza" : item.assets.length + " piezas",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <time className="hidden text-xs text-muted-foreground sm:inline" dateTime={item.updatedAt}>
                {dateLabel(item.updatedAt)}
              </time>
              <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
            </LocalLink>
          </li>
        ))}
      </ul>
      {projects.length > more ? (
        <Button variant="outline" className="mt-4" onClick={() => setMore(more + 30)}>
          <Plus />
          Ver más
        </Button>
      ) : null}
    </>
  );
}

function ProjectDetail({ project, data, lite, params }: ScreenProps & { project: Project }) {
  const [history, setHistory] = useState(false);
  const [measurement, setMeasurement] = useState(params.get("measure")?.replace(/^video:/, "") ?? "");
  const cache = useQueryClient();
  const jobId = params.get("job") ?? project.next?.job?.id ?? project.jobs[0]?.id;
  const current = project.jobs.find((job) => job.id === jobId);
  const next = project.next;
  const taken = new Set(project.assets.flatMap(footage));
  const supports = new Set(project.assets.flatMap((asset) => asset.supports ?? []));
  // Only the first two distinct versions are needed to offer each row a sibling in one pass.
  const versions = new Map<string, string[]>();
  for (const asset of project.assets) {
    if (asset.kind !== "video") continue;
    const family = familyOf(asset);
    const pair = versions.get(family);
    if (!pair) versions.set(family, [asset.key]);
    else if (pair.length === 1 && pair[0] !== asset.key) pair.push(asset.key);
  }
  const nextLink = next ? focusHref(next, lite) : "";
  const explicit = next && !next.job && !["approved", "published"].includes(next.asset?.stage ?? "");
  const act = address("create", lite, {
    project: project.id,
    resource: project.assets.find((item) => !taken.has(item.key))?.key,
  });
  const historyRows = project.plan?.history.slice() ?? [];
  historyRows.reverse();
  return (
    <>
      <Button variant="ghost" size="sm" className="mb-4 -ml-2" asChild>
        <LocalLink href={address("projects", lite)}>
          <ArrowLeft />
          Proyectos
        </LocalLink>
      </Button>
      <h1 className="display-title text-4xl leading-tight text-balance sm:text-5xl">{project.title}</h1>
      {project.plan?.goal ? <p className="mt-2 text-lg text-muted-foreground">{project.plan.goal}</p> : null}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {next && explicit ? (
          <Button asChild>
            <LocalLink href={nextLink}>
              <ArrowRight />
              {next.label}
            </LocalLink>
          </Button>
        ) : null}
        <Button asChild variant={explicit || current ? "outline" : "default"}>
          <LocalLink href={act}>
            <Plus />
            Crear acá
          </LocalLink>
        </Button>
        <Button variant="ghost" asChild>
          <LocalLink href={address("lessons", lite, { project: project.id })}>
            <NotebookPen />
            Aprendizajes del proyecto
          </LocalLink>
        </Button>
      </div>
      {current ? <JobPanel key={current.id} id={current.id} /> : null}
      <BriefEditor project={project} data={data} startOpen={!project.assets.length && !project.jobs.length} />
      {project.missing.length ? (
        <p role="status" className="my-3 text-sm">
          Hay {project.missing.length} referencias sin material disponible. Se conservan sus vínculos.
        </p>
      ) : null}
      {project.assets.length ? (
        <section>
          <h2 className="display-title text-2xl">Material y versiones</h2>
          <ul className="mt-3 divide-y border-y">
            {project.assets.map((asset) => {
              const other = versions.get(familyOf(asset))?.find((key) => key !== asset.key);
              return (
                <AssetRow
                  key={asset.key}
                  asset={asset}
                  project={project.id}
                  lite={lite}
                  take={taken.has(asset.key)}
                  support={supports.has(asset.key)}
                  alternate={other?.split(":")[1]}
                  measure={setMeasurement}
                />
              );
            })}
          </ul>
        </section>
      ) : null}
      {project.assets.some((asset) => asset.stage === "approved") ? (
        <p className="mt-2 text-xs text-muted-foreground">
          La marca de publicación es un registro tuyo. Reloop no envía nada a redes.
        </p>
      ) : null}
      {historyRows.length || project.jobs.length ? (
        <Collapsible className="mt-5" open={history} onOpenChange={setHistory} label="Historial del proyecto">
          <ol className="divide-y text-sm">
            {project.jobs.map((job) => (
              <li key={job.id} className="py-3">
                <LocalLink
                  className="font-semibold text-primary"
                  href={address("projects", lite, { project: project.id, job: job.id })}
                >
                  {taskNames[job.kind]} · {jobStateNames[job.state]}
                </LocalLink>
                <p>
                  {job.title} · {dateLabel(job.updatedAt)}
                </p>
              </li>
            ))}
            {historyRows.map((row) => (
              <li className="py-3" key={row.revision}>
                {row.author} · {dateLabel(row.at)} ·{" "}
                {row.fields.map((field) => fieldLabels[field as keyof typeof fieldLabels]).join(" · ")}
              </li>
            ))}
          </ol>
        </Collapsible>
      ) : null}
      {measurement && project.assets.some((asset) => asset.key === "video:" + measurement) ? (
        <OutcomeDialog
          vid={measurement}
          lite={lite}
          close={() => {
            setMeasurement("");
            void cache.invalidateQueries({ queryKey: keys.catalog });
          }}
        />
      ) : null}
    </>
  );
}
