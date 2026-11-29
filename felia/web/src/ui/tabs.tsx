/**
 * Tabs and segmented choices, on ReUI's tabs and toggle group (Radix), with the arrows to move between them:
 *
 * - {@link Tabs}: panels that switch (the video's Comentarios / Transcripción / Para Claude, the Estudio's piece). The
 *   current tab is marked with a thin line under it, not a box (ReUI's `line` variant).
 * - {@link SegmentedControl}: one choice among a few, as joined pressed buttons (ReUI's outline toggle group: the
 *   library's squares/list, a filter).
 */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import { Tabs, TabsContent, TabsList as ReuiTabsList, TabsTrigger as ReuiTabsTrigger } from "./reui/tabs.tsx";
import { ToggleGroup, ToggleGroupItem } from "./reui/toggle-group.tsx";

/**
 * The row of tabs: ReUI's `line` variant, laid out across the width from the start.
 *
 * @param props Radix's list props (give it an `aria-label`).
 * @returns the list.
 */
export function TabsList({ className, ...props }: ComponentProps<typeof ReuiTabsList>) {
  return <ReuiTabsList {...props} variant="line" className={cn("w-full justify-start", className)} />;
}

/**
 * One tab, as wide as its text (ReUI's `flex-1` would spread the tabs over the row).
 *
 * @param props Radix's trigger props (`value`).
 * @returns the tab.
 */
export function TabsTrigger({ className, ...props }: ComponentProps<typeof ReuiTabsTrigger>) {
  return <ReuiTabsTrigger {...props} className={cn("flex-none", className)} />;
}

export { Tabs, TabsContent };

/** One option of a {@link SegmentedControl}. */
export interface SegmentOption<Value extends string> {
  value: Value;
  label: ReactNode;
  /** The accessible name when `label` is only an icon. */
  ariaLabel?: string;
}

/**
 * One choice among a few, always one chosen.
 *
 * @param props the options, the chosen value, what to do on a change and the group's accessible name.
 * @returns the group.
 */
export function SegmentedControl<Value extends string>({
  options,
  value,
  onValueChange,
  label,
  className,
}: {
  options: readonly SegmentOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  label: string;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      value={value}
      aria-label={label}
      onValueChange={(next) => {
        if (next) onValueChange(next as Value); // a second tap on the chosen one does not leave it empty
      }}
      className={className}
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value} aria-label={option.ariaLabel}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
