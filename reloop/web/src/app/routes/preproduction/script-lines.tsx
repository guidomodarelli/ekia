/**
 * The pieces a script's lines are made of: the editable phrase, when it starts, its label and the camera that shows how to record it. The
 * phrase is the biggest thing on the page; the rest is small and grey around it.
 */
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "cn";
import { Video } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import { CHAT_FIELD_ATTRIBUTE } from "../../document-chat/selection-place.ts";
import { scriptHtml } from "./script-text.ts";

/** Enter leaves the line (a line is one sentence block; the save happens on leaving). */
function blurOnEnter(event: KeyboardEvent<HTMLElement>): void {
  if (event.key === "Enter") {
    event.preventDefault();
    event.currentTarget.blur();
  }
}

/** The look the key words (`<em>`) have in every text of the script. */
export const KEY_WORDS = "[&_em]:font-bold [&_em]:not-italic [&_em]:text-primary";
/** The size of every phrase that is said. */
export const PHRASE_TEXT = "text-lg leading-normal [overflow-wrap:anywhere] sm:text-[19px]";
/** An editable line: a hover tint, the ring's focus and its placeholder while empty. */
const EDITABLE = cn(
  PHRASE_TEXT,
  "min-h-[1.5em] min-w-0 flex-1 rounded-sm text-foreground outline-none",
  "hover:bg-muted/50 focus:outline-2 focus:outline-offset-2 focus:outline-ring",
  "empty:before:font-normal empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]",
  KEY_WORDS,
);
/** The two columns of a line: when it starts and what is said. */
export const LINE_GRID = "grid grid-cols-[32px_minmax(0,1fr)] gap-x-3 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-x-4";
/** What sits under the first column (the folded hooks and closings). */
export const UNDER_FIRST_COLUMN = "pl-11 sm:pl-14";

/** An editable line: its name, its first HTML and what to do as the person types and leaves. */
export function EditableLine({
  label,
  field,
  html,
  placeholder,
  className,
  lineRef,
  onInput,
  onLeave,
}: {
  label: string;
  /** Its id in the document, for what is selected in it (`document-selection.ts`). */
  field: string;
  html: string;
  placeholder?: string;
  className?: string;
  lineRef: (element: HTMLParagraphElement | null) => void;
  onInput: () => void;
  onLeave: () => void;
}) {
  return (
    <p
      ref={lineRef}
      className={cn("m-0", EDITABLE, className)}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-label={label}
      {...{ [CHAT_FIELD_ATTRIBUTE]: field }}
      data-placeholder={placeholder}
      dangerouslySetInnerHTML={{ __html: scriptHtml(html) }}
      onInput={onInput}
      onBlur={onLeave}
      onKeyDown={blurOnEnter}
    />
  );
}

/** When a line starts (a line with a label above its phrase starts lower). */
export function LineTime({ start, labeled = false }: { start: string; labeled?: boolean }) {
  return (
    <span className={cn("pt-1.5 text-xs text-muted-foreground tabular-nums", labeled && "pt-[26px]")}>{start}</span>
  );
}

/** What a phrase is, above it: «G2 · Trial Reel», «Cierre». */
export function PhraseLabel({ name, detail }: { name: string; detail?: string }) {
  return (
    <span className="block text-xs leading-5 font-medium text-warning-foreground">
      {name}
      {detail ? <span className="font-normal"> · {detail}</span> : null}
    </span>
  );
}

/**
 * A phrase and, at its right, the camera that opens «Movimiento de cámara» on the first of its shots (Guido, 08/12/2026:
 * only the camera; the detail, inside). One per phrase, however many shots it has: the viewer goes through them. It is
 * the phrase's sibling, not inside it: a tap on the text still edits it.
 *
 * @param props the phrase as said in a sentence («la línea 2»), how many shots it has, what a tap on the camera does and
 *   the phrase.
 * @returns the phrase with its camera (none without shots).
 */
export function PhraseWithCamera({
  phraseName,
  shotCount,
  onOpenCamera,
  children,
}: {
  phraseName: string;
  shotCount: number;
  onOpenCamera: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      {children}
      {shotCount ? (
        <Tooltip label="Ver cómo grabarla" side="left">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Ver cómo grabar ${phraseName}: ${shotCount} ${shotCount === 1 ? "toma" : "tomas"}`}
            className="shrink-0 text-muted-foreground pointer-coarse:size-10"
            onClick={onOpenCamera}
          >
            <Video aria-hidden="true" />
          </Button>
        </Tooltip>
      ) : null}
    </div>
  );
}
