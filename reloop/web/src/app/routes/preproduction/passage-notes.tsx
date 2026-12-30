/**
 * What a reading found in a phrase and what the kit suggests cutting from it: a mark under it that opens the detail.
 * From there the person asks Faro for the change or for alternatives, or answers: an answer leaves the error in place.
 * It belongs to the saved words: while someone types it is out of the way, and undoing brings it back.
 */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Gauge, MessageCircleWarning, Scissors, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import type { LocatedComment } from "../../../comun/document-comments.ts";
import {
  blocksApproval,
  type FoundObservation,
  type ObservationInterval,
  type ReadingObservation,
} from "../../../comun/script-verdicts.ts";
import { isShortText } from "../../../server/storage/short-text.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";
import { askAboutObservation, type ObservationRequest } from "../../document-chat/selection-place.ts";
import { historyQuery } from "../../history/history-queries.ts";
import { Evidence } from "./interest-point.tsx";
import { answersTo, fieldAt, intervalText, KIND_LABELS, type PassagePlace } from "./reading-notes.ts";
import { TakeAudio } from "./take-audio.tsx";

interface PassageNotesProps {
  script: Script;
  /** `G`, `B1`, `C`, `D`: the same names the notes use. */
  at: string;
  /** Only for an opening. The rest is shared, so its notes come from every version. */
  opening?: number;
  unsaved: boolean;
  /** The passage the person asked to see from a verdict, and how to say it is on screen. */
  jump: { place: PassagePlace | null; arrived: () => void };
}

const SPANISH_LIST = new Intl.ListFormat("es", { type: "conjunction" });
const CUT_LABEL = "Sugerencia opcional para recortar";
const KIND_ICONS: Record<ReadingObservation["kind"], LucideIcon> = {
  error: CircleAlert,
  editorial: MessageCircleWarning,
  estimate: Gauge,
};
const FIELD_NOTES: Record<ReadingObservation["field"], string> = {
  text: "",
  card: " en la placa",
  shot: " en la toma",
};

/** The phrase is right above, so a long passage only says where it starts and where it ends. */
function endsOf(quote: string): string {
  const words = quote.split(/\s+/);
  return words.length > 10 ? `${words.slice(0, 4).join(" ")} […] ${words.slice(-4).join(" ")}` : quote;
}

const LINE = "m-0 mb-1 text-xs leading-5 text-muted-foreground";

function Finding({
  observation,
  field,
  answers,
  times,
  spoken,
}: {
  observation: FoundObservation;
  field: string | null;
  answers: readonly LocatedComment[];
  times: ReadonlyMap<number, ObservationInterval>;
  spoken: boolean;
}) {
  const { kind, quote, reason, fix } = observation;
  const blocking = blocksApproval(observation);
  const ask = (what: ObservationRequest["what"]) => () => askAboutObservation({ what, field, observation });
  return (
    <div role="group" aria-label={`${KIND_LABELS[kind].title}: ${reason}`} className="mb-2">
      <p className={LINE}>
        <span className={cn("font-medium", blocking ? "text-destructive" : "text-foreground")}>
          {KIND_LABELS[kind].title}
          {FIELD_NOTES[observation.field]}
          {blocking ? " · Bloquea la aprobación" : ""}
        </span>
        {" · «"}
        {endsOf(quote)}» {reason} <span className="text-foreground">Cambio: {fix}</span>
      </p>
      {times.size ? (
        <p className={cn(LINE, "tabular-nums")}>
          {[...times].map(([opening, interval]) => `G${opening} · ${intervalText(interval)}`).join(" · ")}
        </p>
      ) : null}
      {answers.map(({ id, text }) => (
        <p key={id} className={cn(LINE, "[overflow-wrap:anywhere]")}>
          <span className="font-medium text-foreground">Tu respuesta:</span> {text}
        </p>
      ))}
      <div className="flex flex-wrap gap-1.5">
        <Button variant="outline" size="xs" onClick={ask("change")}>
          Proponer el cambio
        </Button>
        <Button variant="outline" size="xs" onClick={ask("alternatives")}>
          Alternativas
        </Button>
        {field ? (
          <Button variant="outline" size="xs" onClick={ask("answer")}>
            {blocksApproval(observation) ? "Responder" : "Descartar con motivo"}
          </Button>
        ) : null}
      </div>
      {spoken && observation.field === "text" && (
        <div className="mt-1">
          <TakeAudio mode="passage" />
        </div>
      )}
    </div>
  );
}

