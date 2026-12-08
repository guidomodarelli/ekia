/**
 * «Para grabar» and «Recursos para compartir» of a script on the phone, to read and use (nothing is edited here: that is
 * done on the computer): which hook to record and why, what to prepare and the order to record in, and, when the video
 * promises something, the word they comment, the files to see and download, and the message and the question with their
 * «Copiar». Each part shows only when it has something: a script saved before them opens as it always did.
 */
import { Copy } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { isPlanEmpty, planOf, promisesResources, resourcesOf } from "../preproduction/recording-model.ts";
import { ResourceFileRow } from "../preproduction/resource-file-row.tsx";
import type { Script } from "./lite-queries.ts";
import { useLiteUi } from "./lite-ui.tsx";
import { copyAndSay } from "./share.ts";

const SECTION_TITLE = "px-[22px] pb-1 text-[13px] font-semibold tracking-[0.04em] text-muted-foreground uppercase";

/** A short list of the plan under its name. */
function PlanList({ title, items, numbered }: { title: string; items: readonly string[]; numbered?: boolean }) {
  const shown = items.filter((item) => item.trim());
  if (!shown.length) return null;
  const List = numbered ? "ol" : "ul";
  return (
    <div className="px-[22px] pt-2">
      <h4 className="m-0 text-[14px] font-medium">{title}</h4>
      <List className={`m-0 mt-1 grid gap-1 pl-5 text-[15px] leading-snug ${numbered ? "list-decimal" : "list-disc"}`}>
        {shown.map((item, index) => (
          <li key={index} className="[overflow-wrap:anywhere]">
            {item}
          </li>
        ))}
      </List>
    </div>
  );
}

/** A text to paste where the person answers, with its «Copiar». */
function CopyableBlock({ title, copyLabel, text }: { title: string; copyLabel: string; text: string }) {
  const ui = useLiteUi();
  if (!text.trim()) return null;
  return (
    <div className="px-[22px] pt-3">
      <h4 className="m-0 text-[14px] font-medium">{title}</h4>
      <p className="m-0 mt-1 text-[15px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
      <Button
        variant="outline"
        size="sm"
        className="mt-2"
        onClick={() => void copyAndSay(text, ui, "Copiado: pegalo donde le contestás")}
      >
        <Copy />
        {copyLabel}
      </Button>
    </div>
  );
}

/**
 * The two parts for the open script.
 *
 * @param props the script as the phone read it.
 * @returns the parts that have something, or nothing.
 */
export function RecordingNotes({ script }: { script: Script }) {
  const plan = planOf(script);
  const resources = resourcesOf(script);
  const request = {
    tipo: script.pedido?.tipo ?? "",
    palabra: script.pedido?.palabra ?? "",
    que: script.pedido?.que ?? "",
  };
  return (
    <>
      {isPlanEmpty(plan) ? null : (
        <section aria-labelledby="lite-recording-plan" className="mb-5">
          <h3 id="lite-recording-plan" className={SECTION_TITLE}>
            Para grabar
          </h3>
          {plan.gancho !== null || plan.porque.trim() ? (
            <p className="m-0 px-[22px] pt-1 text-[15px] leading-snug">
              {plan.gancho !== null ? <b>Gancho que recomendamos: G{plan.gancho}. </b> : null}
              {plan.porque}
            </p>
          ) : null}
          <PlanList title="Qué preparar antes" items={plan.preparar} />
          <PlanList title="En qué orden grabar" items={plan.orden} numbered />
        </section>
      )}
      {promisesResources(request.tipo, resources) ? (
        <section aria-labelledby="lite-share-resources" className="mb-5">
          <h3 id="lite-share-resources" className={SECTION_TITLE}>
            Recursos para compartir
          </h3>
          <p className="m-0 px-[22px] pt-1 text-[15px] leading-snug">
            Palabra que comentan: <b>{request.palabra || "sin elegir"}</b>
            {request.que ? ` · reciben ${request.que}` : ""}
          </p>
          {resources.archivos.length ? (
            <ul className="mx-[22px] mt-2 mb-0 list-none p-0" aria-label="Archivos para compartir">
              {resources.archivos.map((file) => (
                <ResourceFileRow key={file.id} scriptId={script.id} file={file} />
              ))}
            </ul>
          ) : (
            <p className="m-0 px-[22px] pt-2 text-[14px] font-medium text-warning-foreground">
              Falta hacer el recurso antes de publicar: todavía no hay archivos.
            </p>
          )}
          <CopyableBlock
            title="Mensaje para mandar con los archivos"
            copyLabel="Copiar mensaje"
            text={resources.mensaje}
          />
          <CopyableBlock
            title="Pregunta que sigue cuando contestan"
            copyLabel="Copiar pregunta"
            text={resources.pregunta}
          />
        </section>
      ) : null}
    </>
  );
}
