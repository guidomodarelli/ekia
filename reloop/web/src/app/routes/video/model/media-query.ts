/** The media queries the video page asks at the moment it needs them (wide layout, a mouse, a touch screen). */

/** The computer's layout: tools | video | panel in three columns. */
export const WIDE_LAYOUT_QUERY = "(min-width: 1024px)";
/** A pointer that hovers (a mouse): the frame preview over the bar and the menus that open on hover. */
export const HOVER_QUERY = "(hover: hover)";
/** A touch screen: the dictation tip talks about the microphone instead of ⌃ Control. */
export const TOUCH_QUERY = "(pointer: coarse)";
/** The person asked the system for less motion: nothing plays by itself (Guiones' camera viewer). */
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Whether a media query matches now. Every browser Reloop supports has `matchMedia`; jsdom (the tests) does not, and
 * there it answers `false` (the narrow layout, no hover).
 *
 * @param query the media query.
 * @returns whether it matches.
 */
export function mediaMatches(query: string): boolean {
  return typeof matchMedia === "function" && matchMedia(query).matches;
}
