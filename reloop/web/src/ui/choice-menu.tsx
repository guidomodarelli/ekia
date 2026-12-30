/**
 * One choice among many options (more than a segmented control holds), as a button that says the question and the
 * answer and opens a menu (ReUI's dropdown menu, on Radix): the options in groups (the suggested ones first, then the
 * rest), each with an optional short hint under its name, and a first option for «no answer yet». The menu stays inside
 * the viewport (it moves and, when it still does not fit, its body scrolls), the arrows and the first letters move
 * between the options, and Escape closes it.
 */
import { useId } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Button, type ButtonProps } from "./button.tsx";
import { Menu, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "./popover.tsx";

/** What stands for «no answer yet» inside the radio group (a radio item needs a value). */
const NO_ANSWER = "__no-answer__";

/** One option of a {@link ChoiceMenu}. */
export interface ChoiceMenuOption<Value extends string> {
  value: Value;
  label: string;
  /** What tells it apart from a similar one, in a few words, under its name. */
  hint?: string;
  icon?: LucideIcon;
}

/** A heading and its options. */
export interface ChoiceMenuGroup<Value extends string> {
  heading: string;
  options: readonly ChoiceMenuOption<Value>[];
}

/**
 * The button and its menu.
 *
 * @param props the question («Formato»), the chosen value ("" while nothing is chosen), the option for «no answer»
 *   (what it says and, optionally, its hint), the groups, what to do on a change and the button's `size`.
 * @returns the button (the menu floats from it).
 */
export function ChoiceMenu<Value extends string>({
  question,
  value,
  noAnswer,
  groups,
  onValueChange,
  size = "default",
  variant = "outline",
  disabled,
  className,
}: {
  question: string;
  value: Value | "";
  noAnswer: ChoiceMenuOption<"">;
  groups: readonly ChoiceMenuGroup<Value>[];
  onValueChange: (value: Value | "") => void;
  size?: ButtonProps["size"];
  variant?: "ghost" | "outline";
  disabled?: boolean;
  className?: string;
}) {
  const nameId = useId();
  const chosen = value ? groups.flatMap((group) => group.options).find((option) => option.value === value) : undefined;
  const answer = chosen?.label ?? (value || noAnswer.label);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant={variant}
          size={size}
          disabled={disabled}
          aria-label={`${question}: ${answer}`}
          className={cn("min-w-0 max-w-full justify-start", className)}
        >
          {variant === "outline" && <span className="shrink-0 font-normal text-muted-foreground">{question}</span>}
          <span className="min-w-0 truncate">{answer}</span>
          <ChevronDown aria-hidden="true" className="ml-auto shrink-0 text-muted-foreground" />
        </Button>
      </MenuTrigger>
      <MenuContent align="start" aria-labelledby={nameId} className="w-80 max-w-[calc(100vw-24px)]">
        <span id={nameId} className="sr-only">
          {question}
        </span>
        <MenuRadioGroup
          value={value || NO_ANSWER}
          onValueChange={(next) => onValueChange(next === NO_ANSWER ? "" : (next as Value))}
        >
          <ChoiceItem value={NO_ANSWER} option={noAnswer} />
          {groups.map((group) => (
            <div key={group.heading} role="group" aria-label={group.heading}>
              <MenuSeparator />
              <MenuLabel className="text-xs font-medium text-muted-foreground">{group.heading}</MenuLabel>
              {group.options.map((option) => (
                <ChoiceItem key={option.value} value={option.value} option={option} />
              ))}
            </div>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** An option: its name and, under it, its hint. */
function ChoiceItem({ value, option }: { value: string; option: ChoiceMenuOption<string> }) {
  return (
    <MenuRadioItem value={value} className="items-start py-1.5">
      {option.icon && <option.icon aria-hidden className="mt-0.5 shrink-0" />}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span>{option.label}</span>
        {option.hint ? <span className="text-xs leading-snug text-muted-foreground">{option.hint}</span> : null}
      </span>
    </MenuRadioItem>
  );
}
