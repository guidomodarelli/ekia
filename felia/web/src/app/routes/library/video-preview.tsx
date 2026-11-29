/**
 * The list's preview (Space, like Finder's Quick Look): the video big without leaving the list. Space or Escape
 * closes it, ↑↓ go to the next one and Enter opens its page (the page handles the keys).
 */
import { Dialog } from "../../../ui/dialog.tsx";
import { Kbd } from "../../../ui/feedback.tsx";
import type { LibraryVideo } from "../../api/queries/library.ts";

/** Stops the player and lets the browser drop the file when the preview closes or moves to another video. */
function releasePlayer(player: HTMLVideoElement): void {
  player.pause();
  player.removeAttribute("src");
  player.load();
}

/**
 * The preview of one video.
 *
 * @param props the video and what closing does.
 * @returns the dialog.
 */
export function VideoPreview({ video, onClose }: { video: LibraryVideo; onClose: () => void }) {
  const title = video.title || "Sin título";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={<span className="block truncate text-[15px] font-medium">{title}</span>}
      description={
        <span className="max-sm:hidden">
          <Kbd>Espacio</Kbd> cierra · <Kbd>↑↓</Kbd> pasan · <Kbd>Enter</Kbd> abre
        </span>
      }
      onOpenAutoFocus={(event) => event.preventDefault()}
      className="gap-2.5 sm:max-w-[min(980px,calc(100vw-2rem))]"
    >
      <video
        key={video.vid}
        ref={(player) => {
          if (!player) return;
          return () => releasePlayer(player);
        }}
        aria-label={`Vista previa de «${title}»`}
        className="dark block max-h-[calc(100svh-140px)] w-full rounded-lg bg-background"
        autoPlay
        src={`/raw/${video.vid}`}
        poster={`/thumb/${video.vid}`}
        controls
        playsInline
      />
    </Dialog>
  );
}
