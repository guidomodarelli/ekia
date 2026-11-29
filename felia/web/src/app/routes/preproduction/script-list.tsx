/**
 * «Tus guiones»: one row per script (title, length, words, hooks, when Claude wrote it and whether it is recorded),
 * with a trash button and a check to select several. With a selection, a click (or Shift/⌘/Ctrl+click on a row)
 * selects instead of opening, and a bar at the bottom deletes them all or picks all or none.
 */
import { useRef, useState, type MouseEvent } from "react";
import { cn } from "cn";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Checkbox } from "../../../ui/fields.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { useRaisedNotices } from "../../../ui/toaster.tsx";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { SelectIcon, TrashIcon } from "../../components/icons.tsx";
import { formatScriptDate, scriptHtml } from "./script-text.ts";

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

/** A row's second line: «30 s · 60 palabras · 2 ganchos · hoy 14:05». */
const metaOf = (script: ScriptSummary): string =>
  [
    `${script.segundos ?? "–"} s`,
    `${script.palabras ?? 0} palabras`,
    (script.ganchos ?? 1) > 1 ? `${script.ganchos} ganchos` : "",
    script.creado ? formatScriptDate(script.creado) : "",
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * The list.
 *
 * @param props the scripts, the open one, the selection, how to open one and how to delete.
 * @returns the section, or nothing without scripts.
 */
export function ScriptList({
  scripts,
  openId,
  selection,
  onOpen,
  onDelete,
}: {
  scripts: readonly ScriptSummary[];
  openId: string | null;
  selection: ScriptSelection;
  onOpen: (id: string) => void;
  onDelete: (ids: string[]) => void;
}) {
  if (!scripts.length) return null;
  const order = scripts.map((script) => script.id);
  const toRecord = scripts.filter((script) => script.estado !== "grabado").length;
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
    <section className="mt-12">
      <div className="mx-1 mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[17px] leading-tight font-semibold">Tus guiones</h2>
        <p className="text-xs font-medium text-ink-mute">{toRecord} por grabar</p>
      </div>
      <ul className="m-0 list-none border-y border-line p-0" aria-label="Tus guiones">
        {scripts.map((script) => {
          const selected = selection.has(script.id);
          const recorded = script.estado === "grabado";
          return (
            <li
              key={script.id}
              data-id={script.id}
              className={cn(
                "group/row flex items-center border-t border-line-soft pr-2.5 first:border-t-0",
                selected ? "bg-brand text-white" : openId === script.id ? "bg-line-soft" : "hover:bg-white/55",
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
                  "ml-4 size-[22px] shrink-0 rounded-[7px] transition-opacity",
                  selecting || selected
                    ? "opacity-100"
                    : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
                  selected && "data-checked:border-white data-checked:bg-white data-checked:text-brand",
                )}
              />
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 bg-transparent py-3.5 pr-2.5 pl-3 text-left sm:gap-3.5 sm:py-4 sm:pr-4.5"
                onClick={(event) => onRowClick(event, script.id)}
              >
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block text-base leading-tight font-semibold [overflow-wrap:anywhere] [&_em]:font-bold [&_em]:not-italic",
                      selected ? "[&_em]:text-white" : "[&_em]:text-brand",
                    )}
                    dangerouslySetInnerHTML={{ __html: scriptHtml(script.titulo) || "Guion sin título" }}
                  />
                  <span
                    className={cn("mt-0.5 block text-[13px]", selected ? "text-white/80" : "text-muted-foreground")}
                  >
                    {metaOf(script)}
                  </span>
                </span>
                <StatusBadge
                  tone={recorded ? "approved" : "review"}
                  className={cn(selected && "bg-white/20 text-white")}
                >
                  {recorded ? "Grabado" : "Por grabar"}
                </StatusBadge>
              </button>
              <IconButton
                label="Borrar este guion"
                icon={<TrashIcon />}
                className={cn(
                  "shrink-0 rounded-[10px]",
                  selected
                    ? "text-white/80 hover:bg-white/20 hover:text-white"
                    : "text-ink-mute hover:bg-status-rejected-soft hover:text-status-rejected-foreground",
                )}
                onClick={() => onDelete([script.id])}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A button of the dark selection bar. */
const BAR_BUTTON = "h-9 rounded-[9px] border-transparent bg-paper/10 text-paper hover:bg-paper/20 max-[480px]:h-11";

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
      className="fixed bottom-2.5 left-1/2 z-(--layer-bar) flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-[14px] bg-ink p-2 text-paper shadow-[0_8px_28px_rgba(0,0,0,0.22)] sm:bottom-[22px] sm:py-2 sm:pr-2 sm:pl-4 md:left-[calc(50%+128px)] md:max-w-[calc(100vw-280px)]"
    >
      <span className="mb-1 w-full text-center text-sm font-medium whitespace-nowrap sm:mr-2 sm:mb-0 sm:w-auto">
        {count === 1 ? "1 guion seleccionado" : `${count} guiones seleccionados`}
      </span>
      <Button
        variant="outline"
        size="sm"
        className={BAR_BUTTON}
        onClick={() => (allChosen ? selection.clear() : selection.setAll(allIds))}
      >
        <SelectIcon className="size-[15px]" />
        {allChosen ? "Ninguno" : "Elegir todos"}
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn(BAR_BUTTON, "hover:bg-record")}
        onClick={() => onDelete([...selection.ids])}
      >
        <TrashIcon className="size-[15px]" />
        Borrar
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn(BAR_BUTTON, "bg-transparent text-paper/70 hover:bg-paper/10 hover:text-white")}
        onClick={() => selection.clear()}
      >
        Cancelar
      </Button>
    </div>
  );
}
