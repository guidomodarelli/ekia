/** What can be counted about two versions, and which of those numbers mean the same thing. */
import type { ScriptVerdict } from "./script-verdicts.ts";

/** The last reading of the first opening of a version, with the rules it was scored with. */
export type FigureReading = Pick<ScriptVerdict, "at" | "decision" | "score" | "rubric" | "pace"> & {
  /** Who it was read for. Null when the kit did not say it. */
  audience: string | null;
};

/** A version in numbers. A script is counted with its first opening, the body and the closing. */
export interface VersionFigures {
  words: number;
  /** Estimated with the pace of now, the same for every version. Null for an idea: nobody says it. */
  seconds: number | null;
  /** Null when nobody read these words. */
  reading: FigureReading | null;
  /** Passages that may add nothing. Null when these words were not checked: that is not zero. */
  signals: number | null;
}

/** The difference between two scores, or why they cannot be subtracted. */
export type ScoreComparison =
  | { comparable: true; difference: number }
  | { comparable: false; reason: "unread" | "unscored" | "rubric" | "audience" | "pace" | "unknownPace" };

/** Subtract scores only when the rubric, audience and reading pace match. */
export function compareScores(first: FigureReading | null, second: FigureReading | null): ScoreComparison {
  if (!first || !second) return { comparable: false, reason: "unread" };
  if (first.score === null || second.score === null) return { comparable: false, reason: "unscored" };
  // without knowing the rules, nobody can say they are the same
  if (!first.rubric || first.rubric !== second.rubric) return { comparable: false, reason: "rubric" };
  if (!first.audience || first.audience !== second.audience) return { comparable: false, reason: "audience" };
  if (first.pace === null || second.pace === null) return { comparable: false, reason: "unknownPace" };
  if (first.pace.toFixed(2) !== second.pace.toFixed(2)) return { comparable: false, reason: "pace" };
  return { comparable: true, difference: second.score - first.score };
}
