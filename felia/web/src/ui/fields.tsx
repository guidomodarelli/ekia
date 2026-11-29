/**
 * Felia's form fields, on ReUI's input, textarea, native select, checkbox, switch, slider and label:
 *
 * - {@link TextInput}: a one-line box.
 * - {@link AutoGrowTextarea}: a box that grows with the text up to its `max-height` (then it scrolls). CSS does it with
 *   `field-sizing: content` where the browser has it; elsewhere ({@link growWithText}) it sets the height on each change.
 * - {@link SelectField}: the browser's own select (the iPhone opens its native wheel), with Felia's look.
 * - {@link Checkbox}, {@link Switch} (with its visible label) and {@link Slider} (a range: the volume, the speed, the
 *   length of a script).
 *
 * The boxes use 16 px text on the phone so Safari does not zoom in when they take the focus.
 */
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";
import { Checkbox as ReuiCheckbox } from "./reui/checkbox.tsx";
import { Input } from "./reui/input.tsx";
import { Label } from "./reui/label.tsx";
import { NativeSelect, NativeSelectOption } from "./reui/native-select.tsx";
import { Slider as ReuiSlider } from "./reui/slider.tsx";
import { Switch as ReuiSwitch } from "./reui/switch.tsx";
import { Textarea } from "./reui/textarea.tsx";
import { growWithText } from "./auto-grow.ts";

/** The look every box shares: white on paper, Felia's line, the brand's focus. */
const BOX =
  "border-line bg-white text-ink placeholder:text-ink-mute focus-visible:border-brand focus-visible:ring-brand/25";

/**
 * A one-line text box.
 *
 * @param props the input's props.
 * @returns the box.
 */
export function TextInput({ className, ...props }: ComponentProps<"input">) {
  return <Input {...props} className={cn("h-10 rounded-[10px] px-3", BOX, className)} />;
}

/**
 * A text box that grows with what the person writes. Give it `min-h-*` and `max-h-*` (by default, 2 lines to 40% of
 * the screen).
 *
 * @param props the textarea's props.
 * @returns the box.
 */
export function AutoGrowTextarea({ className, value, onInput, ref, ...props }: ComponentProps<"textarea">) {
  const ownRef = useRef<HTMLTextAreaElement | null>(null);
  // Also when the text changes from code (a draft restored, the box emptied after sending).
  useLayoutEffect(() => {
    if (ownRef.current) growWithText(ownRef.current);
  }, [value]);
  return (
    <Textarea
      {...props}
      value={value}
      ref={(element) => {
        ownRef.current = element;
        if (typeof ref === "function") ref(element);
        else if (ref) ref.current = element;
      }}
      onInput={(event) => {
        growWithText(event.currentTarget);
        onInput?.(event);
      }}
      className={cn(
        "field-sizing-content min-h-[4.5rem] max-h-[40svh] resize-none rounded-[10px] px-3 py-2.5",
        BOX,
        className,
      )}
    />
  );
}

/** One option of a {@link SelectField}. */
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * The browser's select with Felia's look. `onValueChange` gets the chosen value.
 *
 * @param props the options, the value, the accessible name (`aria-label` or a `<label htmlFor>`) and the select's props.
 * @returns the select.
 */
export function SelectField({
  options,
  onValueChange,
  onChange,
  className,
  compact = false,
  ...props
}: Omit<ComponentProps<"select">, "size" | "children"> & {
  options: readonly SelectOption[];
  onValueChange?: (value: string) => void;
  /** The short version, for bars and rows. */
  compact?: boolean;
}) {
  return (
    <NativeSelect
      {...props}
      size={compact ? "sm" : "default"}
      className={cn(
        "[&>select]:border-line [&>select]:bg-white [&>select]:text-ink [&>select]:focus-visible:border-brand",
        compact ? "[&>select]:rounded-full [&>select]:text-[13px]" : "[&>select]:h-10 [&>select]:rounded-[10px]",
        className,
      )}
      onChange={(event) => {
        onChange?.(event);
        onValueChange?.(event.currentTarget.value);
      }}
    >
      {options.map((option) => (
        <NativeSelectOption key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

/**
 * A checkbox (Radix: a `role="checkbox"` button). `onCheckedChange` gets `true` or `false`.
 *
 * @param props the checkbox's props.
 * @returns the checkbox.
 */
export function Checkbox({
  onCheckedChange,
  className,
  ...props
}: Omit<ComponentProps<typeof ReuiCheckbox>, "onCheckedChange"> & { onCheckedChange?: (checked: boolean) => void }) {
  return (
    <ReuiCheckbox
      {...props}
      onCheckedChange={(checked) => onCheckedChange?.(checked === true)}
      className={cn("border-line bg-white data-checked:border-ink data-checked:bg-ink", className)}
    />
  );
}

/**
 * An on/off switch with its label next to it (the label is part of the click target).
 *
 * @param props the switch's state and its text (`label`, and an optional `description` under it).
 * @returns the switch.
 */
export function Switch({
  label,
  description,
  className,
  id,
  ...props
}: ComponentProps<typeof ReuiSwitch> & { label?: ReactNode; description?: ReactNode }) {
  const control = (
    <ReuiSwitch
      {...props}
      id={id}
      className={cn("data-checked:bg-brand data-unchecked:bg-line", label ? "" : className)}
    />
  );
  if (!label) return control;
  return (
    <Label className={cn("inline-flex cursor-pointer items-start gap-2.5 text-sm font-medium text-ink", className)}>
      <span className="mt-0.5">{control}</span>
      <span className="grid gap-0.5">
        <span>{label}</span>
        {description ? <span className="text-[13px] font-normal text-ink-soft">{description}</span> : null}
      </span>
    </Label>
  );
}

/**
 * A range control with one thumb. `onValueChange` gets the number.
 *
 * @param props the value, the range and the accessible name (`label`, which names the thumb: the `slider` itself).
 * @returns the slider.
 */
export function Slider({
  value,
  onValueChange,
  label,
  className,
  ...props
}: Omit<ComponentProps<typeof ReuiSlider>, "value" | "defaultValue" | "onValueChange" | "thumbLabel"> & {
  value: number;
  onValueChange?: (value: number) => void;
  /** What the slider sets, in words: its accessible name. */
  label?: string;
}) {
  return (
    <ReuiSlider
      {...props}
      thumbLabel={label}
      value={[value]}
      onValueChange={(values) => {
        const [next] = values;
        if (next !== undefined) onValueChange?.(next);
      }}
      className={cn("[&_[data-slot=slider-range]]:bg-brand [&_[data-slot=slider-thumb]]:border-brand", className)}
    />
  );
}

export { Label };
