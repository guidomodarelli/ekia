/**
 * A proposal, change by change. When the document changed since it was written, each phrase that no longer matches says
 * what it says now and starts unchosen: nothing the person wrote is replaced unless they choose it.
 */
import type { ReactNode } from "react";
import { Link2, Pencil, Sparkles, Undo2 } from "lucide-react";
import { comparePieces, type FieldChange, type WordKind } from "../../comun/document-diff.ts";
import type { DocumentPieces, Pick, PieceList, PiecePlace } from "../../comun/document-pieces.ts";
import { Button } from "../../ui/button.tsx";
import { AutoGrowTextarea, Checkbox } from "../../ui/fields.tsx";
import { Notice } from "../../ui/notice.tsx";
import { commentsAbout, type AddressedText } from "./addressed-comments.ts";
import { excerpt, fieldName, passageKey, valueText } from "./history-model.ts";
import { linkedChanges, nameOf, splitChanges, type LinkedChanges } from "./linked-changes.ts";
import { PlaceField } from "./place-field.tsx";
import { chosenPicks, incomingChanges } from "./proposal-picks.ts";
import { VersionComparison, type ComparisonLayout } from "./version-comparison.tsx";

/** What the person already decided about a proposal. It is kept outside: looking at the preview does not forget it. */
export interface ProposalDecisions {
  edits?: Readonly<Record<string, string>>;
  choices: Readonly<Record<string, boolean>>;
  places: Readonly<Record<string, PiecePlace>>;
}
export const NOTHING_DECIDED: ProposalDecisions = { choices: {}, places: {} };

/**
 * The review.
 *
 * @param props the three texts, whether the document changed since the proposal was written, and what to do with it.
 *   `onPreview` gets no picks when the whole proposal goes in as it is, and which changes go in without the one they
 *   were written with.
 */
