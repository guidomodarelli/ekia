/**
 * What an independent reading said about one opening with its body and closing, under its name. A version that changed
 * since is a draft again, and a high score is shown next to its decision, never instead of it. It opens to the first
 * impression, kept as it was given, and to a link for each phrase where the reading found something.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CornerDownRight } from "lucide-react";
import { cn } from "cn";
import {
  isApproved,
  type ScriptVerdict,
  type ScriptVersionStatus,
  type VerdictDecision,
} from "../../../comun/script-verdicts.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";
import { changedText, checksText, missingText, passagesOf, uncheckedText, type PassagePlace } from "./reading-notes.ts";

/** What a reading said, for a person. */
export const DECISION_LABELS: Record<VerdictDecision, string> = {
  pending: "lectura incompleta",
  blocked: "tiene un problema que la frena",
  replan: "hay que replantearla",
  rewrite: "hay que reescribirla",
  candidate: "lista para grabar",
  priority: "lista para grabar primero",
};
const score = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

const LINE = "m-0 text-xs leading-5 text-muted-foreground";
const TRIGGER = "ml-0 h-auto min-h-5 justify-start gap-1 p-0 text-left text-xs leading-5 font-normal whitespace-normal";
const UNREAD = "Borrador · nadie leyó esta versión";

// a missing score is said, never filled in
const resultText = ({ decision, score: points, missing }: Pick<ScriptVerdict, "decision" | "score" | "missing">) =>
  [DECISION_LABELS[decision], points === null ? missingText(missing) : `${score.format(points)} de 10`]
    .filter(Boolean)
    .join(" · ");

function verdictText({ verdict, stale }: ScriptVersionStatus): string {
  if (!verdict) return stale ? `Borrador · ${changedText(stale.changed)} desde la V${stale.revision}` : UNREAD;
  const state = isApproved(verdict.decision) ? "Versión aprobada" : "Borrador";
  return [state, resultText(verdict), `leída en la V${verdict.revision}`].join(" · ");
}

interface VersionVerdictProps {
  script: Script;
  /** 1 for the main one. */
  opening: number;
  /** The text on screen is not the one that was read. */
  unsaved: boolean;
  /** Takes the person to a phrase and opens what the reading found there. */
  onShow: (place: PassagePlace) => void;
}

export function VersionVerdict({ script, opening, unsaved, onShow }: VersionVerdictProps) {
  const [open, setOpen] = useState(false);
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
  const { stale } = version;
  if (!current || (!version.verdict && !stale)) return <p className={LINE}>{UNREAD}</p>;
  const unchecked = uncheckedText(version.unchecked);
  if (stale)
    return (
      <Collapsible label={verdictText(version)} open={open} onOpenChange={setOpen} triggerClassName={TRIGGER}>
        <p className={cn(LINE, "mb-1")}>
          Nadie leyó esta versión. {checksText(stale.changed)} {unchecked} La lectura de la V{stale.revision} sigue
          guardada: {resultText(stale)}.
        </p>
      </Collapsible>
    );
  if (!version.verdict) return null;
  const { impression, blind, observations } = version.verdict;
  const passages = passagesOf(observations);
  return (
    <Collapsible label={verdictText(version)} open={open} onOpenChange={setOpen} triggerClassName={TRIGGER}>
      {unchecked ? <p className={LINE}>{unchecked}</p> : null}
      {passages.length ? (
        <ul aria-label="Lo que encontró la lectura" className="m-0 flex list-none flex-wrap gap-x-4 p-0">
          {passages.map(({ place, label }) => (
            <li key={place.at}>
              <Button variant="link" size="sm" className="px-0 text-xs" onClick={() => onShow(place)}>
                <CornerDownRight aria-hidden="true" />
                {label}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {impression ? (
        <p className={cn(LINE, "mb-1")}>
          <span className="font-medium text-foreground">Primera impresión</span>
          {blind ? "" : ", de alguien que ya conocía parte del guion"}. {impression.understood} Espera descubrir:{" "}
          {impression.expects} Se iría: {impression.leave}
        </p>
      ) : null}
    </Collapsible>
  );
}
