/**
 * Felia's badge: ReUI's (`reui/badge.tsx`) as it is, for a short tag next to something: how many comments a tab has,
 * «oculta», «3 pendientes», a timecode. For a review status use `StatusBadge` (`status.tsx`), which picks the variant
 * from the status.
 *
 * - `variant`: `secondary` (the grey one: a count, a quiet tag), `outline`, `default` (the violet), the solid `info`,
 *   `success`, `warning`, `destructive`, and their soft `-light` and `-outline` versions (`warning-light`…).
 * - `size`: `xs`, `sm`, `default`, `lg`, `xl`; `radius`: `default` or `full`.
 */
export { Badge, type BadgeProps } from "./reui/badge.tsx";
