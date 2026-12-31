/**
 * The verdict of an independent reading, kept next to the exact versions it read.
 *
 * A **version** is one opening with the body and the closing that follow it: what a person records. Its id comes from
 * those words and shots, so another opening, body or closing is another version and nobody has read it yet.
 */
import { alternateClosingNumber, closingReviewId, DESCRIPTION_FIELD } from "./script-review.ts";
import type { InterestPoint } from "./script-interest.ts";
import type { Protection } from "./protections.ts";
import type { ScriptSignal } from "./script-signals.ts";

export const VERDICT_DECISIONS = ["pending", "blocked", "replan", "rewrite", "candidate", "priority"] as const;
export type VerdictDecision = (typeof VERDICT_DECISIONS)[number];

/** Only these say a version can be recorded. A high score never does it on its own. */
export const isApproved = (decision: VerdictDecision) => decision === "candidate" || decision === "priority";

/** An error checked against a source, what the reader thinks, or a prediction nobody has measured. */
export const OBSERVATION_KINDS = ["error", "editorial", "estimate"] as const;
export type ObservationKind = (typeof OBSERVATION_KINDS)[number];
/** Where the words are: what is said, the card on screen or what the camera shows. */
export const OBSERVATION_FIELDS = ["text", "card", "shot"] as const;
/** The effect a finding has on whether the script is ready to record. */
export const OBSERVATION_SEVERITY = { blocking: "blocking", advice: "advice" } as const;
export const OBSERVATION_SEVERITIES = Object.values(OBSERVATION_SEVERITY);

/** Time inferred from the words and the pace of the version read. Seconds start at its opening. */
export interface ObservationInterval {
  source: "estimated";
  start: number;
  end: number;
}

/** What a reading found in one passage. How it was checked and who read it stay in the work folder. */
export interface ReadingObservation {
  /** `G` is an opening, `B1` a body line, `C` the chosen closing, `C2` an alternative and `D` the short text. */
  at: string;
  /** Which opening, only with `G`. The rest is shared by every version. */
  opening?: number;
  field: (typeof OBSERVATION_FIELDS)[number];
  /** The literal phrase. */
  quote: string;
  kind: ObservationKind;
  severity?: (typeof OBSERVATION_SEVERITIES)[number];
  /** By original opening number. Shared passages can start at different times. */
  intervals?: Record<string, ObservationInterval>;
  reason: string;
  fix: string;
}

/** The field a reading's passage is about. */
export function fieldAt({ at, opening }: Pick<ReadingObservation, "at" | "opening">): string {
  if (at === "G") return `hook-${opening ?? 1}`;
  if (at === "D") return DESCRIPTION_FIELD;
  if (at === "C") return closingReviewId(1);
  const alternate = alternateClosingNumber(at);
  return alternate === undefined ? `body-${at.slice(1)}` : closingReviewId(alternate);
}

/** An observation with its name inside its script: whoever answers it says which one. */
export interface FoundObservation extends Omit<ReadingObservation, "intervals"> {
  id: string;
  interval?: ObservationInterval;
}

/** Replying to an observation keeps its effect on the recorded verdict. */
export const blocksApproval = ({ kind, severity }: ReadingObservation) =>
  kind === "error" || severity === OBSERVATION_SEVERITY.blocking;

/** What an opening said to someone before they knew the rest. */
export interface FirstImpression {
  understood: string;
  expects: string;
  leave: string;
}

/** The author's promises by opening and the reader's priority for the version they read. */
export interface ReadingGuidance {
  promises: Record<string, string>;
  priority: string;
}

/** What a reading leaves for the page. */
export interface ReadingNotes {
  interest?: InterestPoint[];
  guidance?: ReadingGuidance;
  noRisk?: string;
  observations: ReadingObservation[];
  /** By the number of the opening. */
  impressions: Record<string, FirstImpression>;
  /** The first impression came from someone who knew nothing of the script. */
  blind: boolean;
  /** Criteria nobody could judge. While there is one, there is no score. */
  missing: string[];
}

export interface ScriptVersion {
  /** 1 is the opening of the script, then the extra ones in their order. */
  opening: number;
  id: string;
  /** Which part is the same as in another version. */
  parts: { opening: string; body: string; closing: string; brief: string };
}

/**
 * What a reading took for granted and stays in the work folder: hashes of who it was for and of the sources it was
 * checked against. They only say whether each one is still the same.
 */
