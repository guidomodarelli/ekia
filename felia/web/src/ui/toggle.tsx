/**
 * A button that stays on or off (a drawing tool, the reader's voice): ReUI's toggle (`reui/toggle.tsx`, Radix) as it
 * is, with its variants (`default`, `outline`) and sizes (`default`, `sm`, `lg`). It says its state with
 * `aria-pressed`, and ReUI marks it on with its muted fill. For one option among a few that are always chosen, use
 * {@link SegmentedControl} (`tabs.tsx`) instead.
 */
import type { ComponentProps } from "react";
import { Toggle as ReuiToggle } from "./reui/toggle.tsx";

/** The props of {@link Toggle}: ReUI's (`pressed`, `onPressedChange`, `variant`, `size`). */
export type ToggleProps = ComponentProps<typeof ReuiToggle>;

/**
 * The toggle. `type="button"` like every Felia button (Radix already renders it so).
 *
 * @param props ReUI's toggle props.
 * @returns the toggle.
 */
export function Toggle(props: ToggleProps) {
  return <ReuiToggle type="button" {...props} />;
}
