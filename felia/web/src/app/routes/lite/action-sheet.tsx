/**
 * The bottom sheet like the iPhone's (on the shared `Sheet`): a title, an optional text, an optional field (to rename)
 * and the options as rows, with «Cancelar» at the end. Tapping outside, Escape or «Cancelar» answer `null`.
 */
import { useRef } from "react";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { cn } from "cn";

/** One option of a bottom sheet. */
export interface SheetOption {
  label: string;
  danger?: boolean;
}

/** What a bottom sheet shows: a title, a text, a field (to rename) and its options. «Cancelar» is always there. */
export interface SheetRequest {
  title?: string;
  text?: string;
  fieldValue?: string;
  options: SheetOption[];
}

/** What the person chose: the option's index and the field's text. `null` when they cancelled. */
export interface SheetAnswer {
  index: number;
  value: string | null;
}

/** The longest text the field takes (a video's title). */
const FIELD_MAX_LENGTH = 200;

/** The phone sheet's own look over the shared one: edge to edge rows, centered title, room for the home bar. */
export const PHONE_SHEET =
  "gap-0 bg-white p-0 pb-[max(22px,env(safe-area-inset-bottom))] [&_[data-slot=sheet-header]]:pr-0";
/** An option of a phone sheet: a full-width row with a hairline above. */
export const SHEET_OPTION =
  "h-14 w-full rounded-none border-0 border-t border-line-soft bg-transparent text-[18px] font-normal text-brand hover:bg-paper";

/**
 * The bottom sheet.
 *
 * @param props what it asks and what to do with the answer.
 * @returns the sheet.
 */
export function ActionSheet({
  request,
  onFinish,
}: {
  request: SheetRequest;
  onFinish: (answer: SheetAnswer | null) => void;
}) {
  // the field's text is read when choosing, as the person (or the phone's keyboard) left it
  const field = useRef<HTMLInputElement | null>(null);
  const hasField = request.fieldValue !== undefined;
  const choose = (index: number) => onFinish({ index, value: hasField ? (field.current?.value ?? "") : null });
  const title = request.title ?? request.text ?? "";
  const description = request.title ? request.text : undefined;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onFinish(null);
      }}
      side="bottom"
      title={title}
      description={description}
      hideCloseButton
      onOpenAutoFocus={(event) => {
        if (!field.current) return;
        event.preventDefault();
        field.current.focus();
        field.current.select();
      }}
      className={cn(
        PHONE_SHEET,
        "[&_[data-slot=sheet-header]]:px-[18px] [&_[data-slot=sheet-header]]:pt-4 [&_[data-slot=sheet-header]]:pb-3",
        "[&_[data-slot=sheet-header]]:text-center [&_[data-slot=sheet-title]]:text-[14.5px]",
        "[&_[data-slot=sheet-title]]:[overflow-wrap:anywhere] [&_[data-slot=sheet-description]]:text-[13px]",
        "[&_[data-slot=sheet-description]]:text-ink-mute",
      )}
    >
      {hasField ? (
        <TextInput
          ref={field}
          defaultValue={request.fieldValue}
          maxLength={FIELD_MAX_LENGTH}
          enterKeyHint="done"
          aria-label={request.title ?? "Texto"}
          className="mx-4 mb-3.5 h-12 w-auto rounded-xl bg-paper text-base select-text"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              choose(0);
            }
          }}
        />
      ) : null}
      {request.options.map((option, index) => (
        <Button
          key={option.label}
          variant="ghost"
          className={cn(SHEET_OPTION, option.danger && "font-semibold text-record")}
          onClick={() => choose(index)}
        >
          {option.label}
        </Button>
      ))}
      <Button
        variant="ghost"
        className={cn(SHEET_OPTION, "border-t-[6px] border-paper font-semibold")}
        onClick={() => onFinish(null)}
      >
        Cancelar
      </Button>
    </Sheet>
  );
}
