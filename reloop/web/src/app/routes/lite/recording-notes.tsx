/**
 * «Para grabar» and «Para compartir» of a script on the phone, inside their tabs (`script-extras.tsx`), to read and use (nothing is edited here: that is
 * done on the computer): which hook to record and why, what to prepare and the order to record in, and, when the video
 * promises something, the word they comment, the files to see and download, and the message and the question with their
 * «Copiar».
 */
import { Copy } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { planOf, resourcesOf } from "../preproduction/recording-model.ts";
import { ResourceFileRow } from "../preproduction/resource-file-row.tsx";
import type { Script } from "./lite-queries.ts";
import { useLiteUi } from "./lite-ui.tsx";
import { copyAndSay } from "./share.ts";

/** A short list of the plan under its name. */
function PlanList({ title, items, numbered }: { title: string; items: readonly string[]; numbered?: boolean }) {
  const shown = items.filter((item) => item.trim());
  if (!shown.length) return null;
  const List = numbered ? "ol" : "ul";
  return (
    <div>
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
export function CopyableBlock({
  title,
  copyLabel,
  text,
  copied = "Copiado: pegalo donde le contestás",
}: {
  title: string;
  copyLabel: string;
  text: string;
  /** What the notice says after copying. */
  copied?: string;
}) {
  const ui = useLiteUi();
  if (!text.trim()) return null;
  return (
    <div>
      <h4 className="m-0 text-[14px] font-medium">{title}</h4>
      <p className="m-0 mt-1 text-[15px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
      <Button variant="outline" size="sm" className="mt-2" onClick={() => void copyAndSay(text, ui, copied)}>
        <Copy />
        {copyLabel}
      </Button>
    </div>
  );
}

/**
 * «Para grabar».
 *
 * @param props the script as the phone read it.
 * @returns which hook and why, what to prepare and the order.
 */
export function PlanNotes({ script }: { script: Script }) {
  const plan = planOf(script);
  return (
    <div className="grid gap-4">
      {plan.gancho !== null || plan.porque.trim() ? (
        <p className="m-0 text-[15px] leading-snug">
          {plan.gancho !== null ? <b>Gancho que recomendamos: G{plan.gancho}. </b> : null}
          {plan.porque}
        </p>
      ) : null}
      <PlanList title="Qué preparar antes" items={plan.preparar} />
      <PlanList title="En qué orden grabar" items={plan.orden} numbered />
    </div>
  );
}

/**
 * «Para compartir».
 *
 * @param props the script as the phone read it.
 * @returns the word, the files (or that they are missing) and the texts to copy.
 */
export function ResourceNotes({ script }: { script: Script }) {
  const resources = resourcesOf(script);
  return (
    <div className="grid gap-4">
      <p className="m-0 text-[15px] leading-snug">
        Palabra que comentan: <b>{script.pedido?.palabra || "sin elegir"}</b>
        {script.pedido?.que ? ` · reciben ${script.pedido.que}` : ""}
      </p>
      {resources.archivos.length ? (
        <ul className="m-0 list-none p-0" aria-label="Archivos para compartir">
          {resources.archivos.map((file) => (
            <ResourceFileRow key={file.id} scriptId={script.id} file={file} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[14px] font-medium text-warning-foreground">
          Falta hacer el recurso antes de publicar: todavía no hay archivos.
        </p>
      )}
      <CopyableBlock title="Mensaje para mandar con los archivos" copyLabel="Copiar mensaje" text={resources.mensaje} />
      <CopyableBlock
        title="Pregunta que sigue cuando contestan"
        copyLabel="Copiar pregunta"
        text={resources.pregunta}
      />
    </div>
  );
}