export function ProposalReview({
  original,
  proposal,
  current,
  addressed = [],
  late,
  layout,
  onLayoutChange,
  onPreview,
  onDiscard,
  onAskAgain,
  discarding,
  decided,
  onDecide,
  combination,
}: {
  original: DocumentPieces;
  proposal: DocumentPieces;
  current: DocumentPieces;
  /** What each change answers, for a proposal that resolves comments. */
  addressed?: readonly AddressedText[];
  late: boolean;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  onPreview: (picks: Pick[] | undefined, split: LinkedChanges[]) => void;
  onDiscard: () => void;
  /** Asks for that phrase again, over what it says now. Absent where nobody can be asked. */
  onAskAgain?: ((request: string) => void) | undefined;
  discarding: boolean;
  decided: ProposalDecisions;
  onDecide: (decided: ProposalDecisions) => void;
  /** What to do with the parts of several options. With it, nothing is chosen until the person does it. */
  combination?: ReactNode;
}) {
  const diff = comparePieces(original, proposal);
  const { choices, places, edits = {} } = decided;

  const changes = incomingChanges(diff, original, proposal, current);
  const actionable = changes.filter((change) => !change.absent || change.picks === null);
  const incoming = new Map(actionable.map((one) => [one.key, one]));
  // over the text it was written from, a proposal goes in as it is unless the person leaves something out
  const chosen = (key: string) => choices[key] ?? (!combination && (!late || incoming.get(key)?.safe === true));
  const chosenKeys = [...incoming.keys()].filter(chosen);
  const empty = chosenKeys.some((key) => edits[key]?.trim() === "");
  const whole =
    !chosenKeys.some((key) => edits[key] !== undefined) && !combination && !late && chosenKeys.length === incoming.size;
  const units = late ? [] : addressed.flatMap(({ unit }) => (unit ? [unit] : []));
  const picks = chosenPicks(actionable, chosen, places, units, edits);
  const missingPlace = !whole && picks === null;
  const split = splitChanges(
    linkedChanges(diff).filter(({ keys }) => keys.every((key) => incoming.has(key))),
    chosen,
  );
  // the chosen opening or closing only leaves when another one takes its place
  const needed = new Map(
    changes.flatMap(({ key, needs }) => (needs && chosen(key) && !chosen(needs) ? [[key, needs] as const] : [])),
  );
  const nameOfKey = (key: string) =>
    diff.lists
      .flatMap(({ list, passages }) => passages.map((change) => ({ key: passageKey(list, change), change })))
      .filter((one) => one.key === key)
      .map(({ change }) => nameOf(change))[0] ?? "";
  /** The changes this one goes with and that stay out. */
  function missingPartners(key: string): { key: string; name: string }[] {
    const needs = needed.get(key);
    if (needs) return [{ key: needs, name: nameOfKey(needs) }];
    if (!chosen(key)) return [];
    return split.flatMap(({ keys, names }) => {
      const own = keys.indexOf(key);
      return own < 0 ? [] : [{ key: keys[1 - own]!, name: names[1 - own]! }];
    });
  }

  const choice = (
    key: string,
    name: string,
    before: string,
    proposed: string,
    list?: PieceList,
    index?: number | null,
    action = "Usar esta versión",
  ) => {
    const change = incoming.get(key);
    if (!change)
      return (
        <p className="m-0 text-sm text-muted-foreground">
          Esta frase ya no está en la versión actual. No hace falta quitarla.
        </p>
      );
    const now = change.now;
    const draft = edits[key];
    const editable =
      !combination &&
      list !== "description" &&
      change.picks?.length !== 0 &&
      (index != null || key === "field:title" || key === "field:titulo");
    const partners = missingPartners(key);
    const answers = commentsAbout(addressed, list ?? key, before, proposed, index);
    return (
      <div className="grid w-full gap-2">
        {answers.length ? (
          <p className="m-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {answers.length === 1 ? "Resuelve tu comentario" : "Resuelve tus comentarios"}{" "}
            {answers.map((text) => `«${text}»`).join(" y ")}
          </p>
        ) : null}
        {change.absent ? (
          <p className="m-0 text-sm text-muted-foreground">
            La frase original ya no está. Elegí dónde insertar la propuesta.
          </p>
        ) : null}
        {now === null ? null : (
          <p className="m-0 border-l-2 border-warning pl-3 text-sm [overflow-wrap:anywhere]">
            <span className="font-medium">Texto actual:</span> {now}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex min-h-8 items-center gap-2 text-sm">
            <Checkbox
              checked={chosen(key)}
              onFocus={({ currentTarget }) => {
                if (currentTarget.matches(":focus-visible")) currentTarget.scrollIntoView({ block: "center" });
              }}
              onCheckedChange={(checked) => onDecide({ ...decided, choices: { ...choices, [key]: checked === true } })}
              aria-label={action === "Usar esta versión" ? `Sumar el cambio de ${name}` : `${action} ${name}`}
            />
            {action}
          </label>
          {editable ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={draft === undefined ? `Editar ${name}` : `Restablecer ${name}`}
              onClick={() => {
                if (draft !== undefined) {
                  const next = { ...edits };
                  delete next[key];
                  onDecide({ ...decided, edits: next });
                } else {
                  const initial = list ? proposed : String(proposal.fields[key.slice("field:".length)] ?? "");
                  onDecide({
                    ...decided,
                    choices: { ...choices, [key]: true },
                    edits: { ...edits, [key]: plainWords(initial) },
                  });
                }
              }}
            >
              {draft === undefined ? <Pencil aria-hidden="true" /> : <Undo2 aria-hidden="true" />}
              {draft === undefined ? "Editar" : "Restablecer"}
            </Button>
          ) : null}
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
        {draft !== undefined && chosen(key) ? (
          <>
            <AutoGrowTextarea
              autoFocus
              aria-label={`Tu versión de ${name}`}
              value={draft}
              aria-invalid={!draft.trim()}
              onChange={(event) => onDecide({ ...decided, edits: { ...edits, [key]: event.currentTarget.value } })}
            />
            {!draft.trim() ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                Escribí un texto o desmarcá el cambio.
              </p>
            ) : null}
          </>
        ) : null}
        {partners.length ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-l-2 border-warning pl-3 text-sm [overflow-wrap:anywhere]">
            <p className="m-0">
              <span className="font-medium">Va junto con</span> {partners.map((partner) => partner.name).join(" y ")}.{" "}
              {needed.has(key)
                ? "Sin ese cambio, este no puede entrar."
                : "Si entra uno solo, algo puede repetirse o faltar."}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onDecide({
                  ...decided,
                  choices: { ...choices, ...Object.fromEntries(partners.map((partner) => [partner.key, true])) },
                })
              }
            >
              <Link2 aria-hidden="true" />
              {partners.length > 1 ? "Sumar todos" : "Sumar los dos"}
            </Button>
          </div>
        ) : null}
        {list && !whole && incoming.get(key)?.picks === null && chosen(key) ? (
          <PlaceField
            allowBeforeFirst={!!combination}
            list={list}
            current={current.lists[list] ?? []}
            value={places[key] ?? null}
            onChange={(place) => onDecide({ ...decided, places: { ...places, [key]: place } })}
          />
        ) : null}
      </div>
    );
  };

  return (
    <>
      {late ? (
        <Notice tone="warning" title="La propuesta parte de una versión anterior.">
          Comparás el texto original con la propuesta. Elegí qué cambios sumar a la versión actual.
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
            const side = (left: WordKind) =>
              change.words
                .filter(({ kind }) => kind !== left)
                .map((run) => run.text)
                .join("");
            const [before, after] = [side("added"), side("removed")];
            // a phrase that only leaves is called by its own words
            const text = change.kind === "removed" ? before : after;
            return choice(
              passageKey(list, change),
              `«${excerpt(text)}»`,
              before,
              text,
              list,
              change.to,
              change.kind === "removed"
                ? "Quitar esta frase"
                : change.kind === "added"
                  ? "Incluir esta frase"
                  : change.kind === "moved"
                    ? "Mover esta frase"
                    : undefined,
            );
          },
          field: (change: FieldChange) =>
            choice(
              `field:${change.field}`,
              `«${fieldName(change.field)}»`,
              valueText(change.from),
              valueText(change.to),
            ),
        }}
      />
      <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-2 border-t border-border bg-popover py-3">
        {combination ?? (
          <>
            <Button
              disabled={empty || !chosenKeys.length || missingPlace || needed.size > 0 || (!whole && !picks?.length)}
              onClick={() => onPreview(whole ? undefined : (picks ?? []), split)}
            >
              Ver cómo queda
            </Button>
            <Button variant="outline" disabled={discarding} onClick={onDiscard}>
              {discarding ? "Descartando…" : "Descartar propuesta"}
            </Button>
            <p role="status" className="m-0 text-sm text-muted-foreground">
              {missingPlace
                ? "Falta elegir dónde va una frase."
                : needed.size
                  ? "Un cambio no puede entrar sin el que va con él."
                  : incoming.size === 0
                    ? "No quedan cambios para aplicar."
                    : incoming.size === 1
                      ? chosenKeys.length
                        ? "1 cambio elegido"
                        : "1 cambio disponible"
                      : `${chosenKeys.length} de ${incoming.size} cambios elegidos`}
            </p>
          </>
        )}
      </div>
    </>
  );
}

/** The words of a phrase without the marks of its key words. */
const plainWords = (text: string) => text.replaceAll(/[\uE000\uE001]/g, "").trim();
