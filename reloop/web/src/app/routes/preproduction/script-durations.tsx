/**
 * Compares complete videos at the current speaking pace in Guiones and Lite.
 *
 * @module script-durations
 */
import { MAX_SHORT_TEXT_SECONDS, readingSeconds } from "../../../server/storage/short-text.ts";
import { durationRange, formatMinutesSeconds, type DurationRange, type ScriptMeasure } from "./script-text.ts";

/** A short opening can take less than a second. */
const seconds = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

/** A short text reel is read, not said: how long that takes with the chosen hook, and how much fits. */
export function ReadingTime({ phrases }: { phrases: readonly string[] }) {
  const needed = readingSeconds(phrases);
  return (
    <span>
      Se lee en {needed} s
      {needed > MAX_SHORT_TEXT_SECONDS ? (
        <span className="text-warning-foreground"> · entran hasta {MAX_SHORT_TEXT_SECONDS} s</span>
      ) : null}
    </span>
  );
}

/** Show the distance from the nearest limit, even if rounding would make the total look in range. */
function timingOf(version: ScriptMeasure, range: DurationRange | null, approximation = "") {
  const total = formatMinutesSeconds(version.seconds);
  if (!range || version.close) return { total: approximation + total, difference: null };
  const above = version.seconds > range.maximum;
  const limit = above ? range.maximum : range.minimum;
  const distance = seconds.format(Math.abs(version.seconds - limit));
  const prefix = above ? ">" : "<";
  return {
    total: (Math.round(version.seconds) === limit ? prefix : approximation) + total,
    difference: (
      <span className="whitespace-nowrap text-warning-foreground">
        {distance === "0" ? `${above ? "↑" : "↓"} <0,1 s` : `${above ? "+" : "−"}${distance} s`}
        <span className="sr-only"> {above ? "por encima" : "por debajo"} del rango</span>
      </span>
    ),
  };
}

/**
 * Shows a version's length with the alternatives still folded.
 *
 * @param props - One timing per hook and the requested duration of the whole video.
 * @returns A compact comparison with feedback on individual totals only.
 */
export function ScriptDurations({
  versions,
  requestedSeconds,
}: {
  versions: readonly [ScriptMeasure, ...ScriptMeasure[]];
  requestedSeconds: number;
}) {
  const range = durationRange(requestedSeconds);
  if (versions.length === 1) {
    const [version] = versions;
    const { total, difference } = timingOf(version, range, "≈ ");
    return (
      <>
        <span>
          {version.words} palabras · dura {total} a tu ritmo
        </span>
        {range ? <span className="whitespace-nowrap">Rango {range.label}</span> : null}
        {difference}
      </>
    );
  }
  return (
    <>
      {range ? <span>Rango del video {range.label}</span> : null}
      <table
        aria-label="Duración por versión"
        className="w-full max-w-xs text-right text-sm leading-snug tabular-nums sm:ml-auto"
      >
        <thead className="text-xs [&_th]:font-normal">
          <tr>
            <th scope="col" className="text-left">
              A tu ritmo
            </th>
            <th scope="col">Gancho</th>
            <th scope="col">Palabras</th>
            <th scope="colgroup" colSpan={2} className="pl-5 text-left">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {versions.map((version, index) => {
            const { total, difference } = timingOf(version, range);
            return (
              <tr key={index}>
                <th scope="row" className="text-left font-medium text-foreground">
                  G{index + 1}
                </th>
                <td>{seconds.format(version.starts[1] ?? version.seconds)} s</td>
                <td>{version.words}</td>
                <td className="pl-5 text-left font-medium text-foreground">{total}</td>
                <td className="pl-2 text-left text-xs">{difference}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
