/** One action first. The rest of the queue is available without choosing a tool or browsing folders. */
import {
  ArrowRight,
  Camera,
  Check,
  ChevronRight,
  Clock3,
  Film,
  Layers3,
  Mic,
  NotebookPen,
  Plus,
  Reply,
  Video,
} from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { assetLabels } from "../../../comun/production/catalog.ts";
import { jobStateNames } from "../../../comun/production/constants/jobs.ts";
import { address, focusHref, LocalLink } from "./links.tsx";
import { priorities, type Focus } from "./project-model.ts";
import type { ScreenProps } from "./data.ts";

const caption = "text-sm font-semibold text-primary";
const hero = "my-3 max-w-[23ch] display-title text-[clamp(2rem,5vw,3.75rem)] leading-[1.06] text-balance";
const heading = (task: Focus) => task.asset?.title ?? task.job?.title;
function StepIcon({ task }: { task: Focus }) {
  if (task.job) return task.job.state === "waiting" ? <Reply /> : <Clock3 />;
  if (task.asset?.stage === "record") return <Camera />;
  if (task.asset?.stage === "review") return <Film />;
  return <ArrowRight />;
}
function MainTask({ task, lite }: { task: Focus; lite: boolean }) {
  return (
    <div>
      <p className={caption}>
        {task.job ? jobStateNames[task.job.state] : task.asset ? assetLabels[task.asset.kind] : "Pedido"} ·{" "}
        {task.reason}
      </p>
      <h1 className={hero}>{heading(task)}</h1>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Button asChild size="lg">
          <LocalLink href={focusHref(task, lite)}>
            <StepIcon task={task} />
            {task.label}
          </LocalLink>
        </Button>
        {task.job || task.asset?.stage === "approved" ? null : (
          <Button variant="ghost" asChild>
            <LocalLink href={address("projects", lite, { project: task.projectId })}>
              <Layers3 />
              Ver proyecto
            </LocalLink>
          </Button>
        )}
      </div>
    </div>
  );
}
export function Today({ data, lite, params }: ScreenProps) {
  const record = params.get("record");
  const minutes = record ? Number(record) : 0;
  const tasks = priorities(data.projects, record ? { recordMinutes: minutes > 0 ? minutes : Infinity } : {});
  const first = tasks[0];
  const rest = record ? tasks.slice(1) : tasks.slice(1, 6);
  const scripts = data.assets.filter((item) => item.stage === "record").length;
  const pending = data.assets.filter((item) => item.stage === "approved").length;
  return (
    <>
      {record ? (
        <div className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Clock3 className="size-4" aria-hidden="true" />
          {minutes > 0
            ? "Hasta " + minutes + " min · Estimación con preparación y dos lecturas"
            : "Guiones para grabar"}
          <Button variant="link" size="sm" asChild>
            <LocalLink href={address("today", lite)}>
              <ArrowRight />
              Ver todo
            </LocalLink>
          </Button>
        </div>
      ) : null}
      {first ? (
        <MainTask task={first} lite={lite} />
      ) : (
        <div>
          <p className={caption}>{record ? "Para grabar" : data.projects.length ? "Al día" : "Tu primera pieza"}</p>
          <h1 className={hero}>
            {record
              ? "No hay guiones para ese tiempo"
              : data.projects.length
                ? "Ya revisaste lo pendiente"
                : "¿Qué querés crear?"}
          </h1>
          <p className="mb-5 max-w-prose text-muted-foreground">
            {record
              ? "Podés acortar un guion o elegir otro."
              : "Podés traer una grabación, dictar una idea o escribir lo que querés contar."}
          </p>
          <Button size="lg" asChild>
            <LocalLink href={address("create", lite)}>
              <Plus />
              Empezar una pieza
            </LocalLink>
          </Button>
        </div>
      )}
      <div className="mt-8 -ml-3 flex flex-wrap gap-1">
        <Button variant="ghost" asChild>
          <LocalLink href={address("create", lite, { action: "idea" })}>
            <Mic />
            Dictar una idea
          </LocalLink>
        </Button>
        {scripts && !record ? (
          <Button variant="ghost" asChild>
            <LocalLink href={address("today", lite, { record: "all" })}>
              <Video />
              {scripts} para grabar
            </LocalLink>
          </Button>
        ) : null}
        {pending ? (
          <Button variant="ghost" asChild>
            <LocalLink href={address("projects", lite, { filter: "unpublished" })}>
              <Check />
              {pending} para publicar
            </LocalLink>
          </Button>
        ) : null}
        <Button variant="ghost" asChild>
          <LocalLink href={address("lessons", lite)}>
            <NotebookPen />
            Qué aprendimos
          </LocalLink>
        </Button>
      </div>
      {rest.length ? (
        <section aria-label="Lo que sigue" className="mt-9">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="display-title text-2xl">Lo que sigue</h2>
            <Button variant="link" asChild>
              <LocalLink href={address("projects", lite)}>
                Ver proyectos
                <ArrowRight />
              </LocalLink>
            </Button>
          </div>
          <ul className="border-y divide-y">
            {rest.map((task) => (
              <li key={task.asset?.key ?? task.job?.id}>
                <LocalLink
                  className="group flex items-center gap-3 py-4 hover:text-primary"
                  href={focusHref(task, lite)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{heading(task)}</span>
                    <span className="block text-sm text-muted-foreground">{task.reason}</span>
                  </span>
                  <span className="hidden text-sm font-semibold sm:inline">{task.label}</span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </LocalLink>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