export function PassageNotes({ script, at, opening, unsaved, jump }: PassageNotesProps) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const api = useApi();
  const { data } = useQuery(scriptVerdictsQuery(api, script.id, script.editado));
  const history = useQuery(historyQuery(api, { kind: "scripts", id: script.id }));
  const show = useEffectEvent(() => {
    if (jump.place?.at !== at || jump.place.opening !== opening) return;
    jump.arrived();
    setOpen(true);
    container.current?.scrollIntoView({ block: "center" });
    container.current?.querySelector("button")?.focus({ preventScroll: true });
  });
  useEffect(() => show(), [jump.place]);
  if (!data || unsaved || data.editado !== script.editado) return null;

  // one line for each phrase and reason, with what it costs in each opening
  const passages = new Map<
    string,
    { quote: string; reason: string; alternative: string; costs: Map<string, number[]> }
  >();
  const observations = new Map<string, { observation: FoundObservation; times: Map<number, ObservationInterval> }>();
  for (const version of data.versions) {
    if (opening && version.opening !== opening) continue;
    for (const observation of version.verdict?.observations ?? []) {
      if (observation.at !== at) continue;
      const entry = observations.get(observation.id) ?? { observation, times: new Map<number, ObservationInterval>() };
      if (observation.interval) entry.times.set(version.opening, observation.interval);
      observations.set(observation.id, entry);
    }
    for (const { quote, reason, effect, alternative } of version.signals.filter((signal) => signal.at === at)) {
      const key = `${quote}\n${reason}`;
      const passage = passages.get(key) ?? { quote, reason, alternative, costs: new Map<string, number[]>() };
      passage.costs.set(effect, [...(passage.costs.get(effect) ?? []), version.opening]);
      passages.set(key, passage);
    }
  }
  const interest = data.versions.flatMap((v) =>
    opening && v.opening !== opening
      ? []
      : (v.verdict?.interest ?? [])
          .filter((p) => p.at === at)
          .map((point) => ({
            point,
            version: v.opening,
            revision: v.verdict!.revision,
            repeated: v.verdict!.observations.some(
              (o) =>
                o.at === at &&
                o.reason === point.reason &&
                o.quote === point.quote &&
                "fix" in point &&
                o.fix === point.fix,
            ),
          })),
  );
  if (!passages.size && !observations.size && !interest.length) return null;
  const everywhere = opening ? 1 : data.versions.length;
  const found = [...observations.values()];
  const kinds = (["error", "editorial", "estimate"] as const).filter((kind) =>
    found.some(({ observation }) => observation.kind === kind),
  );
  const names = [
    ...(interest.length ? ["interés"] : []),
    ...kinds.map((kind) => KIND_LABELS[kind].one),
    ...(passages.size ? ["sugerencia para recortar"] : []),
  ];
  const marks: ReactNode[] = kinds.map((kind) => {
    const Icon = KIND_ICONS[kind];
    return (
      <span key={kind} className={cn("inline-flex items-center gap-1", kind === "error" && "text-destructive")}>
        <Icon aria-hidden />
        <span className={kind === "error" ? undefined : "sr-only"}>{KIND_LABELS[kind].one}</span>
      </span>
    );
  });
  return (
    <div ref={container}>
      <Collapsible
        label={
          <>
            {marks}
            {interest.length ? <span>Interés</span> : null}
            {passages.size ? (
              <>
                <Scissors aria-hidden />
                <span className="sr-only">{CUT_LABEL}</span>
              </>
            ) : null}
          </>
        }
        tooltip={"Ver " + SPANISH_LIST.format(names)}
        open={open}
        onOpenChange={setOpen}
      >
        {interest.map(({ point, version, revision, repeated }, index) => (
          <p key={index} className={LINE}>
            V{revision} · G{version} · «{point.quote}»{" "}
            {repeated && "effect" in point ? (
              <>
                {point.source === "prediction" ? "Predicción editorial" : "Medición citada en la lectura"} ·{" "}
                {point.effect}
              </>
            ) : (
              <Evidence point={point} />
            )}
          </p>
        ))}
        {found.map(({ observation, times }) => (
          <Finding
            key={observation.id}
            observation={observation}
            times={times}
            spoken={at !== "D" && !isShortText(script.forma)}
            field={fieldAt(opening ? { at, opening } : { at })}
            answers={answersTo(history.data?.comments ?? [], [observation.id])}
          />
        ))}
        {[...passages].map(([key, { quote, reason, alternative, costs }]) => (
          <p key={key} className={LINE}>
            Se podría recortar «{endsOf(quote)}» {reason}{" "}
            {[...costs]
              .map(([effect, openings]) =>
                openings.length === everywhere ? effect : `Con G${openings.join(" y G")}: ${effect}`,
              )
              .join(" ")}{" "}
            {alternative} Tiempos estimados con tu ritmo.
          </p>
        ))}
      </Collapsible>
    </div>
  );
}
