/**
 * The list view, like Finder: one row per video with its columns, sortable by tapping a column's name. A click picks
 * one, Cmd/Ctrl+click adds or removes, Shift+click picks a range, double click opens. On a touch screen a tap opens
 * (or, with something selected, adds or removes). ↑↓, Space (preview) and Enter are handled by the page.
 */
import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { MoreIcon, PinIcon } from "../../components/icons.tsx";
import { AttentiveLine } from "./attentive-line.tsx";
import { useLibrary } from "./library-context.tsx";
import { formatDuration, formatListDate, timeAgo } from "./library-format.ts";
import { LIST_COLUMNS, STATUSES, folderName, folderOf, statusLabel, type ListColumn } from "./library-model.ts";
import styles from "./video-list.module.css";

/** Whether the screen is touch only (a tap opens instead of selecting). */
export const isTouchScreen = (): boolean => typeof matchMedia === "function" && matchMedia("(hover: none)").matches;

function ListRow(props: { video: LibraryVideo; items: readonly LibraryVideo[]; showFolder: boolean }): JSX.Element {
  const library = useLibrary();
  const vid = () => props.video.vid;
  const title = () => props.video.title || "Sin título";
  const isVertical = () => Number(props.video.w) > 0 && Number(props.video.h) > Number(props.video.w);
  const statusColor = () => STATUSES.find((status) => status.value === props.video.status)?.color ?? "#9d9caa";
  let moreButton: HTMLButtonElement | undefined;
  const openMenu = () => moreButton && library.menu.open(moreButton, library.videoMenu(props.video, moreButton));
  const onClick = (event: MouseEvent) => {
    const { selection } = library;
    const order = library.visibleOrder();
    if (isTouchScreen() && !selection.size() && !event.shiftKey) return library.openVideo(vid(), props.items);
    if (event.shiftKey)
      selection.selectRange(selection.anchor(order) ?? vid(), vid(), order, event.metaKey || event.ctrlKey);
    else if (event.metaKey || event.ctrlKey || isTouchScreen()) selection.toggle(vid());
    else selection.selectOnly(vid());
    selection.setCursor(vid());
  };
  return (
    <div
      role="row"
      class={styles.row}
      data-vid={vid()}
      aria-selected={library.selection.has(vid()) ? "true" : "false"}
      draggable={isTouchScreen() ? "false" : "true"}
      onClick={(event) => {
        if (!(event.target as Element).closest("[data-row-more]")) onClick(event);
      }}
      onDblClick={(event) => {
        if ((event.target as Element).closest("[data-row-more]") || event.shiftKey || event.metaKey || event.ctrlKey)
          return;
        library.openVideo(vid(), props.items);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!library.selection.has(vid())) library.selection.selectOnly(vid());
        openMenu();
      }}
      onDragStart={(event) => {
        if (!library.selection.has(vid())) library.selection.selectOnly(vid());
        library.startDrag(props.video, event);
      }}
      onDragEnd={() => library.endDrag()}
    >
      <div role="gridcell" class={`${styles.cell} ${styles.name}`}>
        <span class={styles.thumb} data-vertical={isVertical() ? "" : undefined}>
          <span>
            <img
              src={`/thumb/${vid()}`}
              alt=""
              loading="lazy"
              draggable={false}
              onError={(event) => event.currentTarget.remove()}
            />
          </span>
        </span>
        <span class={styles.title} title={props.video.title || ""}>
          {title()}
        </span>
        <Show when={props.video.pinnedAt}>
          <span class={styles.pin} title="Fijado arriba">
            <PinIcon class={styles.pinIcon} />
          </span>
        </Show>
        <AttentiveLine description={library.attentiveFor(vid())} compact onOpenNewVersion={library.openAddress} />
      </div>
      <div role="gridcell" class={`${styles.cell} ${styles.est}`}>
        <i class={styles.dot} style={{ background: statusColor() }} aria-hidden="true" />
        <span class={styles.statusText}>{statusLabel(props.video.status)}</span>
      </div>
      <div role="gridcell" class={`${styles.cell} ${styles.fec}`} title={timeAgo(props.video.created)}>
        {formatListDate(props.video.created)}
      </div>
      <div role="gridcell" class={`${styles.cell} ${styles.dur}`}>
        {props.video.duration ? formatDuration(Number(props.video.duration)) : "—"}
      </div>
      <Show when={props.showFolder}>
        <div role="gridcell" class={`${styles.cell} ${styles.car}`}>
          {folderOf(props.video, library.folders()) ? folderName(props.video.folder, library.folders()) : "—"}
        </div>
      </Show>
      <div role="gridcell" class={`${styles.cell} ${styles.com}`}>
        {Number(props.video.comments) || 0}
      </div>
      <div role="gridcell" class={`${styles.cell} ${styles.vis}`}>
        {Number(props.video.views) || 0}
      </div>
      <div role="gridcell" class={`${styles.cell} ${styles.more}`}>
        <button
          type="button"
          ref={(element) => {
            moreButton = element;
          }}
          data-row-more=""
          class={styles.moreButton}
          title="Más opciones"
          aria-label={`Más opciones de «${title()}»`}
          onClick={(event) => {
            event.stopPropagation();
            openMenu();
          }}
        >
          <MoreIcon class={styles.moreIcon} />
        </button>
      </div>
    </div>
  );
}

const COLUMN_CLASS: Record<ListColumn, string | undefined> = {
  nom: styles.name,
  est: styles.est,
  fec: styles.fec,
  dur: styles.dur,
  car: styles.car,
  com: styles.com,
  vis: styles.vis,
};

/**
 * A section's rows.
 *
 * @param props the rows shown (sorted and cut by «Ver más»), the whole section (for «Siguiente») and whether the
 *   «Carpeta» column shows.
 * @returns the list.
 */
export function VideoList(props: {
  items: LibraryVideo[];
  section: readonly LibraryVideo[];
  showFolder: boolean;
}): JSX.Element {
  const library = useLibrary();
  const columns = () => LIST_COLUMNS.filter((column) => column.column !== "car" || props.showFolder);
  return (
    <div role="grid" class={styles.table} aria-label="Videos">
      <div role="row" class={styles.head}>
        <For each={columns()}>
          {(column) => {
            const isSorted = () => library.listSort().column === column.column;
            return (
              <div
                role="columnheader"
                class={`${styles.cell} ${COLUMN_CLASS[column.column] ?? ""}`}
                aria-sort={isSorted() ? (library.listSort().direction > 0 ? "ascending" : "descending") : undefined}
              >
                <button
                  type="button"
                  class={styles.sortButton}
                  data-on={isSorted() ? "" : undefined}
                  onClick={() =>
                    library.setListSort({
                      column: column.column,
                      direction: isSorted() ? (library.listSort().direction > 0 ? -1 : 1) : column.firstDirection,
                    })
                  }
                >
                  {column.label}
                  <Show when={isSorted()}>
                    <i class={styles.arrow} aria-hidden="true">
                      {library.listSort().direction > 0 ? "▲" : "▼"}
                    </i>
                  </Show>
                </button>
              </div>
            );
          }}
        </For>
        <div role="columnheader" class={`${styles.cell} ${styles.more}`} aria-label="Acciones" />
      </div>
      <For each={props.items} keyed={(video) => video.vid}>
        {(video) => <ListRow video={video()} items={props.section} showFolder={props.showFolder} />}
      </For>
    </div>
  );
}
