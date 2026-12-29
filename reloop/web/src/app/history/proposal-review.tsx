/**
 * A proposal, change by change. When the document changed since it was written, each phrase that no longer matches says
 * what it says now and starts unchosen: nothing the person wrote is replaced unless they choose it.
 */
import { Sparkles } from "lucide-react";
import { comparePieces, type FieldChange } from "../../comun/document-diff.ts";
import type { DocumentPieces, Pick, PieceList, PiecePlace } from "../../comun/document-pieces.ts";
import { Button } from "../../ui/button.tsx";
import { Checkbox } from "../../ui/fields.tsx";
import { Notice } from "../../ui/notice.tsx";
import { excerpt, fieldName, passageKey, valueText } from "./history-model.ts";
import { PlaceField } from "./place-field.tsx";
import { chosenPicks, incomingChanges } from "./proposal-picks.ts";
import { VersionComparison, type ComparisonLayout } from "./version-comparison.tsx";

/** What the person already decided about a proposal. It is kept outside: looking at the preview does not forget it. */
export interface ProposalDecisions {
  choices: Readonly<Record<string, boolean>>;
  places: Readonly<Record<string, PiecePlace>>;
}
export const NOTHING_DECIDED: ProposalDecisions = { choices: {}, places: {} };

/**
 * The review.
 *
 * @param props the three texts, whether the document changed since the proposal was written, and what to do with it.
 *   `onPreview` gets no picks when the whole proposal goes in as it is.
 */
export function ProposalReview({
  original,
  proposal,
  current,
  late,
  layout,
  onLayoutChange,
  onPreview,
  onDiscard,
  onAskAgain,
  discarding,
  decided,
  onDecide,
}: {
  original: DocumentPieces;
  proposal: DocumentPieces;
  current: DocumentPieces;
  late: boolean;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  onPreview: (picks: Pick[] | undefined) => void;
  onDiscard: () => void;
  /** Asks for that phrase again, over what it says now. Absent where nobody can be asked. */
  onAskAgain?: ((request: string) => void) | undefined;
  discarding: boolean;
  decided: ProposalDecisions;
  onDecide: (decided: ProposalDecisions) => void;
}) {
  const diff = comparePieces(original, proposal);
  const { choices, places } = decided;

  const changes = incomingChanges(diff, original, proposal, current);
  const incoming = new Map(changes.map((one) => [one.key, one]));
  // over the text it was written from, a proposal goes in as it is unless the person leaves something out
  const chosen = (key: string) => choices[key] ?? (!late || incoming.get(key)?.safe === true);
  const chosenKeys = [...incoming.keys()].filter(chosen);
  const whole = !late && chosenKeys.length === incoming.size;
  const picks = chosenPicks(changes, chosen, places);
  const missingPlace = !whole && picks === null;

  const choice = (key: string, name: string, proposed: string, list?: PieceList) => {
    const now = incoming.get(key)?.now ?? null;
    return (
      <div className="grid w-full gap-2">
        {now === null ? null : (
          <p className="m-0 border-l-2 border-warning pl-3 text-sm [overflow-wrap:anywhere]">
            <span className="font-medium">Ahora dice:</span> {now}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex min-h-8 items-center gap-2 text-sm">
            <Checkbox
              checked={chosen(key)}
              onCheckedChange={(checked) => onDecide({ places, choices: { ...choices, [key]: checked === true } })}
              aria-label={`Sumar el cambio de ${name}`}
            />
            Sumar este cambio
          </label>
          {now !== null && onAskAgain ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onAskAgain(
                  `Cambié esta parte mientras preparabas tu propuesta. Ahora dice: «${plainWords(now)}». Vos habías propuesto: «${plainWords(proposed)}». Proponé otra versión que parta de lo que dice ahora.`,
                )
              }
            >
              <Sparkles aria-hidden="true" />
              Pedir otra a Faro
            </Button>
          ) : null}
        </div>
        {list && !whole && incoming.get(key)?.picks === null && chosen(key) ? (
          <PlaceField
            list={list}
            current={current.lists[list] ?? []}
            value={places[key] ?? null}
            onChange={(place) => onDecide({ choices, places: { ...places, [key]: place } })}
          />
        ) : null}
      </div>
    );
  };

  return (
    <>
      {late ? (
        <Notice tone="warning" title="Cambiaste el texto después de esta propuesta.">
          Lo tuyo sigue como está. Elegí qué partes sumar.
        </Notice>
      ) : null}
      <VersionComparison
        diff={diff}
        before={original}
        after={proposal}
        layout={layout}
        onLayoutChange={onLayoutChange}
        actions={{
          passage: (list, change) => {
            if (change.kind === "same") return null;
            const text = change.words
              .filter(({ kind }) => kind !== "removed")
              .map((run) => run.text)
              .join("");
            return choice(passageKey(list, change), `«${excerpt(text)}»`, text, list);
          },
          field: (change: FieldChange) =>
            choice(`field:${change.field}`, `«${fieldName(change.field)}»`, valueText(change.to)),
        }}
      />
      <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-2 border-t border-border bg-background py-3">
        <Button
          disabled={!chosenKeys.length || missingPlace || (!whole && !picks?.length)}
          onClick={() => onPreview(whole ? undefined : (picks ?? []))}
        >
          Ver cómo queda
        </Button>
        <Button variant="outline" disabled={discarding} onClick={onDiscard}>
          {discarding ? "Descartando…" : "Descartar propuesta"}
        </Button>
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {missingPlace
            ? "Falta elegir dónde va una frase."
            : `${chosenKeys.length} de ${incoming.size} cambios elegidos`}
        </p>
      </div>
    </>
  );
}

/** The words of a phrase without the marks of its key words. */
const plainWords = (text: string) => text.replaceAll(/[\uE000\uE001]/g, "").trim();
