/**
 * «Recursos para compartir», under the lines of a script that promises to send something (it asks to comment a word, or
 * it already has something loaded here): the word they comment and what they receive (both are the script's request,
 * `pedido`, edited in its menus above: shown from there, never repeated), the files to see and download (also from the
 * phone), the message to send with them and the question that follows when they answer, each with its «Copiar». While a
 * video promises something and has no file yet, a warning says the resource has to be made before publishing.
 */
import { Copy, Sparkles } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea, Label } from "../../../ui/fields.tsx";
import { FileDropZone } from "../../../ui/file-drop-zone.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { Spinner } from "../../../ui/feedback.tsx";
import {
  MAX_FOLLOW_UP_QUESTION_LENGTH,
  MAX_RESOURCE_FILES,
  MAX_SHARE_MESSAGE_LENGTH,
} from "../../../server/storage/recording-limits.ts";
import type { ScriptRequest, ShareResources } from "../../api/queries/scripts.ts";
import { ResourceFileRow } from "./resource-file-row.tsx";

/** What the file picker offers: the images and PDFs the server keeps. */
const ACCEPTED_FILES = "image/png,image/jpeg,image/webp,image/gif,application/pdf,.png,.jpg,.jpeg,.webp,.gif,.pdf";

/**
 * The section.
 *
 * @param props the script's id, the request it makes (`pedido`), what it shares, whether Reloop is on, whether a file is
 *   going up, and what to do with each action.
 * @returns the section.
 */
export function ShareResourcesSection({
  scriptId,
  request,
  resources,
  online,
  uploading,
  onMessageChange,
  onQuestionChange,
  onCommitTexts,
  onCopy,
  onPickFiles,
  onRemoveFile,
  onAskClaude,
}: {
  scriptId: string;
  request: ScriptRequest;
  resources: ShareResources;
  online: boolean;
  uploading: boolean;
  onMessageChange: (message: string) => void;
  onQuestionChange: (question: string) => void;
  onCommitTexts: () => void;
  onCopy: (text: string, what: string) => void;
  onPickFiles: (files: File[]) => void;
  onRemoveFile: (fileId: string) => void;
  onAskClaude: () => void;
}) {
  const hasFiles = resources.archivos.length > 0;
  const promised = request.palabra
    ? `«${request.palabra}»${request.que ? ` y manda ${request.que}` : ""}`
    : request.que || "algo";
  return (
    <section aria-labelledby="share-resources-title" className="mt-8">
      <h3 id="share-resources-title" className="text-base font-semibold">
        Recursos para compartir
      </h3>
      {!hasFiles ? (
        <Notice
          tone="warning"
          title="Falta hacer el recurso antes de publicar"
          className="my-3"
          action={
            <Button variant="outline" size="sm" title="Copia el pedido para el chat de Claude" onClick={onAskClaude}>
              <Sparkles />
              Que lo haga Claude
            </Button>
          }
        >
          {request.tipo === "comenta"
            ? `El video promete mandar ${promised} a quien comente, y todavía no hay archivos para mandar.`
            : "Ya cargaste el mensaje, pero todavía no hay archivos para mandar."}
        </Notice>
      ) : null}
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-[15px] sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-muted-foreground">Palabra que comentan</dt>
        <dd className="m-0 font-medium [overflow-wrap:anywhere]">
          {request.palabra || (
            <span className="font-normal text-muted-foreground">Sin elegir: se escribe arriba, en «Pedido»</span>
          )}
        </dd>
        {request.que ? (
          <>
            <dt className="text-muted-foreground">Qué reciben</dt>
            <dd className="m-0 [overflow-wrap:anywhere]">{request.que}</dd>
          </>
        ) : null}
      </dl>
      <div className="mt-4">
        <Label>Archivos</Label>
        {hasFiles ? (
          <ul className="mt-2 mb-0 list-none p-0" aria-label="Archivos para compartir">
            {resources.archivos.map((file) => (
              <ResourceFileRow
                key={file.id}
                scriptId={scriptId}
                file={file}
                disabled={!online}
                onRemove={() => onRemoveFile(file.id)}
              />
            ))}
          </ul>
        ) : null}
        {resources.archivos.length < MAX_RESOURCE_FILES ? (
          <FileDropZone
            accept={ACCEPTED_FILES}
            multiple
            onFiles={onPickFiles}
            className="mt-2 min-h-[72px] py-3"
            title={uploading ? <Spinner aria-label="Subiendo" /> : "Sumar un archivo"}
            hint={uploading ? "Subiendo…" : "Imagen o PDF, hasta 10 MB. Soltalo acá o tocá para elegirlo."}
          />
        ) : (
          <p className="mt-2 text-[13px] text-muted-foreground">
            Ya están los {MAX_RESOURCE_FILES} archivos que entran.
          </p>
        )}
      </div>
      <div className="mt-5 grid gap-x-8 gap-y-5 lg:grid-cols-2">
        <CopyableText
          label="Mensaje para mandar con los archivos"
          copyLabel="Copiar mensaje"
          placeholder="Lo que le escribís a quien comentó, con el recurso."
          value={resources.mensaje}
          maxLength={MAX_SHARE_MESSAGE_LENGTH}
          online={online}
          onChange={onMessageChange}
          onCommit={onCommitTexts}
          onCopy={() => onCopy(resources.mensaje, "el mensaje")}
        />
        <CopyableText
          label="Pregunta que sigue cuando contestan"
          copyLabel="Copiar pregunta"
          placeholder="Lo que le preguntás cuando te responde."
          value={resources.pregunta}
          maxLength={MAX_FOLLOW_UP_QUESTION_LENGTH}
          online={online}
          onChange={onQuestionChange}
          onCommit={onCommitTexts}
          onCopy={() => onCopy(resources.pregunta, "la pregunta")}
        />
      </div>
    </section>
  );
}

/** A text the person writes and copies to paste where they answer: its name, the box and «Copiar». */
function CopyableText({
  label,
  copyLabel,
  placeholder,
  value,
  maxLength,
  online,
  onChange,
  onCommit,
  onCopy,
}: {
  label: string;
  copyLabel: string;
  placeholder: string;
  value: string;
  maxLength: number;
  online: boolean;
  onChange: (text: string) => void;
  onCommit: () => void;
  onCopy: () => void;
}) {
  return (
    <div className="grid content-start gap-2">
      <Label>{label}</Label>
      <AutoGrowTextarea
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={!online}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={onCommit}
      />
      <Button
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={!value.trim()}
        title={value.trim() ? undefined : "Todavía no hay nada para copiar"}
        onClick={onCopy}
      >
        <Copy />
        {copyLabel}
      </Button>
    </div>
  );
}
