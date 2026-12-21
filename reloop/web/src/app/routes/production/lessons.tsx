/** Review source evidence, decide where a preference applies, and choose a measurable next change. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Bookmark, MessageSquare } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { SelectField } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { videoMetaQuery } from "../../api/queries/video.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { OutcomeDialog } from "../../components/outcomes/outcome-dialog.tsx";
import { recordingTakesQuery } from "../recording/recording-queries.ts";
import { keys, type ScreenProps } from "./data.ts";
import { choiceTitle } from "./project-model.ts";
import { Preferences, type Suggestion } from "./preferences.tsx";
import { ExperimentView } from "./experiments-view.tsx";
import { address, LocalLink } from "./links.tsx";

const secondsLabel = (seconds: number) => seconds.toLocaleString("es-AR", { maximumFractionDigits: 3 }) + " s";
function Evidence({
  script,
  block,
  video,
  comment,
  select,
}: {
  script: string;
  block: string;
  video: string;
  comment: string;
  select: (value: Suggestion) => void;
}) {
  const api = useApi();
  const takes = useQuery(recordingTakesQuery(api, script));
  const meta = useQuery({ ...videoMetaQuery(api, video), enabled: !!video });
  const failed = script ? takes : meta;
  if (failed.isError)
    return (
      <ApiErrorNotice
        title="No pude leer el material de origen."
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  if (failed.isPending) return <p role="status">Leyendo la pieza…</p>;
  const suggestions: Suggestion[] = [];
  for (const row of takes.data?.suggestions ?? []) {
    if (!block || block === row.blockId)
      suggestions.push({
        text: "Usar «" + row.spoken + "» en lugar de «" + row.scripted + "».",
        source: row.count + " tomas · " + secondsLabel(row.start) + " · " + row.blockId,
        location: "Bloque " + row.blockId + " · Toma " + row.videoId + " · " + secondsLabel(row.start),
        resource: "script:" + script,
      });
  }
  for (const entry of meta.data?.comments ?? []) {
    if (entry.text?.trim() && (!comment || comment === entry.id)) {
      const at =
        entry.out != null && entry.out > entry.t
          ? "De " + secondsLabel(entry.t) + " a " + secondsLabel(entry.out)
          : "En " + secondsLabel(entry.t);
      const location = at + " · " + (meta.data?.title || video);
      suggestions.push({
        text: entry.text,
        resource: "video:" + video,
        source: location,
        key: entry.id,
        location,
      });
    }
  }
  return (
    <section className="my-6">
      <h2 className="display-title text-2xl">{video ? "Devoluciones" : "Cómo lo dijiste al grabar"}</h2>
      {!suggestions.length ? (
        <p className="mt-2 text-muted-foreground">
          {video ? "No encontré comentarios con texto." : "Todavía no hay cambios de lenguaje repetidos para sugerir."}
        </p>
      ) : null}
      <ul className="mt-2 divide-y">
        {suggestions.map((item) => (
          <li className="space-y-2 py-3" key={item.key ?? item.source}>
            <p className="text-sm text-muted-foreground">{item.source}</p>
            <p>{item.text}</p>
            <Button variant="outline" size="sm" onClick={() => select(item)}>
              <Bookmark />
              Elegir cómo aplicarlo
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Lessons(props: ScreenProps) {
  const { data, lite, params } = props;
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [id, setId] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const video = params.get("video") ?? "",
    script = params.get("script") ?? "";
  const key = video ? "video:" + video : script ? "script:" + script : "";
  const candidates = key
    ? data.projects.filter((item) => item.assets.some((asset) => asset.key === key))
    : data.projects;
  const project =
    candidates.find((item) => item.id === params.get("project")) ??
    (key && candidates.length === 1 ? candidates[0] : undefined);
  const assets = project?.assets ?? data.assets;
  const chooseProject = (value: string) => {
    const query = new URLSearchParams(key ? params : undefined);
    if (value) query.set("project", value);
    else query.delete("project");
    void navigate({ href: address("lessons", lite, Object.fromEntries(query)) });
  };
  return (
    <>
      {project ? (
        <Button variant="ghost" size="sm" asChild className="mb-4 -ml-2">
          <LocalLink href={address("projects", lite, { project: project.id })}>
            <ArrowLeft />
            Ver proyecto
          </LocalLink>
        </Button>
      ) : null}
      <h1 className="display-title text-4xl sm:text-5xl">Aprendizajes</h1>
      <label className="mt-6 grid max-w-xl gap-1 text-sm font-medium">
        Proyecto
        <SelectField
          value={project?.id ?? ""}
          options={[
            { value: "", label: key ? "Elegí el proyecto" : "Todos los proyectos" },
            ...candidates.map((item) => ({ value: item.id, label: choiceTitle(item.title) })),
          ]}
          onValueChange={chooseProject}
        />
      </label>
      {key && !project ? (
        <p role="status" className="mt-4">
          {candidates.length
            ? "Elegí en qué proyecto querés aplicar esta corrección."
            : "La pieza ya no está disponible. Volvé a buscarla en Proyectos."}
        </p>
      ) : null}
      {!key || project ? (
        <>
          {(script || video) && project ? (
            <Evidence
              script={script}
              block={params.get("block") ?? ""}
              video={video}
              comment={params.get("comment") ?? ""}
              select={setSuggestion}
            />
          ) : null}
          {project && !video && !script ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {assets
                .filter((asset) => asset.comments || asset.recording?.videoIds.length)
                .map((asset) => (
                  <Button key={asset.key} variant="ghost" className="h-auto max-w-full whitespace-normal" asChild>
                    <LocalLink
                      href={address("lessons", lite, { project: project.id, [asset.kind]: asset.key.split(":")[1] })}
                    >
                      <MessageSquare />
                      {asset.title}
                    </LocalLink>
                  </Button>
                ))}
            </div>
          ) : null}
          {suggestion || project ? (
            <Preferences project={project} props={props} suggestion={suggestion} change={setSuggestion} />
          ) : null}
          <ExperimentView assets={assets} projects={data.projects} project={project} lite={lite} measure={setId} />
          {!project ? (
            <Preferences project={project} props={props} suggestion={suggestion} change={setSuggestion} />
          ) : null}
        </>
      ) : null}
      {id ? (
        <OutcomeDialog
          vid={id}
          lite={lite}
          close={() => {
            setId("");
            void cache.invalidateQueries({ queryKey: keys.catalog });
          }}
        />
      ) : null}
    </>
  );
}
