/**
 * Checklist, files, recording order and the questions a first-time viewer might ask.
 * @module recording-preparation
 */
import { Eye, FileText, Link2, PencilLine, X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Checkbox, Label } from "../../../ui/fields.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { scriptFileUrl } from "../../api/queries/scripts.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { formatFileSize } from "../preproduction/recording-model.ts";
import { plainTextOf } from "../preproduction/script-text.ts";
import type { RecordingSession } from "./recording-queries.ts";
import type { RecordingControls } from "./use-recording.ts";
import { RecordingVideoPicker, UnlinkVideo, useRecordingLibrary } from "./recording-videos.tsx";

const findingLabels = {
  term: "Palabra para explicar",
  reference: "Falta contexto",
  closing: "Pedido del cierre",
};

/** Count each prompt once, even when more than one opening leads to it. */
export const reviewCount = (session: RecordingSession) =>
  session.review.length +
  Number(Boolean(session.missingInformation)) +
  Number(Boolean(session.promisedResource && !session.files.length));

/** Questions are optional. Opening the review never changes the words or records a preference. */
export function ViewerReview({ session, back }: { session: RecordingSession; back: () => void }) {
  const labels = new Map(session.blocks.map((item) => [item.id, item.label]));
  const openings = session.blocks.filter((block) => block.id.startsWith("hook-"));
  return (
    <div className="grid gap-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
      <p>Leé cada apertura con el mismo cuerpo y cierre. ¿Se entiende si es la primera vez que te ven?</p>
      {session.missingInformation ? (
        <Notice tone="warning" title="Dato por confirmar">
          {plainTextOf(session.missingInformation)}
        </Notice>
      ) : null}
      {session.promisedResource && !session.files.length ? (
        <Notice tone="warning" title="Falta el archivo que prometés">
          {plainTextOf(session.promisedResource)}. Agregalo en «Para compartir» antes de publicar.
        </Notice>
      ) : null}
      {session.review.length ? (
        <ul className="divide-y">
          {session.review.map((finding) => {
            const related = finding.openingIds.map((opening) => labels.get(opening)).join(", ");
            const shared = !finding.blockId.startsWith("hook-") && finding.openingIds.length < openings.length;
            return (
              <li key={`${finding.blockId}/${finding.code}/${finding.message}`} className="grid gap-1 py-3">
                <p className="font-medium">
                  {labels.get(finding.blockId) ?? "Cierre"}
                  {shared ? ` después de ${related}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">{findingLabels[finding.code]}</p>
                <p>{finding.message}</p>
              </li>
            );
          })}
        </ul>
      ) : !reviewCount(session) ? (
        <p className="text-muted-foreground">
          No encontré términos, referencias ni pedidos del cierre para revisar. Probá leerlo en voz alta.
        </p>
      ) : null}
      <Button variant="outline" onClick={back}>
        <PencilLine aria-hidden="true" /> Volver al guion
      </Button>
    </div>
  );
}

/** A supporting shot belongs to its own line. General preparations apply to all openings. */
export function RecordingSupports({ session, disabled, send }: { session: RecordingSession } & RecordingControls) {
  const { plan, files, supports } = session;
  const [picker, setPicker] = useState<string | null>(null);
  const library = useRecordingLibrary(Boolean(picker) || Object.keys(session.supportVideos).length > 0);
  const recommended = session.blocks.find((block) => block.id === `hook-${plan.gancho}`);
  return (
    <div className="grid gap-5 text-sm leading-relaxed [overflow-wrap:anywhere]">
      {supports.length ? (
        <section>
          <h3 className="mb-2 font-semibold">Para tener a mano</h3>
          <ul className="divide-y">
            {supports.map((item) => {
              const block = session.blocks.find((candidate) => candidate.id === item.id);
              const ready = session.readySupports.includes(item.id);
              const id = `support-${item.id}`;
              const text = block ? plainTextOf(item.text) : item.text;
              const videoId = session.supportVideos[item.id];
              const video = videoId ? library.data?.find((candidate) => candidate.vid === videoId) : null;
              const title = video?.title || "Video sin título";
              const picking = picker === item.id;
              return (
                <li key={id} className="py-1">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id={id}
                      checked={ready}
                      disabled={disabled}
                      onCheckedChange={(checked) => send({ action: "support", supportId: item.id, ready: checked })}
                    />
                    <Label htmlFor={id} className="min-h-11 flex-1 cursor-pointer py-2 leading-normal">
                      {block ? `${block.label} · ${text}` : text}
                    </Label>
                    <span className="text-xs text-muted-foreground">{ready ? "Listo" : "Pendiente"}</span>
                    {!videoId ? (
                      <IconButton
                        label={picking ? "Cerrar búsqueda" : `Vincular video a ${text}`}
                        icon={picking ? <X /> : <Link2 />}
                        aria-expanded={picking}
                        disabled={disabled}
                        onClick={() => setPicker(picking ? null : item.id)}
                      />
                    ) : null}
                  </div>
                  {picking ? (
                    <RecordingVideoPicker
                      library={library}
                      disabled={disabled}
                      selected={[]}
                      onChoose={(selected) =>
                        send({ action: "support-video", supportId: item.id, videoId: selected }, () => setPicker(null))
                      }
                    />
                  ) : null}
                  {videoId ? (
                    <div className="flex items-center gap-2 pl-6">
                      {video ? (
                        <Button asChild variant="link" className="min-w-0 flex-1 justify-start px-0">
                          <a href={`/raw/${videoId}`} target="_blank" rel="noopener noreferrer">
                            <Eye aria-hidden="true" />
                            <span className="truncate">Ver {title}</span>
                          </a>
                        </Button>
                      ) : (
                        <span>
                          {library.isPending
                            ? "Buscando el video…"
                            : library.isError
                              ? "Video vinculado"
                              : "Video fuera de la biblioteca"}
                        </span>
                      )}
                      <UnlinkVideo
                        title={title}
                        disabled={disabled}
                        onRemove={() => send({ action: "support-video", supportId: item.id, videoId: null })}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {library.isError && !picker ? (
            <ApiErrorNotice
              title="No pude traer los videos de apoyo."
              error={library.error}
              onRetry={() => void library.refetch()}
            />
          ) : null}
        </section>
      ) : (
        <p>Este guion no pide preparativos ni apoyos en pantalla.</p>
      )}
      {files.length ? (
        <section>
          <h3 className="font-semibold">Archivos del guion</h3>
          <ul>
            {files.map((file) => (
              <li key={file.id}>
                <Button asChild variant="link" className="h-auto justify-start px-0 py-3 text-left whitespace-normal">
                  <a href={scriptFileUrl(session.id, file.id)} target="_blank" rel="noopener noreferrer">
                    <FileText aria-hidden="true" />
                    {file.nombre} · {formatFileSize(file.bytes)}
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {recommended ? (
        <section>
          <h3 className="font-semibold">Apertura recomendada</h3>
          <p>
            {recommended.label} · {plainTextOf(recommended.text)}
          </p>
          {plan.porque ? <p className="mt-1 text-muted-foreground">{plan.porque}</p> : null}
        </section>
      ) : null}
      {plan.orden.length ? (
        <section>
          <h3 className="font-semibold">Orden sugerido</h3>
          <ol className="list-decimal space-y-1 pl-5">
            {plan.orden.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
