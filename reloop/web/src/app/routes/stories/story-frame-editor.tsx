/**
 * One screen of a story, as a row (no card): its place (choosing another moves it), what is seen, the text written on it (with «Copiar texto», to
 * paste it in Instagram), its sticker, its photo or video, and the button to delete it. It is
 * made to be used anywhere a story's screens show (a script's page will show them too): it knows nothing of the page
 * around it, everything it does goes out through its props. The two texts save on leaving the box; the rest, at once.
 */
import { Copy, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { useId } from "react";
import { PlaceSelect } from "../../../ui/place-select.tsx";
import { AutoGrowTextarea, Label } from "../../../ui/fields.tsx";
import type { Frame, Sticker } from "../../api/queries/stories.ts";
import { FrameMedia } from "./frame-media.tsx";
import { StickerEditor } from "./sticker-editor.tsx";
import { NEW_STORY_FIRST_SCREEN, selectStarterText } from "./stories-model.ts";

/** The two texts of a screen. */
export type FrameTextField = "visual" | "text";

/**
 * The row.
 *
 * @param props the story's id, the screen, its place and how many there are, whether Reloop is on, whether its file is
 *   going up, and what to do on each action. `onType` follows each keystroke (on screen only); `onTextDone` is the box
 *   losing the focus (it saves).
 * @returns the list item.
 */
export function StoryFrameEditor({
  storyId,
  frame,
  position,
  total,
  online,
  uploading,
  onType,
  onTextDone,
  onSticker,
  onStickerIncomplete,
  onPickFile,
  onRemoveFile,
  onCopyText,
  onMove,
  onDelete,
}: {
  storyId: string;
  frame: Frame;
  position: number;
  total: number;
  online: boolean;
  uploading: boolean;
  onType: (field: FrameTextField, text: string) => void;
  onTextDone: (field: FrameTextField, text: string) => void;
  onSticker: (sticker: Sticker) => void;
  /** Whether the screen's sticker is left half-made (see `StickerEditor`). */
  onStickerIncomplete: (incomplete: boolean) => void;
  onPickFile: (file: File) => void;
  onRemoveFile: () => void;
  onCopyText: () => void;
  /** Another place was chosen for it (from 1). */
  onMove: (position: number) => void;
  onDelete: () => void;
}) {
  const onlyOne = total === 1;
  const visualId = useId();
  const textId = useId();
  return (
    <li className="flex gap-3 border-b border-border py-4 last:border-b-0">
      <PlaceSelect
        label={`Lugar de la pantalla ${position}`}
        position={position}
        total={total}
        disabled={!online}
        onMove={onMove}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={visualId} className="text-[13px] text-muted-foreground">
            Qué se ve<span className="sr-only"> en la pantalla {position}</span>
          </Label>
          <AutoGrowTextarea
            id={visualId}
            rows={1}
            placeholder="Qué se ve: una foto, un video, la pantalla…"
            value={frame.visual}
            disabled={!online}
            onFocus={(event) => selectStarterText(event.currentTarget, NEW_STORY_FIRST_SCREEN)}
            onChange={(event) => onType("visual", event.currentTarget.value)}
            onBlur={(event) => onTextDone("visual", event.currentTarget.value)}
            className="min-h-9 max-h-[40svh] w-full py-1.5 text-[15.5px] leading-snug"
          />
        </div>
        <div className="flex min-w-0 flex-col items-start gap-1">
          <Label htmlFor={textId} className="text-[13px] text-muted-foreground">
            Texto<span className="sr-only"> de la pantalla {position}</span>
          </Label>
          <AutoGrowTextarea
            id={textId}
            placeholder="El texto que se escribe en la pantalla"
            value={frame.text}
            disabled={!online}
            onChange={(event) => onType("text", event.currentTarget.value)}
            onBlur={(event) => onTextDone("text", event.currentTarget.value)}
            className="min-h-16 w-full text-[15.5px] leading-snug"
          />
          <Button
            variant="outline"
            size="xs"
            aria-label={`Copiar el texto de la pantalla ${position}`}
            disabled={!frame.text.trim()}
            title={frame.text.trim() ? undefined : "Todavía no hay texto para copiar"}
            onClick={onCopyText}
          >
            <Copy aria-hidden />
            Copiar texto
          </Button>
        </div>
        <StickerEditor
          position={position}
          sticker={frame.sticker}
          online={online}
          onCommit={onSticker}
          onIncomplete={onStickerIncomplete}
        />
        <FrameMedia
          storyId={storyId}
          position={position}
          media={frame.media}
          online={online}
          uploading={uploading}
          onPick={onPickFile}
          onRemove={onRemoveFile}
        />
      </div>
      <div className="shrink-0">
        <IconButton
          label={
            onlyOne
              ? `Borrar la pantalla ${position} (es la única: borrá la historia)`
              : `Borrar la pantalla ${position}`
          }
          size="icon-sm"
          icon={<Trash2 className="size-4" />}
          disabled={!online || onlyOne}
          onClick={onDelete}
        />
      </div>
    </li>
  );
}
