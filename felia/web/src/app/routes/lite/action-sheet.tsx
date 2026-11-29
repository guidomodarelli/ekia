/**
 * The bottom sheet like the iPhone's (on the shared `Sheet`, ReUI's look): a title, an optional text, an optional field
 * (to rename) and the options as full-width buttons (a dangerous one `destructive`), with «Cancelar» at the end. Tapping outside, Escape or «Cancelar» answer `null`.
 */
import { useRef, type ReactNode } from "react";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { TextInput } from "../../../ui/fields.tsx";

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

/**
 * Where a phone sheet puts things over the shared one (the look is ReUI's sheet as it is): the centered header without
 * the room for the close button it hides, and a long title that breaks anywhere.
 */
export const PHONE_SHEET =
  "[&_[data-slot=sheet-header]]:pr-0 [&_[data-slot=sheet-header]]:text-center [&_[data-slot=sheet-title]]:[overflow-wrap:anywhere]";

/**
 * The options of a phone sheet, one under the other at full width, with «Cancelar» (or «Cerrar») last.
 *
 * @param props the option buttons.
 * @returns the column.
 */
export function SheetOptions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 [&>[data-slot=button]]:w-full">{children}</div>;
}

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
      className={PHONE_SHEET}
    >
      {hasField ? (
        <TextInput
          ref={field}
          defaultValue={request.fieldValue}
          maxLength={FIELD_MAX_LENGTH}
          enterKeyHint="done"
          aria-label={request.title ?? "Texto"}
          className="select-text"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              choose(0);
            }
          }}
        />
      ) : null}
      <SheetOptions>
        {request.options.map((option, index) => (
          <Button
            key={option.label}
            size="lg"
            variant={option.danger ? "destructive" : hasField && index === 0 ? "default" : "ghost"}
            onClick={() => choose(index)}
          >
            {option.label}
          </Button>
        ))}
        <Button size="lg" variant="outline" onClick={() => onFinish(null)}>
          Cancelar
        </Button>
      </SheetOptions>
    </Sheet>
  );
}
