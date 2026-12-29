/** Which comments each change of a proposal answers, to say it next to the change. */
import type { AddressedComments, DocumentComment } from "../../comun/document-comments.ts";
import type { PieceList } from "../../comun/document-pieces.ts";
import type { DocumentKind } from "../../comun/revisions.ts";
import { plainTextOf } from "../routes/preproduction/script-text.ts";

/** One change of the proposal, as the page reads it, with what the person had asked for. */
export interface AddressedText {
  part: string;
  from: string;
  to: string;
  unit: AddressedComments["change"]["unit"];
  texts: string[];
}

const PARTS: Readonly<Record<string, string>> = {
  openings: "hook",
  lines: "body",
  closings: "closing",
  body: "body",
  "field:title": "title",
} satisfies Partial<Record<PieceList | "field:title", string>>;

const lettersOf = (text: string) => text.replaceAll(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

const read = (kind: DocumentKind, text: string) => lettersOf(kind === "scripts" ? plainTextOf(text) : text);

export const addressedComments = (
  kind: DocumentKind,
  addresses: readonly AddressedComments[] | undefined,
  comments: readonly DocumentComment[],
): AddressedText[] =>
  (addresses ?? []).map(({ comments: ids, change: { part, from, to, unit } }) => {
    return {
      part,
      unit,
      from: read(kind, from),
      to: read(kind, to),
      texts: comments.filter(({ id }) => ids.includes(id)).map(({ text }) => text),
    };
  });

/** The comments a passage answers: the words they were about were in it, or the new ones are. */
export function commentsAbout(
  addressed: readonly AddressedText[],
  where: string,
  before: string,
  after: string,
  index?: number | null,
): string[] {
  const [had, has] = [lettersOf(before), lettersOf(after)];
  const answers = addressed.filter(
    ({ part, from, to, unit }) =>
      (!unit || (unit.list === where && unit.from === index)) &&
      part === PARTS[where] &&
      (to ? has.includes(to) : had.includes(from)),
  );
  return [...new Set(answers.flatMap(({ texts }) => texts))];
}
