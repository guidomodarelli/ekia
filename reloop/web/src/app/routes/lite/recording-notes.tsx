/** Read-only texts and downloads for the phone. */
import { Copy } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { resourcesOf } from "../preproduction/recording-model.ts";
import { ResourceFileRow } from "../preproduction/resource-file-row.tsx";
import type { Script } from "./lite-queries.ts";
import { useLiteUi } from "./lite-ui.tsx";
import { copyAndSay } from "./share.ts";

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
