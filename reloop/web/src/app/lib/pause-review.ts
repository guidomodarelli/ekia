/**
 * The pauses of a video as the page shows them (03/12/2026), the same rules as `tools/pauses.py` (`review_state`): the
 * person's mark decides over Claude's, and Claude's over the measure; a pause waits for the person when Claude asked for
 * it (`needs_review`) or, without any mark, when the measure was not sure (low confidence).
 */
import type { PauseDecision, PauseMark, StoredPause, VideoPauses } from "../../server/storage/pauses.ts";

export type { PauseDecision, PauseMark, StoredPause, VideoPauses };

/** The classes of `cut.py`, in words. */
export const KIND_LABELS: Record<string, string> = {
  micro: "micropausa",
  unintentional: "sin querer",
  sentence: "entre oraciones",
  emphasis: "énfasis",
  action: "acción",
  with_voice: "con voz adentro",
};

/** The three buttons, in order, and what each mark means. */
export const DECISION_LABELS: Record<PauseDecision, string> = { ok: "Está bien", keep: "Respetar", shorten: "Achicar" };
export const DECISIONS: readonly PauseDecision[] = ["ok", "keep", "shorten"];

/** Claude's author name in a mark (any other author is the person). */
const CLAUDE = "claude";
const isClaude = (mark: PauseMark) => mark.author.trim().toLowerCase() === CLAUDE;

/** A pause with what the page needs to show it. */
export interface PauseRow {
  pause: StoredPause;
  raw: string;
  person: PauseMark | null;
  claude: PauseMark | null;
  /** The mark that applies (person > Claude), or null: the class decides. */
  decision: PauseDecision | null;
  /** Who decided, in words: the person's name, «Claude» or «la medición». */
  decidedBy: string;
  waitsForPerson: boolean;
}

/** «guido» → «Guido». */
const capitalized = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * A pause's row.
 *
 * @param pause the pause.
 * @param marks the marks of its raw file.
 * @param raw the raw file's name.
 * @returns the row.
 */
export function pauseRow(pause: StoredPause, marks: PauseMark[], raw: string): PauseRow {
  // the newest of each kind is the last one (findLast and toReversed need the ES2023 lib; tsconfig: ES2022)
  // oxlint-disable-next-line unicorn/no-array-reverse -- reverses the new array filter made, never the marks
  const own = marks.filter((mark) => mark.id === pause.id).reverse();
  const person = own.find((mark) => !isClaude(mark)) ?? null;
  const claude = own.find(isClaude) ?? null;
  const chosen = person ?? claude;
  let decidedBy = "la medición";
  if (person) decidedBy = capitalized(person.author);
  else if (claude) decidedBy = "Claude";
  return {
    pause,
    raw,
    person,
    claude,
    decision: chosen?.decision ?? null,
    decidedBy,
    waitsForPerson: !person && (claude ? claude.needs_review : pause.confidence === "low"),
  };
}

/**
 * Every pause of a video, in the reel's order (the ones that are not in the reel at the end), and split in the ones
 * that wait for the person and the rest.
 *
 * @param pauses the video's pauses.
 * @returns all of them, and the two lists.
 */
export function pauseRows(pauses: VideoPauses): { rows: PauseRow[]; waiting: PauseRow[]; resolved: PauseRow[] } {
  const rows = pauses.sources
    .flatMap((source) => source.pauses.map((pause) => pauseRow(pause, source.marks, source.raw)))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts the new array; toSorted needs the ES2023 lib (tsconfig: ES2022)
    .sort(
      (first, second) =>
        Number(first.pause.reelAt == null) - Number(second.pause.reelAt == null) ||
        (first.pause.reelAt ?? 0) - (second.pause.reelAt ?? 0) ||
        first.pause.start - second.pause.start,
    );
  return {
    rows,
    waiting: rows.filter((row) => row.waitsForPerson),
    resolved: rows.filter((row) => !row.waitsForPerson),
  };
}

/**
 * The pauses with the person's mark already in place (what the page shows while Reloop saves it): it replaces the
 * person's previous mark on that pause, as the server does.
 *
 * @param pauses the video's pauses.
 * @param id the pause.
 * @param decision what the person chose.
 * @returns a new document.
 */
export function withPersonMark(pauses: VideoPauses, id: string, decision: PauseDecision): VideoPauses {
  const mark: PauseMark = { id, decision, author: pauses.person, at: new Date().toISOString(), needs_review: false };
  return {
    ...pauses,
    sources: pauses.sources.map((source) =>
      source.pauses.some((pause) => pause.id === id)
        ? { ...source, marks: [...source.marks.filter((each) => each.id !== id || isClaude(each)), mark] }
        : source,
    ),
  };
}

/** «0,33 s», as the person reads a duration. */
export const secondsText = (seconds: number) => `${seconds.toFixed(2).replace(".", ",")} s`;

/** Where to listen to a pause: from a second before until a second after it ends in the reel. */
export const LISTEN_MARGIN_SECONDS = 1;
