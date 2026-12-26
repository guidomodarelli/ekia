/**
 * The list view, like Finder: one row per video with its columns, sortable by tapping a column's name. A click picks
 * one, Cmd/Ctrl+click adds or removes, Shift+click picks a range, double click opens, a right click opens its menu. On a
 * touch screen a tap opens (or, with something selected, adds or removes). ↑↓, Space (preview) and Enter are handled
 * by the page. Columns that do not fit hide from the right as the list gets narrower (container queries).
 */
import type { MouseEvent } from "react";
import { useVideoGestures } from "./use-video-gestures.ts";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "cn";
import { Button, IconButton } from "../../../ui/button.tsx";
import { StatusDot } from "../../../ui/status.tsx";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { MoreIcon, PinIcon } from "../../components/icons.tsx";
import { AttentiveLine } from "./attentive-line.tsx";
import { useLibrary } from "./library-context.tsx";
import { formatDuration, formatListDate, timeAgo } from "./library-format.ts";
import { LIST_COLUMNS, folderName, folderOf, statusLabel, type ListColumn } from "./library-model.ts";
import { VideoMenu } from "./video-menus.tsx";

/** Whether the screen is touch only (a tap opens instead of selecting). */
export const isTouchScreen = (): boolean => typeof matchMedia === "function" && matchMedia("(hover: none)").matches;

/** Where a click on a row's own «⋯» lands: it does not select. */
const ROW_MORE_ATTRIBUTE = "data-row-more";

const CELL = "flex-none min-w-0 overflow-hidden px-2 text-ellipsis whitespace-nowrap";
/** The secondary columns' text, lighter (white on a selected row). */
const SECONDARY = "text-xs text-muted-foreground group-aria-selected/row:text-primary-foreground/80";

/** Each column's width and when it hides (the list's own width, not the window's). */
const COLUMN_CLASS: Record<ListColumn, string> = {
  nom: "flex flex-1 items-center gap-2.5 pl-0",
  est: "flex w-[140px] items-center gap-2 @max-[480px]:w-[26px]",
  fec: "w-[168px] @max-[620px]:hidden",
  dur: "w-[76px] text-right @max-[480px]:hidden",
  car: "w-[170px] @max-[1000px]:hidden",
  com: "w-[110px] text-right @max-[1000px]:hidden",
  vis: "w-[76px] text-right @max-[760px]:hidden",
};
const MORE_COLUMN = "flex w-[34px] justify-center px-0";
/** The columns whose header aligns to the right (numbers). */
const RIGHT_ALIGNED: readonly ListColumn[] = ["dur", "com", "vis"];

