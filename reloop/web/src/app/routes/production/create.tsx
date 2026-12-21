/** Capture a request, suggest a format and carry the current resources into the production queue. */
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { Check, Paperclip, Upload, X } from "lucide-react";
import { useState } from "react";
import { describeChoices, type ComparisonManifest } from "../../../comun/comparison.ts";
import { taskNames, jobLimits } from "../../../comun/production/constants/jobs.ts";
import type { JobKind } from "../../../comun/production/jobs.ts";
import { IconButton } from "../../../ui/button.tsx";
import { SelectField } from "../../../ui/fields.tsx";
import { FileDropZone } from "../../../ui/file-drop-zone.tsx";
import { ProgressBar } from "../../../ui/feedback.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { RAW_VIDEO_ACCEPT, isVideoFile } from "../../lib/raw-videos.ts";
import { comparisonRevisionQuery } from "../compare/compare-queries.ts";
import { AssetPicker } from "./asset-picker.tsx";
import { newId, type ScreenProps } from "./data.ts";
import { intentOf } from "./intent.ts";
import { address, LocalLink } from "./links.tsx";
import { shortcut } from "./quick-request.tsx";
import { RequestBox, intentLabel } from "./request-box.tsx";
import { choiceTitle, footage } from "./project-model.ts";
import { useRequestDraft } from "./draft.ts";
import { useSubmission } from "./use-submission.ts";

const formats = Object.entries(taskNames).map(([value, label]) => ({ value, label }));
const allowedKind = (kind: string | null): kind is JobKind => !!kind && Object.hasOwn(taskNames, kind);

export default function Create(props: ScreenProps) {
  const { params } = props;
  const base = params.get("comparison") ?? "",
    alternative = params.get("alternative") ?? "";
  const revision = Number(params.get("revision"));
  const comparison = useQuery({
    ...comparisonRevisionQuery(useApi(), base, alternative, revision),
    enabled: !!base && !!alternative && Number.isSafeInteger(revision) && revision > 0,
  });
  if (base && (!alternative || !Number.isSafeInteger(revision) || revision <= 0))
    return <p role="alert">Faltan datos de la comparación. Volvé a abrirla desde el video.</p>;
  if (base && comparison.isError)
    return (
      <ApiErrorNotice
        title="No pude abrir las decisiones guardadas."
        error={comparison.error}
        onRetry={() => void comparison.refetch()}
      />
    );
  if (base && !comparison.data) return <p role="status">Leyendo las dos versiones…</p>;
  return (
    <Editor
      {...props}
      comparison={comparison.data?.manifest}
      locked={base ? ["video:" + base, "video:" + alternative] : []}
    />
  );
}

