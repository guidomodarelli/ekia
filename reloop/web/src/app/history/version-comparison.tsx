/** Compara frases completas sin mezclar el texto anterior con el nuevo. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { DocumentDiff, FieldChange, PassageChange, PassageKind, WordRun } from "../../comun/document-diff.ts";
import type { DocumentPieces, PieceList } from "../../comun/document-pieces.ts";
import { readWords } from "../../comun/document-selection.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { SegmentedControl } from "../../ui/tabs.tsx";
import { passageKey, EMPHASIS, LIST_NAMES, fieldName, valueText } from "./history-model.ts";

const LABELS: Record<PassageKind, string> = {
  same: "Sin cambios",
  added: "Se agrega",
  removed: "Se quita",
  changed: "Se reescribe",
  moved: "Cambia de lugar",
};

export type ComparisonLayout = "inline" | "parallel";
const LAYOUTS = [
  { value: "inline", label: "Por frase" },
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
    return run.kind === "added" ? (
      <ins
        key={index}
        className="rounded-xs bg-success/20 text-success-foreground dark:text-success decoration-success underline-offset-4"
      >
        {parts}
      </ins>
    ) : (
      <del
        key={index}
        className="rounded-xs bg-destructive/10 text-destructive-foreground dark:text-destructive decoration-destructive/60"
      >
        {parts}
      </del>
    );
  });
}

const visible = (runs: readonly WordRun[]) =>
  runs.some(({ kind, text }) => kind !== "same" && !/^[\uE000\uE001\s]*$/.test(text));

function BothSides({ runs, layout }: { runs: readonly WordRun[]; layout: ComparisonLayout }) {
  const before = runs.filter(({ kind }) => kind !== "added");
  const after = runs.filter(({ kind }) => kind !== "removed");
  const hasBoth = before.some((run) => run.text.trim()) && after.some((run) => run.text.trim());
  if (!visible(runs))
    return (
      <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <Words runs={after} />
      </p>
    );
  if (!hasBoth)
    return (
      <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <Words runs={runs} />
      </p>
    );
  return (
    <div className={cn("grid min-w-0 grid-cols-1 gap-x-6 gap-y-2", layout === "parallel" && "sm:grid-cols-2")}>
      <div className="min-w-0 text-muted-foreground">
        <span className="text-xs">Antes</span>
        <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          <Words runs={before} />
        </p>
      </div>
      <div className="min-w-0">
        <span className="text-xs text-muted-foreground">Después</span>
        <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          <Words runs={after} />
        </p>
      </div>
    </div>
  );
}

/** What each row can offer: recovering it, or choosing it in a proposal. */
export interface ComparisonActions {
  beside?: boolean;
  passage: (list: PieceList, change: PassageChange) => ReactNode;
  field: (change: FieldChange) => ReactNode;
}

/** What someone said about a phrase of the older version. The comparison opens on it. */
export interface PassageNote {
  list: PieceList;
  /** Its place in the older version, or null to look for the words. */
  index: number | null;
  quote: string;
  text: string;
}

function Row({
  kind,
  paired,
  beside,
  children,
  action,
  note,
  onFocusChange,
}: {
  kind: PassageKind;
  paired?: boolean;
  beside?: boolean | undefined;
  note?: string | undefined;
  children: ReactNode;
  action: ReactNode;
  onFocusChange?: () => void;
}) {
  const label = LABELS[kind];
  const sign = kind === "added" ? "+" : kind === "removed" ? "−" : null;
  const nameId = useId();
  const row = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (!note) return;
    row.current?.focus({ preventScroll: true });
    row.current?.scrollIntoView?.({ block: "center" });
  }, [note]);
  return (
    <li
      ref={row}
      {...(note ? { tabIndex: -1 } : {})}
      {...(kind === "same" ? {} : { "data-change": "", tabIndex: -1, "aria-describedby": nameId })}
      onFocus={onFocusChange}
      className={cn(
        "min-w-0 scroll-mt-14 py-1.5 text-base leading-relaxed outline-offset-4",
        !paired && "col-span-full",
        kind === "same" && "text-muted-foreground",
        (sign || beside) && "flex items-start",
      )}
    >
      {beside ? (
        <div className="mr-2 flex w-7 shrink-0 flex-col items-center gap-1 pointer-coarse:w-10">{action}</div>
      ) : null}
      {sign ? (
        <span
          aria-hidden="true"
          className={cn(
            "w-5 shrink-0 font-mono font-semibold",
            kind === "added"
              ? "text-success-foreground dark:text-success"
              : "text-destructive-foreground dark:text-destructive",
          )}
        >
          {sign}
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        {kind === "same" ? null : (
          <p
            id={nameId}
            className={sign || kind === "changed" ? "sr-only" : "m-0 mb-1 text-xs font-medium text-muted-foreground"}
          >
            {label}
          </p>
        )}
        {children}
        {note ? <p className="m-0 mt-1.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">{note}</p> : null}
        {!beside && action ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 empty:hidden">{action}</div>
        ) : null}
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
          {fieldName(extra)} · Antes {valueText(from?.extra[extra])} · Después {valueText(to?.extra[extra])}
        </p>
      ))}
    </>
  );
}

