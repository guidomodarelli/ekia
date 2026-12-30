/**
 * What each change of a proposal means for the document as it is now. Nothing the person wrote is replaced or taken out
 * by default: a change that would do it says what is there and starts unchosen.
 */
import {
  canonical,
  comparePieces,
  matchPassages,
  placeOfAddition,
  removalOf,
  type DocumentDiff,
  type PassageChange,
} from "../../comun/document-diff.ts";
import {
  CHOSEN_FIRST,
  type DocumentPieces,
  type Pick,
  type Piece,
  type PieceList,
  type PiecePlace,
} from "../../comun/document-pieces.ts";
import { fieldName, passageKey, valueText } from "./history-model.ts";

export interface WaitingPhrase {
  list: PieceList;
  from: number;
  /** Where it is now, for one that only changes its place. */
  leaves?: number | undefined;
}

export interface IncomingChange {
  key: string;
  /** Null while the person has to say where it goes. */
  picks: Pick[] | null;
  /** What the document says there now, when it is not what the proposal started from. */
  now: string | null;
  /** No matching phrase in the current document. */
  absent?: boolean;
  /** Where to bring it from, for a phrase that waits for a place, and the one it leaves. */
  waiting?: WaitingPhrase;
  /** It goes right after a new first opening or closing: without that one, it goes after the one that is chosen now. */
  after?: string;
  /** It takes the chosen opening or closing away, so it only happens with the change that puts another one there. */
  needs?: string;
  /** Whether it goes in unless the person says otherwise, in a document that changed. */
  safe: boolean;
}

interface Texts {
  list: PieceList;
  /** What the proposal started from, what it says and what the document says now. */
  before: readonly Piece[];
  after: readonly Piece[];
  open: readonly Piece[];
  passages: readonly PassageChange[];
}
type Incoming = Omit<IncomingChange, "key" | "safe">;

const same = (first: Piece | undefined, second: Piece | undefined) =>
  !!first && !!second && canonical(first) === canonical(second);

function indexIn(list: PieceList, source: readonly Piece[], open: readonly Piece[], from: number): number | undefined {
  const [found] = removalOf(list, source, open, from);
  return found && "remove" in found ? found.remove : undefined;
}

/** What a phrase says now, with what changed around its words when the words are the same. */
function saysNow(piece: Piece, start: Piece): string {
  if (piece.text !== start.text) return piece.text;
  const changed = [...new Set([...Object.keys(piece.extra), ...Object.keys(start.extra)])].filter(
    (field) => canonical(piece.extra[field]) !== canonical(start.extra[field]),
  );
  return [piece.text, ...changed.map((field) => `${fieldName(field)}: ${valueText(piece.extra[field])}`)].join(" · ");
}

function addition(texts: Texts, change: PassageChange, to: number): Incoming {
  const { list, before, after, open, passages } = texts;
  const twin = indexIn(list, after, open, to);
  const already = twin !== undefined && same(open[twin], after[to]);
  if (CHOSEN_FIRST.has(list) && to === 0 && open.length) {
    if (already && twin === 0) return { picks: [], now: null };
    // the one that is chosen now stays as an alternative
    const place: PiecePlace = open[0]!.text.trim() ? { before: 0 } : { over: 0 };
    return {
      picks: [...(already ? [{ list, remove: twin }] : []), { list, from: to, place }],
      now: same(open[0], before[0]) || !open[0]!.text.trim() ? null : open[0]!.text,
    };
  }
  if (already) return { picks: [], now: null };
  // the person wrote something like it: only they can say whether it takes its place
  if (twin !== undefined && !(CHOSEN_FIRST.has(list) && twin === 0))
    return { picks: [{ list, from: to, place: { over: twin } }], now: open[twin]!.text };
  const place = placeOfAddition(list, passages, change, before, open);
  return { picks: place && [{ list, from: to, place }], now: null, waiting: { list, from: to } };
}

/** What takes the chosen opening or closing away: the proposal says which one stays in its place. */
function leaveFirst({ list, after, open, passages }: Texts): { picks: Pick[]; needs?: string } | null {
  const first = passages.find((one) => one.to === 0);
  if (!first) return null;
  if (first.kind !== "same") return { picks: [{ list, remove: 0 }], needs: passageKey(list, first) };
  const next = indexIn(list, after, open, 0);
  if (!next || !same(open[next], after[0])) return null;
  return {
    picks: [
      { list, from: 0, place: { over: 0 } },
      { list, remove: next },
    ],
  };
}

