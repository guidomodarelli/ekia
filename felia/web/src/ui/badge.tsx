/**
 * A short label next to something (a piece's kind, «Trial Reel»): ReUI's badge (`reui/badge.tsx`) as it is, with its
 * variants (`default`, `secondary`, `outline`, the solid `info`/`success`/`warning`/`destructive`/`invert`, their
 * soft `-light` and `-outline` ones), sizes and `radius`. A review status is not this one: it is {@link StatusBadge}
 * (`status.tsx`), which picks the variant from the status.
 */
import { Badge as ReuiBadge, type BadgeProps } from "./reui/badge.tsx";

export type { BadgeProps };

/**
 * The badge. It marks its variant in `data-variant`, like {@link Button}.
 *
 * @param props ReUI's badge props: `variant`, `size`, `radius` and `asChild`.
 * @returns the badge.
 */
export function Badge({ variant = "default", ...props }: BadgeProps) {
  return <ReuiBadge {...props} variant={variant} data-variant={variant} />;
}
