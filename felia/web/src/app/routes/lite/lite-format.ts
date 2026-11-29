/** The texts Felia Lite builds from the data: timecodes, durations, dates, sizes, file names and the scripts' HTML. */

/** Felia's frame rate when the video does not say it (the same rule as the review on the computer). */
export const DEFAULT_FPS = 30;

/**
 * `m:ss` for durations in the list and the player.
 *
 * @param seconds the duration (negative or missing counts as 0).
 * @returns the text.
 */
export function minutesSeconds(seconds: number | null | undefined): string {
  const total = Math.max(0, seconds || 0);
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(Math.floor(total - minutes * 60)).padStart(2, "0")}`;
}

/**
 * The same timecode as Felia on the computer: minutes:seconds:frames, with hours in front when there are any.
 *
 * @param seconds the instant.
 * @param fps the video's frames per second.
 * @returns the timecode.
 */
export function timecode(seconds: number | null | undefined, fps: number): string {
  const instant = Math.max(0, seconds || 0);
  const frames = Math.floor((instant % 1) * fps + 1e-6);
  const whole = Math.floor(instant);
  const hours = Math.floor(whole / 3600);
  return [...(hours ? [hours] : []), Math.floor(whole / 60) % 60, whole % 60, frames]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** Midnight of that day, in the phone's time zone. */
const startOfDay = (day: Date): number => new Date(day.toDateString()).getTime();

/**
 * When a video was uploaded, short: «hoy 14:05», «ayer» or «28 nov.», in the phone's time zone.
 *
 * @param iso the UTC instant Felia saved.
 * @param now the current instant (the tests fix it).
 * @returns the text, or "" for a date Felia did not send.
 */
export function shortDate(iso: string | null | undefined, now: Date = new Date()): string {
  const date = new Date(iso ?? "");
  if (Number.isNaN(date.getTime())) return "";
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 864e5);
  if (daysAgo === 0)
    return `hoy ${date.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  if (daysAgo === 1) return "ayer";
  return date.toLocaleDateString("es-AR", { day: "numeric", month: "short" });
}

/**
 * A size in MB (at least 1) or GB with a decimal comma.
 *
 * @param bytes the size.
 * @returns the text.
 */
export function megabytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace(".", ",")} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** The longest file name a downloaded video gets (cut at the last whole word). */
const MAX_FILE_NAME_LENGTH = 70;

/**
 * The name a downloaded video gets in Photos or Files: its title without symbols, cut at a whole word, and never the
 * same twice in one download.
 *
 * @param title the video's title.
 * @param usedNames the names this download already gave (it adds the new one).
 * @returns the name, without extension.
 */
export function downloadFileName(title: string | null | undefined, usedNames: Set<string>): string {
  let name = String(title || "video")
    .replace(/[^\p{L}\p{N} _-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length > MAX_FILE_NAME_LENGTH) name = name.slice(0, MAX_FILE_NAME_LENGTH).replace(/\s+\S*$/, "");
  name = name || "video";
  let candidate = name;
  for (let copy = 2; usedNames.has(candidate); copy++) candidate = `${name} (${copy})`;
  usedNames.add(candidate);
  return candidate;
}

/**
 * A script's text as safe HTML: the server already escapes it and only leaves `<em>` (the key word) and `<br>`; any
 * other tag is stripped anyway.
 *
 * @param text the text Felia sent.
 * @returns HTML with only `<em>` and `<br>`.
 */
export function scriptRichText(text: string | null | undefined): string {
  return String(text ?? "").replace(/<(?!\/?em>|br>)[^>]*>/g, "");
}

/**
 * A script's text without tags (for the title in the header and to count words).
 *
 * @param text the text Felia sent.
 * @returns plain text, still with the server's entities.
 */
export function scriptPlainText(text: string | null | undefined): string {
  return scriptRichText(text)
    .replace(/<br>/g, " ")
    .replace(/<\/?em>/g, "");
}

/**
 * How many words the person says reading these texts (entities like `&amp;` are not words).
 *
 * @param texts the hooks, lines and closing.
 * @returns the count.
 */
export function scriptWordCount(texts: readonly string[]): number {
  return texts
    .map((text) => scriptPlainText(text).replace(/&[a-z#0-9]+;/gi, " "))
    .join(" ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/**
 * How long a script takes at the person's speaking rate: «12 s» or «1:05».
 *
 * @param wordCount the words.
 * @param wordsPerSecond the person's rate.
 * @returns the text.
 */
export function scriptDuration(wordCount: number, wordsPerSecond: number): string {
  const seconds = Math.max(1, Math.round((wordCount || 0) / wordsPerSecond));
  return seconds < 60 ? `${seconds} s` : minutesSeconds(seconds);
}
