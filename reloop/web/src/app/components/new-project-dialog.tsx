/**
 * Creating a Contenido a escala project and loading its raw videos, in one dialog: from the library («Nuevo proyecto»,
 * «Llevar a Contenido a escala» of a folder), from Guiones («Editar a escala», with the script) or from Contenido a
 * escala (the «+» of each group; «Cargar el crudo» of a project that waits for it). Opened with
 * `useProjectDialogs().openProject` (components/project-dialogs.tsx).
 *
 * The project is created (`POST /api/scale`), each raw video goes up to its «Crudos» folder with the recorder's upload
 * (`lib/video-upload.ts`), and the project is told what arrived (`PATCH /api/scale/<id>`: the videos, or where the
 * raw video is on the computer when it is too heavy to upload). A failure keeps the dialog open with what failed.
 */
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import { cn } from "cn";
import { useApi } from "../api/api-context.tsx";
import type { NewProjectSent, ProjectChangeSent } from "../../server/routes/scale.ts";
import { createUploadJob, titleOfFile, uploadRecording } from "../lib/video-upload.ts";
import { fileSizeText } from "../lib/file-size.ts";
import { RAW_VIDEO_ACCEPT, isVideoFile, probeVideo, videoTypeOf } from "../lib/raw-videos.ts";
import { PROJECT_GROUPS, type ProjectGroupId } from "../routes/scale/scale-model.ts";
import { MAX_RAW_VIDEO_PATH_LENGTH, RAW_VIDEO_PATH_FIELD, tooLong } from "../../comun/length-limits.ts";
import { reasonForPerson } from "./api-error-notice.tsx";
import { Button, IconButton } from "../../ui/button.tsx";
import { Dialog } from "../../ui/dialog.tsx";
import { ProgressBar } from "../../ui/feedback.tsx";
import { TextInput } from "../../ui/fields.tsx";
import { FileDropZone } from "../../ui/file-drop-zone.tsx";
import { SegmentedControl } from "../../ui/tabs.tsx";

/** Where a new project comes from (the server keeps it in its request). */
export type ProjectOrigin = "escala" | "carpeta" | "biblioteca" | "guiones";

/** A script taken to Contenido a escala: its lines (hook, body and final question) and its extra hooks, plain text. */
export interface ProjectScript {
  id: string;
  title: string;
  lines: string[];
  hooks: string[];
}

/** What the dialog does: create a project (empty, from a folder or a script) or load raw videos into one. */
export interface OpenProjectOptions {
  origin?: ProjectOrigin;
  group?: ProjectGroupId;
  /** A library folder whose videos become the raw footage (its name is the project's). */
  folder?: { id: string; name: string };
  name?: string;
  /** The script the project comes from (Guiones). */
  script?: ProjectScript;
  /** Load raw videos into this existing project instead of creating one. */
  projectId?: string;
  /** That project's «Crudos» folder, when the page already knows it. */
  rawFolderId?: string | null;
}

/** What came out: the project and the raw videos that went up. */
export interface ProjectLoaded {
  id: string;
  vids: string[];
}

/** How many lines of the script the dialog shows. */
const SCRIPT_PREVIEW_LINES = 3;

/** A dropped raw video and how its upload goes. */
interface RawFile {
  key: string;
  file: File;
  /** 0 to 100 while it goes up. */
  progress: number;
  uploading: boolean;
  failed: boolean;
}

const fileKey = (file: File) => `${file.name}:${file.size}`;

/** A raw video that did not go up: its message already says which one, for the person. */
class RawVideoUploadError extends Error {
  override name = "RawVideoUploadError";
}

