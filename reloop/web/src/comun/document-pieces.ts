/**
 * An idea or a script as pieces that keep their identity: the fields by name and, in each list, one passage per item
 * with everything that travels with it (its camera directions, its card). Comparing, recovering a passage and accepting
 * part of a proposal work on this shape, so a phrase never loses the directions it had.
 */
import type { DocumentKind, RevisionContent } from "./revisions.ts";

/** One passage: the words and what belongs to them. */
export interface Piece {
  text: string;
  extra: Record<string, unknown>;
}

export const SCRIPT_LISTS = ["openings", "lines", "closings", "description"] as const;
export const IDEA_LISTS = ["body"] as const;
export type PieceList = (typeof SCRIPT_LISTS)[number] | (typeof IDEA_LISTS)[number];

export interface DocumentPieces {
  fields: Record<string, unknown>;
  lists: Partial<Record<PieceList, Piece[]>>;
}

/** The first opening and the first closing are the ones that are said. The rest are alternatives. */
export const CHOSEN_FIRST: ReadonlySet<PieceList> = new Set(["openings", "closings"]);

/** Every sentence and every paragraph break, in order: joined again they give the same text. */
const SENTENCES = /[^\n.!?…]*[.!?…]+[»")\]]*[^\S\n]*\n*|[^\n.!?…]+\n*|\n+/gu;

const proseOf = (text: unknown): Piece[] =>
  typeof text === "string" ? (text.match(SENTENCES) ?? []).map((sentence) => ({ text: sentence, extra: {} })) : [];

/** A sentence that came from the end of another text still needs a space before the next one. */
const joinProse = (pieces: readonly Piece[]) =>
  pieces
    .map(({ text }, index) => (index < pieces.length - 1 && !/\s$/.test(text) ? `${text} ` : text))
    .join("")
    .trimEnd();

type Item = Record<string, unknown>;
const items = (value: unknown): Item[] => (Array.isArray(value) ? (value as Item[]) : []);
const pieceFrom = (item: Item, words: string): Piece => {
  const { [words]: text, ...extra } = item;
  return { text: typeof text === "string" ? text : "", extra };
};
const filled = (value: unknown) => value !== undefined && !(Array.isArray(value) && value.length === 0);
const shotsOf = (shots: unknown): Record<string, unknown> => (filled(shots) ? { tomas: shots } : {});

/** The content of a document in pieces. */
export function piecesOf(kind: DocumentKind, content: RevisionContent): DocumentPieces {
  if (kind === "ideas") {
    const { body, ...fields } = content;
    return { fields, lists: { body: proseOf(body) } };
  }
  const {
    ganchos,
    variantes,
    partes,
    cierre,
    cierre_tomas: chosenShots,
    cierres_extra: extraClosings,
    cierres_extra_tomas: extraShots,
    descripcion,
    ...fields
  } = content;
  const alternatives = Array.isArray(extraClosings) ? (extraClosings as string[]) : [];
  const alternativeShots = Array.isArray(extraShots) ? (extraShots as unknown[]) : [];
  return {
    fields,
    lists: {
      openings: [...items(ganchos), ...items(variantes)].map((hook) => pieceFrom(hook, "dice")),
      lines: items(partes).map((part) => pieceFrom(part, "texto")),
      closings: [
        // without a chosen one, its place stays empty: an alternative never becomes the closing by itself
        ...(typeof cierre === "string" && (cierre || alternatives.length)
          ? [{ text: cierre, extra: shotsOf(chosenShots) }]
          : []),
        ...alternatives.map((text, index) => ({ text, extra: shotsOf(alternativeShots[index]) })),
      ],
      description: proseOf(descripcion),
    },
  };
}

/** The pieces back as the content the document stores. */
export function contentFrom(kind: DocumentKind, { fields, lists }: DocumentPieces): RevisionContent {
  if (kind === "ideas") return { ...fields, body: joinProse(lists.body ?? []) };
  const [opening, ...alternatives] = (lists.openings ?? []).map(({ text, extra }) => ({ ...extra, dice: text }));
  const [closing, ...otherClosings] = lists.closings ?? [];
  const otherShots = otherClosings.map(({ extra }) => (extra.tomas as unknown[] | undefined) ?? []);
  return {
    ...fields,
    ganchos: opening ? [opening] : [],
    variantes: alternatives.map((hook) => ({ angulo: "", ...hook })),
    partes: (lists.lines ?? []).map(({ text, extra }) => ({ ...extra, texto: text })),
    cierre: closing?.text ?? "",
    ...(closing?.extra.tomas ? { cierre_tomas: closing.extra.tomas } : {}),
    cierres_extra: otherClosings.map(({ text }) => text),
    ...(otherShots.some((shots) => shots.length) ? { cierres_extra_tomas: otherShots } : {}),
    descripcion: joinProse(lists.description ?? []),
  };
}

/** Where a passage of the other version goes: over one of the open document, or before one (its length for the end). */
export type PiecePlace = { over: number } | { before: number };
/** What to bring from the other version, or to take out of the open one. */
export type Pick =
  { field: string } | { list: PieceList; from: number; place?: PiecePlace } | { list: PieceList; remove: number };

/** A pick that points to something that is not there. */
export class PickError extends Error {
  override readonly name = "PickError";
}

const within = (index: number, length: number) => Number.isInteger(index) && index >= 0 && index < length;

/**
 * Brings some pieces of `source` to `current`. What nobody picked stays as it was.
 *
 * @throws a {@link PickError} for a piece or a place that does not exist, or two picks over the same passage.
 */
export function applyPicks(current: DocumentPieces, source: DocumentPieces, picks: readonly Pick[]): DocumentPieces {
  const fields = { ...current.fields };
  const lists = { ...current.lists };
  for (const pick of picks) {
    if (!("field" in pick)) continue;
    if (!(pick.field in source.fields) && !(pick.field in current.fields))
      throw new PickError(`No existe el campo ${pick.field}.`);
    if (pick.field in source.fields) fields[pick.field] = source.fields[pick.field];
    else delete fields[pick.field];
  }
  const touched = new Set(picks.flatMap((pick) => ("list" in pick ? [pick.list] : [])));
  for (const list of touched) {
    const own = current.lists[list];
    const other = source.lists[list];
    if (!own || !other) throw new PickError(`No existe la lista ${list}.`);
    // each slot holds what goes before the passage and the passage itself, so no place moves while others are applied
    const slots = [...own, null].map((piece) => ({ before: [] as Piece[], piece, taken: false }));
    const take = (index: number) => {
      const slot = within(index, own.length) ? slots[index] : undefined;
      if (!slot || slot.taken) throw new PickError("Elegiste dos cambios sobre la misma frase o una que ya no está.");
      slot.taken = true;
      return slot;
    };
    for (const pick of picks) {
      if (!("list" in pick) || pick.list !== list) continue;
      if ("remove" in pick) {
        take(pick.remove).piece = null;
        continue;
      }
      const piece = within(pick.from, other.length) ? other[pick.from] : undefined;
      if (!piece) throw new PickError("Esa frase no está en la versión elegida.");
      if (!pick.place) throw new PickError("Falta elegir dónde va esa frase.");
      if ("over" in pick.place) take(pick.place.over).piece = piece;
      else {
        const slot = within(pick.place.before, slots.length) ? slots[pick.place.before] : undefined;
        if (!slot) throw new PickError("Ese lugar no está en el documento abierto.");
        slot.before.push(piece);
      }
    }
    lists[list] = slots.flatMap(({ before, piece }) => [...before, ...(piece ? [piece] : [])]);
  }
  return { fields, lists };
}