function ListRow({
  video,
  items,
  showFolder,
}: {
  video: LibraryVideo;
  items: readonly LibraryVideo[];
  showFolder: boolean;
}) {
  const library = useLibrary();
  const { menuOpen, setMenuOpen, handlers } = useVideoGestures(video);
  const { vid } = video;
  const title = video.title || "Sin título";
  const isVertical = Number(video.w) > 0 && Number(video.h) > Number(video.w);
  const selected = library.selection.has(vid);
  const touch = isTouchScreen();
  const select = (event: MouseEvent) => {
    const { selection } = library;
    const order = library.visibleOrder;
    if (isTouchScreen() && !selection.size && !event.shiftKey) {
      library.openVideo(vid, items);
      return;
    }
    if (event.shiftKey)
      selection.selectRange(selection.anchor(order) ?? vid, vid, order, event.metaKey || event.ctrlKey);
    else if (event.metaKey || event.ctrlKey || isTouchScreen()) selection.toggle(vid);
    else selection.selectOnly(vid);
    selection.setCursor(vid);
  };
  /**
   * Whether a click is not the row's own: on its «⋯», or inside its menu (React passes the events of the menu, which
   * floats in a portal, through the row).
   */
  const onRowMore = (event: MouseEvent) =>
    !event.currentTarget.contains(event.target as Node) ||
    !!(event.target as Element).closest(`[${ROW_MORE_ATTRIBUTE}]`);
  return (
    <div
      role="row"
      {...handlers}
      style={{ touchAction: "pan-y pinch-zoom" }}
      className="group/row flex h-10 scroll-mt-[84px] scroll-mb-24 items-center border-b border-border pr-1 pl-2 text-[13.5px] text-foreground hover:bg-muted aria-selected:bg-primary aria-selected:text-primary-foreground data-[dragging]:opacity-45"
      data-vid={vid}
      aria-selected={selected}
      draggable={!touch}
      onClick={(event) => {
        if (!onRowMore(event)) select(event);
      }}
      onDoubleClick={(event) => {
        if (onRowMore(event) || event.shiftKey || event.metaKey || event.ctrlKey) return;
        library.openVideo(vid, items);
      }}
      onContextMenu={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        if (!library.selection.has(vid)) library.selection.selectOnly(vid);
        setMenuOpen(true);
      }}
      onDragStart={(event) => {
        if (!library.selection.has(vid)) library.selection.selectOnly(vid);
        library.startDrag(video, event);
      }}
      onDragEnd={() => library.endDrag()}
    >
      <div role="gridcell" className={cn(CELL, COLUMN_CLASS.nom)}>
        <span className="flex w-[50px] flex-none justify-center">
          <span className={cn("block h-7 overflow-hidden rounded bg-muted", isVertical ? "w-4" : "w-[50px]")}>
            <img
              src={`/thumb/${vid}`}
              alt=""
              loading="lazy"
              draggable={false}
              className="block size-full object-cover"
              onError={(event) => event.currentTarget.remove()}
            />
          </span>
        </span>
        <span className="min-w-[6em] flex-[0_1_auto] truncate font-medium" title={video.title || ""}>
          {title}
        </span>
        {video.pinnedAt ? (
          <span
            className="flex flex-none text-primary group-aria-selected/row:text-primary-foreground"
            title="Fijado arriba"
          >
            <PinIcon className="size-[13px]" />
          </span>
        ) : null}
        <AttentiveLine description={library.attentiveFor(vid)} compact onOpenNewVersion={library.openAddress} />
      </div>
      <div role="gridcell" className={cn(CELL, COLUMN_CLASS.est)}>
        <StatusDot
          tone={video.status ?? "none"}
          className="group-aria-selected/row:ring-[1.5px] group-aria-selected/row:ring-primary-foreground"
        />
        <span className="truncate @max-[480px]:hidden">{statusLabel(video.status)}</span>
      </div>
      <div role="gridcell" className={cn(CELL, COLUMN_CLASS.fec, SECONDARY)} title={timeAgo(video.created)}>
        {formatListDate(video.created)}
      </div>
      <div role="gridcell" className={cn(CELL, COLUMN_CLASS.dur, SECONDARY)}>
        {video.duration ? formatDuration(Number(video.duration)) : "—"}
      </div>
      {showFolder ? (
        <div role="gridcell" className={cn(CELL, COLUMN_CLASS.car, SECONDARY)}>
          {folderOf(video, library.folders) ? folderName(video.folder, library.folders) : "—"}
        </div>
      ) : null}
      <div role="gridcell" className={cn(CELL, COLUMN_CLASS.com, SECONDARY)}>
        {Number(video.comments) || 0}
      </div>
      <div role="gridcell" className={cn(CELL, COLUMN_CLASS.vis, SECONDARY)}>
        {Number(video.views) || 0}
      </div>
      <div role="gridcell" className={cn(CELL, MORE_COLUMN)}>
        <VideoMenu
          video={video}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          trigger={
            <IconButton
              size="icon-sm"
              {...{ [ROW_MORE_ATTRIBUTE]: "" }}
              className="opacity-0 group-hover/row:opacity-100 group-aria-selected/row:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
              label={`Más opciones de «${title}»`}
              icon={<MoreIcon className="size-4" />}
            />
          }
        />
      </div>
    </div>
  );
}

/**
 * A section's rows.
 *
 * @param props the rows shown (sorted and cut by «Ver más»), the whole section (for «Siguiente») and whether the
 *   «Carpeta» column shows.
 * @returns the list.
 */
export function VideoList({
  items,
  section,
  showFolder,
}: {
  items: readonly LibraryVideo[];
  section: readonly LibraryVideo[];
  showFolder: boolean;
}) {
  const library = useLibrary();
  const { listSort } = library;
  const columns = LIST_COLUMNS.filter((column) => column.column !== "car" || showFolder);
  return (
    <div role="grid" aria-label="Videos" className="@container select-none [-webkit-user-select:none]">
      <div role="row" className="flex h-8 items-center border-b border-border pr-1 pl-2">
        {columns.map((column) => {
          const isSorted = listSort.column === column.column;
          return (
            <div
              key={column.column}
              role="columnheader"
              className={cn(CELL, COLUMN_CLASS[column.column], column.column === "est" && "@max-[480px]:invisible")}
              aria-sort={isSorted ? (listSort.direction > 0 ? "ascending" : "descending") : undefined}
            >
              {/* ReUI's ghost button, stretched over the cell's padding so its text lines up with the rows' */}
              <Button
                variant="ghost"
                size="xs"
                className={cn(
                  "-mx-2 flex w-[calc(100%+1rem)] justify-start text-muted-foreground",
                  isSorted && "text-foreground",
                  RIGHT_ALIGNED.includes(column.column) && "justify-end",
                )}
                onClick={() =>
                  library.setListSort({
                    column: column.column,
                    direction: isSorted ? (listSort.direction > 0 ? -1 : 1) : column.firstDirection,
                  })
                }
              >
                {column.label}
                {isSorted ? (
                  listSort.direction > 0 ? (
                    <ArrowUp aria-hidden="true" />
                  ) : (
                    <ArrowDown aria-hidden="true" />
                  )
                ) : null}
              </Button>
            </div>
          );
        })}
        <div role="columnheader" className={cn(CELL, MORE_COLUMN)} aria-label="Acciones" />
      </div>
      {items.map((video) => (
        <ListRow key={video.vid} video={video} items={section} showFolder={showFolder} />
      ))}
    </div>
  );
}
