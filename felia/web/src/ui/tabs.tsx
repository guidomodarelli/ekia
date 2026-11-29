/**
 * Tabs and segmented choices, on ReUI's tabs and toggle group (Radix), with the arrows to move between them:
 *
 * - {@link Tabs}: panels that switch (the video's Comentarios / Transcripción / Para Claude, the Estudio's piece). The
 *   current tab is marked with a thin line under it, not a box.
 * - {@link SegmentedControl}: one choice among a few, as pressed buttons (the library's squares/list, a filter).
 */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import {
  Tabs as ReuiTabs,
  TabsContent,
  TabsList as ReuiTabsList,
  TabsTrigger as ReuiTabsTrigger,
} from "./reui/tabs.tsx";
import { ToggleGroup, ToggleGroupItem } from "./reui/toggle-group.tsx";

/**
 * The tabs' root. `value` and `onValueChange` control it.
 *
 * @param props Radix's root props.
 * @returns the root.
 */
export function Tabs({ className, ...props }: ComponentProps<typeof ReuiTabs>) {
  return <ReuiTabs {...props} className={cn("gap-0", className)} />;
}

/**
 * The row of tabs: text with a line under the current one.
 *
 * @param props Radix's list props (give it an `aria-label`).
 * @returns the list.
 */
export function TabsList({ className, ...props }: ComponentProps<typeof ReuiTabsList>) {
  // the height follows the tabs: ReUI fixes 32 px on a horizontal list (`group-data-horizontal/tabs:h-8`)
  return (
    <ReuiTabsList
      {...props}
      variant="line"
      className={cn(
        "h-auto w-full justify-start gap-4 border-b border-line p-0 group-data-horizontal/tabs:h-auto",
        className,
      )}
    />
  );
}

/**
 * One tab.
 *
 * @param props Radix's trigger props (`value`).
 * @returns the tab.
 */
export function TabsTrigger({ className, ...props }: ComponentProps<typeof ReuiTabsTrigger>) {
  return (
    <ReuiTabsTrigger
      {...props}
      className={cn(
        "h-10 flex-none rounded-none px-0 text-sm font-semibold text-ink-mute after:bg-brand hover:text-ink data-active:text-ink",
        className,
      )}
    />
  );
}

export { TabsContent };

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
      value={value}
      aria-label={label}
      onValueChange={(next) => {
        if (next) onValueChange(next as Value); // a second tap on the chosen one does not leave it empty
      }}
      className={cn("rounded-full border border-line bg-white p-0.5", className)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          aria-label={option.ariaLabel}
          className="h-8 rounded-full px-3 text-[13px] font-medium text-ink-soft data-[state=on]:bg-ink data-[state=on]:text-paper"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
