/**
 * What changed between two versions, as rows: the sign, the words that changed inside each phrase and, folded, what
 * stayed the same. Signs, names and strikethrough say it besides the color.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { DocumentDiff, FieldChange, PassageChange, PassageKind, WordRun } from "../../comun/document-diff.ts";
import type { DocumentPieces, PieceList } from "../../comun/document-pieces.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { SegmentedControl } from "../../ui/tabs.tsx";
import { EMPHASIS, LIST_NAMES, fieldName, valueText } from "./history-model.ts";

const MARKS: Record<PassageKind, { sign: string; name: string; tone: string }> = {
  same: { sign: "", name: "Sin cambios", tone: "text-muted-foreground" },
  added: { sign: "+", name: "Agregado", tone: "text-success-foreground" },
  removed: { sign: "−", name: "Quitado", tone: "text-destructive" },
  changed: { sign: "±", name: "Modificado", tone: "text-foreground" },
  moved: { sign: "↕", name: "Cambió de lugar", tone: "text-foreground" },
};

export type ComparisonLayout = "inline" | "parallel";
const LAYOUTS = [
  { value: "inline", label: "En línea" },
  { value: "parallel", label: "En paralelo" },
] as const;

/** The words, with what changed marked and the key words in bold. */
export function Words({ runs }: { runs: readonly WordRun[] }) {
  let strong = false;
  return runs.map((run, index) => {
    const parts = run.text.split(/([\uE000\uE001])/).map((part, position) => {
      if (part === EMPHASIS.start || part === EMPHASIS.end) {
        strong = part === EMPHASIS.start;
        return null;
      }
      return strong && part ? <strong key={position}>{part}</strong> : part;
    });
    if (run.kind === "same") return <span key={index}>{parts}</span>;
    const Mark = run.kind === "added" ? "ins" : "del";
    return (
      <Mark
        key={index}
        className={
          run.kind === "added"
            ? "rounded-xs bg-success/20 underline decoration-success decoration-2 underline-offset-3"
            : "rounded-xs bg-destructive/10 line-through decoration-destructive"
        }
      >
        {parts}
      </Mark>
    );
  });
}

const visible = (runs: readonly WordRun[]) =>
  runs.some(({ kind, text }) => kind !== "same" && !/^[\uE000\uE001\s]*$/.test(text));

function BothSides({ runs, layout }: { runs: readonly WordRun[]; layout: ComparisonLayout }) {
  if (layout === "inline")
    return (
      <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <Words runs={runs} />
      </p>
    );
  const side = (hidden: WordRun["kind"]) => runs.filter(({ kind }) => kind !== hidden);
  return (
    <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
      <p className="m-0 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span className="sr-only">Antes: </span>
        <Words runs={side("added")} />
      </p>
      <p className="m-0 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span className="sr-only">Después: </span>
        <Words runs={side("removed")} />
      </p>
    </div>
  );
}

/** What identifies a change inside its comparison. */
export const passageKey = (list: PieceList, { from, to }: PassageChange) => `${list}:${from ?? ""}:${to ?? ""}`;

/** What each row can offer: recovering it, or choosing it in a proposal. */
export interface ComparisonActions {
  passage: (list: PieceList, change: PassageChange) => ReactNode;
  field: (change: FieldChange) => ReactNode;
}

function Row({
  kind,
  children,
  action,
  onFocusChange,
}: {
  kind: PassageKind;
  children: ReactNode;
  action: ReactNode;
  onFocusChange?: () => void;
}) {
  const mark = MARKS[kind];
  const nameId = useId();
  return (
    <li
      {...(kind === "same" ? {} : { "data-change": "", tabIndex: -1, "aria-describedby": nameId })}
      onFocus={onFocusChange}
      className="grid scroll-mt-4 grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 py-2.5 outline-offset-4"
    >
      <span aria-hidden="true" className={cn("text-lg leading-6 font-semibold select-none", mark.tone)}>
        {mark.sign}
      </span>
      <div className="min-w-0">
        {kind === "same" ? null : (
          <p id={nameId} className="m-0 text-xs text-muted-foreground">
            {mark.name}
          </p>
        )}
        {children}
        {action ? <div className="mt-1.5 flex flex-wrap items-center gap-2">{action}</div> : null}
      </div>
    </li>
  );
}

function Extras({
  change,
  list,
  before,
  after,
}: {
  change: PassageChange;
  list: PieceList;
  before: DocumentPieces;
  after: DocumentPieces;
}) {
  const from = change.from === null ? undefined : before.lists[list]?.[change.from];
  const to = change.to === null ? undefined : after.lists[list]?.[change.to];
  return (
    <>
      {change.kind === "changed" && !change.extras.length && !visible(change.words) ? (
        <p className="m-0 mt-1 text-sm text-muted-foreground">Cambió la palabra destacada.</p>
      ) : null}
      {change.extras.map((extra) => (
        <p key={extra} className="m-0 mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {fieldName(extra)}: <del>{valueText(from?.extra[extra])}</del> <ins>{valueText(to?.extra[extra])}</ins>
        </p>
      ))}
    </>
  );
}

