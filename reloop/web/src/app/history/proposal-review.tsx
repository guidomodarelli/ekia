/**
 * A proposal, change by change. When the document changed since it was written, each phrase that no longer matches says
 * what it says now and starts unchosen: nothing the person wrote is replaced unless they choose it.
 */
import { useState } from "react";
import { Sparkles } from "lucide-react";
import {
  canonical,
  comparePieces,
  picksFor,
  placeOfAddition,
  removalOf,
  type FieldChange,
  type PassageChange,
} from "../../comun/document-diff.ts";
import type { DocumentPieces, Pick, PieceList, PiecePlace } from "../../comun/document-pieces.ts";
import { Button } from "../../ui/button.tsx";
import { Checkbox } from "../../ui/fields.tsx";
import { Notice } from "../../ui/notice.tsx";
import { excerpt, fieldName, valueText } from "./history-model.ts";
import { PlaceField } from "./place-field.tsx";
import { VersionComparison, passageKey, type ComparisonLayout } from "./version-comparison.tsx";

/** What one change of the proposal means for the document as it is now. */
interface Incoming {
  /** Null while the person has to say where it goes. */
  picks: Pick[] | null;
  /** What the document says there now, when it is not what the proposal started from. */
  now: string | null;
}

function incomingPassage(
  list: PieceList,
  change: PassageChange,
  passages: readonly PassageChange[],
  original: DocumentPieces,
  proposal: DocumentPieces,
  current: DocumentPieces,
): Incoming {
  const before = original.lists[list] ?? [];
  const open = current.lists[list] ?? [];
  const after = proposal.lists[list] ?? [];
  // where the phrase it starts from is now
  const [found] = change.from === null ? [] : removalOf(list, before, open, change.from);
  const index = found && "remove" in found ? found.remove : undefined;
  const piece = index === undefined ? undefined : open[index];
  const start = change.from === null ? undefined : before[change.from];
  const same = !!piece && !!start && canonical(piece) === canonical(start);
  const now = !start || same ? null : piece ? piece.text : "Esa frase ya no está.";
  if (change.to === null) return { picks: index === undefined ? [] : [{ list, remove: index }], now };
  if (change.kind === "changed" && index !== undefined)
    return { picks: [{ list, from: change.to, place: { over: index } }], now };
  const settled = picksFor(list, after, open, change.to, change.kind === "moved");
  if (settled || change.kind !== "added") return { picks: settled, now };
  const place = placeOfAddition(list, passages, change, before, open);
  return { picks: place && [{ list, from: change.to, place }], now };
}

/** Whether taking this phrase out leaves a gap: what the proposal wrote in its place still waits for one. */
function losesItsReplacement(
  change: PassageChange,
  passages: readonly PassageChange[],
  waits: (one: PassageChange) => boolean,
): boolean {
  if (change.kind !== "removed") return false;
  const position = passages.indexOf(change);
  const start =
    passages
      .slice(0, position)
      .map(({ kind }) => kind)
      .lastIndexOf("same") + 1;
  const end = passages.findIndex(({ kind }, index) => index > position && kind === "same");
  return passages.slice(start, end < 0 ? undefined : end).some(waits);
}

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
}) {
  const diff = comparePieces(original, proposal);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [places, setPlaces] = useState<Record<string, PiecePlace>>({});

  const fields = diff.fields.map((change) => {
    const now = current.fields[change.field];
    return {
      key: `field:${change.field}`,
      picks: [{ field: change.field }] as Pick[] | null,
      now: canonical(now) === canonical(change.from) ? null : valueText(now),
    };
  });
  const passages = diff.lists.flatMap(({ list, passages: all }) =>
    all
      .filter(({ kind }) => kind !== "same")
      .map((change) => {
        const key = passageKey(list, change);
        const incoming = incomingPassage(list, change, all, original, proposal, current);
        const place = places[key];
        return {
          key,
          ...incoming,
          asksPlace: incoming.picks === null,
          picks: incoming.picks ?? (place && change.to !== null ? [{ list, from: change.to, place }] : null),
        };
      }),
  );
  const incoming = new Map(
    [...fields, ...passages.map(({ asksPlace: _asks, ...rest }) => rest)].map((one) => [one.key, one]),
  );
  const asksPlace = new Set(passages.filter((passage) => passage.asksPlace).map(({ key }) => key));
  const halves = new Set(
    diff.lists.flatMap(({ list, passages: all }) =>
      all
        .filter((change) => losesItsReplacement(change, all, (one) => asksPlace.has(passageKey(list, one))))
        .map((change) => passageKey(list, change)),
    ),
  );
  // over the text it was written from, a proposal goes in as it is unless the person leaves something out
  const chosen = (key: string) =>
    choices[key] ?? (!late || (incoming.get(key)?.now === null && !asksPlace.has(key) && !halves.has(key)));
  const chosenKeys = [...incoming.keys()].filter(chosen);
  const whole = !late && chosenKeys.length === incoming.size;
  const missingPlace = !whole && chosenKeys.some((key) => incoming.get(key)?.picks === null);
  const picks = chosenKeys.flatMap((key) => incoming.get(key)?.picks ?? []);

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
              onCheckedChange={(checked) => setChoices((all) => ({ ...all, [key]: checked === true }))}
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
        {list && !whole && asksPlace.has(key) && chosen(key) ? (
          <PlaceField
            list={list}
            current={current.lists[list] ?? []}
            value={places[key] ?? null}
            onChange={(place) => setPlaces((all) => ({ ...all, [key]: place }))}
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
          disabled={!chosenKeys.length || missingPlace || (!whole && !picks.length)}
          onClick={() => onPreview(whole ? undefined : picks)}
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
