/**
 * The pauses of a video (`pauses/<vid>.json`, 03/12/2026): the pauses between words that `cut.py` (repo slate) measured
 * and classified, and the marks the person and Claude left on them. The shapes of a pause and of a mark are slate's
 * contract (`verification/reel_contracts.py`: `<cut>.pauses.json`, schema `slate.cut_pauses/1`, and
 * `<raw>.pause_marks.json`, schema `slate.pause_marks/1`), copied as they are, so a mark made here is the same one
 * `cut.py` reads when it cuts again.
 *
 * Reloop runs in wrangler and cannot write the files of the computer: it keeps, for each raw file, the path of its marks
 * file, and `tools/reloop.py pauses sync` merges the marks of Reloop and of the file and writes the result in both places.
 * At most one mark per author kind (the person, Claude) per pause; between two of the same kind, the newest `at` wins.
 */
import type { Bindings } from "../env.ts";
import { ApiFailure, fail, isPlainObject } from "../http.ts";
import { withinLimit } from "./document-text.ts";

/** What the person decides about a pause: respect it, shorten it to a micropause, or the classification is fine. */
export type PauseDecision = "keep" | "shorten" | "ok";
/** The decisions, in the order the page shows their buttons. */
export const PAUSE_DECISIONS: readonly PauseDecision[] = ["ok", "keep", "shorten"];
/** Claude's author name in a mark; any other author is the person. */
export const CLAUDE_AUTHOR = "claude";

/** A mark of `<raw>.pause_marks.json`, as slate writes it. */
export interface PauseMark {
  id: string;
  decision: PauseDecision;
  author: string;
  at: string;
  needs_review: boolean;
  note?: string;
}

/** A pause of `<cut>.pauses.json`, as slate writes it, plus where it falls in the reel (`reelAt`, or why not). */
export interface StoredPause {
  id: string;
  segment: number;
  before: { index: number; word: string };
  after: { index: number; word: string };
  start: number;
  end: number;
  duration: number;
  kind: string;
  reasons: string[];
  signals: Record<string, unknown>;
  confidence: "high" | "low";
  confidence_reasons: string[];
  decided_by: string;
  result_duration: number;
  shortened: boolean;
  mark: PauseMark | null;
  /** Seconds of the reel where the pause starts, or null when it cannot be placed (`reelNote` says why). */
  reelAt: number | null;
  reelNote: string | null;
}

/** The pauses of one raw file and its marks file on the computer. */
export interface PauseSource {
  /** The raw file's name, to show. */
  raw: string;
  /** The absolute path of `<raw>.pause_marks.json` on the computer: where `reloop.py pauses sync` writes. */
  marksFile: string;
  /** The `source` of the marks file: the raw file relative to the marks file's folder. */
  marksSource: string;
  /** The `<cut>.pauses.json` files the pauses come from (absolute paths). */
  pausesFiles: string[];
  pauses: StoredPause[];
  marks: PauseMark[];
}

/** `pauses/<vid>.json`. */
export interface VideoPauses {
  /** The author of the marks made on the page (`para:` of the project, or the owner). */
  person: string;
  sources: PauseSource[];
  updatedAt: string;
}

const PREFIX = "pauses/";
/** Where a video's pauses are kept (deleted with the video). */
export const pausesKey = (vid: string) => `${PREFIX}${vid}.json`;
const JSON_TYPE = { httpMetadata: { contentType: "application/json" } };
const EDIT_ATTEMPTS = 12;
const MAX_SOURCES = 50;
const MAX_PAUSES = 5000;
const MAX_TEXT = 400;
const MAX_NOTE_LENGTH = 1000;
const NO_PAUSES = "Este video no tiene pausas: subilo con «reloop.py upload … --pauses <carpeta del proyecto>»";