/** Rows that stayed the same show from the first when they are this few: folding them would not save anything. */
const FOLD_FROM = 2;

function SameRows({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(count < FOLD_FROM);
  if (open) return children;
  return (
    <li className="py-1 pl-7">
      <Button variant="link" size="sm" className="h-auto px-0" aria-expanded={false} onClick={() => setOpen(true)}>
        Ver {count} partes sin cambios
      </Button>
    </li>
  );
}

/** Consecutive rows with the same fate: the ones without changes fold together. */
function grouped(passages: readonly PassageChange[]): PassageChange[][] {
  const groups: PassageChange[][] = [];
  for (const passage of passages) {
    const last = groups.at(-1);
    if (passage.kind === "same" && last?.[0]?.kind === "same") last.push(passage);
    else groups.push([passage]);
  }
  return groups;
}

/**
 * The comparison.
 *
 * @param props the difference, both documents in pieces and what each row offers.
 * @returns the rows, with the way to go from one change to the next.
 */
export function VersionComparison({
  diff,
  before,
  after,
  layout,
  onLayoutChange,
  actions,
}: {
  diff: DocumentDiff;
  before: DocumentPieces;
  after: DocumentPieces;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  actions?: ComparisonActions | undefined;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState(0);
  const total =
    diff.fields.length + diff.lists.flatMap(({ passages }) => passages.filter(({ kind }) => kind !== "same")).length;
  const rows = () => [...(root.current?.querySelectorAll<HTMLElement>("[data-change]") ?? [])];

  function go(step: 1 | -1): void {
    const all = rows();
    const next = Math.min(Math.max(position + step, 1), all.length);
    all[next - 1]?.focus({ preventScroll: true });
    all[next - 1]?.scrollIntoView?.({ block: "center" });
    setPosition(next);
  }
  const follow = () => setPosition(rows().findIndex((row) => row.contains(document.activeElement)) + 1);

  return (
    <div ref={root}>
      <div className="sticky top-0 z-1 flex flex-wrap items-center justify-between gap-2 bg-background py-2">
        <SegmentedControl
          label="Cómo ver los cambios"
          options={LAYOUTS}
          value={layout}
          onValueChange={onLayoutChange}
        />
        {total ? (
          <div className="flex items-center gap-1">
            <p className="m-0 text-sm text-muted-foreground tabular-nums" aria-live="polite">
              {position ? `${position} de ${total}` : total === 1 ? "1 cambio" : `${total} cambios`}
            </p>
            <IconButton
              label="Cambio anterior"
              icon={<ChevronUp />}
              size="icon-sm"
              disabled={position <= 1}
              onClick={() => go(-1)}
            />
            <IconButton
              label="Cambio siguiente"
              icon={<ChevronDown />}
              size="icon-sm"
              disabled={position >= total}
              onClick={() => go(1)}
            />
          </div>
        ) : null}
      </div>
      {diff.equal ? <p className="mt-4 mb-0 text-[15px] font-medium">Sin diferencias</p> : null}
      {diff.fields.length ? (
        <ul aria-label="Datos" className="m-0 list-none p-0">
          {diff.fields.map((change) => (
            <Row key={change.field} kind="changed" action={actions?.field(change)} onFocusChange={follow}>
              <h3 className="m-0 text-sm font-medium">{fieldName(change.field)}</h3>
              <BothSides
                layout={layout}
                runs={
                  change.words ?? [
                    { kind: "removed", text: valueText(change.from) },
                    { kind: "same", text: " " },
                    { kind: "added", text: valueText(change.to) },
                  ]
                }
              />
            </Row>
          ))}
        </ul>
      ) : null}
      {diff.lists.map(({ list, passages }) =>
        passages.length ? (
          <section key={list} aria-label={LIST_NAMES[list]} className="mt-5">
            <h3 className="m-0 text-sm font-medium">{LIST_NAMES[list]}</h3>
            <ul className="m-0 list-none p-0">
              {grouped(passages).map((group) => {
                const shown = group.map((change) => (
                  <Row
                    key={passageKey(list, change)}
                    kind={change.kind}
                    action={actions?.passage(list, change)}
                    onFocusChange={follow}
                  >
                    <BothSides runs={change.words} layout={layout} />
                    <Extras change={change} list={list} before={before} after={after} />
                  </Row>
                ));
                return group[0]!.kind === "same" ? (
                  <SameRows key={`same-${passageKey(list, group[0]!)}`} count={group.length}>
                    {shown}
                  </SameRows>
                ) : (
                  shown
                );
              })}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
