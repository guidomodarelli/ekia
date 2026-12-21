/** The same source letters in playback, decisions and history. */
import type { EditSource } from "../../../comun/comparison.ts";

export const EDITS: readonly EditSource[] = ["base", "alternative"];
export const LETTERS: Record<EditSource, string> = { base: "A", alternative: "B" };