function Editor({
  data,
  lite,
  params,
  comparison,
  locked,
}: ScreenProps & { comparison: ComparisonManifest | undefined; locked: string[] }) {
  const navigate = useNavigate();
  const draft = useLocation({ select: (location) => location.state.productionDraft });
  const history = useLocation({
    select: (location) =>
      location.state as { productionText?: string; correction?: { resource: string; location: string } },
  });
  const attentive = useAttentiveResponse();

  const [newProject] = useState(() => "project:" + newId());
  const resource = params.get("resource") ?? "";
  const candidates = data.projects.filter((item) => item.assets.some((asset) => asset.key === (resource || locked[0])));
  const initial = params.get("project") ?? (candidates.length === 1 ? candidates[0]!.id : "");
  const [projectId, setProjectId] = useState(initial);
  const project = data.projects.find((item) => item.id === projectId);
  const { text, setText, clear, unsaved } = useRequestDraft(
    draft ? "#" + draft.id : params.toString(),
    draft?.text ?? history.productionText ?? "",
    comparison
      ? "Armá una versión nueva con los tramos elegidos. Conservá el resto de A."
      : resource.startsWith("script:") && params.get("kind") === "edit"
        ? "Editá estas tomas siguiendo el guion y sus indicaciones de apoyo."
        : "",
  );
  const [files, setFiles] = useState<File[]>([]);
  const submission = useSubmission(lite, clear, unsaved || files.length > 0);
  const [fileIssue, setFileIssue] = useState("");
  const attached = params.get("attach")?.split(",").filter(Boolean) ?? [];
  const source = data.assets.find((asset) => asset.key === resource);
  const takeIds = source ? footage(source) : [];
  const refs = [...new Set([...locked, ...attached, ...(resource ? [resource] : []), ...takeIds])];
  const [selected, setSelected] = useState(refs);
  // Keep the range outside the editable body, and drop it if its source is removed.
  const correction = history.correction;
  const location = correction?.resource === resource && selected.includes(resource) ? correction.location : "";
  const request = [location, text.trim()].filter(Boolean).join("\n");
  const [chosen, setChosen] = useState(params.get("action") === "idea" ? "idea" : (params.get("kind") ?? ""));
  const [preferredMode, setMode] = useState<"auto" | "manual" | null>(null);
  const automatic =
    !!attentive?.enabled && attentive.claude === "ready" && !!(attentive.listening || attentive.working);
  const mode = preferredMode ?? (automatic ? "auto" : "manual");
  const hasVideo =
    !!files.length ||
    selected.some(
      (key) => key.startsWith("video:") && (!source?.supports?.includes(key) || source.takes?.includes(key)),
    );
  const intent = intentOf(text, hasVideo);
  const destination = chosen || locked.length ? "" : shortcut(intent, lite);
  const idea = chosen === "idea" || (!chosen && intent.action === "idea" && !hasVideo);
  const kind = locked.length
    ? "compare"
    : allowedKind(chosen)
      ? chosen
      : intent.action === "create"
        ? intent.kind
        : hasVideo
          ? "edit"
          : "script";
  const missing = !idea && !destination && (kind === "edit" || kind === "variants") && !hasVideo;
  const unavailable = selected.some((key) => !data.assets.some((asset) => asset.key === key));
  const issue = missing
    ? "Elegí o subí un video para preparar la edición."
    : unavailable
      ? "Una pieza ya no está disponible. Desvinculala o volvé a buscarla."
      : request.length > jobLimits.request
        ? "Acortá el pedido a " + jobLimits.request + " caracteres."
        : "";
  const send = destination
    ? intentLabel(intent)
    : idea
      ? "Guardar idea"
      : submission.error
        ? "Reintentar"
        : mode === "auto"
          ? "Enviar pedido"
          : "Preparar pedido";
  function submit() {
    if (submission.pending || !text.trim()) return;
    if (destination) {
      clear();
      void navigate({ href: destination });
      return;
    }
    if (issue) return;
    if (idea) {
      submission.send({ type: "idea", request: text.trim() });
      return;
    }
    submission.send({
      type: "job",
      request: {
        request,
        kind,
        mode,
        projectId: project?.id ?? newProject,
        resources: selected,
        ...(comparison ? { comparisonRevision: comparison.revision } : {}),
      },
      files,
    });
  }
  function addFiles(incoming: File[]) {
    if (submission.pending) return;
    const valid = incoming.filter((file) => isVideoFile(file) && file.size > 0);
    setFileIssue(valid.length !== incoming.length ? "Solo se agregaron los videos que contienen datos." : "");
    if (valid.length) {
      setFiles([
        ...files,
        ...valid.filter(
          (file) =>
            !files.some(
              (item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified,
            ),
        ),
      ]);
      if (!text.trim()) setText(valid.length === 1 ? "Editá este video." : "Armá una edición con estas tomas.");
      if (chosen === "idea") setChosen("edit");
      submission.reset();
    }
  }
  return (
    <div className="max-w-3xl">
      <h1 className="display-title text-4xl sm:text-5xl">
        {locked.length ? "Combiná las versiones" : "¿Qué querés hacer?"}
      </h1>
      {project ? (
        <p className="mt-3 text-sm">
          En{" "}
          <LocalLink className="font-semibold text-primary" href={address("projects", lite, { project: project.id })}>
            {project.title}
          </LocalLink>
          {project.plan?.goal ? " · " + project.plan.goal : ""}
        </p>
      ) : null}
      {location ? <p className="mt-3 text-sm text-muted-foreground">{location}</p> : null}
      {comparison ? (
        <section aria-label="Decisiones guardadas" className="mt-4 space-y-2 text-sm">
          <h2 className="font-semibold">Revisión {comparison.revision} · Cambios sobre A</h2>
          <ul className="max-h-[25svh] divide-y overflow-y-auto">
            {comparison.segments.map((segment) => (
              <li key={segment.start} className="py-1.5">
                {segment.start}–{segment.end} s · {describeChoices(segment.choices).join(", ")}
              </li>
            ))}
          </ul>
          {comparison.mode === "layers" ? (
            <p className="text-muted-foreground">
              Para separar textos, gráficos o encuadres hace falta el proyecto editable.
            </p>
          ) : null}
        </section>
      ) : null}
      <div className="mt-6">
        <RequestBox
          value={text}
          onChange={(value) => {
            setText(value);
            submission.reset();
          }}
          send={send}
          pending={submission.pending}
          blocked={!!issue && !destination}
          submit={submit}
        />
      </div>
      {destination ? (
        <p className="mt-3 text-sm text-muted-foreground">Voy a buscarlo en Reloop.</p>
      ) : (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">
              {chosen ? "Qué vamos a hacer" : "Sugerencia"}
              <SelectField
                aria-label="Tipo de pedido"
                value={idea ? "idea" : kind}
                options={[
                  { value: "idea", label: "Guardar una idea", disabled: !!files.length || !!selected.length },
                  ...formats.filter((option) => option.value !== "compare" || !!locked.length),
                ]}
                disabled={!!locked.length || submission.pending}
                onValueChange={(value) => {
                  setChosen(value);
                  submission.reset();
                }}
              />
            </label>
            {!idea ? (
              <label className="grid gap-2 text-sm font-medium">
                Proyecto
                <SelectField
                  aria-label="Proyecto"
                  value={project?.id ?? ""}
                  disabled={submission.pending}
                  options={[
                    { value: "", label: "Uno nuevo" },
                    ...data.projects.map((item) => ({ value: item.id, label: choiceTitle(item.title) })),
                  ]}
                  onValueChange={(value) => {
                    setProjectId(value);
                    submission.reset();
                  }}
                />
              </label>
            ) : null}
          </div>
          {issue ? (
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              {issue}
            </p>
          ) : null}
          {!idea ? (
            <div className="mt-6 space-y-4">
              {!locked.length ? (
                <FileDropZone
                  accept={RAW_VIDEO_ACCEPT}
                  multiple
                  onFiles={addFiles}
                  className="min-h-22"
                  title={
                    <span className="flex items-center gap-2 font-semibold text-foreground">
                      <Upload className="size-4" aria-hidden="true" />
                      Elegí o arrastrá tus videos
                    </span>
                  }
                  hint="Se guardan en la biblioteca local al enviar."
                />
              ) : null}
              {fileIssue ? <p role="alert">{fileIssue}</p> : null}
              {files.map((file, index) => (
                <div key={file.name + index} className="flex items-center gap-2 text-sm">
                  <Paperclip className="size-4" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{file.name}</span>
                  <IconButton
                    label={"Quitar " + file.name}
                    icon={<X />}
                    disabled={submission.pending}
                    onClick={() => setFiles(files.filter((item) => item !== file))}
                  />
                </div>
              ))}
              <AssetPicker
                assets={data.assets}
                selected={selected}
                locked={locked}
                disabled={submission.pending}
                onChange={(items) => {
                  setSelected(items);
                  submission.reset();
                }}
              />
              <label className="grid gap-2 text-sm font-medium">
                Cómo seguir
                <SelectField
                  value={mode}
                  options={[
                    { value: "manual", label: "Pasarlo a Codex u otro asistente" },
                    { value: "auto", label: "Claude atento en esta compu", disabled: !automatic },
                  ]}
                  disabled={submission.pending}
                  onValueChange={(value) => setMode(value === "auto" ? "auto" : "manual")}
                />
              </label>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {mode === "manual"
                  ? "Queda guardado para que lo copies y lo continúes con tu asistente."
                  : "El trabajo empieza en esta compu y vuelve a Reloop para tu revisión."}
              </p>
            </div>
          ) : null}
        </>
      )}
      {submission.progress ? (
        <div className="mt-3" role="status">
          {submission.progress.message}
          <ProgressBar label="Subiendo videos" value={submission.progress.value} />
        </div>
      ) : null}
      {submission.error ? (
        <ApiErrorNotice
          title="No pude confirmar el pedido. Conservé tu texto y las subidas."
          error={submission.error}
          onRetry={submit}
        />
      ) : null}
    </div>
  );
}