export interface ReadingBasis {
  audience: string;
  /** One per opening, in their order: its own sources with the shared ones. */
  references: string[];
}

/** What can be different since a reading. */
export const READING_CHANGES = ["opening", "body", "closing", "brief", "audience", "references", "pace"] as const;
export type ReadingChange = (typeof READING_CHANGES)[number];

/** What has to be looked at again. */
export const READING_CHECKS = ["opening", "body", "closing", "claims", "times"] as const;
export type ReadingCheck = (typeof READING_CHECKS)[number];

/** An opening and its body answer to each other: with another one, the text that did not change is read again too. */
const CHECKS_AFTER: Record<ReadingChange, readonly ReadingCheck[]> = {
  opening: ["opening", "body", "closing", "times"],
  body: ["opening", "body", "closing", "claims", "times"],
  closing: ["closing", "times"],
  brief: ["opening", "body", "closing"],
  audience: ["opening", "body", "closing"],
  references: ["claims"],
  pace: ["times"],
};
export const checksAfter = (changed: readonly ReadingChange[]): ReadingCheck[] =>
  READING_CHECKS.filter((check) => changed.some((change) => CHECKS_AFTER[change].includes(check)));

/** The last reading of an opening that is no longer about what is there. It never approves the version of now. */
export interface StaleReading extends Pick<
  ScriptVerdict,
  "at" | "revision" | "decision" | "score" | "missing" | "pace"
> {
  changed: ReadingChange[];
  /** What it found, with the places of the version it read. */
  observations: FoundObservation[];
}

export interface ScriptVerdict extends ReadingNotes {
  id: string;
  /** When it arrived. */
  at: string;
  /** When it was read. What was protected later was not in front of the reader. */
  readAt: string;
  /** The revision of the history that was read. */
  revision: number;
  /** What the check of the work folder signed: the script with its profile, audience, evidence and pace. */
  fingerprint: string;
  /** Hash of the private review with its evidence, or null. Its text stays in the work folder. */
  evidence: string | null;
  /** Words per second the times were estimated with. */
  pace: number | null;
  /** What it took for granted, when the kit said it. */
  basis?: ReadingBasis;
  decision: VerdictDecision;
  /** Out of ten, or null when a criterion could not be judged (`missing`). */
  score: number | null;
  /** The weights and limits of that score. Null when the check did not say them: it is not compared with another. */
  rubric: string | null;
  /** The opening the reader would keep. */
  best: number | null;
  versions: ScriptVersion[];
}

export interface ScriptVersionStatus extends ScriptVersion {
  /** The last verdict over this exact version, its audience, sources and pace, or null when nobody read it like that. */
  verdict:
    | (Omit<ScriptVerdict, "versions" | "impressions" | "observations" | "guidance"> & {
        originalOpening?: number;
        impression: FirstImpression | null;
        /** The promise named for this opening, separate from what the reader expected. */
        direction?: { promise: string; priority: string };
        observations: FoundObservation[];
        /** The reader compared several openings and would keep this one. */
        preferred: boolean;
      })
    | null;
  /** Without a verdict, the last reading of this opening and what changed since. */
  stale: StaleReading | null;
  /** Protected ideas the last reading did not have in front: written later, or over a part that changed. */
  unchecked: Protection[];
  /** Passages of this exact version that may add nothing. */
  signals: ScriptSignal[];
}

export interface ScriptVerdicts {
  /** The save these versions belong to (`editado`). */
  editado: number;
  versions: ScriptVersionStatus[];
  /** Every verdict, newest first, also the ones over versions that changed since. */
  verdicts: ScriptVerdict[];
}

/** The verdict that was kept. */
export interface KeptVerdict extends ScriptVerdict {
  /** It arrived when the script already had another text: it stays with the one it read. */
  late: boolean;
}

/** What the kit sends after saving a script that was read. The ids say which text it read. */
export interface VerdictRequest extends ReadingNotes {
  fingerprint: string;
  evidence?: string | null;
  /** When the review was written. Without it, a late one counts from when its text was saved. */
  readAt?: string;
  pace?: number | null;
  basis?: ReadingBasis;
  decision: VerdictDecision;
  score: number | null;
  rubric?: string | null;
  best: number | null;
  versions: Pick<ScriptVersion, "opening" | "id">[];
}