/** Tres frases a cada lado del cambio. Solo se pliega el tramo lejano. */
const CONTEXT = 3;

function SameRows({
  leading,
  trailing,
  shown,
  children,
}: {
  leading: boolean;
  trailing: boolean;
  shown: boolean;
  children: ReactNode[];
}) {
  const [open, setOpen] = useState(shown);
  const start = leading ? CONTEXT : 0;
  const end = children.length - (trailing ? CONTEXT : 0);
  const count = end - start;
  if (count < 2) return children;
  return (
    <>
      {children.slice(0, start)}
      <li className="col-span-full flex items-center gap-3 py-2 after:h-px after:flex-1 after:bg-border">
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0 text-xs text-muted-foreground"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Ocultar" : "Ver"} {count} partes sin cambios
        </Button>
      </li>
      {open ? children.slice(start, end) : null}
      {children.slice(end)}
    </>
  );
}

/** Consecutive rows with the same fate: the ones without changes fold together. */
function grouped(passages: readonly PassageChange[]): PassageChange[][] {
  const groups: PassageChange[][] = [];
  for (const passage of passages) {
    const last = groups.at(-1);
    if (passage.kind === "added" && last?.length === 1 && last[0]?.kind === "removed") last.push(passage);
    else if (passage.kind === "same" && last?.[0]?.kind === "same") last.push(passage);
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
  note,
}: {
  diff: DocumentDiff;
  before: DocumentPieces;
  after: DocumentPieces;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  actions?: ComparisonActions | undefined;
  note?: PassageNote | undefined;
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
  const noted = note
    ? (note.index ?? before.lists[note.list]?.findIndex(({ text }) => readWords(text).includes(readWords(note.quote))))
    : undefined;
  const noteOf = (list: PieceList, change: PassageChange) =>
    note && list === note.list && change.from === noted ? note.text : undefined;
  const follow = () => setPosition(rows().findIndex((row) => row.contains(document.activeElement)) + 1);

  return (
    <div ref={root}>
      <div className="sticky top-0 z-1 flex flex-wrap items-center justify-between gap-2 bg-popover py-2">
        <div className="hidden sm:block">
          <SegmentedControl
            label="Cómo ver los cambios"
            options={LAYOUTS}
            value={layout}
            onValueChange={onLayoutChange}
          />
        </div>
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
            <Row
              key={change.field}
              kind="changed"
              beside={actions?.beside}
              action={actions?.field(change)}
              onFocusChange={follow}
            >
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
      {diff.lists.map(({ list, passages, changed }) =>
        passages.length && (changed || note?.list === list || !actions) ? (
          <section key={list} aria-label={LIST_NAMES[list]} className="mt-4">
            <h3 className="m-0 text-sm font-medium">{LIST_NAMES[list]}</h3>
            <ul className="m-0 grid list-none grid-cols-1 gap-x-6 p-0 sm:grid-cols-2">
              {grouped(passages).map((group, index, groups) => {
                const pair = layout === "parallel" && group[0]?.kind === "removed" && group.length === 2;
                const shown = group.map((change) => (
                  <Row
                    key={passageKey(list, change)}
                    paired={pair}
                    beside={actions?.beside}
                    kind={change.kind}
                    note={noteOf(list, change)}
                    action={actions?.passage(list, change)}
                    onFocusChange={follow}
                  >
                    <BothSides runs={change.words} layout={layout} />
                    <Extras change={change} list={list} before={before} after={after} />
                  </Row>
                ));
                return group[0]!.kind === "same" ? (
                  <SameRows
                    key={`same-${passageKey(list, group[0]!)}`}
                    leading={index > 0}
                    trailing={index < groups.length - 1}
                    shown={group.some((change) => noteOf(list, change))}
                  >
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
