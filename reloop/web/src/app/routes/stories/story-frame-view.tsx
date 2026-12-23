/**
 * One screen of a story to READ, as a row (no card): its place, what is seen, the text written on it as it is (with «Copiar
 * texto», to paste it in Instagram), its sticker and its photo or video. It edits nothing: the editor of the Historias page
 * is `StoryFrameEditor`; this one is for where the story is used (a script's page, Reloop Lite). What the person can do
 * with the file (see it, download it, share it) is each place's own, passed as `fileActions`; the text's «Copiar» too
 * (`onCopyText`), because each place says «Copiado» its own way.
 */
import type { ReactNode } from "react";
import { Copy } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import type { Frame } from "../../api/queries/stories.ts";
import { formatFileSize } from "../preproduction/recording-model.ts";
import { stickerSummary } from "./stories-model.ts";
import { StoryMediaPreview } from "./story-media.tsx";

/** The small name over each part of a screen. */
const PART_NAME = "m-0 text-[12px] font-medium tracking-[0.04em] text-muted-foreground uppercase";

/**
 * The row.
 *
 * @param props the story's id, the screen and its place, what happens on «Copiar texto», the buttons for its file
 *   (`fileActions`, under the file) and the sizing classes of its preview.
 * @returns the list item.
 */
export function StoryFrameView({
  storyId,
  frame,
  position,
  onCopyText,
  fileActions,
  previewClassName,
}: {
  storyId: string;
  frame: Frame;
  position: number;
  onCopyText: () => void;
  fileActions?: ReactNode;
  previewClassName?: string;
}) {
  const sticker = stickerSummary(frame.sticker);
  const hasText = !!frame.text.trim();
  return (
    <li className="flex gap-3 border-b border-border py-4 last:border-b-0">
      <span aria-hidden="true" className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
        {position}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {!frame.visual.trim() && !hasText && !sticker && !frame.media ? (
          <p className="m-0 text-[15px] text-muted-foreground">Sin completar</p>
        ) : null}
        {frame.visual.trim() ? (
          <div>
            <p className={PART_NAME}>Qué se ve</p>
            <p className="m-0 mt-0.5 text-[15.5px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]">
              {frame.visual}
            </p>
          </div>
        ) : null}
        {hasText ? (
          <div className="flex min-w-0 flex-col items-start gap-2">
            <div className="max-w-full">
              <p className={PART_NAME}>Texto</p>
              <p className="m-0 mt-0.5 text-[15.5px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]">
                {frame.text}
              </p>
            </div>
            <Button
              variant="outline"
              size="xs"
              aria-label={`Copiar el texto de la pantalla ${position}`}
              onClick={onCopyText}
            >
              <Copy aria-hidden />
              Copiar texto
            </Button>
          </div>
        ) : null}
        {sticker ? (
          <div>
            <p className={PART_NAME}>Sticker</p>
            <p className="m-0 mt-0.5 text-[15px] leading-snug [overflow-wrap:anywhere]">{sticker}</p>
          </div>
        ) : null}
        {frame.media ? (
          <div className="flex min-w-0 flex-col gap-2">
            <StoryMediaPreview
              storyId={storyId}
              position={position}
              media={frame.media}
              {...(previewClassName ? { className: previewClassName } : {})}
            />
            <p className="m-0 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
              {frame.media.name} · {formatFileSize(frame.media.bytes)}
            </p>
            {fileActions ? <div className="flex flex-wrap items-center gap-1.5">{fileActions}</div> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
