/**
 * What an independent reading said about one opening with its body and closing, under its name. A version that changed
 * since is a draft again, and a high score is shown next to its decision, never instead of it. It opens to every error,
 * one objection to start with, a link to the rest and the first impression, kept as it was given. What an earlier
 * reading found opens the version it read.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CornerDownRight, GitCompare } from "lucide-react";
import { cn } from "cn";
import {
  isApproved,
  type FoundObservation,
  type ScriptVerdict,
  type ScriptVersionStatus,
  type VerdictDecision,
} from "../../../comun/script-verdicts.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";
import { historyQuery } from "../../history/history-queries.ts";
import {
  changedText,
  checksText,
  KIND_LABELS,
  missingText,
  nameOf,
  noteOn,
  prioritized,
  uncheckedText,
  type PassagePlace,
  type VersionAsk,
} from "./reading-notes.ts";

/** What a reading said, for a person. */
export const DECISION_LABELS: Record<VerdictDecision, string> = {
  pending: "lectura incompleta",
  blocked: "hay que corregir antes de grabar",
  replan: "hay que replantearla",
  rewrite: "hay que reescribirla",
  candidate: "lista para grabar",
  priority: "lista para grabar primero",
};
const score = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

const LINE = "m-0 text-xs leading-5 text-muted-foreground";
const TRIGGER = "ml-0 h-auto min-h-5 justify-start gap-1 p-0 text-left text-xs leading-5 font-normal whitespace-normal";

// a missing score is said, never filled in
const resultText = ({ decision, score: points, missing }: Pick<ScriptVerdict, "decision" | "score" | "missing">) =>
  [DECISION_LABELS[decision], points === null ? missingText(missing) : `${score.format(points)} de 10`]
    .filter(Boolean)
    .join(" · ");

function verdictText({ verdict, stale }: ScriptVersionStatus): string | null {
  if (!verdict) return stale ? `Borrador · ${changedText(stale.changed)} desde la V${stale.revision}` : null;
  const state = isApproved(verdict.decision) ? "Versión aprobada" : "Borrador";
  const choice = verdict.preferred ? ["la que elegiría quien leyó"] : [];
  return [state, resultText(verdict), `leída en la V${verdict.revision}`, ...choice].join(" · ");
}

interface VersionVerdictProps {
  script: Script;
  /** 1 for the main one. */
  opening: number;
  /** The text on screen is not the one that was read. */
  unsaved: boolean;
  /** Takes the person to a phrase and opens what the reading found there. */
  onShow: (place: PassagePlace, quote: string) => void;
  /** Opens the version a reading read. */
  onVersion: (asked: VersionAsk) => void;
}

const LINK = "h-auto min-h-6 justify-start p-0 text-left text-xs whitespace-normal";

/** What a reading found, first what asks for something. Each one goes to its words. */
function Findings({
  script,
  observations,
  onOpen,
}: {
  script: Script;
  observations: readonly FoundObservation[];
  onOpen: (observation: FoundObservation) => void;
}) {
  const history = useQuery(historyQuery(useApi(), { kind: "scripts", id: script.id }));
  const { blockers, advice, rest } = prioritized(observations, history.data?.comments ?? []);
  const link = (observation: FoundObservation, label: string) => (
    <Button variant="link" size="sm" className={LINK} onClick={() => onOpen(observation)}>
      <CornerDownRight aria-hidden="true" />
      {label}
    </Button>
  );
  return (
    <>
      {blockers.length || advice ? (
        <ul aria-label="Lo primero que encontró la lectura" className="m-0 mb-1 grid list-none gap-1.5 p-0">
          {[...blockers, ...(advice ? [advice] : [])].map((found) => (
            <li key={found.id} className={cn(LINE, "[overflow-wrap:anywhere]")}>
              <span className="flex flex-wrap items-center gap-x-1.5">
                <span className={cn("font-medium", found === advice ? "text-foreground" : "text-destructive")}>
                  {found.kind === "error"
                    ? KIND_LABELS.error.title
                    : found === advice
                      ? "Para empezar"
                      : "Bloquea la aprobación"}
                </span>
                {link(found, nameOf(found))}
              </span>
              <span className="block">
                {found.reason} <span className="text-foreground">Cambio: {found.fix}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {rest.length ? (
        <ul aria-label="El resto de la lectura" className="m-0 flex list-none flex-wrap gap-x-4 p-0">
          {rest.map(({ observation, label }) => (
            <li key={observation.id}>{link(observation, label)}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

export function VersionVerdict({ script, opening, unsaved, onShow, onVersion }: VersionVerdictProps) {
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
  const version = verdicts.data?.versions.find((known) => known.opening === opening);
  if (!version) return null;
  const current = verdicts.data?.editado === script.editado && !unsaved;
  const { stale } = version;
  if (!current || (!version.verdict && !stale)) return null;
  const unchecked = uncheckedText(version.unchecked);
  if (stale)
    return (
      <Collapsible label={verdictText(version)} open={open} onOpenChange={setOpen} triggerClassName={TRIGGER}>
        <p className={cn(LINE, "mb-1")}>
          Nadie leyó esta versión. {checksText(stale.changed)} {unchecked} La lectura de la V{stale.revision} sigue
          guardada: {resultText(stale)}.
        </p>
        <Findings
          script={script}
          observations={stale.observations}
          onOpen={(found) => onVersion(noteOn(stale.revision, found))}
        />
        <Button variant="link" size="sm" className={LINK} onClick={() => onVersion({ revision: stale.revision })}>
          <GitCompare aria-hidden="true" />
          Ver qué cambió desde la V{stale.revision}
        </Button>
      </Collapsible>
    );
  if (!version.verdict) return null;
  const { impression, blind, observations, direction, revision } = version.verdict;
  return (
    <Collapsible label={verdictText(version)} open={open} onOpenChange={setOpen} triggerClassName={TRIGGER}>
      {unchecked ? <p className={LINE}>{unchecked}</p> : null}
      <Findings
        script={script}
        observations={observations}
        onOpen={({ at, opening: own, quote }) => onShow(own ? { at, opening: own } : { at }, quote)}
      />
      {direction ? (
        <>
          <p className={LINE}>
            <span className="font-medium text-foreground">Promesa de esta apertura</span>. {direction.promise}
          </p>
          <p className={LINE}>
            <span className="font-medium text-foreground">Cambio prioritario</span>. {direction.priority}
          </p>
        </>
      ) : null}
      {impression ? (
        <p className={cn(LINE, "mb-1")}>
          <span className="font-medium text-foreground">Primera impresión</span>
          {blind ? "" : ", de alguien que ya conocía parte del guion"}. {impression.understood} Espera descubrir:{" "}
          {impression.expects} Se iría: {impression.leave}
        </p>
      ) : null}
      {revision > 1 ? (
        <Button variant="link" size="sm" className={LINK} onClick={() => onVersion({ revision: revision - 1 })}>
          <GitCompare aria-hidden="true" />
          Comparar con la V{revision - 1}
        </Button>
      ) : null}
    </Collapsible>
  );
}
