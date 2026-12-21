/**
 * Compares complete videos at the current speaking pace in Guiones and Lite.
 *
 * @module script-durations
 */
import { CLOSE_ENOUGH_SHARE, formatMinutesSeconds, type ScriptMeasure } from "./script-text.ts";

/** A short opening can take less than a second. */
const seconds = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

/** Only the complete video's time can fall outside the requested margin. */
function timeDifference(version: ScriptMeasure, requestedSeconds: number) {
  if (requestedSeconds <= 0 || version.close) return null;
  const difference = version.seconds - requestedSeconds;
  return (
    <span className="whitespace-nowrap text-warning-foreground">
      {difference > 0 ? "+" : "−"}
      {seconds.format(Math.abs(difference))} s
      <span className="sr-only"> {difference > 0 ? "por encima" : "por debajo"} del objetivo</span>
    </span>
  );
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
  if (versions.length === 1) {
    const [version] = versions;
    return (
      <>
        <span>
          {version.words} palabras · dura ≈ {formatMinutesSeconds(version.seconds)} a tu ritmo
          {requestedSeconds > 0 ? ` · pediste ${requestedSeconds} s` : null}
        </span>
        {timeDifference(version, requestedSeconds)}
      </>
    );
  }
  return (
    <>
      {requestedSeconds > 0 ? (
        <span>
          Total orientativo {requestedSeconds} s (±{CLOSE_ENOUGH_SHARE * 100} %)
        </span>
      ) : null}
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
          {versions.map((version, index) => (
            <tr key={index}>
              <th scope="row" className="text-left font-medium text-foreground">
                G{index + 1}
              </th>
              <td>{seconds.format(version.starts[1] ?? version.seconds)} s</td>
              <td>{version.words}</td>
              <td className="pl-5 text-left font-medium text-foreground">{formatMinutesSeconds(version.seconds)}</td>
              <td className="pl-2 text-left text-xs">{timeDifference(version, requestedSeconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
