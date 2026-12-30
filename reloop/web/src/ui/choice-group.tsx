/**
 * One choice among a few options that each need a line of explanation (where a piece comes from, a kind of export),
 * on Vercel UI SDK's radio group: a `radiogroup` of `radio`s, the arrows move between them. Not a box per option (AGENTS.md,
 * «Sin cards»): the options are columns with a line on top from 640 px, rows with a line on the left below; the chosen
 * one's line is the foreground. They read like tabs (they often switch what shows under them): the names go in the body
 * font, like a tab's, and the heavier display weight stays for titles (Guido, 29/11/2026). For a short choice without explanation,
 * {@link SegmentedControl} (`tabs.tsx`).
 */
import { useId, type ReactNode } from "react";
import { cn } from "cn";
import { RadioGroup, RadioGroupItem } from "./reui/radio-group.tsx";

/** One option of a {@link ChoiceGroup}. */
export interface ChoiceOption<Value extends string> {
  value: Value;
  /** Its name (the radio's accessible name). */
  title: ReactNode;
  /** What it means, under the name. */
  description?: ReactNode;
}

/**
 * The choice. `value` is `null` while nothing is chosen yet (the person has to pick one).
 *
 * @param props the options, the chosen value, what to do on a change and the group's accessible name.
 * @returns the group.
 */
export function ChoiceGroup<Value extends string>({
  options,
  value,
  onValueChange,
  label,
  className,
}: {
  options: readonly ChoiceOption<Value>[];
  value: Value | null;
  onValueChange: (value: Value) => void;
  label: string;
  className?: string;
}) {
  const groupId = useId();
  return (
    <RadioGroup
      value={value}
      aria-label={label}
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next);
        if (option) onValueChange(option.value);
      }}
      className={cn("grid-cols-1 gap-2.5 sm:auto-cols-fr sm:grid-flow-col sm:gap-6", className)}
    >
      {options.map((option) => {
        const titleId = `${groupId}-${option.value}-title`;
        const descriptionId = `${groupId}-${option.value}-description`;
        const chosen = option.value === value;
        return (
          <label
            key={option.value}
            data-chosen={chosen ? "" : undefined}
            className={cn(
              "group/choice flex cursor-pointer flex-row flex-wrap items-baseline gap-x-2.5 gap-y-1 border-l-2 border-border py-1.5 pl-3.5 text-left text-foreground transition-colors hover:border-muted-foreground",
              "sm:flex-col sm:flex-nowrap sm:gap-1.5 sm:border-t-2 sm:border-l-0 sm:pt-3.5 sm:pb-1 sm:pl-0",
              "data-chosen:border-foreground has-focus-visible:outline-3 has-focus-visible:outline-offset-4 has-focus-visible:outline-ring/50",
            )}
          >
            {/* the radio itself is the label's target; the line marks the chosen one */}
            <RadioGroupItem
              value={option.value}
              aria-labelledby={titleId}
              aria-describedby={option.description ? descriptionId : undefined}
              className="sr-only absolute size-px"
            />
            <b
              id={titleId}
              className="text-[15px] leading-snug font-semibold text-muted-foreground group-data-chosen/choice:text-foreground"
            >
              {option.title}
            </b>
            {option.description ? (
              <span id={descriptionId} className="text-[13px] leading-[1.45] text-muted-foreground">
                {option.description}
              </span>
            ) : null}
          </label>
        );
      })}
    </RadioGroup>
  );
}
