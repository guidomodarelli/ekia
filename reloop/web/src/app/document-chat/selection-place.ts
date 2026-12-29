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
import type { FoundObservation } from "../../comun/script-verdicts.ts";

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

const fieldElement = (regionId: string, field: string): HTMLElement | null =>
  document.getElementById(regionId)?.querySelector<HTMLElement>(`[${CHAT_FIELD_ATTRIBUTE}="${field}"]`) ?? null;

/** Says that the person wants to comment on a whole text of the document. The chat selects it and opens the box. */
export const COMMENT_EVENT = "reloop:comment-field";
export const askToComment = (field: string): void => {
  window.dispatchEvent(new CustomEvent(COMMENT_EVENT, { detail: field }));
};

/** Selects a whole text of the document, as the person would. */
export function selectField(regionId: string, field: string): void {
  const element = fieldElement(regionId, field);
  if (element) window.getSelection()?.selectAllChildren(element);
}

/** The range of those letters of an element, counted as {@link readWords} reads them. */
function lettersRange(element: HTMLElement, from: number, length: number): Range | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let read = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    for (let index = 0; index < text.length; index++) {
      if (!readWords(text[index]!)) continue;
      if (read === from) range.setStart(node, index);
      read++;
      if (read !== from + length) continue;
      range.setEnd(node, index + 1);
      return range;
    }
  }
  return null;
}

/** What the person wants to do with something a reading found. Its field is null when the text cannot be marked. */
export interface ObservationRequest {
  what: "change" | "alternatives" | "answer";
  field: string | null;
  observation: FoundObservation;
}
export const OBSERVATION_EVENT = "reloop:observation";
export const askAboutObservation = (request: ObservationRequest): void => {
  window.dispatchEvent(new CustomEvent(OBSERVATION_EVENT, { detail: request }));
};

/** Those words of a text of the document, or the whole text when they are not there exactly once. */
export function wordsIn(regionId: string, field: string, quote: string, open: OpenText): Selected | null {
  const region = document.getElementById(regionId);
  const element = fieldElement(regionId, field);
  if (!region || !element) return null;
  const words = readWords(quote);
  const text = readWords(element.textContent ?? "");
  const from = words ? text.indexOf(words) : -1;
  const once = from >= 0 && text.indexOf(words, from + 1) < 0;
  const range = (once && lettersRange(element, from, words.length)) || document.createRange();
  if (range.collapsed) range.selectNodeContents(element);
  const chosen = String(range).replace(/\s+/g, " ").trim();
  if (!chosen || chosen.length > MAX_QUOTE_LENGTH) return null;
  return { quote: chosen, place: placeOf(region, range, chosen, open) };
}

/** The name of the mark in `ui/theme.css`. */
const MARK = "commented-words";
const MARKED_MS = 4000;

/**
 * Takes the person to some words and marks them for a moment. It does not touch what they had selected.
 *
 * @returns whether the text is on the page.
 */
export function showWords(
  regionId: string,
  field: string,
  quote: string,
  { before, after }: Pick<SelectedPlace, "before" | "after">,
): boolean {
  const element = fieldElement(regionId, field);
  if (!element?.checkVisibility()) return false;
  const text = readWords(element.textContent ?? "");
  const words = readWords(quote);
  const places: number[] = [];
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) places.push(at);
  // the same words may be twice in the phrase: one of their sides says which ones they were
  const from =
    places.find((at) => text.slice(0, at).endsWith(before)) ??
    places.find((at) => text.startsWith(after, at + words.length)) ??
    places[0];
  const range = from === undefined ? null : lettersRange(element, from, words.length);
  element.scrollIntoView({ block: "center" });
  if (range && "highlights" in CSS) {
    CSS.highlights.set(MARK, new Highlight(range));
    setTimeout(() => CSS.highlights.delete(MARK), MARKED_MS);
  }
  return true;
}

/** How the page names what is selected: «Gancho · 12 palabras». */
export function selectedName(kind: DocumentKind, { quote, place }: Selected): string {
  const count = quote.split(/\s+/).filter(Boolean).length;
  const words = count === 1 ? "1 palabra" : `${count} palabras`;
  return place ? `${textName(kind, place.field)} · ${words}` : words;
}
