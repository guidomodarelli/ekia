/** The videos that came out of a script: which opening each one has and which one was published. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ScriptCut } from "../../../comun/forecasts.ts";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptCutsQuery } from "../../api/queries/scripts.ts";

function cutLine({ opening, heard, published, current, retrospective }: ScriptCut): string {
  return [
    `Gancho ${opening}`,
    published ? "publicado" : "sin publicar",
    ...(heard !== null && heard !== opening ? [`se escucha el gancho ${heard}`] : []),
    ...(current ? [] : ["el guion cambió después"]),
    ...(retrospective ? ["análisis retrospectivo"] : []),
  ].join(" · ");
}

export function ScriptCuts({ scriptId, editado }: { scriptId: string; editado: number }) {
  const cuts = useQuery(scriptCutsQuery(useApi(), scriptId, editado));
  if (cuts.isError)
    return (
      <p role="status" className="mt-4 mb-0 text-sm">
        No pude traer los videos de este guion.{" "}
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void cuts.refetch()}>
          Volver a intentar
        </Button>
      </p>
    );
  // most scripts have none yet: nothing to say until one does
  if (!cuts.data?.length) return null;
  return (
    <div className="mt-4">
      <h3 className="m-0 text-sm font-medium">Videos de este guion</h3>
      <ul className="mt-1.5 mb-0 grid list-none gap-2 p-0 text-sm">
        {cuts.data.map((cut) => (
          <li key={cut.vid} className="min-w-0 wrap-anywhere">
            <Link to="/v/$id" params={{ id: cut.vid }} className="underline">
              {cut.title}
            </Link>
            <p className="m-0 text-xs leading-5 text-muted-foreground">{cutLine(cut)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
