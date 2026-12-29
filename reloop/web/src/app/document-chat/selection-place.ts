/** What the person selected in the document on screen: the words and, when they are part of one text, their place. */
import { MAX_QUOTE_LENGTH } from "../../comun/document-chat.ts";
import {
  aroundOf,
  placesIn,
  readWords,
  syntaxOf,
  readingOf,
  textName,
  type SelectedPlace,
} from "../../comun/document-selection.ts";
import type { DocumentKind } from "../../comun/revisions.ts";

/** Marks the element that shows a text of the document, with its id (`textFields`). */
export const CHAT_FIELD_ATTRIBUTE = "data-chat-field";

export interface Selected {
  quote: string;
  place?: SelectedPlace | undefined;
}

/** The text on screen the selection is about, if the document has it. */
export interface OpenText {
  kind: DocumentKind;
  /** `versionStamp` of what is on screen. */
  stamp: string;
  /** The stored text of a field that may be shown cut. Without it the screen has the whole text. */
  stored?: Readonly<Record<string, string>> | undefined;
}

const fieldOf = (node: Node): HTMLElement | null =>
  (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(`[${CHAT_FIELD_ATTRIBUTE}]`) ?? null;

/** The words before the selection inside its field, as the page shows them. */
function wordsUntil(field: HTMLElement, range: Range): string {
  const before = document.createRange();
  before.selectNodeContents(field);
  before.setEnd(range.startContainer, range.startOffset);
  return readWords(before.toString());
}

function placeOf(
  region: HTMLElement,
  range: Range,
  quote: string,
  { kind, stamp, stored }: OpenText,
): SelectedPlace | undefined {
  const field = fieldOf(range.startContainer);
  // a triple click ends at the start of the next element: what counts is whose words are selected
  if (!field) return undefined;
  const words = readWords(range.toString());
  const shown = readWords(field.textContent ?? "");
  const from = wordsUntil(field, range).length;
  if (!words || words !== readWords(quote) || shown.slice(from, from + words.length) !== words) return undefined;
  const textOf = (element: Element) => {
    const id = element.getAttribute(CHAT_FIELD_ATTRIBUTE)!;
    const source = stored?.[id];
    return source === undefined ? readWords(element.textContent ?? "") : readingOf(syntaxOf(kind, id), source).text;
  };
  const text = textOf(field);
  // the page shows something the document does not have there: it is only what the message talks about
  if (!text.startsWith(shown)) return undefined;
  const around = aroundOf(text, from, words.length);
  const equal = [...region.querySelectorAll(`[${CHAT_FIELD_ATTRIBUTE}]`)].flatMap((element) =>
    placesIn(textOf(element), words, around),
  );
  return { field: field.getAttribute(CHAT_FIELD_ATTRIBUTE)!, ...around, version: stamp, alone: equal.length === 1 };
}

/** What is selected inside the region, or null when the selection is somewhere else. */
export function selectedIn(regionId: string, open: OpenText): Selected | null {
  const selection = window.getSelection();
  const region = document.getElementById(regionId);
  if (!selection || !region?.contains(selection.anchorNode) || !region.contains(selection.focusNode)) return null;
  const quote = String(selection).replace(/\s+/g, " ").trim();
  if (!quote || !selection.rangeCount) return { quote: "" };
  const place = quote.length <= MAX_QUOTE_LENGTH ? placeOf(region, selection.getRangeAt(0), quote, open) : undefined;
  return { quote: quote.slice(0, MAX_QUOTE_LENGTH), place };
}

/** How the page names what is selected: «Gancho · 12 palabras». */
export function selectedName(kind: DocumentKind, { quote, place }: Selected): string {
  const count = quote.split(/\s+/).filter(Boolean).length;
  const words = count === 1 ? "1 palabra" : `${count} palabras`;
  return place ? `${textName(kind, place.field)} · ${words}` : words;
}
