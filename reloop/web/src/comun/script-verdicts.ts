/**
 * The verdict of an independent reading, kept next to the exact versions it read.
 *
 * A **version** is one opening with the body and the closing that follow it: what a person records. Its id comes from
 * those words and shots, so another opening, body or closing is another version and nobody has read it yet.
 */
import type { ScriptSignal } from "./script-signals.ts";

export const VERDICT_DECISIONS = ["pending", "blocked", "replan", "rewrite", "candidate", "priority"] as const;
export type VerdictDecision = (typeof VERDICT_DECISIONS)[number];

/** Only these say a version can be recorded. A high score never does it on its own. */
export const isApproved = (decision: VerdictDecision) => decision === "candidate" || decision === "priority";

export interface ScriptVersion {
  /** 1 is the opening of the script, then the extra ones in their order. */
  opening: number;
  id: string;
  /** Which part is the same as in another version. */
  parts: { opening: string; body: string; closing: string; brief: string };
}

export interface ScriptVerdict {
  id: string;
  at: string;
  /** The revision of the history that was read. */
  revision: number;
  /** What the check of the work folder signed: the script with its profile, audience, evidence and pace. */
  fingerprint: string;
  /** Hash of the private review with its evidence, or null. Its text stays in the work folder. */
  evidence: string | null;
  /** Words per second the times were estimated with. */
  pace: number | null;
  decision: VerdictDecision;
  /** Out of ten, or null when a criterion could not be judged. */
  score: number | null;
  /** The opening the reader would keep. */
  best: number | null;
  versions: ScriptVersion[];
}

export interface ScriptVersionStatus extends ScriptVersion {
  /** The last verdict over this exact version, or null when nobody read it as it is now. */
  verdict: Omit<ScriptVerdict, "versions"> | null;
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

/** What the kit sends after saving a script that was read. */
export interface VerdictRequest {
  editado_base: number;
  fingerprint: string;
  evidence?: string | null;
  pace?: number | null;
  decision: VerdictDecision;
  score: number | null;
  best: number | null;
  versions: Pick<ScriptVersion, "opening" | "id">[];
}
