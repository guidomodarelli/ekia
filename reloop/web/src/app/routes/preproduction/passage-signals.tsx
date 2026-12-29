/**
 * What the kit suggests cutting from a phrase, right under it. It belongs to the saved words: while someone types it is
 * out of the way, and undoing brings it back.
 */
import { useQuery } from "@tanstack/react-query";
import { useApi } from "../../api/api-context.tsx";
import { scriptVerdictsQuery, type Script } from "../../api/queries/scripts.ts";

interface PassageSignalsProps {
  script: Script;
  /** `G`, `B1`, `C`: the same names the signals use. */
  at: string;
  /** Only for an opening. The body and the closing are shared, so their signals come from every version. */
  opening?: number;
  unsaved: boolean;
}

/** The phrase is right above, so a long passage only says where it starts and where it ends. */
function endsOf(quote: string): string {
  const words = quote.split(/\s+/);
  return words.length > 10 ? `${words.slice(0, 4).join(" ")} […] ${words.slice(-4).join(" ")}` : quote;
}

export function PassageSignals({ script, at, opening, unsaved }: PassageSignalsProps) {
  const { data } = useQuery(scriptVerdictsQuery(useApi(), script.id, script.editado));
  if (!data || unsaved || data.editado !== script.editado) return null;
  // one line for each phrase, with what it costs in each opening
  const passages = new Map<string, { reason: string; alternative: string; costs: Map<string, number[]> }>();
  for (const version of data.versions) {
    if (opening && version.opening !== opening) continue;
    for (const { quote, reason, effect, alternative } of version.signals.filter((signal) => signal.at === at)) {
      const passage = passages.get(quote) ?? { reason, alternative, costs: new Map<string, number[]>() };
      passage.costs.set(effect, [...(passage.costs.get(effect) ?? []), version.opening]);
      passages.set(quote, passage);
    }
  }
  return [...passages].map(([quote, { reason, alternative, costs }]) => (
    <p key={quote} className="m-0 mt-1 text-xs leading-5 text-muted-foreground">
      <span className="text-warning-foreground">Se podría recortar</span> «{endsOf(quote)}» {reason}{" "}
      {[...costs]
        .map(([effect, openings]) => (costs.size === 1 ? effect : `Con G${openings.join(" y G")}: ${effect}`))
        .join(" ")}{" "}
      {alternative} Tiempos estimados con tu ritmo.
    </p>
  ));
}
