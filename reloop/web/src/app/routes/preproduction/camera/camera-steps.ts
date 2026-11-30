/**
 * Which shots the camera viewer plays and in which order: the lines of the script that have shots (the hook, the
 * extra hooks, the body and the final question, as the page shows them), each shot with its plan, what it says and its
 * label («Gancho · toma 2 de 3»). Also, where in its line the fragment said in a shot is, to mark it.
 */
import type { Shot } from "../../../../server/storage/shots.ts";
import { plainTextOf } from "../script-text.ts";
import { planShot, type ShotPlan } from "./shot-plan.ts";
import { viewerTimeline, type ViewerTimeline } from "./slow-motion.ts";

/** A line of the script with its shots, as the page has it now (the person's edits included). */
export interface CameraLine {
  /** Which line («hook», «variant-0», «line-3», «closing»): the buttons next to it open the viewer on its shots. */
  key: string;
  label: string;
  /** Its text, with `<em>`. */
  text: string;
  shots: readonly Shot[];
}

/** One shot of the viewer. */
export interface CameraStep {
  lineKey: string;
  /** Which of its line's shots it is (from 0). */
  shotIndex: number;
  label: string;
  /** The whole line, in plain text. */
  lineText: string;
  /** What is said in this shot, in plain text. */
  said: string;
  plan: ShotPlan;
  /** How the viewer plays it: its own seconds, slower where the phone moves too fast to follow. */
  timeline: ViewerTimeline;
}

/**
 * The viewer's shots, in the order of the script.
 *
 * @param lines the lines (those without shots are skipped).
 * @param wordsPerSecond the speaking pace, for how long each shot takes.
 * @returns one step per shot.
 */
export function cameraSteps(lines: readonly CameraLine[], wordsPerSecond: number): CameraStep[] {
  return lines.flatMap((line) =>
    line.shots.map((shot, index) => {
      const plan = planShot(shot, { text: line.text, wordsPerSecond });
      return {
        lineKey: line.key,
        shotIndex: index,
        label: line.shots.length > 1 ? `${line.label} · toma ${index + 1} de ${line.shots.length}` : line.label,
        lineText: plainTextOf(line.text),
        said: plainTextOf(plan.shot.dice),
        plan,
        timeline: viewerTimeline(plan),
      };
    }),
  );
}

/**
 * Where the viewer opens for a phrase's button: that phrase's shot.
 *
 * @param steps the viewer's shots ({@link cameraSteps}).
 * @param lineKey the phrase («hook», «variant-0», «line-3», «closing»).
 * @param shotIndex which of its shots (the first by default).
 * @returns the step, or the first of all when the phrase has no such shot.
 */
export function stepOf(steps: readonly CameraStep[], lineKey: string, shotIndex = 0): number {
  return Math.max(
    0,
    steps.findIndex((step) => step.lineKey === lineKey && step.shotIndex === shotIndex),
  );
}

/** «Mirá.» → «Mirá»: a fragment may end in a mark its line does not have there. */
const withoutClosingMarks = (text: string) => text.replace(/[\s.,;:!?…]+$/u, "");

/**
 * Where the fragment said in a shot is in its line, ignoring case and the marks at its end.
 *
 * @param lineHtml the line, with `<em>`.
 * @param fragment what the shot says.
 * @returns the line split around the fragment, or `null` when it is not in it.
 */
export function highlightFragment(
  lineHtml: string,
  fragment: string,
): { before: string; match: string; after: string } | null {
  const line = plainTextOf(lineHtml);
  const lowerLine = line.toLocaleLowerCase("es");
  for (const needle of [plainTextOf(fragment).trim(), withoutClosingMarks(plainTextOf(fragment).trim())]) {
    if (!needle) continue;
    const start = lowerLine.indexOf(needle.toLocaleLowerCase("es"));
    if (start >= 0)
      return {
        before: line.slice(0, start),
        match: line.slice(start, start + needle.length),
        after: line.slice(start + needle.length),
      };
  }
  return null;
}
