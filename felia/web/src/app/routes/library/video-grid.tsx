/**
 * The squares view: each video with its thumbnail (tinted by its status), its title and a line of data. On the
 * thumbnail: select, pin, copy link and «⋯». While something is selected, tapping a video adds or removes it.
 */
import { useState, type MouseEvent, type SyntheticEvent } from "react";
import { cn } from "cn";
import { StatusBadge } from "../../../ui/status.tsx";
import type { LibraryVideo, VideoStatus } from "../../api/queries/library.ts";
import { CheckIcon, FolderIcon, LinkIcon, MoreIcon, PinIcon } from "../../components/icons.tsx";
import { AttentiveLine } from "./attentive-line.tsx";
import { useLibrary } from "./library-context.tsx";
import { formatDuration, timeAgo } from "./library-format.ts";
import { folderName, folderOf, statusLabel } from "./library-model.ts";
import { VideoMenu } from "./video-menus.tsx";

/** The thumbnail's tint for each status (a video without status goes gray). */
const STATUS_TINT: Record<VideoStatus, string> = {
  review: "after:bg-status-review/35",
  redo: "after:bg-status-redo/40",
  rejected: "after:bg-status-rejected/40",
  approved: "after:bg-status-approved/35",
};

/** A tool over the thumbnail: hidden until the pointer is over the square (or it has the focus). */
const TOOL =
  "z-3 flex size-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-paper/95 text-ink opacity-0 transition-opacity hover:bg-white group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 motion-reduce:transition-none";

/**
 * A video's thumbnail: `/thumb/<id>`, and if there is none, the video's first second.
 *
 * @param props the video and the class for the image.
 * @returns the image (or video).
 */
