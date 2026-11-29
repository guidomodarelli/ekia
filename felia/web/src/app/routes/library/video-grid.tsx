/**
 * The squares view: each video with its thumbnail (tinted by its status), its title and a line of data. On the
 * thumbnail: select, pin, copy link and «⋯». While something is selected, tapping a video adds or removes it.
 */
import { For, Show, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { LibraryVideo, VideoStatus } from "../../api/queries/library.ts";
import { CheckIcon, FolderIcon, LinkIcon, MoreIcon, PinIcon } from "../../components/icons.tsx";
import { AttentiveLine } from "./attentive-line.tsx";
import { useLibrary } from "./library-context.tsx";
import { formatDuration, timeAgo } from "./library-format.ts";
import { folderName, folderOf } from "./library-model.ts";
import styles from "./library.module.css";

/** The status chip's colors (background and text), like the old page. */
const STATUS_CHIP: Record<VideoStatus, { background: string; color: string }> = {
  revisar: { background: "#FEF3C7", color: "#92400E" },
  "hacer de nuevo": { background: "#FFEDD5", color: "#C2410C" },
  rechazado: { background: "#FEE2E2", color: "#B91C1C" },
  aprobado: { background: "#DCFCE7", color: "#15803D" },
};

/**
 * A video's thumbnail: `/thumb/<id>`, and if there is none, the video's first second.
 *
 * @param props the video and the class for the image.
 * @returns the image (or video).
 */
export function VideoThumbnail(props: { vid: string; class?: string | undefined }): JSX.Element {
  const [failed, setFailed] = createSignal(false);
  return (
    <Show
      when={!failed()}
      fallback={<video class={props.class} src={`/raw/${props.vid}#t=1`} preload="metadata" muted playsinline />}
    >
      <img
        class={props.class}
        src={`/thumb/${props.vid}`}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
      />
    </Show>
  );
}

/** A tool over the thumbnail acts on its own: the link under it does not open. */
const stop = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

function VideoTile(props: { video: LibraryVideo; items: readonly LibraryVideo[]; showFolder: boolean }): JSX.Element {
  const library = useLibrary();
  const title = () => props.video.title || "Sin título";
  const selected = () => library.selection.has(props.video.vid);
  const folderLabel = () =>
    props.showFolder && folderOf(props.video, library.folders())
      ? folderName(props.video.folder, library.folders())
      : null;
  const toggle = (event: MouseEvent) =>
    library.selection.toggle(props.video.vid, { range: event.shiftKey, order: library.visibleOrder() });
  return (
    <article
      class={styles.tile}
      data-selected={selected() ? "" : undefined}
      data-selecting={library.selection.size() ? "" : undefined}
      data-vid={props.video.vid}
      draggable="true"
      onDragStart={(event) => library.startDrag(props.video, event)}
      onDragEnd={() => library.endDrag()}
    >
      <a
        href={`/v/${props.video.vid}`}
        class={styles.tileLink}
        draggable={false}
        onPointerDown={() => library.rememberOrder(props.items)}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          if (library.selection.size() || event.shiftKey) toggle(event);
          else library.openVideo(props.video.vid, props.items); // with the router, not a reload
        }}
      >
        <div class={styles.thumb} data-status={props.video.status ?? "none"}>
          <VideoThumbnail vid={props.video.vid} class={styles.thumbMedia} />
          <Show when={props.video.duration}>
            {(duration) => <span class={styles.duration}>{formatDuration(Number(duration()))}</span>}
          </Show>
          <Show when={props.video.cam}>
            <span class={styles.camera}>
              <i aria-hidden="true" />
              CÁMARA
            </span>
          </Show>
        </div>
        <div class={styles.tileHead}>
          <h3 class={styles.tileTitle}>{title()}</h3>
          <Show when={props.video.status}>
            {(status) => (
              <span class={styles.statusChip} style={STATUS_CHIP[status()]}>
                {status()}
              </span>
            )}
          </Show>
        </div>
        <p class={styles.tileMeta}>
          <span>{(props.video.author || "").split(" ")[0]}</span>
          <span>{timeAgo(props.video.created)}</span>
          <span>{props.video.views || 0} vistas</span>
          <Show when={props.video.comments}>
            <span>{props.video.comments} coment.</span>
          </Show>
          <Show when={folderLabel()}>
            {(name) => (
              <span class={styles.tileFolder}>
                <FolderIcon class={styles.tinyIcon} />
                {name()}
              </span>
            )}
          </Show>
        </p>
      </a>
      <AttentiveLine description={library.attentiveFor(props.video.vid)} onOpenNewVersion={library.openAddress} />
      <Show when={props.video.pinnedAt}>
        <span class={styles.pinnedBadge} title="Fijado arriba">
          <PinIcon class={styles.toolIcon} />
        </span>
      </Show>
      <button
        type="button"
        role="checkbox"
        aria-checked={selected() ? "true" : "false"}
        aria-label={`Seleccionar «${title()}»`}
        title="Seleccionar"
        class={`${styles.tool} ${styles.check}`}
        onClick={(event) => {
          stop(event);
          toggle(event);
        }}
      >
        <CheckIcon class={styles.checkIcon} />
      </button>
      <div class={styles.tileTools}>
        <button
          type="button"
          class={styles.tool}
          data-on={props.video.pinnedAt ? "" : undefined}
          title={props.video.pinnedAt ? "Desfijar" : "Fijar arriba"}
          aria-label={props.video.pinnedAt ? `Desfijar «${title()}»` : `Fijar arriba «${title()}»`}
          onClick={(event) => {
            stop(event);
            void library.actions.setPinned([props.video.vid], !props.video.pinnedAt);
          }}
        >
          <PinIcon class={styles.toolIcon} />
        </button>
        <button
          type="button"
          class={styles.tool}
          title="Copiar link"
          aria-label={`Copiar el link de «${title()}»`}
          onClick={(event) => {
            stop(event);
            void library.actions.copyLink(props.video.vid);
          }}
        >
          <LinkIcon class={styles.toolIcon} />
        </button>
        <button
          type="button"
          class={`${styles.tool} ${styles.moreTool}`}
          title="Más opciones"
          aria-label={`Más opciones de «${title()}»`}
          onClick={(event) => {
            stop(event);
            const anchor = event.currentTarget;
            library.menu.open(anchor, library.videoMenu(props.video, anchor));
          }}
        >
          <MoreIcon class={styles.toolIcon} />
        </button>
      </div>
    </article>
  );
}

/**
 * A section's squares.
 *
 * @param props the videos shown (already cut by «Ver más»), the whole section (for «Siguiente») and whether each
 *   video says its folder.
 * @returns the grid.
 */
export function VideoGrid(props: {
  items: LibraryVideo[];
  section: readonly LibraryVideo[];
  showFolder: boolean;
}): JSX.Element {
  return (
    <div class={styles.grid}>
      <For each={props.items} keyed={(video) => video.vid}>
        {(video) => <VideoTile video={video()} items={props.section} showFolder={props.showFolder} />}
      </For>
    </div>
  );
}
