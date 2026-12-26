import { ShareStoryFileButton } from "./story-file-actions.tsx";
/**
 * The photo or video of a story's screen, to look at and to take: the preview itself (a photo shown, a video that plays
 * and moves through) and the links to see it in its own tab and to download it with its name. Shared by the editor of the
 * Historias page, the section of a script and narrow screens. Reloop serves the files (`storyFileUrl`), never from a path of
 * the computer.
 */
import { Download, ExternalLink } from "lucide-react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { storyFileUrl, type StoryMedia } from "../../api/queries/stories.ts";

/** Whether the file is a video (else a photo). */
export const isVideoMedia = (media: StoryMedia): boolean => media.type.startsWith("video/");

/**
 * The preview.
 *
 * @param props the story, the screen's place (it names the preview), its file and the sizing classes (`className`).
 * @returns the photo or the video.
 */
export function StoryMediaPreview({
  storyId,
  position,
  media,
  className,
}: {
  storyId: string;
  position: number;
  media: StoryMedia;
  className?: string;
}) {
  const url = storyFileUrl(storyId, media.id);
  return isVideoMedia(media) ? (
    <video
      src={url}
      controls
      playsInline
      preload="metadata"
      aria-label={`Video de la pantalla ${position}`}
      className={cn("max-h-60 max-w-full self-start rounded-md bg-muted", className)}
    />
  ) : (
    <img
      src={url}
      alt={`Foto de la pantalla ${position}`}
      loading="lazy"
      className={cn("max-h-60 max-w-full self-start rounded-md bg-muted object-contain", className)}
    />
  );
}

/**
 * «Ver» (its own tab) and «Descargar» (saved with its name, also on the phone).
 *
 * @param props the story, the screen's place and its file.
 * @returns the links and the system share action when available.
 */
export function StoryMediaLinks({
  storyId,
  position,
  media,
}: {
  storyId: string;
  position: number;
  media: StoryMedia;
}) {
  return (
    <>
      <Button asChild variant="outline" size="sm">
        <a
          href={storyFileUrl(storyId, media.id)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ver el archivo de la pantalla ${position}`}
        >
          <ExternalLink aria-hidden />
          Ver
        </a>
      </Button>
      <Button asChild variant="outline" size="sm">
        <a
          href={storyFileUrl(storyId, media.id, true)}
          download={media.name}
          aria-label={`Descargar el archivo de la pantalla ${position}`}
        >
          <Download aria-hidden />
          Descargar
        </a>
      </Button>
      <ShareStoryFileButton storyId={storyId} media={media} position={position} />
    </>
  );
}
