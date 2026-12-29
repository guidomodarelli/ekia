/** Shared wording for a reading on its own or beside measurements of a published cut. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CHANGES, MODES, passageOf, type InterestPoint } from "../../../comun/script-interest.ts";
import { useApi } from "../../api/api-context.tsx";
import { revisionQuery } from "../../history/history-queries.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { plainTextOf } from "./script-text.ts";

export function Evidence({ point }: { point: InterestPoint }) {
  if (point.source === "participant")
    return (
      <>
        Devolución individual autorizada · {point.synthetic ? "simulación" : "participante"} · {MODES[point.mode]} ·{" "}
        {point.group === "target" ? "público buscado" : "otro público"}. {point.reason}
      </>
    );
  if (point.source === "progress")
    return (
      <>
        Lectura informada · {CHANGES[point.change]}. {point.question}{" "}
        {point.change === "none" ? (
          point.fix
        ) : (
          <>
            {point.change === "reading" ? "Comprobar en móvil" : "Conservar"}. Sin esta frase · {point.reason}
          </>
        )}
      </>
    );
  return (
    <>
      {point.source === "prediction" ? "Predicción editorial" : "Medición citada en la lectura, sin curva"}.{" "}
      {point.reason} {point.fix} <span className="text-muted-foreground">{point.effect}</span>
    </>
  );
}

/** Keep the trigger focused so a second Enter returns to the same table row. Never fall back to today's text. */
export function OriginalPassage({
  script,
  revision,
  opening,
  at,
  field = "text",
}: {
  script: string;
  revision: number;
  opening: number;
  at: string;
  field?: InterestPoint["field"];
}) {
  const [open, setOpen] = useState(false);
  const result = useQuery({ ...revisionQuery(useApi(), { kind: "scripts", id: script }, revision), enabled: open });
  const content = result.data?.number === revision ? result.data.content : undefined;
  const original = content && passageOf(content, { at, opening, field }).join("\n");
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-primary underline">
        Original · V{revision} · G{opening}
        {at === "G" ? "" : " · " + at}
      </summary>
      {open ? (
        result.error ? (
          <ApiErrorNotice
            title="No pude abrir esa versión."
            error={result.error}
            onRetry={() => void result.refetch()}
          />
        ) : (
          <p role="status" className="my-1 whitespace-pre-wrap">
            {result.isPending
              ? "Buscando la versión…"
              : typeof original === "string" && original
                ? plainTextOf(original)
                : "La frase no está disponible en esa versión."}
          </p>
        )
      ) : null}
    </details>
  );
}