/**
 * Where a phrase that changed its place goes: after the one it follows in the proposal, among those that did not move.
 * Every move is measured from the same phrases, so several of them end in the order of the proposal.
 */
function move(texts: Texts, change: PassageChange, to: number, index: number): Omit<Incoming, "now"> {
  const { list, before, open, passages } = texts;
  const waiting = { list, from: to, leaves: index };
  const previous = passages
    .slice(0, passages.indexOf(change))
    // a phrase that leaves still marks its place, as it does for the additions
    .filter(
      ({ kind, from }) =>
        from !== null && kind !== "moved" && (kind !== "removed" || indexIn(list, before, open, from) !== undefined),
    )
    .at(-1);
  const becomesChosen = CHOSEN_FIRST.has(list) && to === 0;
  const start = previous && !becomesChosen ? indexIn(list, before, open, previous.from!) : -1;
  if (start === undefined) return { picks: null, waiting };
  const goes: Pick = { list, from: to, place: { before: start + 1 } };
  if (CHOSEN_FIRST.has(list) && index === 0) {
    const leaving = leaveFirst(texts);
    return leaving ? { ...leaving, picks: [...leaving.picks, goes], waiting } : { picks: null, waiting };
  }
  const first = passages.find((one) => one.to === 0);
  return {
    picks: [{ list, remove: index }, goes],
    waiting,
    ...(CHOSEN_FIRST.has(list) && to > 0 && !previous && first ? { after: passageKey(list, first) } : {}),
  };
}

function incomingPassage(texts: Texts, change: PassageChange): Incoming {
  const { list, before, open } = texts;
  if (change.from === null) return addition(texts, change, change.to!);
  // where the phrase it starts from is now
  const index = indexIn(list, before, open, change.from);
  const start = before[change.from]!;
  if (index === undefined) {
    return {
      absent: true,
      now: null,
      ...(change.to === null ? { picks: [] } : { picks: null, waiting: { list, from: change.to } }),
    };
  }
  const piece = open[index]!;
  const now = same(piece, start) ? null : saysNow(piece, start);
  if (change.to === null) {
    if (!CHOSEN_FIRST.has(list) || index > 0) return { picks: [{ list, remove: index }], now };
    // nobody else can say which one is chosen after it
    return { ...(leaveFirst(texts) ?? { picks: [] }), now: leaveFirst(texts) ? now : piece.text };
  }
  if (change.kind === "moved") return { ...move(texts, change, change.to, index), now };
  // an alternative that the proposal rewrote and chose: the one that was chosen stays as an alternative
  if (CHOSEN_FIRST.has(list) && change.to === 0 && index > 0)
    return {
      picks: [
        { list, remove: index },
        { list, from: 0, place: { before: 0 } },
      ],
      now,
    };
  return { picks: [{ list, from: change.to, place: { over: index } }], now };
}

/** Whether taking this phrase out leaves a gap: what the proposal wrote around it does not go in by itself. */
function leavesAGap(change: PassageChange, passages: readonly PassageChange[], stays: ReadonlySet<PassageChange>) {
  if (change.kind !== "removed") return false;
  const position = passages.indexOf(change);
  const start =
    passages
      .slice(0, position)
      .map(({ kind }) => kind)
      .lastIndexOf("same") + 1;
  const end = passages.findIndex(({ kind }, index) => index > position && kind === "same");
  return passages.slice(start, end < 0 ? undefined : end).some((one) => stays.has(one));
}

/** Every change of the proposal over the document of now, in the order they are read. */
export function incomingChanges(
  diff: DocumentDiff,
  original: DocumentPieces,
  proposal: DocumentPieces,
  current: DocumentPieces,
): IncomingChange[] {
  const fields = diff.fields.map(({ field, from }): IncomingChange => {
    const now = canonical(current.fields[field]) === canonical(from) ? null : valueText(current.fields[field]);
    return { key: `field:${field}`, picks: [{ field }], now, safe: now === null };
  });
  const passages = diff.lists.flatMap(({ list, passages: all }) => {
    const texts: Texts = {
      list,
      before: original.lists[list] ?? [],
      after: proposal.lists[list] ?? [],
      open: current.lists[list] ?? [],
      passages: all,
    };
    const changes = all
      .filter(({ kind }) => kind !== "same")
      .map((change) => ({ change, incoming: incomingPassage(texts, change) }));
    const stays = new Set(
      changes
        .filter(({ change, incoming: { picks, now } }) => change.kind !== "removed" && (picks === null || now !== null))
        .map(({ change }) => change),
    );
    const held = new Set([...stays].map((change) => passageKey(list, change)));
    return changes.map(({ change, incoming }): IncomingChange => ({
      key: passageKey(list, change),
      ...incoming,
      safe:
        !incoming.absent &&
        incoming.picks !== null &&
        incoming.now === null &&
        !(incoming.needs && held.has(incoming.needs)) &&
        !leavesAGap(change, all, stays),
    }));
  });
  return [...fields, ...passages];
}

