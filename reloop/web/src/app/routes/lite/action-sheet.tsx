/**
 * The bottom sheet like the iPhone's (on the shared `Sheet`, ReUI's look): a title, an optional text, an optional field
 * (to rename) and the options as full-width buttons (a dangerous one `destructive`), with «Cancelar» at the end. Tapping outside, Escape or «Cancelar» answer `null`.
 */
import { useId, useRef, useState, type ReactNode } from "react";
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
  /**
   * Runs with the field's text before closing: a problem's text keeps the sheet open, with what was written, and shows
   * it; `null` accepts it.
   */
  check?: (value: string) => Promise<string | null>;
  options: SheetOption[];
}

/** What the person chose: the option's index and the field's text. `null` when they cancelled. */
export interface SheetAnswer {
  index: number;
  value: string | null;
}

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
  const problemId = useId();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const choose = async (index: number): Promise<void> => {
    if (busy) return;
    const value = hasField ? (field.current?.value ?? "") : null;
    if (request.check && value !== null) {
      setBusy(true);
      const found = await request.check(value);
      setBusy(false);
      if (found) {
        setProblem(found);
        field.current?.focus();
        return;
      }
    }
    onFinish({ index, value });
  };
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
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          enterKeyHint="done"
          aria-label={request.title ?? "Texto"}
          className="select-text"
          onChange={() => setProblem("")}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void choose(0);
            }
          }}
        />
      ) : null}
      {problem ? (
        <p id={problemId} role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <SheetOptions>
        {request.options.map((option, index) => (
          <Button
            key={option.label}
            size="lg"
            variant={option.danger ? "destructive" : hasField && index === 0 ? "default" : "ghost"}
            disabled={busy}
            onClick={() => void choose(index)}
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
