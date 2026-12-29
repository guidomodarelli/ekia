/**
 * What a reading found in a phrase and what the kit suggests cutting from it: a mark under it that opens the detail.
 * It belongs to the saved words: while someone types it is out of the way, and undoing brings it back.
 */
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Gauge, MessageCircleWarning, Scissors, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import type { ReadingObservation } from "../../../comun/script-verdicts.ts";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { useApi } from "../../api/api-context.tsx";
import { scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";
import { KIND_LABELS, type PassagePlace } from "./reading-notes.ts";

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

export function PassageNotes({ script, at, opening, unsaved, jump }: PassageNotesProps) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const { data } = useQuery(scriptVerdictsQuery(useApi(), script.id, script.editado));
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
  const observations = new Map<string, ReadingObservation>();
  for (const version of data.versions) {
    if (opening && version.opening !== opening) continue;
    for (const observation of version.verdict?.observations ?? [])
      if (observation.at === at)
        observations.set([observation.kind, observation.quote, observation.reason].join("\n"), observation);
    for (const { quote, reason, effect, alternative } of version.signals.filter((signal) => signal.at === at)) {
      const key = `${quote}\n${reason}`;
      const passage = passages.get(key) ?? { quote, reason, alternative, costs: new Map<string, number[]>() };
      passage.costs.set(effect, [...(passage.costs.get(effect) ?? []), version.opening]);
      passages.set(key, passage);
    }
  }
  if (!passages.size && !observations.size) return null;
  const everywhere = opening ? 1 : data.versions.length;
  const found = [...observations.values()];
  const kinds = (["error", "editorial", "estimate"] as const).filter((kind) =>
    found.some((observation) => observation.kind === kind),
  );
  const names = [...kinds.map((kind) => KIND_LABELS[kind].one), ...(passages.size ? ["sugerencia para recortar"] : [])];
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
        {found.map(({ kind, field, quote, reason, fix }) => (
          <p key={`${kind}\n${quote}\n${reason}`} className={LINE}>
            <span className={cn("font-medium", kind === "error" ? "text-destructive" : "text-foreground")}>
              {KIND_LABELS[kind].title}
            </span>
            {FIELD_NOTES[field]} · «{endsOf(quote)}» {reason} <span className="text-foreground">Cambio: {fix}</span>
          </p>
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
