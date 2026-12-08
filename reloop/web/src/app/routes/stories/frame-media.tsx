/**
 * The photo or video of one screen: empty, a zone to drop it or pick it (from the computer or the phone); with a file, the
 * file itself (a photo shown, a video you can play and move through) and what can be done with it: see it in its own tab,
 * download it with its name (to publish it from the phone), change it for another one and take it off the screen. Reloop
 * serves the files (`storyFileUrl`), never from a path of the computer. Taking it off only takes it off the screen: the
 * story keeps the file.
 */
import { Download, ExternalLink, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { FileDropZone } from "../../../ui/file-drop-zone.tsx";
import { Spinner } from "../../../ui/feedback.tsx";
import { storyFileUrl, type StoryMedia } from "../../api/queries/stories.ts";
import { formatFileSize } from "../preproduction/recording-model.ts";
import { ACCEPTED_STORY_FILES } from "./stories-model.ts";

/**
 * The media.
 *
 * @param props the story, the screen's place, its file (or null), whether Reloop is on, whether a file is going up and
 *   what to do when the person picks one (`onPick`) or takes it off (`onRemove`).
 * @returns the zone or the file with its buttons.
 */
export function FrameMedia({
  storyId,
  position,
  media,
  online,
  uploading,
  onPick,
  onRemove,
}: {
  storyId: string;
  position: number;
  media: StoryMedia | null;
  online: boolean;
  uploading: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  if (!media)
    return (
      <FileDropZone
        accept={ACCEPTED_STORY_FILES}
        onFiles={(files) => files[0] && onPick(files[0])}
        className="min-h-[64px] py-3"
        title={uploading ? <Spinner aria-label="Subiendo" /> : `Foto o video de la pantalla ${position}`}
        hint={
          uploading ? "Subiendo…" : "Foto de hasta 20 MB o video de hasta 100 MB. Soltalo acá o tocá para elegirlo."
        }
      />
    );
  const url = storyFileUrl(storyId, media.id);
  const isVideo = media.type.startsWith("video/");
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {isVideo ? (
        <video
          src={url}
          controls
          playsInline
          preload="metadata"
          aria-label={`Video de la pantalla ${position}`}
          className="max-h-60 max-w-full self-start rounded-md bg-muted"
        />
      ) : (
        <img
          src={url}
          alt={`Foto de la pantalla ${position}`}
          loading="lazy"
          className="max-h-60 max-w-full self-start rounded-md bg-muted object-contain"
        />
      )}
      <p className="m-0 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
        {media.name} · {formatFileSize(media.bytes)}
        {uploading ? " · subiendo otro…" : ""}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button asChild variant="outline" size="sm">
          <a
            href={url}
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
        <Button asChild variant="outline" size="sm" aria-disabled={!online || uploading}>
          <label className="cursor-pointer">
            Cambiar
            <input
              type="file"
              accept={ACCEPTED_STORY_FILES}
              aria-label={`Cambiar el archivo de la pantalla ${position}`}
              className="sr-only"
              disabled={!online || uploading}
              onChange={(event) => {
                const picked = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (picked) onPick(picked);
              }}
            />
          </label>
        </Button>
        <IconButton
          label={`Quitar el archivo de la pantalla ${position}`}
          size="icon-sm"
          icon={<Trash2 className="size-4" />}
          disabled={!online || uploading}
          onClick={onRemove}
        />
      </div>
    </div>
  );
}