/** The titles and texts of each way in. */
function dialogTexts(options: OpenProjectOptions): { title: string; text: string } {
  if (options.projectId)
    return {
      title: "Cargá el crudo",
      text: "Soltá acá el video que grabaste. Si lo grabaste en varias partes, soltalas todas juntas.",
    };
  if (options.script)
    return {
      title: "Llevá tu guion a Contenido a escala",
      text: "Cargá el video que grabaste con este guion (o los videos, si lo grabaste en varias partes). Claude lo corta en piezas: cada gancho con el cuerpo y el cierre.",
    };
  if (options.folder)
    return {
      title: "Llevar esta carpeta a Contenido a escala",
      text: "Los videos de esa carpeta pasan a ser los crudos del proyecto. Después elegís cómo los trabaja Claude.",
    };
  return {
    title: "Nuevo proyecto",
    text: "Un proyecto es un crudo (o varios) del que salen muchos videos: un video por gancho, y todas las variantes que armes.",
  };
}

/** While the person leaves the tab with an upload going: the browser asks first. */
function warnBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = "";
}

/**
 * The dialog, open while it is rendered.
 *
 * @param props what it does, and what to do when it finished (`null` when the person cancelled).
 * @returns the dialog.
 */
export function NewProjectDialog({
  options,
  onDone,
}: {
  options: OpenProjectOptions;
  onDone: (loaded: ProjectLoaded | null) => void;
}) {
  const api = useApi();
  const formId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const pathRef = useRef<HTMLInputElement>(null);
  const rawOnly = !!options.projectId;
  const fromFolder = !!options.folder;
  const initialName = options.name ?? options.folder?.name ?? options.script?.title ?? "";
  const [name, setName] = useState(initialName);
  const [group, setGroup] = useState<ProjectGroupId>(
    PROJECT_GROUPS.find((candidate) => candidate.id === options.group)?.id ?? PROJECT_GROUPS[0].id,
  );
  const [files, setFiles] = useState<RawFile[]>([]);
  const [pathShown, setPathShown] = useState(false);
  const [path, setPath] = useState("");
  const [problem, setProblem] = useState("");
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const busy = busyLabel !== null;
  const uploading = files.some((raw) => raw.uploading);
  const { title, text } = dialogTexts(options);

  useEffect(() => {
    if (!uploading) return;
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [uploading]);
  useEffect(() => {
    if (pathShown) pathRef.current?.focus();
  }, [pathShown]);

  const trimmedPath = path.trim();
  const hasName = rawOnly || !!name.trim();
  const ready = hasName && !(rawOnly && !files.length && !trimmedPath);
  const okLabel = fromFolder
    ? "Crear proyecto"
    : files.length > 1
      ? `Subir ${files.length} videos y seguir`
      : files.length
        ? "Subir y seguir"
        : trimmedPath
          ? "Seguir"
          : rawOnly
            ? "Subir y seguir"
            : "Crear sin crudo por ahora";
  const totalBytes = files.reduce((sum, raw) => sum + raw.file.size, 0);

  const addFiles = (dropped: readonly File[]) => {
    const refused = dropped.find((file) => !isVideoFile(file));
    if (refused) setProblem(`"${refused.name}" no es un video`);
    setFiles((current) => {
      const next = [...current];
      for (const file of dropped)
        if (isVideoFile(file) && !next.some((raw) => raw.key === fileKey(file)))
          next.push({ key: fileKey(file), file, progress: 0, uploading: false, failed: false });
      return next;
    });
  };
  const updateFile = (key: string, change: Partial<RawFile>) =>
    setFiles((current) => current.map((raw) => (raw.key === key ? { ...raw, ...change } : raw)));
  const dropAnywhere = (event: DragEvent) => {
    // the zone took it already (it calls preventDefault); anywhere else in the dialog it also counts
    if (event.defaultPrevented) return;
    event.preventDefault();
    addFiles([...event.dataTransfer.files]);
  };

  /** Uploads one raw video to the project's «Crudos» folder. */
  const uploadOne = async (raw: RawFile, rawFolderId: string | null): Promise<string> => {
    const probe = await probeVideo(raw.file);
    const type = videoTypeOf(raw.file);
    const job = createUploadJob({
      title: titleOfFile(raw.file.name.replace(/\.[^.]+$/, "")),
      folder: rawFolderId,
      ...probe,
      withCamera: false,
      // the type it goes up with, also for a file the browser gave none
      video: raw.file.type ? raw.file : raw.file.slice(0, raw.file.size, type),
      audio: null,
    });
    updateFile(raw.key, { uploading: true, failed: false });
    try {
      const vid = await uploadRecording(api, job, {
        local: true,
        onProgress: (percent) => updateFile(raw.key, { progress: percent }),
      });
      updateFile(raw.key, { uploading: false });
      return vid;
    } catch (uploadError) {
      updateFile(raw.key, { uploading: false, failed: true });
      throw new RawVideoUploadError(`No se pudo subir "${raw.file.name}": ${reasonForPerson(uploadError)}`, {
        cause: uploadError,
      });
    }
  };

  const submit = async () => {
    if (!ready || busy) return;
    const sentPath = trimmedPath;
    // said here: Reloop gets the path after the videos went up
    const pathProblem = tooLong(sentPath, MAX_RAW_VIDEO_PATH_LENGTH, RAW_VIDEO_PATH_FIELD);
    setProblem(pathProblem ?? "");
    if (pathProblem) return;
    const pending = files;
    let projectId = options.projectId ?? "";
    try {
      let rawFolderId = options.rawFolderId ?? null;
      if (!projectId) {
        setBusyLabel("Creando el proyecto…");
        const created: NewProjectSent = {
          nombre: name.trim(),
          grupo: group,
          desde: options.origin ?? (options.script ? "guiones" : fromFolder ? "carpeta" : "escala"),
          ...(options.folder ? { carpeta: options.folder.id } : {}),
          ...(options.script
            ? {
                guion: {
                  id: options.script.id,
                  titulo: options.script.title,
                  lineas: options.script.lines,
                  ganchos: options.script.hooks,
                },
              }
            : {}),
          ...(sentPath ? { ruta: sentPath } : {}),
          subiendo: pending.length > 0,
        };
        const answer = await api.call(api.rpc.api.scale.$post({ json: created }));
        projectId = answer.id;
        rawFolderId = ("crudosCarpeta" in answer ? answer.crudosCarpeta : null) || answer.carpeta;
      } else if (!rawFolderId && pending.length) {
        const board = await api.call(api.rpc.api.scale[":board"].$get({ param: { board: projectId } }));
        rawFolderId = board.crudosCarpeta || board.carpeta || null;
      }
      const vids: string[] = [];
      for (const [index, raw] of pending.entries()) {
        setBusyLabel(`Subiendo ${index + 1} de ${pending.length}… no cierres esta pestaña`);
        vids.push(await uploadOne(raw, rawFolderId));
      }
      if (options.projectId || pending.length || sentPath) {
        const change: ProjectChangeSent = {
          ...(vids.length ? { crudos: vids } : {}),
          ...(sentPath ? { ruta: sentPath } : {}),
          subido: true,
        };
        await api.call(api.rpc.api.scale[":board"].$patch({ param: { board: projectId }, json: change }));
      }
      onDone({ id: projectId, vids });
    } catch (submitError) {
      console.error(
        `NewProjectDialog:submit failed`,
        { projectId: projectId || null, origin: options.origin ?? null, files: pending.length },
        submitError,
      );
      setProblem(submitError instanceof RawVideoUploadError ? submitError.message : reasonForPerson(submitError));
      setBusyLabel(null);
    }
  };

  const scriptLines = options.script?.lines ?? [];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onDone(null);
      }}
      eyebrow="Contenido a escala"
      title={title}
      titleClassName="display-title text-[clamp(28px,7vw,34px)] leading-[1.05]"
      description={text}
      className="sm:max-w-[35rem]"
      hideCloseButton
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (nameRef.current && !initialName ? nameRef.current : okRef.current)?.focus();
      }}
      footer={
        <>
          {files.length ? (
            <span className="text-[12.5px] text-muted-foreground sm:mr-auto sm:self-center">
              {`${files.length} video${files.length > 1 ? "s" : ""} · ${fileSizeText(totalBytes)}`}
            </span>
          ) : null}
          <Button variant="outline" disabled={busy} onClick={() => onDone(null)}>
            Cancelar
          </Button>
          <Button ref={okRef} variant="default" type="submit" form={formId} disabled={!ready || busy}>
            {busyLabel ?? okLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-5"
        onDragOver={(event) => event.preventDefault()}
        onDrop={dropAnywhere}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {scriptLines.length ? (
          <div className="max-h-[120px] overflow-auto border-l-[3px] border-warning py-0.5 pl-3.5 text-[13.5px] leading-normal text-muted-foreground">
            <b className="text-warning-foreground">{options.script?.title || "Tu guion"}</b>
            {scriptLines.slice(0, SCRIPT_PREVIEW_LINES).map((line, index) => (
              // the lines are the script's, in order: the index is the line
              // oxlint-disable-next-line react/no-array-index-key
              <span key={index} className="block">
                {line}
              </span>
            ))}
            {scriptLines.length > SCRIPT_PREVIEW_LINES ? <span className="block">…</span> : null}
          </div>
        ) : null}
        {rawOnly ? null : (
          <>
            <Field label="Nombre del proyecto">
              <TextInput
                ref={nameRef}
                value={name}
                placeholder="Ej: Anuncios del viernes"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore=""
                className="w-full"
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </Field>
            {PROJECT_GROUPS.length > 1 ? (
              <div className="grid justify-items-start gap-1.5">
                <span className="text-[13px] font-medium text-muted-foreground">Dónde va</span>
                <SegmentedControl
                  label="Dónde va"
                  options={PROJECT_GROUPS.map((option) => ({ value: option.id, label: option.name }))}
                  value={group}
                  onValueChange={setGroup}
                />
              </div>
            ) : null}
          </>
        )}
        {fromFolder ? null : (
          <div className="grid gap-3">
            <FileDropZone
              accept={RAW_VIDEO_ACCEPT}
              multiple
              onFiles={addFiles}
              title="Arrastrá acá el video que grabaste"
              hint="o tocá para elegirlo · si son varios, soltalos todos"
            />
            {files.length ? (
              <ul className="m-0 grid list-none divide-y divide-border p-0" aria-label="Los videos que cargaste">
                {files.map((raw) => (
                  <li key={raw.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2.5 gap-y-1 py-2">
                    <span className="truncate text-[13.5px] font-medium" title={raw.file.name}>
                      {raw.file.name}
                    </span>
                    <span className="text-xs text-muted-foreground">{fileSizeText(raw.file.size)}</span>
                    {busy ? (
                      <span aria-hidden="true" className="size-7" />
                    ) : (
                      <IconButton
                        label={`Sacar ${raw.file.name}`}
                        icon={<XIcon aria-hidden="true" className="size-4" />}
                        noTooltip
                        size="icon-sm"
                        onClick={() => setFiles((current) => current.filter((other) => other.key !== raw.key))}
                      />
                    )}
                    <span
                      className={cn("col-span-full text-xs", raw.failed ? "text-destructive" : "text-muted-foreground")}
                    >
                      {raw.failed ? "No se pudo subir" : "No lo encontré en tu compu: se sube a Reloop"}
                    </span>
                    {raw.uploading || raw.progress > 0 ? (
                      <ProgressBar
                        value={raw.progress}
                        label={`Subiendo ${raw.file.name}`}
                        className="col-span-full [&>[data-slot=progress-indicator]]:bg-success"
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {files.length && !pathShown ? (
              <Button variant="link" size="sm" className="justify-self-start px-0" onClick={() => setPathShown(true)}>
                ¿Pesa mucho? Pegá dónde está en tu compu
              </Button>
            ) : null}
            {pathShown ? (
              <Field label="Dónde está el crudo en tu compu">
                <TextInput
                  ref={pathRef}
                  value={path}
                  placeholder="Ej: /Users/vos/Movies/Guion del viernes"
                  autoComplete="off"
                  className="w-full"
                  onChange={(event) => setPath(event.currentTarget.value)}
                />
              </Field>
            ) : null}
          </div>
        )}
        {problem ? (
          <p role="alert" className="m-0 text-[13.5px] text-destructive">
            {problem}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

/** A field with its visible name above (the label names the control inside). */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
