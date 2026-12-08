/**
 * A list of short texts the person writes one per row (what to prepare before recording, the order to record in): each
 * row is a text box that grows with its text, Enter starts the next row, Backspace on an empty row removes it, and the
 * last row says how many more fit. `numbered` turns the bullets into 1., 2., 3. Rows are separated by space, not boxed
 * (AGENTS.md, «Sin cards»). It changes the list on every keystroke (`onChange`) and tells when a change is worth saving:
 * on leaving a row, adding or removing one (`onCommit`).
 */
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { X } from "lucide-react";
import { Button, IconButton } from "./button.tsx";
import { AutoGrowTextarea } from "./fields.tsx";

/**
 * The list.
 *
 * @param props the rows (`items`), what each one is called for the screen reader (`itemLabel`), the text of the button
 *   that adds one, how many rows and letters fit, and what to do on a change and when it is worth saving.
 * @returns the list.
 */
export function TextListField({
  items,
  onChange,
  onCommit,
  itemLabel,
  addLabel,
  placeholder,
  maxItems,
  maxLength,
  numbered = false,
  disabled = false,
  className,
}: {
  items: readonly string[];
  onChange: (items: string[]) => void;
  /** The list as it is, to save it (a row was left, added or removed). */
  onCommit?: (items: string[]) => void;
  itemLabel: (index: number) => string;
  addLabel: string;
  placeholder?: string;
  maxItems: number;
  maxLength: number;
  numbered?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const rows = useRef<(HTMLTextAreaElement | null)[]>([]);
  const [focusRow, setFocusRow] = useState<number | null>(null);

  // after a row is added or removed, the caret goes to the row the person is working on
  useEffect(() => {
    if (focusRow === null) return;
    rows.current[focusRow]?.focus();
    setFocusRow(null);
  }, [focusRow, items.length]);

  function replace(next: string[], commit: boolean, focus: number | null = null): void {
    onChange(next);
    if (commit) onCommit?.(next);
    if (focus !== null) setFocusRow(focus);
  }

  return (
    <div className={className}>
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {items.map((item, index) => (
          <li key={index} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-1">
            <span aria-hidden="true" className="pt-[7px] text-sm text-muted-foreground tabular-nums">
              {numbered ? `${index + 1}.` : "•"}
            </span>
            <AutoGrowTextarea
              ref={(element) => {
                rows.current[index] = element;
              }}
              aria-label={itemLabel(index)}
              placeholder={placeholder}
              rows={1}
              maxLength={maxLength}
              disabled={disabled}
              value={item}
              className={cn("min-h-9 py-1.5 leading-snug")}
              onChange={(event) =>
                replace(
                  items.map((current, at) =>
                    at === index ? event.currentTarget.value.replace(/\s*\n\s*/g, " ") : current,
                  ),
                  false,
                )
              }
              onBlur={() => onCommit?.([...items])}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (items.length >= maxItems || !item.trim()) return;
                  replace([...items.slice(0, index + 1), "", ...items.slice(index + 1)], true, index + 1);
                } else if (event.key === "Backspace" && !item && items.length > 0) {
                  event.preventDefault();
                  replace(
                    items.filter((_, at) => at !== index),
                    true,
                    Math.max(0, index - 1),
                  );
                }
              }}
            />
            <IconButton
              label={`Quitar ${itemLabel(index)}`}
              icon={<X />}
              size="icon-sm"
              disabled={disabled}
              onClick={() =>
                replace(
                  items.filter((_, at) => at !== index),
                  true,
                )
              }
            />
          </li>
        ))}
      </ul>
      {items.length < maxItems ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1.5 -ml-2 text-muted-foreground"
          disabled={disabled}
          onClick={() => replace([...items, ""], false, items.length)}
        >
          + {addLabel}
        </Button>
      ) : (
        <p className="mt-1.5 text-[13px] text-muted-foreground">Ya están las {maxItems} que entran.</p>
      )}
    </div>
  );
}