const text = (value: unknown, max = MAX_TEXT) => String(value ?? "").slice(0, max);
const personName = (value: unknown, field: string) => withinLimit(String(value ?? "").trim(), 60, field);
const seconds = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(3)) : 0;
};
const textList = (value: unknown) => (Array.isArray(value) ? value.slice(0, 50).map((item) => text(item)) : []);
/** True when the author is Claude (any case and spaces), as slate's `is_claude`. */
export const isClaude = (author: string) => author.trim().toLowerCase() === CLAUDE_AUTHOR;
const isDecision = (value: unknown): value is PauseDecision => PAUSE_DECISIONS.includes(value as PauseDecision);
const timeOf = (mark: PauseMark) => Date.parse(mark.at) || 0;

/**
 * A mark as it arrived (from the page, the tool or a file), cleaned; null when it is not a mark (no id, no known
 * decision or no author).
 *
 * @throws a 400 when its note or its author is over its limit.
 */
export function cleanMark(value: unknown): PauseMark | null {
  if (!isPlainObject(value) || typeof value.id !== "string" || !isDecision(value.decision)) return null;
  const author = personName(value.author, `El nombre de quien marca la pausa ${text(value.id, 40)}`);
  if (!author) return null;
  const mark: PauseMark = {
    id: text(value.id, 40),
    decision: value.decision,
    author,
    at: text(value.at, 40),
    needs_review: value.needs_review === true,
  };
  if (typeof value.note === "string" && value.note.trim())
    mark.note = withinLimit(value.note, MAX_NOTE_LENGTH, `La nota de la pausa ${mark.id}`);
  return mark;
}

function cleanPause(value: unknown): StoredPause | null {
  if (!isPlainObject(value) || typeof value.id !== "string") return null;
  const word = (side: unknown) => ({
    index: Math.trunc(Number(isPlainObject(side) ? side.index : 0)) || 0,
    word: text(isPlainObject(side) ? side.word : "", 80),
  });
  const reelAt = value.reelAt == null ? null : seconds(value.reelAt);
  return {
    id: text(value.id, 40),
    segment: Math.trunc(Number(value.segment)) || 0,
    before: word(value.before),
    after: word(value.after),
    start: seconds(value.start),
    end: seconds(value.end),
    duration: seconds(value.duration),
    kind: text(value.kind, 30),
    reasons: textList(value.reasons),
    signals: isPlainObject(value.signals) ? value.signals : {},
    confidence: value.confidence === "low" ? "low" : "high",
    confidence_reasons: textList(value.confidence_reasons),
    decided_by: text(value.decided_by, 30),
    result_duration: seconds(value.result_duration),
    shortened: value.shortened === true,
    mark: cleanMark(value.mark),
    reelAt,
    reelNote: reelAt == null ? text(value.reelNote) || null : null,
  };
}

/**
 * What `reloop.py upload --pauses` sends, cleaned.
 *
 * @throws an {@link ApiFailure} 400 that says what is wrong.
 */
export function cleanUpload(value: unknown, fallbackPerson: string): Omit<VideoPauses, "updatedAt"> {
  if (!isPlainObject(value) || !Array.isArray(value.sources) || !value.sources.length)
    fail(400, "Las pausas tienen que traer «sources»: una lista con las pausas de cada crudo");
  if (value.sources.length > MAX_SOURCES) fail(400, `Demasiados crudos con pausas (más de ${MAX_SOURCES})`);
  const sources = value.sources.map((source, index): PauseSource => {
    if (!isPlainObject(source) || !Array.isArray(source.pauses) || typeof source.marksFile !== "string")
      fail(400, `Las pausas del crudo ${index + 1} tienen que traer «pauses» (una lista) y «marksFile»`);
    if (source.pauses.length > MAX_PAUSES) fail(400, `Demasiadas pausas en el crudo ${index + 1}`);
    return {
      raw: text(source.raw, 200),
      marksFile: text(source.marksFile, 1000),
      marksSource: text(source.marksSource, 1000),
      pausesFiles: textList(source.pausesFiles).map((file) => file.slice(0, 1000)),
      pauses: source.pauses.map(cleanPause).filter((pause): pause is StoredPause => !!pause),
      marks: Array.isArray(source.marks) ? source.marks.map(cleanMark).filter((mark): mark is PauseMark => !!mark) : [],
    };
  });
  return { person: personName(value.person, "El nombre de la persona") || fallbackPerson, sources };
}

