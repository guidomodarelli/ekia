/**
 * An idea or a script as pieces that keep their identity: the fields by name and, in each list, one passage per item
 * with everything that travels with it (its camera directions, its card). Comparing, recovering a passage and accepting
 * part of a proposal work on this shape, so a phrase never loses the directions it had.
 */
import type { DocumentKind, RevisionContent } from "./revisions.ts";
import { contentAsDirection, directionFields, directionFrom } from "./scenes.ts";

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

/** The lists whose passages are sentences of one text. Their spaces and line breaks belong to the text around them. */
export const PROSE: ReadonlySet<PieceList> = new Set(["description", "body"]);

/**
 * Every sentence and every paragraph break, in order: joined again they give the same text. A sign ends a sentence only
 * before a space or at the end, so an amount, a link or the name of a file stays whole.
 */
const SENTENCES = /[^\n]*?[.!?…]+[»")\]]*(?=\s|$)[^\S\n]*\n*|[^\n]+\n*|\n+/gu;

const proseOf = (text: unknown): Piece[] =>
  typeof text === "string" ? (text.match(SENTENCES) ?? []).map((sentence) => ({ text: sentence, extra: {} })) : [];

/** A sentence that came from the end of another text still needs a space before the next one. */
const joinProse = (pieces: readonly Piece[]) =>
  pieces
    .map(({ text }, index) => (index < pieces.length - 1 && !/\s$/.test(text) ? `${text} ` : text))
    .join("")
    .trimEnd();

export const separation = (text: string) => /\s*$/.exec(text)![0];
/** The sentence with the space or the line break that was in its place. */
const separatedAs = (piece: Piece, place: Piece): Piece => ({
  ...piece,
  text: piece.text.trimEnd() + separation(place.text),
});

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
  if (kind === "scenes") return { fields: directionFields(contentAsDirection(content)), lists: {} };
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
    cierre_como_decirlo: chosenDelivery,
    cierres_extra: extraClosings,
    cierres_extra_tomas: extraShots,
    descripcion,
    idea_revision,
    ...fields
  } = content;
  // Una recuperación parcial debe traer la idea y su versión juntas.
  if (idea_revision !== undefined) fields.idea_id = { idea_id: fields.idea_id, idea_revision };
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
          ? [
              {
                text: cierre,
                extra: { ...shotsOf(chosenShots), ...(chosenDelivery ? { como_decirlo: chosenDelivery } : {}) },
              },
            ]
          : []),
        ...alternatives.map((text, index) => ({ text, extra: shotsOf(alternativeShots[index]) })),
      ],
      description: proseOf(descripcion),
    },
  };
}

/** The pieces back as the content the document stores. */
export function contentFrom(kind: DocumentKind, { fields, lists }: DocumentPieces): RevisionContent {
  if (kind === "scenes") return { ...directionFrom(fields) };
  if (kind === "ideas") return { ...fields, body: joinProse(lists.body ?? []) };
  const origin = fields.idea_id;
  const [opening, ...alternatives] = (lists.openings ?? []).map(({ text, extra }) => ({ ...extra, dice: text }));
  const [closing, ...otherClosings] = lists.closings ?? [];
  const otherShots = otherClosings.map(({ extra }) => (extra.tomas as unknown[] | undefined) ?? []);
  return {
    ...fields,
    ...(origin && typeof origin === "object" && "idea_id" in origin && "idea_revision" in origin
      ? { idea_id: origin.idea_id, idea_revision: origin.idea_revision }
      : {}),
    ganchos: opening ? [opening] : [],
    variantes: alternatives.map((hook) => ({ angulo: "", ...hook })),
    partes: (lists.lines ?? []).map(({ text, extra }) => ({ ...extra, texto: text })),
    cierre: closing?.text ?? "",
    ...(closing?.extra.tomas ? { cierre_tomas: closing.extra.tomas } : {}),
    ...(closing?.extra.como_decirlo ? { cierre_como_decirlo: closing.extra.como_decirlo } : {}),
    cierres_extra: otherClosings.map(({ text }) => text),
    ...(otherShots.some((shots) => shots.length) ? { cierres_extra_tomas: otherShots } : {}),
    descripcion: joinProse(lists.description ?? []),
  };
}

/** Where a passage of the other version goes: over one of the open document, or before one (its length for the end). */
export type PiecePlace = { over: number } | { before: number };
/** What to bring from the other version, or to take out of the open one. */
export type Pick =
  | { field: string; text?: string }
  | { list: PieceList; from: number; place?: PiecePlace; text?: string }
  | { list: PieceList; remove: number };

