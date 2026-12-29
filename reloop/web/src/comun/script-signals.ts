/**
 * Passages of a version that may add nothing, found by the kit when it saves a script. They suggest, never block.
 * Each list belongs to the id of one version (`script-verdicts.ts`): with other words it is not shown, and it comes
 * back if the person undoes the change.
 */
export interface ScriptSignal {
  /** `G` is the opening of the version, `B1` the first line of the body and `C` the closing. */
  at: string;
  /** The literal phrase. */
  quote: string;
  reason: string;
  /** What it costs in this version, with times estimated from the pace. */
  effect: string;
  alternative: string;
  /** The version this one was compared with. When that one changes too, the comparison says nothing. */
  against?: string;
}

/** What the kit sends after a save: the signals of each opening with its body and closing, also when there are none. */
export interface SignalsRequest {
  editado_base: number;
  versions: { opening: number; id: string; signals: ScriptSignal[] }[];
}
