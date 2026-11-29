/**
 * A label chip («Anuncio», «Reel», «2 hooks», «Renderizando»…): ReUI's badge as it is, with its variants and sizes. The
 * review status has its own chip ({@link StatusBadge} in `status.tsx`, which picks the variant from the status); this
 * one is for every other label, and the page picks the variant by what it means:
 *
 * - `secondary`: a plain label (the usual one).
 * - `primary-light`, `info-light`, `success-light`, `warning-light` (what waits for Claude or is on its way),
 *   `destructive-light` (what failed): the soft chip of each token.
 * - `outline`: a thin line, without fill.
 * - `asChild`: puts the look on the only child (an `<a href>`), so a chip that opens something is still a link.
 */
import { Badge as ReuiBadge, type BadgeProps as ReuiBadgeProps } from "./reui/badge.tsx";

/** The props of {@link Badge}: ReUI's (`variant`, `size`, `radius`, `asChild`). */
export type BadgeProps = ReuiBadgeProps;

/**
 * A label chip.
 *
 * @param props ReUI's badge props: `variant` (`secondary` by default), `size`, `radius` and `asChild`.
 * @returns the chip.
 */
export function Badge({ variant = "secondary", ...props }: BadgeProps) {
  return <ReuiBadge {...props} variant={variant} />;
}
