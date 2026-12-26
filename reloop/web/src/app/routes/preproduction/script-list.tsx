/**
 * «Tus guiones»: one row per script (title, length, words, hooks, when Claude wrote it and whether it is recorded),
 * with a trash button and a check to select several. With a selection, a click (or Shift/⌘/Ctrl+click on a row)
 * selects instead of opening, and a bar at the bottom deletes them all or picks all or none.
 */
import { useRef, useState, type MouseEvent } from "react";
import { cn } from "cn";
import { CircleCheck, MessageSquare, Video } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Checkbox } from "../../../ui/fields.tsx";
import { Badge } from "../../../ui/badge.tsx";
import { recentScripts, type ScriptFilter } from "./script-filters.ts";
import { ScriptStatusBadge, SCRIPT_STATUS_LABELS } from "./script-status.tsx";
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import { useRaisedNotices } from "../../../ui/toaster.tsx";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { SelectIcon, TrashIcon } from "../../components/icons.tsx";
import { ScriptTags } from "./script-overview.tsx";
import { durationRange, formatScriptDate, scriptHtml } from "./script-text.ts";

/** The selected scripts, with the last one touched as the anchor for Shift. */
export interface ScriptSelection {
  ids: readonly string[];
  has: (id: string) => boolean;
  /** Toggles one, or with `range` selects from the anchor to it (`add` keeps what was selected). */
  pick: (id: string, order: readonly string[], options: { range: boolean; add: boolean }) => void;
  setAll: (ids: readonly string[]) => void;
  clear: () => void;
  /** Drops the ids that are no longer in the list. */
  keepOnly: (ids: readonly string[]) => void;
}

/**
 * The page's selection of scripts, empty at first.
 *
 * @returns the selected ids and how to change them.
 */
export function useScriptSelection(): ScriptSelection {
  const [ids, setIds] = useState<readonly string[]>([]);
  const anchor = useRef<string | null>(null);
  return {
    ids,
    has: (id) => ids.includes(id),
    pick: (id, order, { range, add }) => {
      if (range) {
        const from = anchor.current && order.includes(anchor.current) ? anchor.current : id;
        const positions = [order.indexOf(from), order.indexOf(id)];
        const inRange = order.slice(Math.min(...positions), Math.max(...positions) + 1);
        setIds((current) => [...new Set([...(add ? current : []), ...inRange])]);
        anchor.current = from;
      } else {
        setIds((current) => (current.includes(id) ? current.filter((one) => one !== id) : [...current, id]));
        anchor.current = id;
      }
    },
    setAll: (all) => setIds([...all]),
    clear: () => {
      setIds([]);
      anchor.current = null;
    },
    keepOnly: (present) =>
      setIds((current) => {
        const kept = current.filter((id) => present.includes(id));
        return kept.length === current.length ? current : kept;
      }),
  };
}

/** The API's word count includes G1 and the shared lines, even when the script has multiple openings. */
function metaOf(script: ScriptSummary) {
  const hooks = script.ganchos ?? 1;
  const details = [
    `${script.palabras ?? 0} palabras${hooks > 1 ? " con G1" : ""}`,
    hooks > 1 ? `${hooks} ganchos` : "",
    script.creado ? formatScriptDate(script.creado) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <span className="whitespace-nowrap">{durationRange(script.segundos)?.label ?? "Duración libre"}</span>
      {" · "}
      {details}
    </>
  );
}

/**
 * The list.
 *
 * @param props the scripts, the selection, how to open one and how to delete.
 * @returns the section, or nothing without scripts.
 */
