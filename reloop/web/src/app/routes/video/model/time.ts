/** How the video page writes times and names: the timecode of comments, the clock of the controls, a duration. */

/**
 * The timecode of a moment, `HH:MM:SS:FF`, with the video's frames per second (comments and the counter under the video).
 *
 * @param seconds the moment (negative counts as 0).
 * @param framesPerSecond the video's frames per second.
 * @returns the timecode.
 */
export function timecode(seconds: number, framesPerSecond: number): string {
  const moment = Math.max(0, seconds || 0);
  const frame = Math.floor((moment % 1) * framesPerSecond + 1e-6);
  const whole = Math.floor(moment);
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60, frame]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/**
 * The player's clock, `M:SS` (the controls, the bar's tooltip and the transcript).
 *
 * @param seconds the moment.
 * @returns the clock text.
 */
export function clockTime(seconds: number): string {
  const moment = Math.max(0, seconds || 0);
  return `${Math.floor(moment / 60)}:${String(Math.floor(moment % 60)).padStart(2, "0")}`;
}

/**
 * A duration in words, as the speed menu says how long the video lasts at that speed.
 *
 * @param seconds the duration.
 * @returns «42 s» or «2 min 05 s».
 */
export function durationText(seconds: number): string {
  const rounded = Math.round(seconds);
  return rounded < 60 ? `${rounded} s` : `${Math.floor(rounded / 60)} min ${String(rounded % 60).padStart(2, "0")} s`;
}

/**
 * Up to two initials of a name, for the avatar of a comment and its pin.
 *
 * @param name the person's name.
 * @returns the initials in capitals.
 */
export function initials(name: string): string {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .map((word) => word[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();
}
