/**
 * What an independent reading said about one opening with its body and closing, under its name. A version that changed
 * since is a draft again, and a high score is shown next to its decision, never instead of it.
 */
import { useQuery } from "@tanstack/react-query";
import { isApproved, type ScriptVersionStatus, type VerdictDecision } from "../../../comun/script-verdicts.ts";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";

const DECISION_LABELS: Record<VerdictDecision, string> = {
  pending: "lectura incompleta",
  blocked: "tiene un problema que la frena",
  replan: "hay que replantearla",
  rewrite: "hay que reescribirla",
  candidate: "lista para grabar",
  priority: "lista para grabar primero",
};
const score = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

const LINE = "m-0 text-xs leading-5 text-muted-foreground";
const UNREAD = "Borrador · nadie leyó esta versión";

function verdictText({ verdict }: ScriptVersionStatus): string {
  if (!verdict) return UNREAD;
  const state = isApproved(verdict.decision) ? "Versión aprobada" : "Borrador";
  const points = verdict.score === null ? "" : ` · ${score.format(verdict.score)} de 10`;
  return `${state} · ${DECISION_LABELS[verdict.decision]}${points} · leída en la V${verdict.revision}`;
}

/** @param opening - 1 for the main one. @param unsaved - The text on screen is not the one that was read. */
export function VersionVerdict({ script, opening, unsaved }: { script: Script; opening: number; unsaved: boolean }) {
  const verdicts = useQuery(scriptVerdictsQuery(useApi(), script.id, script.editado));
  if (verdicts.isError && opening === 1)
    return (
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" role="status">
        No pude traer los dictámenes.
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => void verdicts.refetch()}>
          Volver a intentar
        </Button>
      </p>
    );
  // its place is kept while it comes, so the phrase below does not move
  if (verdicts.isPending)
    return (
      <p className={LINE} aria-hidden="true">
        &nbsp;
      </p>
    );
  const version = verdicts.data?.versions.find((known) => known.opening === opening);
  if (!version) return null;
  // the line stays while the person writes: a text nobody read yet is a draft
  const current = verdicts.data?.editado === script.editado && !unsaved;
  return <p className={LINE}>{current ? verdictText(version) : UNREAD}</p>;
}