/**
 * The marks of `current` with those of `incoming`: one per pause and author kind, the newest `at` winning (on a tie,
 * the one already there). Keeps the order of `current`, with the new ones at the end.
 */
export function mergeMarks(current: PauseMark[], incoming: PauseMark[]): PauseMark[] {
  const keyOf = (mark: PauseMark) => `${mark.id}|${isClaude(mark.author) ? CLAUDE_AUTHOR : "person"}`;
  const merged = new Map<string, PauseMark>();
  for (const mark of [...current, ...incoming]) {
    const key = keyOf(mark);
    const before = merged.get(key);
    if (!before) merged.set(key, mark);
    else if (timeOf(mark) > timeOf(before)) {
      merged.delete(key); // the newest goes where the newest goes: at the end, like slate's write_mark
      merged.set(key, mark);
    }
  }
  return [...merged.values()];
}

/** The pauses of a video, or null when it has none. */
export async function getPauses(env: Bindings, vid: string): Promise<VideoPauses | null> {
  const stored = await env.VIDEOS.get(pausesKey(vid));
  return stored ? await stored.json<VideoPauses>() : null;
}

/** The videos that have pauses. */
export async function videosWithPauses(env: Bindings): Promise<string[]> {
  const vids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.VIDEOS.list({ prefix: PREFIX, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) {
      const match = /^pauses\/([a-f0-9]{10})\.json$/.exec(object.key);
      if (match?.[1]) vids.push(match[1]);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return vids;
}

/**
 * Reads a video's pauses, changes them and saves them only if nobody touched them in between (as `editMeta`): two marks
 * at once (the computer and the phone, the page and Claude) are both kept. `change` may run more than once.
 *
 * @param change returns false when there is nothing to save (03/12/2026: Claude atento's periodic sync of the marks
 *   files must not rewrite every video every minute).
 * @param create what to save when the video has no pauses yet; without it, a 404.
 * @throws the {@link ApiFailure} `change` threw, a 404 without pauses, or an Error after {@link EDIT_ATTEMPTS} attempts.
 */
export async function editPauses(
  env: Bindings,
  vid: string,
  change: (pauses: VideoPauses) => false | void,
  create?: () => VideoPauses,
): Promise<VideoPauses> {
  const key = pausesKey(vid);
  for (let attempt = 0; attempt < EDIT_ATTEMPTS; attempt++) {
    const stored = await env.VIDEOS.get(key);
    let pauses: VideoPauses;
    if (stored) pauses = await stored.json<VideoPauses>();
    else if (create) pauses = create();
    else throw new ApiFailure(404, { error: NO_PAUSES });
    if (change(pauses) === false && stored) return pauses;
    pauses.updatedAt = new Date().toISOString();
    const condition = stored ? { etagMatches: stored.etag } : { etagDoesNotMatch: "*" };
    if (await env.VIDEOS.put(key, JSON.stringify(pauses), { ...JSON_TYPE, onlyIf: condition })) return pauses;
    await new Promise((wake) => setTimeout(wake, 5 + Math.random() * 20 * (attempt + 1)));
  }
  throw new Error(
    `editPauses: no se pudo guardar ${key} después de ${EDIT_ATTEMPTS} intentos (demasiados cambios a la vez)`,
  );
}

/** The pauses of a video, or the 404 that says how to add them. */
export async function existingPauses(env: Bindings, vid: string): Promise<VideoPauses> {
  const pauses = await getPauses(env, vid);
  if (!pauses) throw new ApiFailure(404, { error: NO_PAUSES });
  return pauses;
}
