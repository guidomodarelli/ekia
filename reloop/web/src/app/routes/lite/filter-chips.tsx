/**
 * The row of filters of a Lite list (Revisar's statuses, Guiones' states), scrolling sideways without a bar: each one
 * a shared `Button` with its count, `aria-pressed` on the chosen one, which takes ReUI's `default` variant (the violet)
 * while the others stay `outline`.
 */
import { Button } from "../../../ui/button.tsx";

/** One filter: its value and its name. */
export interface FilterChipOption<Value extends string> {
  value: Value;
  label: string;
}

/**
 * The filters.
 *
 * @param props the options, the chosen one, how many items each has and what to do when one is chosen.
 * @returns the row.
 */
export function FilterChips<Value extends string>({
  options,
  value,
  countFor,
  onChoose,
}: {
  options: readonly FilterChipOption<Value>[];
  value: Value;
  countFor: (value: Value) => number;
  onChoose: (value: Value) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {options.map((option) => {
        const chosen = value === option.value;
        return (
          <Button
            key={option.value}
            variant={chosen ? "default" : "outline"}
            className="flex-none"
            aria-pressed={chosen}
            onClick={() => onChoose(option.value)}
          >
            {option.label} <span className="opacity-70">{countFor(option.value)}</span>
          </Button>
        );
      })}
    </div>
  );
}
