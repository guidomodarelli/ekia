/**
 * The squares view: each video with its thumbnail (gray while it has no status), its title and a line of data. On the
 * thumbnail: select, pin, copy link and «⋯». While something is selected, tapping a video adds or removes it.
 */
import { useState, type MouseEvent, type SyntheticEvent } from "react";
import { cn } from "cn";
import { Badge } from "../../../ui/badge.tsx";
import { Button, IconButton } from "../../../ui/button.tsx";
import { Checkbox } from "../../../ui/fields.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { FolderIcon, LinkIcon, MoreIcon, PinIcon } from "../../components/icons.tsx";
import { AttentiveLine } from "./attentive-line.tsx";
import { useLibrary } from "./library-context.tsx";
import { formatDuration, plural, timeAgo } from "./library-format.ts";
import { folderName, folderOf, statusLabel } from "./library-model.ts";
import { VideoMenu } from "./video-menus.tsx";
import { useVideoGestures } from "./use-video-gestures.ts";
import { isTouchScreen } from "./video-list.tsx";

/** A tool over the thumbnail: hidden until the pointer is over the square (or it has the focus). */
const TOOL =
  "z-3 opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 motion-reduce:transition-none";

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
  const { menuOpen, setMenuOpen, handlers } = useVideoGestures(video);
  const title = video.title || "Sin título";
  const selected = library.selection.has(video.vid);
  const selecting = library.selection.size > 0;
  const folderLabel = showFolder && folderOf(video, library.folders) ? folderName(video.folder, library.folders) : null;
  const toggle = (event: MouseEvent) =>
    library.selection.toggle(video.vid, { range: event.shiftKey, order: library.visibleOrder });
  return (
    <article
      {...handlers}
      className="group/tile relative min-w-0 touch-pan-y touch-pinch-zoom [-webkit-touch-callout:none] data-[dragging]:opacity-45"
      data-selected={selected ? "" : undefined}
      data-vid={video.vid}
      draggable={!isTouchScreen()}
      onContextMenu={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        setMenuOpen(true);
      }}
      onDragStart={(event) => library.startDrag(video, event)}
      onDragEnd={() => library.endDrag()}
    >
      <a
        href={`/v/${video.vid}`}
        className="block rounded-lg text-inherit no-underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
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
          className={cn("relative aspect-video overflow-hidden rounded-lg bg-muted", selected && "ring-3 ring-primary")}
        >
          <VideoThumbnail
            vid={video.vid}
            className={cn(
              "size-full object-cover transition-transform duration-300 group-hover/tile:scale-[1.02] motion-reduce:transition-none",
              !video.status && "grayscale",
            )}
          />
          {video.duration ? (
            <Badge variant="invert" className="absolute right-2 bottom-2 z-2 tabular-nums">
              {formatDuration(Number(video.duration))}
            </Badge>
          ) : null}
          {video.cam ? (
            <Badge variant="invert" className="absolute bottom-2 left-2 z-2">
              <i aria-hidden="true" className="size-1.5 rounded-full bg-destructive" />
              CÁMARA
            </Badge>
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
        <p className="mt-1.5 mb-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tracking-[0.04em] text-muted-foreground uppercase">
          <span>{(video.author || "").split(" ")[0]}</span>
          <span>{timeAgo(video.created)}</span>
          <span>{plural(video.views || 0, "vista", "vistas")}</span>
          {video.comments ? <span>{video.comments} coment.</span> : null}
          {folderLabel ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <FolderIcon className="size-3" />
              {folderLabel}
            </span>
          ) : null}
        </p>
      </a>
      <AttentiveLine description={library.attentiveFor(video.vid)} onOpenNewVersion={library.openAddress} />
      {video.pinnedAt ? (
        <Badge
          size="xl"
          className="absolute top-2 right-2 z-2 group-focus-within/tile:opacity-0 group-hover/tile:opacity-0 [@media(hover:none)]:right-[46px]"
          title="Fijado arriba"
        >
          <PinIcon className="size-4" />
        </Badge>
      ) : null}
      {/* Over the thumbnail the box takes the page's background so it reads on any frame. The click is the tile's own
          (Shift adds a range), so Radix's own toggle is skipped and the selection decides. */}
      <Checkbox
        checked={selected}
        aria-label={`Seleccionar «${title}»`}
        title="Seleccionar"
        className={cn(TOOL, "absolute top-3 left-3 bg-background", selecting && "opacity-100")}
        onClick={(event) => {
          stop(event);
          toggle(event);
        }}
      />
      <div className="absolute top-2 right-2 z-3 flex gap-1.5">
        <Tooltip label={video.pinnedAt ? "Desfijar" : "Fijar arriba"}>
          <Button
            variant={video.pinnedAt ? "default" : "secondary"}
            size="icon"
            className={TOOL}
            aria-label={video.pinnedAt ? `Desfijar «${title}»` : `Fijar arriba «${title}»`}
            onClick={(event) => {
              stop(event);
              void library.actions.setPinned([video.vid], !video.pinnedAt);
            }}
          >
            <PinIcon className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip label="Copiar link">
          <Button
            variant="secondary"
            size="icon"
            className={TOOL}
            aria-label={`Copiar el link de «${title}»`}
            onClick={(event) => {
              stop(event);
              void library.actions.copyLink(video.vid);
            }}
          >
            <LinkIcon className="size-4" />
          </Button>
        </Tooltip>
        <VideoMenu
          video={video}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          trigger={
            <IconButton
              variant="secondary"
              className={cn(TOOL, "aria-expanded:opacity-100 [@media(hover:none)]:opacity-100")}
              label={`Más opciones de «${title}»`}
              icon={<MoreIcon className="size-4" />}
            />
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
