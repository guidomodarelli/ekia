/**
 * A small mark with a word or a number («Nuevo», «Grabando», the duration over a thumbnail): ReUI's badge
 * (`reui/badge.tsx`) as it is, with its variants (`default` the violet, `secondary`, `outline`, `destructive`,
 * `invert`, the soft `*-light` and the `*-outline`) and sizes (`xs`, `sm`, `default`, `lg`, `xl`). The review status has
 * its own, `StatusBadge` in `status.tsx`.
 *
 * ```tsx
 * <Badge variant="primary-light" size="sm">Nuevo</Badge>
 * ```
 */
export { Badge, type BadgeProps } from "./reui/badge.tsx";