export function ScriptList({
  scripts,
  counts,
  activeFilter,
  toggleFilter,
  selection,
  onOpen,
  onDelete,
}: {
  scripts: readonly ScriptSummary[];
  counts: Record<ScriptFilter, number>;
  activeFilter: ScriptFilter | null;
  toggleFilter: (filter: ScriptFilter) => void;
  selection: ScriptSelection;
  onOpen: (id: string) => void;
  onDelete: (ids: string[]) => void;
}) {
  const [isNew] = useState(recentScripts);
  if (!scripts.length) return null;
  const filters = [
    { filter: "ready", Icon: Video, label: `${counts.ready} por grabar` },
    { filter: "review", Icon: MessageSquare, label: `${SCRIPT_STATUS_LABELS[SCRIPT_STATE.review]} ${counts.review}` },
    { filter: "recorded", Icon: CircleCheck, label: `${counts.recorded} grabado${counts.recorded === 1 ? "" : "s"}` },
  ] as const;
  const order = scripts.map((script) => script.id);
  const selecting = selection.ids.length > 0;

  function onRowClick(event: MouseEvent, id: string): void {
    const modifier = event.metaKey || event.ctrlKey;
    if (event.shiftKey || modifier || selecting) {
      event.preventDefault();
      selection.pick(id, order, { range: event.shiftKey, add: modifier || selecting });
      return;
    }
    onOpen(id);
  }

  return (
    <section className="mt-8">
      <div className="mx-1 mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto basis-full text-[17px] leading-tight font-semibold sm:basis-auto">Tus guiones</h2>
        {filters.map(({ filter, Icon, label }) =>
          counts[filter] > 0 ? (
            <Button
              key={filter}
              size="sm"
              variant={filter === activeFilter ? "default" : "outline"}
              aria-pressed={filter === activeFilter}
              onClick={() => toggleFilter(filter)}
            >
              <Icon aria-hidden="true" />
              {label}
            </Button>
          ) : null,
        )}
      </div>
      <ul className="m-0 list-none border-y border-border p-0" aria-label="Tus guiones">
        {scripts.map((script) => {
          const selected = selection.has(script.id);
          return (
            <li
              key={script.id}
              data-id={script.id}
              className={cn(
                "group/row flex items-center border-t border-border pr-2.5 first:border-t-0",
                selected ? "bg-primary/10" : "hover:bg-muted/50",
              )}
              onMouseDown={(event) => {
                if (event.shiftKey) event.preventDefault(); // so Shift does not select text
              }}
            >
              <Checkbox
                checked={selected}
                title="Elegir (con Shift elegís varios seguidos)"
                aria-label="Elegir este guion"
                onClick={(event) => selection.pick(script.id, order, { range: event.shiftKey, add: true })}
                className={cn(
                  "ml-4 shrink-0 transition-opacity",
                  selecting || selected
                    ? "opacity-100"
                    : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
                )}
              />
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2.5 bg-transparent py-3.5 pr-2.5 pl-3 text-left sm:gap-3.5 sm:py-4 sm:pr-4.5"
                onClick={(event) => onRowClick(event, script.id)}
              >
                <span className="min-w-0 grow basis-full sm:basis-0">
                  <span
                    className="block text-base leading-tight font-semibold [overflow-wrap:anywhere] [&_em]:font-bold [&_em]:text-primary [&_em]:not-italic"
                    dangerouslySetInnerHTML={{ __html: scriptHtml(script.titulo) || "Guion sin título" }}
                  />{" "}
                  <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                    {isNew(script) ? <Badge>Nuevo</Badge> : null}
                    <ScriptTags intencion={script.intencion} forma={script.forma} />{" "}
                    <span className="min-w-0 text-[13px] text-muted-foreground">{metaOf(script)}</span>
                  </span>
                </span>{" "}
                <ScriptStatusBadge state={script.estado} />
              </button>
              <IconButton
                label="Borrar este guion"
                icon={<TrashIcon />}
                className="shrink-0"
                onClick={() => onDelete([script.id])}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The bar at the bottom while scripts are selected. It lifts the notices above it.
 *
 * @param props the selection, all the scripts' ids and how to delete.
 * @returns the toolbar.
 */
export function ScriptBulkBar({
  selection,
  allIds,
  onDelete,
}: {
  selection: ScriptSelection;
  allIds: readonly string[];
  onDelete: (ids: string[]) => void;
}) {
  useRaisedNotices(true);
  const count = selection.ids.length;
  const allChosen = count > 0 && count === allIds.length;
  return (
    <div
      role="toolbar"
      aria-label="Guiones seleccionados"
      className="dark fixed bottom-2.5 left-1/2 z-(--layer-bar) flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-background p-2 text-foreground shadow-lg sm:bottom-[22px] sm:py-2 sm:pr-2 sm:pl-4 md:left-[calc(50%+128px)] md:max-w-[calc(100vw-280px)]"
    >
      <span className="mb-1 w-full text-center text-sm font-medium whitespace-nowrap sm:mr-2 sm:mb-0 sm:w-auto">
        {count === 1 ? "1 guion seleccionado" : `${count} guiones seleccionados`}
      </span>
      <Button variant="outline" onClick={() => (allChosen ? selection.clear() : selection.setAll(allIds))}>
        <SelectIcon />
        {allChosen ? "Ninguno" : "Elegir todos"}
      </Button>
      <Button variant="destructive" onClick={() => onDelete([...selection.ids])}>
        <TrashIcon />
        Borrar
      </Button>
      <Button variant="ghost" onClick={() => selection.clear()}>
        Cancelar
      </Button>
    </div>
  );
}
