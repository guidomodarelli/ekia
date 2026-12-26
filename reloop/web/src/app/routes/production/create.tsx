/** One box and the videos. Claude decides the format; the person only corrects a wrong shortcut. */
import { describeNextAssistant } from "../../../comun/attentive-status.ts";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { Paperclip, Send, Upload, X } from "lucide-react";
import { useState } from "react";
import { describeChoices, type ComparisonManifest } from "../../../comun/comparison.ts";
import { taskNames, jobLimits } from "../../../comun/production/constants/jobs.ts";
import type { JobKind } from "../../../comun/production/jobs.ts";
import { Button, IconButton } from "../../../ui/button.tsx";
import { FileDropZone } from "../../../ui/file-drop-zone.tsx";
import { ProgressBar } from "../../../ui/feedback.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useAttentiveResponse } from "../../components/claude-attentive-dock.tsx";
import { RAW_VIDEO_ACCEPT, isVideoFile } from "../../lib/raw-videos.ts";
import { comparisonRevisionQuery } from "../compare/compare-queries.ts";
import { HOVER_QUERY, mediaMatches } from "../video/model/media-query.ts";
import { AssetPicker } from "./asset-picker.tsx";
import { newId, type ScreenProps } from "./data.ts";
import { intentOf } from "./intent.ts";
import { address, LocalLink } from "./links.tsx";
import { shortcut } from "./quick-request.tsx";
import { RequestBox, intentLabel } from "./request-box.tsx";
import { footage } from "./project-model.ts";
import { useRequestDraft } from "./draft.ts";
import { useSubmission } from "./use-submission.ts";

const allowedKind = (kind: string | null): kind is JobKind =>
  !!kind && kind !== "results" && Object.hasOwn(taskNames, kind);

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
  const attentive = useAttentiveResponse();

  const [newProject] = useState(() => "project:" + newId());
  const resource = params.get("resource") ?? "";
  const candidates = data.projects.filter((item) => item.assets.some((asset) => asset.key === (resource || locked[0])));
  const projectId = params.get("project") ?? (candidates.length === 1 ? candidates[0]!.id : "");
  const project = data.projects.find((item) => item.id === projectId);
  const { text, setText, clear, unsaved } = useRequestDraft(
    draft ? "#" + draft.id : params.toString(),
    draft?.text ?? "",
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
  const correction = draft?.correction;
  const location = correction?.resource === resource && selected.includes(resource) ? correction.location : "";
  const request = [location, text.trim()].filter(Boolean).join("\n");
  const requestedKind = params.get("kind");
  const linkedKind = allowedKind(requestedKind) ? requestedKind : undefined;
  // The shortcuts guess from the words. The person can overrule them and hand the text to Claude.
  const [forClaude, setForClaude] = useState(false);
  const { estado, detalle } = describeNextAssistant(attentive);
  const hasVideo =
    !!files.length ||
    selected.some(
      (key) => key.startsWith("video:") && (!source?.supports?.includes(key) || source.takes?.includes(key)),
    );
  const intent = intentOf(text, hasVideo);
  const direct = forClaude || !!locked.length || !!linkedKind;
  const captured = params.get("action") === "idea" && !files.length && !selected.length;
  const destination = direct || captured ? "" : shortcut(intent, lite);
  // Ideas only keeps text: with anything attached, the request goes to Claude so the material is not lost.
  const idea = !direct && (captured || (intent.action === "idea" && !files.length && !selected.length));
  const kind = locked.length ? "compare" : (linkedKind ?? (intent.action === "create" ? intent.kind : "freeform"));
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
        : "Enviar pedido";
  function submit() {
    if (submission.pending || attentive?.pendingProvider || !text.trim()) return;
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
        mode: "auto",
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
          blocked={!!attentive?.pendingProvider || (!!issue && !destination)}
          submit={submit}
          // on a phone the keyboard would cover the videos
          autoFocus={mediaMatches(HOVER_QUERY)}
        />
      </div>
      {destination || idea ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <p>{destination ? "Voy a buscarlo en Reloop." : "Queda en Ideas para desarrollarla después."}</p>
          <Button
            variant="link"
            size="sm"
            disabled={submission.pending}
            onClick={() => {
              setForClaude(true);
              submission.reset();
            }}
          >
            <Send />
            Pedírselo a Faro
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          {estado === "vivo" || estado === "trab"
            ? "Faro lo hace en esta compu y te deja el resultado acá."
            : estado === "off"
              ? "Faro está apagado. El pedido queda guardado y empieza cuando lo enciendas."
              : detalle}
          <LocalLink className="mt-1 block w-fit font-medium text-primary" href={address("memory", lite)}>
            Lo que Faro recuerda
          </LocalLink>
        </p>
      )}
      {issue && !destination ? (
        <p role="status" className="mt-2 text-sm">
          {issue}
        </p>
      ) : null}
      {destination ? null : (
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
        </div>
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