/** A phrase of another version that needs a place, with the one it has now if it is still there. */
export function waitingPhrase(
  list: PieceList,
  source: readonly Piece[],
  now: readonly Piece[],
  from: number,
): WaitingPhrase {
  return { list, from, leaves: new Map(matchPassages(list, source, now)).get(from) };
}

/** Whether something goes in before the first one, which is what lets a chosen opening or closing leave. */
const opensWith = (list: PieceList, picks: readonly Pick[]) =>
  picks.some(
    (pick) => "from" in pick && pick.list === list && !!pick.place && "before" in pick.place && pick.place.before === 0,
  );

/**
 * A phrase in the place the person chose. It leaves the one it had, so it is never there twice. The chosen opening or
 * closing only leaves when another one takes its place.
 */
export function placedPicks({ list, from, leaves }: WaitingPhrase, place: PiecePlace, others: Pick[] = []): Pick[] {
  const goes: Pick = { list, from, place };
  const stays =
    leaves === undefined ||
    ("over" in place && place.over === leaves) ||
    (CHOSEN_FIRST.has(list) && leaves === 0 && !opensWith(list, [...others, goes]));
  return [...(stays ? [] : [{ list, remove: leaves }]), goes];
}

/** What an option puts in the text it was written from, with only the chosen changes. */
export function optionPicks(
  original: DocumentPieces,
  proposal: DocumentPieces,
  choices: Readonly<Record<string, boolean>>,
  places: Readonly<Record<string, PiecePlace>>,
): Pick[] | null {
  const changes = incomingChanges(comparePieces(original, proposal), original, proposal, original);
  return chosenPicks(changes, (key) => choices[key] === true, places);
}

/** What to bring for the chosen changes, or null while one of them waits for a place. */
export function chosenPicks(
  changes: readonly IncomingChange[],
  chosen: (key: string) => boolean,
  places: Readonly<Record<string, PiecePlace>>,
  units: readonly { list: PieceList; from: number }[] = [],
  edits: Readonly<Record<string, string>> = {},
): Pick[] | null {
  const going = changes.filter(({ key, needs }) => chosen(key) && (needs === undefined || chosen(needs)));
  const settled = going.map(({ picks, after }) => {
    const alone = after !== undefined && !chosen(after);
    return picks?.map((pick) =>
      alone && "from" in pick && pick.place && "before" in pick.place && pick.place.before === 0
        ? { ...pick, place: { before: 1 } }
        : pick,
    );
  });
  const others = settled.flatMap((picks) => picks ?? []);
  const picks: Pick[] = [];
  for (const [index, { key, waiting }] of going.entries()) {
    const ready = settled[index];
    const place = places[key];
    const selected = ready ?? (place && waiting ? placedPicks(waiting, place, others) : null);
    if (!selected) return null;
    // A move can also take a phrase out or promote another one. The incoming phrase always goes last.
    const text = edits[key];
    picks.push(
      ...selected.map((pick, i) =>
        text !== undefined && i === selected.length - 1 && !("remove" in pick) ? { ...pick, text } : pick,
      ),
    );
  }
  // With identical phrases the diff can show two removals followed by two additions.
  // Only join a selected pair when the original document is still open.
  for (const { list, from } of units) {
    const removal = picks.findIndex((pick) => "remove" in pick && pick.list === list && pick.remove === from);
    const insertionIndex = picks.findIndex(
      (pick) => "from" in pick && pick.list === list && pick.from === from && pick.place && "before" in pick.place,
    );
    if (removal < 0 || insertionIndex < 0) continue;
    picks[insertionIndex] = { ...picks[insertionIndex], list, from, place: { over: from } };
    picks.splice(removal, 1);
  }
  return picks;
}
