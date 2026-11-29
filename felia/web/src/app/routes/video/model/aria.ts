/**
 * An ARIA state (`aria-pressed`, `aria-expanded`, `aria-selected`) from a boolean: the attribute takes the words
 * «true» and «false».
 *
 * @param on the state.
 * @returns "true" or "false".
 */
export function ariaFlag(on: boolean): "true" | "false" {
  return on ? "true" : "false";
}