export function VideoThumbnail({ vid, className }: { vid: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <video className={className} src={`/raw/${vid}#t=1`} preload="metadata" muted playsInline />;
  return (
    <img
      className={className}
      src={`/thumb/${vid}`}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

/** A tool over the thumbnail acts on its own: the link under it does not open. */
const stop = (event: SyntheticEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

function VideoTile({
  video,
  items,
  showFolder,
}: {
  video: LibraryVideo;
  items: readonly LibraryVideo[];
  showFolder: boolean;
}) {
  const library = useLibrary();
  const title = video.title || "Sin título";
  const selected = library.selection.has(video.vid);
  const selecting = library.selection.size > 0;
  const folderLabel = showFolder && folderOf(video, library.folders) ? folderName(video.folder, library.folders) : null;
  const toggle = (event: MouseEvent) =>
    library.selection.toggle(video.vid, { range: event.shiftKey, order: library.visibleOrder });
  return (
    <article
      className="group/tile relative min-w-0 data-[dragging]:opacity-45"
      data-selected={selected ? "" : undefined}
      data-vid={video.vid}
      draggable
      onDragStart={(event) => library.startDrag(video, event)}
      onDragEnd={() => library.endDrag()}
    >
      <a
        href={`/v/${video.vid}`}
        className="block rounded-xl text-inherit no-underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand"
        draggable={false}
        onPointerDown={() => library.rememberOrder(items)}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          if (selecting || event.shiftKey) toggle(event);
          else library.openVideo(video.vid, items); // with the router, not a reload
        }}
      >
        <div
          className={cn(
            "relative aspect-video overflow-hidden rounded-[10px] bg-line-soft",
            "after:pointer-events-none after:absolute after:inset-0 after:z-1 after:transition-colors motion-reduce:after:transition-none",
            video.status ? STATUS_TINT[video.status] : "",
            selected && "shadow-[0_0_0_3px_var(--brand)]",
          )}
        >
          <VideoThumbnail
            vid={video.vid}
            className={cn(
              "size-full object-cover transition-transform duration-300 group-hover/tile:scale-[1.02] motion-reduce:transition-none",
              !video.status && "grayscale",
            )}
          />
          {video.duration ? (
            <span className="absolute right-2 bottom-2 z-2 rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-paper">
              {formatDuration(Number(video.duration))}
            </span>
          ) : null}
          {video.cam ? (
            <span className="absolute bottom-2 left-2 z-2 flex items-center gap-1 rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-paper">
              <i aria-hidden="true" className="size-1.5 rounded-full bg-record" />
              CÁMARA
            </span>
          ) : null}
        </div>
        <div className="mt-3 flex items-start gap-2">
          <h3 className="m-0 line-clamp-2 min-w-0 flex-1 text-[15px] leading-[1.35] font-medium [overflow-wrap:anywhere]">
            {title}
          </h3>
          {video.status ? (
            <StatusBadge tone={video.status} className="mt-0.5 flex-none">
              {statusLabel(video.status)}
            </StatusBadge>
          ) : null}
        </div>
        <p className="mt-1.5 mb-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tracking-[0.04em] text-ink-mute uppercase">
          <span>{(video.author || "").split(" ")[0]}</span>
          <span>{timeAgo(video.created)}</span>
          <span>{video.views || 0} vistas</span>
          {video.comments ? <span>{video.comments} coment.</span> : null}
          {folderLabel ? (
            <span className="inline-flex items-center gap-1 text-ink-soft">
              <FolderIcon className="size-3" />
              {folderLabel}
            </span>
          ) : null}
        </p>
      </a>
      <AttentiveLine description={library.attentiveFor(video.vid)} onOpenNewVersion={library.openAddress} />
      {video.pinnedAt ? (
        <span
          className="absolute top-2 right-2 z-2 flex size-7 items-center justify-center rounded-[7px] bg-brand text-white group-focus-within/tile:opacity-0 group-hover/tile:opacity-0 [@media(hover:none)]:right-[46px]"
          title="Fijado arriba"
        >
          <PinIcon className="size-4" />
        </span>
      ) : null}
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        aria-label={`Seleccionar «${title}»`}
        title="Seleccionar"
        className={cn(
          TOOL,
          "absolute top-2 left-2 size-[26px] rounded-[7px] border-2 border-white",
          selected ? "border-brand bg-brand hover:bg-brand" : "bg-ink/30 hover:bg-ink/40",
          selecting && "opacity-100",
        )}
        onClick={(event) => {
          stop(event);
          toggle(event);
        }}
      >
        <CheckIcon className={cn("size-3.5 text-white", selected ? "opacity-100" : "opacity-0")} />
      </button>
      <div className="absolute top-2 right-2 z-3 flex gap-1.5">
        <button
          type="button"
          className={cn(TOOL, video.pinnedAt && "bg-brand text-white hover:bg-brand")}
          title={video.pinnedAt ? "Desfijar" : "Fijar arriba"}
          aria-label={video.pinnedAt ? `Desfijar «${title}»` : `Fijar arriba «${title}»`}
          onClick={(event) => {
            stop(event);
            void library.actions.setPinned([video.vid], !video.pinnedAt);
          }}
        >
          <PinIcon className="size-4" />
        </button>
        <button
          type="button"
          className={TOOL}
          title="Copiar link"
          aria-label={`Copiar el link de «${title}»`}
          onClick={(event) => {
            stop(event);
            void library.actions.copyLink(video.vid);
          }}
        >
          <LinkIcon className="size-4" />
        </button>
        <VideoMenu
          video={video}
          trigger={
            <button
              type="button"
              className={cn(TOOL, "aria-expanded:opacity-100 [@media(hover:none)]:opacity-100")}
              title="Más opciones"
              aria-label={`Más opciones de «${title}»`}
            >
              <MoreIcon className="size-4" />
            </button>
          }
        />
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
export function VideoGrid({
  items,
  section,
  showFolder,
}: {
  items: readonly LibraryVideo[];
  section: readonly LibraryVideo[];
  showFolder: boolean;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-x-6 gap-y-9">
      {items.map((video) => (
        <VideoTile key={video.vid} video={video} items={section} showFolder={showFolder} />
      ))}
    </div>
  );
}
