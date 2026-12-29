/** What the page says about a selection, before the server sees it. */
import { afterEach, expect, it } from "vitest";
import { selectedIn } from "../../web/src/app/document-chat/selection-place.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

const PAGE =
  '<main id="doc"><p data-chat-field="body-1">Pará.</p><p data-chat-field="body-2">Pará.</p>' +
  '<p data-chat-field="body-3">Compará la hora.</p></main>';

it.each([
  ["body-2", false],
  ["body-3", true],
])("says whether another phrase could be taken for %s", (field, alone) => {
  document.body.innerHTML = PAGE;
  const range = document.createRange();
  range.selectNodeContents(document.querySelector(`[data-chat-field="${field}"]`)!);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  expect(selectedIn("doc", { kind: "scripts", stamp: "1" })?.place).toMatchObject({ field, version: "1", alone });
});

it.each([
  ["title", "1. Una idea", '<h2 data-chat-field="title">1. Una idea</h2>'],
  ["body", "Una &amp; otra idea", '<div data-chat-field="body"><p>Una &amp; otra idea</p></div>'],
])("places what is selected in the %s of an idea as the page renders it", (field, text, html) => {
  document.body.innerHTML = `<main id="doc">${html}</main>`;
  const range = document.createRange();
  range.selectNodeContents(document.querySelector("[data-chat-field]")!);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  expect(selectedIn("doc", { kind: "ideas", stamp: "1", stored: { [field]: text } })?.place).toMatchObject({ field });
});