const isIndex = (value: unknown): value is number => Number.isInteger(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Whether what was sent is a pick: its indexes are checked against the documents later. */
export function isPick(value: unknown): value is Pick {
  if (!isRecord(value)) return false;
  if (
    value.text !== undefined &&
    (typeof value.text !== "string" || !value.text.trim() || value.remove !== undefined || value.list === "description")
  )
    return false;
  if (typeof value.field === "string")
    return value.text === undefined || value.field === "title" || value.field === "titulo";
  if (typeof value.list !== "string") return false;
  if (value.remove !== undefined) return isIndex(value.remove) && value.from === undefined;
  const { place } = value;
  return isIndex(value.from) && (place === undefined || (isRecord(place) && isIndex(place.over ?? place.before)));
}

/** A pick that points to something that is not there. */
export class PickError extends Error {
  override readonly name = "PickError";
}

const within = (index: number, length: number) => Number.isInteger(index) && index >= 0 && index < length;

/** Pieces to bring from one version. */
export interface PickedPart {
  source: DocumentPieces;
  picks: readonly Pick[];
}

/** Brings some pieces of `source` to `current` ({@link combineParts}). */
export const applyPicks = (current: DocumentPieces, source: DocumentPieces, picks: readonly Pick[]): DocumentPieces =>
  combineParts(current, [{ source, picks }]);

/**
 * Brings pieces of one or more versions to `current`. What nobody picked stays as it was.
 *
 * @throws a {@link PickError} for a piece or a place that does not exist, or two picks over the same passage or datum.
 */
export function combineParts(current: DocumentPieces, parts: readonly PickedPart[]): DocumentPieces {
  const fields = { ...current.fields };
  const lists = { ...current.lists };
  const picks = parts.flatMap(({ source, picks: chosen }) => chosen.map((pick) => ({ pick, source })));
  const settled = new Set<string>();
  for (const { pick, source } of picks) {
    if (!("field" in pick)) continue;
    if (settled.has(pick.field)) throw new PickError("Elegiste dos cambios sobre el mismo dato. Dejá uno.");
    settled.add(pick.field);
    if (!Object.hasOwn(source.fields, pick.field) && !Object.hasOwn(current.fields, pick.field))
      throw new PickError("Ese dato no está en ninguna de las dos versiones.");
    if (Object.hasOwn(source.fields, pick.field)) fields[pick.field] = source.fields[pick.field];
    else delete fields[pick.field];
  }
  const touched = new Set(picks.flatMap(({ pick }) => ("list" in pick ? [pick.list] : [])));
  for (const list of touched) {
    const own = current.lists[list];
    if (!own) throw new PickError("Esa parte no está en el documento.");
    const prose = PROSE.has(list);
    // each slot holds what goes before the passage and the passage itself, so no place moves while others are applied
    const slots = [...own, null].map((piece) => ({ before: [] as Piece[], piece, taken: false }));
    const take = (index: number) => {
      const slot = within(index, own.length) ? slots[index] : undefined;
      if (!slot || slot.taken) throw new PickError("Elegiste dos cambios sobre la misma frase o una que ya no está.");
      slot.taken = true;
      return slot;
    };
    for (const { pick, source } of picks) {
      if (!("list" in pick) || pick.list !== list) continue;
      const other = source.lists[list];
      if (!other) throw new PickError("Esa parte no está en el documento.");
      if ("remove" in pick) {
        take(pick.remove).piece = null;
        continue;
      }
      const piece = within(pick.from, other.length) ? other[pick.from] : undefined;
      if (!piece) throw new PickError("Esa frase no está en la versión elegida.");
      if (!pick.place) throw new PickError("Falta elegir dónde va esa frase.");
      if ("over" in pick.place) {
        const slot = take(pick.place.over);
        slot.piece = prose ? separatedAs(piece, own[pick.place.over]!) : piece;
      } else {
        const slot = within(pick.place.before, slots.length) ? slots[pick.place.before] : undefined;
        if (!slot) throw new PickError("Ese lugar no está en el documento abierto.");
        slot.before.push(piece);
      }
    }
    if (prose) {
      // when the last sentences of a paragraph leave, it ends in the one that stays before them
      let previous: (typeof slots)[number] | undefined;
      for (const [index, slot] of slots.entries()) {
        const gone = !slot.piece && index < own.length ? own[index]! : undefined;
        if (gone && !slot.before.length && previous?.piece && separation(gone.text).includes("\n"))
          previous.piece = separatedAs(previous.piece, gone);
        if (slot.piece) previous = slot;
      }
    }
    const chosen = slots[0]!;
    // an alternative is never chosen because the chosen one left
    if (CHOSEN_FIRST.has(list) && own.length && !chosen.piece && !chosen.before.length)
      throw new PickError("Elegí qué frase queda en ese lugar antes de sacar la elegida.");
    lists[list] = slots.flatMap(({ before, piece }) => [...before, ...(piece ? [piece] : [])]);
  }
  return { fields, lists };
}
